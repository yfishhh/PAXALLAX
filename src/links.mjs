import {clamp,mix} from './math.mjs'
import {evaluate} from './keyframes.mjs'

export const linkModes={add:'偏移',set:'映射',multiply:'乘以百分比'}
export const linkCurves={linear:'线性',smooth:'平滑',in:'缓入',out:'缓出',step:'开关'}
const allowed=/^[a-zA-Z][a-zA-Z0-9_]{0,95}$/
const excluded=new Set(['id','start','end','origin','speed','timeRemap','volume','fadeIn','fadeOut','source','seed','rigSeconds','constructor','__proto__','prototype'])
export function linkable(l,prop){
  return typeof prop==='string'&&allowed.test(prop)&&!excluded.has(prop)&&!prop.startsWith('ctl_')&&
    Object.hasOwn(l,prop)&&Number.isFinite(l[prop])&&(l.three||!['z','rx','ry','spreadZ'].includes(prop))
}
export function restoreLinks(l){
  if(l.controls!=null){
    if(l.type!=='null'||!Array.isArray(l.controls)||l.controls.length>64||new Set(l.controls.map(c=>c?.prop)).size!==l.controls.length||
      l.controls.some(c=>!/^ctl_[a-z0-9]{4,40}$/i.test(c?.prop)||!Number.isFinite(l[c.prop])||typeof c.name!=='string'||c.name.length>112))throw Error('联动控制器无效')
  }
  if(l.links!=null&&(!Array.isArray(l.links)||l.links.length>256||l.links.some(b=>typeof b?.source!=='string'||!/^ctl_[a-z0-9]{4,40}$/i.test(b.control)||
    typeof b.prop!=='string'||!allowed.test(b.prop)||excluded.has(b.prop)||b.prop.startsWith('ctl_')||!Object.hasOwn(linkModes,b.mode)||!Object.hasOwn(linkCurves,b.curve)||
    ![b.a,b.b,b.start,b.end].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7)||b.start<0||b.end>100||b.end<=b.start)))throw Error('联动映射无效')
}
export function response(raw,b){
  const x=clamp((raw-b.start)/(b.end-b.start),0,1)
  const t=b.curve==='smooth'?x*x*(3-2*x):b.curve==='in'?x*x:b.curve==='out'?1-(1-x)**2:b.curve==='step'?+(x>=.5):x
  return mix(b.a,b.b,t)
}
export function addLink(l,source,control,prop,start=0,end=100){
  if(!linkable(l,prop)||l.id===source||l.locked||l.links?.length>=256)return false
  if(l.links?.some(b=>b.source===source&&b.control===control&&b.prop===prop))return false
  const a=0,b=prop==='opacity'?-100:prop==='scale'?25:prop==='x'||prop==='y'||prop==='z'?100:/^r[xyz]$/.test(prop)?45:prop==='travel'?100:10
  ;(l.links??=[]).push({source,control,prop,a,b,mode:'add',curve:'linear',start,end})
  return true
}
// Create the lookup only in shots that actually use it. Control channels
// are read-only inputs (never destinations), so there is no feedback loop.
export function controllerReader(p,frame,timeFor){
  const map=new Map()
  for(let i=0;i<p.layers.length;i++){
    const l=p.layers[i]
    if(!l.controls?.length||l.hidden||frame<l.start||frame>=l.end)continue
    const v=evaluate(l,timeFor(l),frame,p,i+1)
    map.set(l.id,new Map(l.controls.filter(c=>c.enabled!==false).map(c=>[c.prop,v[c.prop]])))
  }
  return map
}
export function applyLinks(l,read){
  let v=l
  for(const b of l.links){
    if(b.disabled||!linkable(l,b.prop))continue
    const raw=read.get(b.source)?.get(b.control)
    if(!Number.isFinite(raw))continue
    const delta=response(raw,b),k=b.prop
    const n=b.mode==='add'?v[k]+delta:b.mode==='multiply'?v[k]*delta*.01:delta
    if(!Number.isFinite(n))continue
    if(v===l)v={...l}
    v[k]=clamp(n,-1e7,1e7)
  }
  return v
}
export const connections=l=>[l.focusTarget,l.pathFollow?.source,...(l.links||[]).map(b=>b.source)].filter(Boolean)
export function reconnect32(l,ref){
  if(l.focusTarget)l.focusTarget=ref(l.focusTarget)
  if(l.links){
    l.links=l.links.flatMap(b=>{const source=ref(b.source);return source?[{...b,source}]:[]})
    if(!l.links.length)delete l.links
  }
  if(l.pathFollow){
    const source=ref(l.pathFollow.source)
    if(!source)delete l.pathFollow
    else l.pathFollow={...l.pathFollow,source}
  }
}
export function removeControl(p,l,prop){
  l.controls=l.controls.filter(c=>c.prop!==prop)
  for(const o of [l,l.k,l.expr,l.exprDisabled])if(o)delete o[prop]
  for(const target of p.layers)if(target.links){
    target.links=target.links.filter(b=>!(b.source===l.id&&b.control===prop))
    if(!target.links.length)delete target.links
  }
}
