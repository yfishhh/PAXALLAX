import {useSyncExternalStore} from 'react'
import {sourceTarget} from './layer-source.mjs'
import {get,edit,patch,toast,addMedia,pause,projectToken,replaceLayerSource} from './state.mjs'
import {makeAsset,registerArt,discardAsset,resources} from './media.mjs'
import {id} from './project.mjs'
import {artSize,basisIndex,basisFile} from './shelf-art.mjs'
import {saveShelfFile,listShelf,updateShelfFile,shelfSource,chooseShelfFiles,shelfType,canCollect} from './shelf-store.mjs'

let db={items:[],error:'',status:'',loaded:false,pending:false,broken:0,directory:''}
const observers=new Set()
const subscribe=cb=>{observers.add(cb);return ()=>observers.delete(cb)}
const snapshot=()=>db
export const useShelf=()=>useSyncExternalStore(subscribe,snapshot)
function publish(changes){
  db={...db,...changes}
  for(const f of observers)f()
}
export const clearShelfNote=()=>publish({error:'',status:''})
let serial=0
export async function refreshShelf(){
  if(db.pending)return
  const ticket=++serial
  try{
    const info=await listShelf()
    if(ticket===serial)publish({...info,loaded:true,error:''})
  }catch(e){if(ticket===serial)publish({loaded:true,error:'读取用户库失败。'+e.message})}
}
function replaceRow(item){
  publish({items:[item,...db.items.filter(a=>a.key!==item.key)]})
}
async function write(job){
  if(db.pending)return
  serial++
  publish({pending:true,error:'',status:''})
  try{return await job()}
  catch(e){publish({status:'',error:e.name==='QuotaExceededError'?'可用存储空间不足，原有素材未修改。':e.message||String(e)})}
  finally{publish({pending:false})}
}
export function changeShelf(row,fields){
  return write(async()=>{
    const next=await updateShelfFile(row,fields)
    replaceRow(next)
    if('archived' in fields)publish({status:next.archived?'已移出，可在「已移出」中还原。':'已还原「'+next.name+'」'})
    return next
  })
}
let stopped=false
export const stopCollecting=()=>{stopped=true;publish({status:'完成当前文件后停止…'})}
export const collectFiles=(sound,group='',files)=>write(async()=>{
  stopped=false
  const rows=await chooseShelfFiles(sound,files)
  if(!rows.length)return
  let ok=0,skipped=0,done=0
  const errors=[]
  for(const row of rows){
    if(stopped)break
    let asset
    const name=row.name||'文件'
    publish({status:'存入 '+(++done)+' / '+rows.length+'　'+name})
    try{
      if(row.error)throw Error(row.error)
      const type=shelfType(name)
      if(!type||(type==='audio')!==sound)throw Error(sound?'音效库只接收音频文件。':'请使用图片、视频或独立 GLB。音频请放入音效库。')
      asset=await makeAsset({...row,type},true)
      const r=resources.get(asset.id)
      if(type==='audio')await r.waveTask
      const {item,duplicate}=await saveShelfFile(asset,r,group)
      replaceRow(item)
      if(duplicate)skipped++
      else ok++
    }catch(e){errors.push(name+' · '+(e?.message||String(e)))}
    finally{if(asset)discardAsset(asset.id)}
  }
  const note=(stopped?'已停止。':'')+'已存入 '+ok+' 项'+(skipped?'，跳过 '+skipped+' 个重复文件':'')
  publish({status:note,error:errors.slice(0,3).join('　')+(errors.length>3?'，另有 '+(errors.length-3)+' 项未存入。':'')})
  return {ok,skipped,errors}
})
export const collectAsset=a=>write(async()=>{
  const epoch=projectToken()
  const r=resources.get(a.id)
  if(!r||!canCollect(a))throw Error('请先重新链接素材。')
  publish({status:'存入「'+a.name+'」…'})
  try{
    if(a.type==='audio')await r.waveTask
    const {item,path,duplicate}=await saveShelfFile(a,r)
    replaceRow(item)
    if(epoch===projectToken()&&!get().home&&!get().working&&!get().loading){
      // Keep edits and animation on the same stable asset ID. The next save
      // uses the managed copy, including for nested compositions.
      edit(p=>{
        const asset=p.assets.find(t=>t.id===a.id)
        if(!asset||asset.shelfKey)return false
        asset.shelfKey=item.key;delete asset.builtin
        if(path)asset.path=path
      })
      toast((duplicate?'已关联到':'已存入')+(a.type==='audio'?'我的音效库':'我的素材库')+' · '+item.name)
    }
    publish({status:''})
    return item
  }catch(e){toast('未存入「'+a.name+'」 · '+e.message);throw e}
})

