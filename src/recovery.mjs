import {call,projectCall,native,download} from './bridge.mjs'
import {encodeProject} from './project-encode.mjs'

// Emergency snapshots are kept separately from the normal rolling autosave.
// The document contains media references, never a copy of the source files.
const storageKey='pax-rescue-v1',marker='pax-work-v1'
let lastWritten=null,previousDirty=false,receipt=null
let forward=()=>{}
export function watchRecovery(fn){forward=fn}
export function getDraft(segmented=false){
  return native?(segmented?projectCall:call)('recover'):localStorage.getItem('tf-recovery')
}
export function markSession(dirty){
  if(previousDirty===dirty)return
  previousDirty=dirty
  try{if(!dirty)localStorage.removeItem(marker)}catch{}
  if(native)call('dirty',{dirty}).catch(()=>{previousDirty=!dirty})
}
export const draftReceipt=doc=>receipt?.doc===doc?receipt.digest:null
export async function writeDraft(doc,keepReceipt=false){
  const time=Date.now()
  if(native){
    receipt=null
    const json=await encodeProject(doc)
    const digest=await call('backup',{json,receipt:keepReceipt})
    if(digest)receipt={doc,digest}
  }
  else localStorage.setItem('tf-recovery',JSON.stringify(doc))
  if(previousDirty){
    try{localStorage.setItem(marker,JSON.stringify({time,title:doc.title}))}catch{}
  }
  return time
}
export function freshSession(){
  receipt=null
  previousDirty=true;markSession(false)
}
function localList(){
  try{
    const data=JSON.parse(localStorage.getItem(storageKey)||'null')
    if(data?.json)return [{id:'local',title:data.title,time:data.time}]
  }catch{}
  return []
}
export async function readRescues(hasDraft=false,initial=null){
  const list=Array.isArray(initial)?initial:native?await call('rescueList'):localList()
  let abandoned
  try{abandoned=JSON.parse(localStorage.getItem(marker)||'null')}catch{}
  if(hasDraft&&abandoned?.time&&(!list.length||list[0].time<abandoned.time)){
    // Promote an interrupted session before a new edit can replace its draft.
    try{
      const json=await getDraft()
      if(json){
        const rows=await putSnapshot(json,abandoned.title,abandoned.time)
        try{localStorage.removeItem(marker)}catch{}
        return rows
      }
    }catch{
      list.unshift({id:'draft',time:abandoned.time,title:abandoned.title})
    }
  }
  return list
}
async function putSnapshot(json,title,time=Date.now()){
  if(native)return call('rescueWrite',{json,title,time})
  localStorage.setItem(storageKey,JSON.stringify({title,time,json}))
  return localList()
}
export function readRescue(id,segmented=false){
  if(id==='draft')return getDraft(segmented)
  if(native)return (segmented?projectCall:call)('rescueRead',{key:id})
  return JSON.parse(localStorage.getItem(storageKey)||'null')?.json
}
export async function rescueNow(doc){
  if(!doc)return
  if(lastWritten?.doc===doc)return lastWritten.rows
  const json=JSON.stringify(doc)
  const rows=await putSnapshot(json,doc.title)
  lastWritten={doc,rows}
  forward({rescues:rows})
  return rows
}
export async function saveRescueCopy(doc){
  const json=JSON.stringify(doc),name=(doc.title||'工程')+' - 恢复.pvx'
  if(native)return await call('save',{path:'',name,json,preserve:true})
  download(name,new Blob([json],{type:'application/json'}))
  return name
}

