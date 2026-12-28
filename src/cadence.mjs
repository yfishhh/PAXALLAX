import {clamp} from './math.mjs'
import {value,indexAt} from './keyframes.mjs'
import {runExpression} from './expressions.mjs'

// A cadence changes presentation time only. The edit point, duration and sound
// remain on the composition clock even if the source itself is time-remapped.
export const cadenceOf=l=>l.fx?.find(f=>f.type==='stepTime'&&f.enabled)
export const canStepSource=l=>l.type==='video'||l.type==='comp'
const epsilon=1e-8
function read(p,l,key,frame,fallback,index){
  let v=l.k?.[key]?.length?value(l,key,frame):l[key]
  if(l.expr?.[key]&&!l.exprDisabled?.[key]){
    try{v=runExpression(l.expr[key],key,v,l.k?.[key],l,frame,p,index)}catch{}
  }
  return Number.isFinite(v)?v:fallback
}
function period(p,l,fx,f,index){
  return fx.mode==='interval'?clamp(Math.round(read(p,l,fx.id+'_1',f,2,index)),1,240):
    Math.max(1,p.fps/clamp(read(p,l,fx.id+'_0',f,12,index),1,120))
}
export function cadenceInfo(p,l,fx,f,index=p.layers.indexOf(l)+1){
  const interval=period(p,l,fx,f,index)
  const offset=clamp(Math.round(read(p,l,fx.id+'_2',f,0,index)),-240,240)
  return {interval,offset,fps:p.fps/interval}
}

// A speed ramp must not pull the sample backwards when the period gets
// longer. Accumulate cycles over an animated segment, then invert its phase.
// Straight spans take the constant-time path, including arbitrarily long
// holds. Immutable key tracks share this small lookup table across scrubs.
const curves=new WeakMap()
function rampSample(p,l,fx,keys,i,f,index){
  const a=keys[i].f,b=keys[i+1].f
  let parts=curves.get(keys)
  if(!parts){parts=new Map();curves.set(keys,parts)}
  const tag=p.fps+'/'+i
  let line=parts.get(tag)
  if(!line){
    const n=Math.min(512,Math.max(1,b-a)),h=(b-a)/n
    const phase=new Float64Array(n+1)
    for(let k=0;k<n;k++)phase[k+1]=phase[k]+h/period(p,l,fx,a+(k+.5)*h,index)
    line={phase,n,h}
    parts.set(tag,line)
    if(parts.size>16)parts.delete(parts.keys().next().value)
  }
  const {phase,n,h}=line,q=(f-a)/h,j=clamp(Math.floor(q),0,n-1)
  const cycles=Math.floor(phase[j]+(q-j)*(phase[j+1]-phase[j])+epsilon)
  let lo=0,hi=n
  while(hi>lo+1){const k=(lo+hi)>>1;if(phase[k]<=cycles)lo=k;else hi=k}
  const at=a+(lo+(cycles-phase[lo])/(phase[lo+1]-phase[lo]))*h
  return fx.mode==='interval'?Math.ceil(at-epsilon):at
}
export function cadenceFrame(p,l,fx,frame,index=p.layers.indexOf(l)+1){
  const {interval,offset}=cadenceInfo(p,l,fx,frame,index)
  const key=fx.id+(fx.mode==='interval'?'_1':'_0'),keys=l.k?.[key]
  const t=frame-offset,idx=keys?.length?indexAt(keys,t):-1
  const anchor=idx<0?l.start:Math.max(l.start,keys[idx].f)
  const at=fx.mode==='interval'?Math.floor(t+epsilon):t
  let sample
  if(idx>=0&&idx+1<keys.length&&keys[idx].e!=='hold'&&keys[idx].h?.[0]!=='hold'&&(!l.expr?.[key]||l.exprDisabled?.[key]))
    sample=rampSample(p,l,fx,keys,idx,at,index)
  else{
    const stride=keys?.length&&offset?period(p,l,fx,t,index):interval
    sample=anchor+Math.floor((at-anchor)/stride+epsilon)*stride
  }
  sample+=offset
  if(Math.abs(sample-Math.round(sample))<epsilon)sample=Math.round(sample)
  return Math.max(l.start,Math.min(frame,sample))
}

// An adjustment layer affects the stack below it. Evaluate visibility on the
// real clock so sampling never resurrects a trimmed or hidden layer.
export function pictureClocks(p,frame){
  let clocks=null,group=null
  for(let i=0;i<p.layers.length;i++){
    const l=p.layers[i]
    if(l.type==='audio')continue
    const fx=cadenceOf(l),adjust=l.type==='adjust'
    if(group==null&&!fx)continue
    const base=group==null?frame:Math.max(l.start,group)
    let picture=base,pose=group==null?null:base
    if(fx&&(!adjust||!l.hidden&&l.start<=frame&&frame<l.end&&read(p,l,'opacity',frame,100,i+1)>0)){
      picture=cadenceFrame(p,l,fx,base,i+1)
      if(fx.scope!=='source'||!canStepSource(l))pose=picture
      if(adjust)group=picture
    }else if(group==null)continue
    clocks??=new Map()
    clocks.set(l.id,{picture,pose})
  }
  return clocks
}
