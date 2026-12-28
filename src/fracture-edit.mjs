import {key} from './keyframes.mjs'
import {fractureTracks} from './fracture-spec.mjs'

export function fractureRows(l){
  const names=['breakProgress',...(l.breakMode==='local'?['breakCenter','breakRadius']:[]),'breakTravel','breakSpin']
  for(const name of fractureTracks)if(l.k[name]?.length&&!names.includes(name))names.push(name)
  return names
}
export function stepFracture(l,f,dir){
  let next=null
  for(const prop of fractureTracks)for(const k of l.k[prop]||[]){
    if((k.f-f)*dir>0&&(next==null||(k.f-next)*dir<0))next=k.f
  }
  return next
}
export function fractureWindow(l,p,frame,duration,reverse=false){
  const a=Math.max(l.start,0,frame),b=Math.min(p.frames-1,l.end-1,a+Math.max(1,Math.round(duration*p.fps)))
  if(!(b>a))return null
  const before=reverse?100:0,after=100-before
  const keys=l.k.breakProgress||[]
  const conflicts=keys.filter(k=>k.f>=a&&k.f<=b&&(k.f>a&&k.f<b||k.v!==(k.f===a?before:after))).length
  return {a,b,before,after,conflicts,reverse}
}
export function setFractureKeys(t,range){
  const {a,b,before,after,reverse}=range
  t.breakOn=true
  t.k.breakProgress=(t.k.breakProgress||[]).filter(k=>k.f<=a||k.f>=b)
  key(t,'breakProgress',a,before,reverse?[.38,.15,.8,.57]:[.2,.43,.62,.85])
  key(t,'breakProgress',b,after)
}
