import {get,patch,pause,selected,update,edit,toast,seek} from './state.mjs'
import {boneTrack} from './rig.mjs'
import {boneRefs,stampPose,restoreBone,bakeJoint,channels} from './rig-edit.mjs'
import {setValue,value,toggleKey} from './keyframes.mjs'
import {clamp,round} from './math.mjs'
export function pickBone(l,index,kind=get().boneTool||'R',reset=true){
  if(!l||l.id!==get().selected)return
  const state=get(),prop=boneTrack(index,kind)
  pause()
  patch({bonePick:{id:l.id,index},boneTool:kind,graphProp:prop,graphAxis:0,
    ...(reset?{keySel:null,keyMenu:null}:{}),...(state.graph&&(!l.k[prop]?.length)?{graph:null}:{})})
}
export function editJoint(l,index,kind,v,group='joint'){
  if(l.locked||selected()?.id!==l.id)return
  const s=get(),prop=boneTrack(index,kind),auto=s.jointAuto!==false,frame=s.frame
  pause()
  const next=v.map(n=>round(clamp(n,kind==='S'?.01:-100000,kind==='S'?10000:100000),4))
  if(!next.every(Number.isFinite))return
  const keyed=auto||!!l.k[prop]?.length
  return edit((p,t)=>setValue(t,prop,frame,next,auto),group+l.id+prop,
    {bonePick:{id:l.id,index},boneTool:kind,graphProp:prop,keySel:keyed?{id:l.id,prop,f:frame}:null,expanded:{...s.expanded,[l.id]:true}},
    t=>({...t,k:{...t.k,...(t.k[prop]?{[prop]:t.k[prop].slice().map(a=>({...a}))}:{})}}))
}
export function keyBone(l,index,kind){
  if(!l||l.locked||selected()?.id!==l.id)return
  const prop=boneTrack(index,kind),s=get(),f=s.frame,exists=l.k[prop]?.some(k=>k.f===f)
  pause()
  update(t=>toggleKey(t,prop,f),'',{bonePick:{id:l.id,index},boneTool:kind,graphProp:prop,
    keySel:exists?null:{id:l.id,prop,f},expanded:{...s.expanded,[l.id]:true}})
}
export function keyPose(l,index,pose){
  if(l.locked||get().selected!==l.id)return
  const s=get()
  pause()
  update(t=>stampPose(t,index,s.frame,pose),'',{keySelection:boneRefs(l,index,s.frame),expanded:{...s.expanded,[l.id]:true}})
}
let copy=null
export function poseCopy(l,index){
  const f=get().frame
  copy=Object.fromEntries(channels.map(k=>[k,value(l,boneTrack(index,k),f).slice()]))
  toast('已复制当前骨骼的旋转、位移和缩放')
}
export function posePaste(l,index){
  if(!copy)return toast('请先复制一个骨骼姿势')
  keyPose(l,index,copy)
}
export function bakeSelected(l,rig,index){
  if(l.locked||get().selected!==l.id)return
  const s=get()
  pause()
  let count
  try{
    update(t=>{count=bakeJoint(t,s.p,rig,index)},'',{keySel:null,graph:null,expanded:{...s.expanded,[l.id]:true}})
    if(count)toast('已展开 '+rig.nodes[index].name+' 的 '+count+' 帧动作。可用 Ctrl+Z 撤销')
  }catch(e){toast(e.message)}
}
export function resetBone(l,index){
  if(l.locked||get().selected!==l.id)return
  pause()
  update(t=>restoreBone(t,index),'',{keySel:null,graph:null})
  toast('已恢复这根骨骼的原动作，Ctrl+Z 可撤销')
}
export function stepBone(l,index,d){
  const f=get().frame
  const times=channels.flatMap(k=>(l.k[boneTrack(index,k)]||[]).map(a=>a.f)).filter(v=>d*(v-f)>0)
  if(times.length)seek(times.reduce(d>0?((a,b)=>Math.min(a,b)):((a,b)=>Math.max(a,b))))
}
export function motionWindow(l,clip,p){
  if(!clip||!l.rigRate)return null
  const frame=t=>l.origin+((t-l.rigOffset-(l.rigRate<0?clip.duration:0))/l.rigRate*p.fps)
  const a=frame(0),b=frame(clip.duration)
  return {start:Math.min(a,b),end:Math.max(a,b)}
}