function matches(a,item){
  return item.basis?a.basis===item.basis:a.shelfKey===item.key
}
export const inProject=(p,item)=>p.assets.find(a=>matches(a,item))
const placing=new Map()
let lastRequest
// Reserve the stack position when the user clicks, without waiting for
// earlier video, audio or model decoders and without modifying the document.
function reserve(s,epoch,where){
  const before=new Set(s.p.layers.map(l=>l.id))
  for(const other of placing.values())if(other?.epoch===epoch&&other.where===where)before.add(other.id)
  return {epoch,where,before,id:id(),empty:before.size===0}
}
function foreground(request,then,now){
  return request===lastRequest&&!now.playing&&!now.ramBuilding&&!now.renameId&&
    then.frame===now.frame&&then.selected===now.selected&&then.inspect===now.inspect&&
    then.tool===now.tool&&then.modal===now.modal&&then.keySel===now.keySel
}
export async function insertShelf(item,at=get().frame,binOnly=false,target=null){
  const epoch=projectToken(),where=get().trail.at(-1)?.id
  if(get().home||get().loading||get().working||!item)return
  const token=epoch+'|'+(where||'')+'|'+item.key
  if(placing.has(token))return
  if(item.archived||item.missing){toast('请先还原或重新存入这项素材。');return}
  const label=item.name
  pause()
  const s=get(),current=inProject(s.p,item)
  const request=binOnly||target||item.basis||current&&resources.has(current.id)?null:reserve(s,epoch,where)
  if(!binOnly)lastRequest=request
  if(current&&resources.has(current.id)){
    if(target)replaceLayerSource(target,current)
    else if(binOnly)toast('项目中已有「'+current.name+'」')
    else addMedia(current,at)
    return
  }
  placing.set(token,request)
  let asset,retained=false
  try{
    if(item.basis){
      const file=basisFile(item.basis,label,...artSize(s.p.width,s.p.height))
      asset=registerArt({...file,id:current?.id})
    }else{
      const data=await shelfSource({shelfKey:item.key,name:label,type:item.type,hasAudio:item.hasAudio})
      if(epoch!==projectToken()||get().home||get().trail.at(-1)?.id!==where){
        if(data?.url?.startsWith('blob:'))URL.revokeObjectURL(data.url)
        return
      }
      asset=await makeAsset({...data,id:current?.id})
    }
    const now=get()
    if(epoch!==projectToken()||now.home||now.loading||now.working||now.trail.at(-1)?.id!==where)return
    if(current){
      retained=true
      patch({missing:now.missing?.filter(t=>t.id!==current.id)})
    }
    if(target){
      retained=replaceLayerSource(target,asset)||retained
    }else if(binOnly){
      if(!current)retained=edit(p=>{p.assets.push(asset)})
      if(retained)toast('已添加到项目素材 · '+label)
    }else{
      if(request)request.follow=foreground(request,s,now)
      retained=addMedia(asset,Math.min(Math.max(0,at),now.p.frames-1),!current,'',request)||retained
    }
  }catch(e){
    if(epoch===projectToken()&&!get().home&&get().trail.at(-1)?.id===where)toast('无法添加「'+label+'」 · '+e.message)
  }
  finally{
    if(asset&&!retained)discardAsset(asset.id)
    if(lastRequest===request)lastRequest=null
    placing.delete(token)
  }
}
export const shelfDrag='application/x-pax-shelf'
const swapDrag='application/x-pax-replace'
export function startMediaDrag(e,kind,key){
  e.dataTransfer.effectAllowed='copy'
  e.dataTransfer.setData(kind,key)
  if(e.altKey)e.dataTransfer.setData(swapDrag,'1')
}
export function swapIntent(e){
  const t=e.dataTransfer.types
  return (e.altKey||t.includes(swapDrag))&&(t.includes('asset')||t.includes('comp')||t.includes(shelfDrag))
}
export function dropReplacement(e,id=get().selected){
  if(!swapIntent(e))return false
  e.preventDefault();e.stopPropagation()
  const s=get(),layer=s.p.layers.find(l=>l.id===id)
  if(!layer||!s.layerIds.includes(id)||layer.locked){
    toast('请按住 Alt 拖到已选中且未锁定的素材图层')
    return true
  }
  const target=sourceTarget(layer)
  if(dropShelf(e,s.frame,target))return true
  const a=s.p.assets.find(a=>a.id===e.dataTransfer.getData('asset'))
  replaceLayerSource(target,a,e.dataTransfer.getData('comp'))
  return true
}
export function dropShelf(e,at,target=null){
  const key=e.dataTransfer.getData(shelfDrag)
  if(!key)return false
  e.preventDefault();e.stopPropagation()
  const item=key.startsWith('art:')?basisIndex.get(key.slice(4)):db.items.find(it=>it.key===key)
  if(item)insertShelf(item,at,false,target)
  return true
}
