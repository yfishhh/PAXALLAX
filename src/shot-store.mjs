import {native,call,projectCall} from './bridge.mjs'
import {collectPlan,relativeMedia} from './portable-project.mjs'
import {encodeProject} from './project-encode.mjs'
import {parseLarge,ProjectChunks,slicedSize} from './large-project.mjs'
import {normalizeResponsive,id} from './project.mjs'
import {restoreEffects,get,projectToken,pause,edit} from './state.mjs'
import {resources,makeAsset,discardAsset} from './media.mjs'
import {restoredSource} from './shelf-store.mjs'
import {restoreAssets} from './asset-queue.mjs'
import {psdRestore} from './psd.mjs'
import {shotInfo,insertShot,planShot} from './shot.mjs'

// Only browser builds use IndexedDB. Production keeps each PVX and its
// source files in the same portable collection as a packaged project.
async function store(mode,run){
  return new Promise((ok,fail)=>{
    const req=indexedDB.open('paxallax-shots',1)
    req.onupgradeneeded=()=>{for(const name of ['shots','meta'])req.result.createObjectStore(name,{keyPath:'id'})}
    req.onerror=()=>fail(req.error)
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction(['shots','meta'],mode)
      let result
      try{result=run(tx.objectStore('shots'),tx.objectStore('meta'))}catch(e){tx.abort();db.close();return fail(e)}
      tx.oncomplete=()=>{db.close();ok(result.result)}
      tx.onabort=()=>{db.close();fail(tx.error||Error('写入模板失败'))}
    }
  })
}
export const listShots=async()=>((native?await call('shotList'):await store('readonly',(_,index)=>index.getAll()))||[]).sort((a,b)=>b.created-a.created)
export const archiveShot=(row,archive)=>native?call('shotArchive',{key:row.id,archive}):store('readwrite',(_,index)=>index.put({...row,archived:archive}))
export async function saveShot(doc){
  const meta=shotInfo(doc)
  if(native){
    const plan=collectPlan(doc,resources)
    if(plan.missing.length)throw Error('请先重新链接素材 · '+plan.missing.slice(0,3).join(' / '))
    const json=await encodeProject(plan.project)
    return call('shotSave',{meta,json,files:plan.files})
  }
  const files={}
  for(const a of doc.assets){
    if(a.shelfKey||a.basis||a.builtin||a.psd?.png)continue
    const r=resources.get(a.id)
    if(!r?.url)throw Error('请先重新链接素材 · '+a.name)
    files[a.id]=await (await fetch(r.url)).blob()
    a.shotFile=a.id
  }
  const key=id()
  await store('readwrite',(all,index)=>{all.put({id:key,doc,files});return index.put({...meta,id:key})})
  return key
}
export async function readSnapshot(input,active=()=>true){
  const raw=input instanceof ProjectChunks||input.length>=slicedSize?await parseLarge(input,active):typeof input==='string'?JSON.parse(input):input
  if(!raw||!active())return null
  return normalizeResponsive(raw,active,undefined,performance.now(),6,restoreEffects)
}
export async function readShot(key,active){
  if(native){
    const {project,path}=await projectCall('shotRead',{key})
    return {doc:await readSnapshot(project,active),path}
  }
  const item=await store('readonly',db=>db.get(key))
  if(!item)throw Error('未找到模板')
  return {...item,doc:await readSnapshot(item.doc,active)}
}
export async function loadSnapshotMedia(assets,{path,files}={},active=()=>true,progress=()=>{}){
  const resolve=a=>native&&relativeMedia(a.path)?call('packResolve',{project:path,file:a.path}):restoredSource(a)
  const psd=psdRestore(makeAsset,resolve,active,assets)
  return restoreAssets(assets,async a=>{
    if(a.psd)return psd(a)
    const data=a.shotFile&&files?.[a.shotFile]?{url:URL.createObjectURL(files[a.shotFile])}:await resolve(a)
    delete a.shotFile
    if(!active()){
      if(data?.url?.startsWith('blob:'))URL.revokeObjectURL(data.url)
      return
    }
    if(native&&data.path){a.path=data.path;delete a.builtin}
    await makeAsset({...a,...data,id:a.id})
  },active,progress)
}
export async function placeShot(snapshot,options,onProgress){
  pause()
  const s=get(),version=projectToken(),source=s.p,dialog=s.modal
  const active=()=>projectToken()===version&&get().p===source&&get().modal===dialog
  const plan=planShot(source,snapshot.doc,{...options,start:s.frame})
  let committed=false
  try{
    const missing=await loadSnapshotMedia(plan.assets,snapshot,active,onProgress)
    if(!active())return false
    if(missing.length)throw Error('模板素材读取失败 · '+missing.map(r=>r.name).slice(0,3).join(' / '))
    committed=!!edit(p=>insertShot(p,plan),'',{modal:null,selected:plan.wrapper.id,inspect:'属性',tool:'select',keySel:null,revision:get().revision+1})
    if(!committed)throw Error('无法插入此镜头，原工程已保留')
    return true
  }finally{
    if(!committed&&projectToken()===version)for(const a of plan.assets)discardAsset(a.id)
  }
}
