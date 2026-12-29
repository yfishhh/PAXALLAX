import {useSyncExternalStore} from 'react'
import {call,native} from './bridge.mjs'
import {get,pause,toast,modal,addMedia,projectToken,edit} from './state.mjs'
import {id} from './project.mjs'
import {makeAsset,discardAsset,resources} from './media.mjs'
import {createTripoQueue} from './tripo-jobs.mjs'
import {validUpload} from './tripo-contract.mjs'
import {tripoError} from './tripo-errors.mjs'
export function tripoContext(){
  const s=get()
  return {ready:!s.home&&!s.working&&!s.loading&&!s.saving,epoch:projectToken(),comp:s.trail.at(-1)?.id||'',
    frame:s.frame,assets:s.p.assets,layers:s.p.layers}
}
// Choose a source without silently placing a second model in the scene.
export async function pickTripoSource(image){
  const before=tripoContext(),valid=()=>projectToken()===before.epoch&&before.comp===(get().trail.at(-1)?.id||'')&&get().modal?.type==='tripo'
  if(!native)throw Error('TRIPO_DESKTOP')
  const [file]=await call('import',{single:true,filter:image?'image':'model'})||[]
  if(!file||!valid())return
  if(!validUpload(file,image))throw Error('TRIPO_FILE_TYPE')
  const existing=before.assets.find(a=>a.path===file.path)
  if(existing)return existing.id
  const asset=await makeAsset(file)
  if(!valid()||!edit(p=>{p.assets.push(asset)})){
    discardAsset(asset.id)
    throw Error('TRIPO_PROJECT')
  }
  return asset.id
}
export async function placeTripoGlb(file,ctx,valid){
  if(!file||file.type!=='model'||!file.name?.toLowerCase().endsWith('.glb'))throw Error('TRIPO_GLB')
  const existing=file.path&&get().p.assets.find(a=>a.type==='model'&&a.path===file.path&&resources.get(a.id)?.model)
  let asset=existing
  if(!asset)try{asset=await makeAsset(file)}catch(e){throw Error(e?.name==='AbortError'?'TRIPO_PROJECT':'TRIPO_GLB')}
  let placed=false
  try{
    if(!valid())throw Error('TRIPO_PROJECT')
    pause()
    placed=addMedia(asset,Math.min(ctx.frame,get().p.frames-1),!existing)
    if(!placed)throw Error('TRIPO_PROJECT')
    return {layerId:get().selected,assetId:asset.id,bones:asset.jointCount,clips:asset.motionClips?.length}
  }finally{
    if(!placed&&!existing)discardAsset(asset.id)
  }
}
export function makeTripoQueue(bridge,storage){
  return createTripoQueue({storage,id,context:tripoContext,importGlb:placeTripoGlb,
    call:bridge,notify:j=>{
      if(!get().home&&!get().modal)toast(j.status==='success'?'Tripo 任务完成，打开建模查看结果':'Tripo 任务已结束，请查看任务记录')
    }})
}
let storage
try{storage=globalThis.localStorage}catch{storage=null}
export const tripo=makeTripoQueue(args=>{
  if(!native)throw Error('TRIPO_DESKTOP')
  return call('tripo',args)
},storage)
export const useTripo=()=>useSyncExternalStore(tripo.subscribe,tripo.get)
export function openTripo(){
  if(!tripoContext().ready||get().modal&&get().modal.type!=='tripo')throw Error('TRIPO_BUSY')
  modal('tripo')
}
export function showTripo(){
  try{openTripo()}catch(e){toast(tripoError(e))}
}
export function requestFromAssistant(input){
  if(get().modal&&get().modal.type!=='tripo')throw Error('TRIPO_BUSY')
  const receipt=tripo.propose(input,'assistant')
  if(!get().modal)openTripo()
  return receipt
}
