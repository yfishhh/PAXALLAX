import {get,patch,toast,editTracks,pause} from './state.mjs'
import {copyShape,pasteShape,shapeTargets,validShape} from './curve-shapes.mjs'
import {activeTrack,isPath,indexAt,refFor} from './keyframes.mjs'
import {id} from './project.mjs'
import {useSyncExternalStore} from 'react'

const storage='pax-curve-presets-v1'
const listeners=new Set()
const subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}
const getState=()=>shelf
export const useCurves=()=>useSyncExternalStore(subscribe,getState)
function read(){
  try{
    const list=JSON.parse(localStorage.getItem(storage)||'[]'),seen=new Set()
    if(Array.isArray(list))return list.filter(e=>{
      if(!e||typeof e.id!=='string'||!e.id||e.id.startsWith('core')||seen.has(e.id)||typeof e.name!=='string'||!validShape(e.shape))return false
      seen.add(e.id);return true
    })
  }catch{}
  return []
}
let shelf={presets:null,clipboard:null}
function notify(data){
  shelf={...shelf,...data}
  listeners.forEach(fn=>fn())
}
export function loadPresets(){
  if(!shelf.presets)notify({presets:read()})
}
function commit(list){
  try{localStorage.setItem(storage,JSON.stringify(list))}
  catch{toast('本机存储空间不足，曲线预设未保存');return false}
  notify({presets:list})
  return true
}
export function saveCurve(name,shape,replace=''){
  if(!name.trim()||!validShape(shape))return false
  loadPresets()
  const added={id:replace||'user-'+id(),name:name.trim(),shape}
  return commit([added,...shelf.presets.filter(p=>p.id!==replace)])&&added.id
}
export function removeCurve(id){
  return commit(shelf.presets.filter(v=>v.id!==id))
}
function targetsFor(s){
  if(s.keySelection.length||!s.graph)return s.keySelection
  const layer=s.p.layers.find(l=>l.id===s.selected)
  if(!layer||layer.locked)return []
  const props=Object.keys(layer.k).filter(p=>!isPath(p)&&activeTrack(layer,p)&&layer.k[p]?.length)
  const prop=props.includes(s.graphProp)?s.graphProp:props[0],track=layer.k[prop]
  if(!track||track.length<2)return []
  const i=Math.min(track.length-2,Math.max(0,indexAt(track,s.frame)))
  return [refFor(layer,prop,track[i].f),refFor(layer,prop,track[i+1].f)]
}
export const selectionShape=()=>{
  const s=get()
  return copyShape(s.p,targetsFor(s),s.graph?s.graphAxis:undefined)
}
// A save request is separate from the curve clipboard. Reopening from
// the key menu should also replace a previously edited draft in the shelf.
export function openSelectedCurve(save=false){
  const shape=selectionShape()
  if(!shape&&save){
    patch({keyMenu:null})
    toast('请选中相邻的数值关键帧')
    return
  }
  patch({keyMenu:null,curvePanel:{shape,save}})
}
export function copyCurve(){
  const shape=selectionShape()
  patch({keyMenu:null})
  if(!shape){toast('请选中相邻的数值关键帧');return}
  notify({clipboard:shape})
  toast('已复制曲线，目标的时间和值将保留')
  return shape
}
export function pasteCurve(data=shelf.clipboard){
  if(!validShape(data)){patch({keyMenu:null});toast('请先复制曲线');return}
  const s=get(),targets=shapeTargets(s.p,targetsFor(s))
  if(!targets.length){patch({keyMenu:null});toast('请选中相邻的数值关键帧');return}
  pause()
  let n=0
  const saved=editTracks(targets.map(t=>({id:t.l.id,prop:t.prop})),p=>{
    n=pasteShape(p,targets,data)
    return n>0
  },'',{keyMenu:null})
  if(saved)toast('已应用曲线 · '+n+' 段')
  return saved
}
