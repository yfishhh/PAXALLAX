import {bounds,iou,morph} from './mask.mjs'
import {clamp} from '../math.mjs'
import {unpack} from './data.mjs'

// Request an object's extent separately from its local detail. Both predictions
// share the image embedding. Keep the smaller alternatives for retouching.
const point=(x,y,k,w,h)=>[clamp(Math.round(x),0,w-1),clamp(Math.round(y),0,h-1),k]
export function rectangle(points,w,h){
  const [[x,y],[a,b]]=points
  const l=Math.min(a,x),t=Math.min(y,b),r=Math.max(a,x),d=Math.max(y,b)
  const width=r-l,height=d-t
  if(Math.min(width,height)<3)throw Error('请拖出一个能包住主体的方框。')
  return [point((l+r)/2,t+height*(height>width*1.18?.33:.5),1,w,h),point(l,t,2,w,h),point(r,d,3,w,h)]
}
function coverage(a,b){
  let overlap=0,total=0
  for(let i=0;i<a.length;i++)if(a[i]){total++;if(b[i])overlap++}
  return overlap/(total||1)
}
export function extentPrompt(cues,variants,w,h){
  if(!cues.length||cues.length>10||cues.some(c=>c[2]!==1))return null
  const first=variants[0],mask=unpack(first.map,w,h),b=bounds(mask,w,h)
  if(!b||b.n>w*h*.37||first.score>.945&&b.n>w*h*.06)return null
  const x=(b.l+b.r)*.5,y=(b.t+b.b)*.5
  const base=Math.min(w,h)
  const rx=clamp(1.34*b.w,base*.255,base*.87),ry=clamp(1.39*b.h,base*.435,base*.76)
  const ptr=cues.length<4?cues:[cues[Math.floor(cues.length*.4)]]
  const cy=clamp(y,Math.min(.475*h,.464*base),Math.max(.525*h,h-.464*base))
  return [...ptr,point(x-rx,Math.min(cy-ry,b.t-.032*base),2,w,h),point(x+rx,Math.max(cy+ry,b.b+.032*base),3,w,h)]
}
export function combine(near,wide,w,h){
  const first=near[0],base=unpack(first.map,w,h),local=bounds(base,w,h)
  if(!local)return near
  const options=[]
  for(const v of wide){
    const mask=unpack(v.map,w,h),b=bounds(mask,w,h)
    if(!b||b.n>w*h*.83||b.n<local.n*1.15||v.score<.7||coverage(base,mask)<.73)continue
    if(b.w>w*.94&&b.h>h*.94&&b.n>w*h*.52)continue
    options.push({...v,mask,extent:b.n/local.n,index:v.index+3})
  }
  if(!options.length)return near
  const top=options[0]
  const complete=top.score>=Math.max(.845,first.score-.05)&&(top.extent<15||top.score>.905||top.score>first.score+.095)
  const items=complete?[top,...near,...options.slice(1)]:[first,top,...near.slice(1)]
  const out=[],seen=[]
  for(const v of items){
    const q=v.mask||unpack(v.map,w,h)
    if(seen.some(prev=>iou(q,prev)>.978))continue
    seen.push(q);out.push({score:v.score,index:v.index,map:v.map})
    if(out.length===3)break
  }
  return out
}
export function followPrompt(mask,w,h){
  const b=bounds(mask,w,h)
  if(!b)return []
  const pad=Math.max(2,Math.min(b.w,b.h)*.044)
  const inner=morph(mask,w,h,-Math.ceil(pad*.72))
  const src=bounds(inner,w,h)?inner:mask
  const target=(b.h>1.23*b.w?.335:.5)*b.h+b.t
  let best=Infinity,at
  for(let y=b.t;y<=b.b;y++)for(let x=b.l;x<=b.r;x++){
    if(!src[y*w+x])continue
    const cost=(x-b.x)**2+(y-target)**2
    if(cost<best){at=[x,y,1];best=cost}
  }
  return [at,point(b.l-pad,b.t-pad,2,w,h),point(b.r+pad,b.b+pad,3,w,h)]
}

