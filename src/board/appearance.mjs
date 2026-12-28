import {bounds,morph} from './mask.mjs'
import {clamp} from '../math.mjs'
const bin=(data,i)=>((data[i]>>3)<<10)|((data[i+1]>>3)<<5)|(data[i+2]>>3)
function blurHistogram(counts){
  const a=new Float32Array(counts.length)
  for(let z=0;z<32;z++)for(let y=0;y<32;y++)for(let x=0;x<32;x++){
    const k=x+32*y+1024*z
    if(!counts[k])continue
    for(let dz=-1;dz<=1;dz++)for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(x+dx<0||x+dx>31||y+dy<0||y+dy>31||z+dz<0||z+dz>31)continue
      a[k+dx+dy*32+dz*1024]+=counts[k]/(1+dx*dx+dy*dy+dz*dz)
    }
  }
  return a
}
// Keep immutable colour evidence only when it can identify a subject reliably
// and excludes its surrounding background. Otherwise rely on local flow.
export function appearance(source,mask,w,h){
  const box=bounds(mask,w,h)
  if(!box||box.n<42||box.n>w*h*.78)return null
  const fg=new Uint32Array(32768),bg=new Uint32Array(32768)
  // Samples outside the local band are reliable background even if the user
  // missed a small patch in the first frame. Count the *whole* shot here so
  // new scenery moving behind a subject cannot masquerade as a new limb.
  const pad=Math.max(2,Math.round(Math.min(box.w,box.h)*.105))
  const collar=morph(mask,w,h,pad)
  for(let i=0;i<mask.length;i++){
    if(mask[i])fg[bin(source,4*i)]++
    else if(!collar[i])bg[bin(source,4*i)]++
  }
  const light=blurHistogram(fg),dark=blurHistogram(bg),table=new Uint8Array(32768)
  let hits=0,noise=0
  const bias=clamp(box.n/Math.max(1,w*h-box.n)*1.6,.28,2)
  for(let i=0;i<table.length;i++){
    const a=light[i],b=dark[i]*bias
    table[i]=255*(a+.32)/(a+b+.64)
    if(table[i]>197){
      hits+=fg[i];noise+=bg[i]
    }
  }
  if(hits/box.n<.68||noise/box.n>.119)return null
  return {table,box,recall:hits/box.n,dx:0,dy:0,prevArea:box.n,baseArea:box.n}
}
export function recover(palette,src,guess,w,h,expected){
  const {box,table,recall}=palette
  const gw=box.w,gh=box.h
  const r=Math.max(gw,gh)*.88
  const cx=clamp(expected.x,-r,w+r),cy=clamp(expected.y,-r,h+r)
  const L=Math.max(0,Math.floor(cx-r)),R=Math.min(w-1,Math.ceil(cx+r)),T=Math.max(0,Math.floor(cy-r)),B=Math.min(h-1,Math.ceil(cy+r))
  const include=new Uint8Array(w*h),seen=new Uint8Array(w*h)
  const corridor=morph(guess,w,h,Math.max(6,Math.round(.19*Math.min(gw,gh))))
  const queue=new Int32Array(w*h)
  let n=0,total=0,near=0
  const add=k=>{
    if(seen[k])return
    seen[k]=1
    const value=table[bin(src,k*4)]
    if(src[k*4+3]>64&&(corridor[k]||recall>.97&&value>234||value>247&&Math.abs(k%w-cx)<gw*.46&&Math.abs((k/w|0)-cy)<gh*.465)&&value>(guess[k]?140:187))queue[n++]=k
  }
  for(let y=T;y<=B;y++)for(let x=L;x<=R;x++){
    const start=y*w+x
    if(seen[start])continue
    n=0;add(start)
    if(!n)continue
    let both=0,dist=Infinity
    for(let a=0;a<n;a++){
      const id=queue[a],X=id%w,Y=Math.floor(id/w)
      dist=Math.min(dist,(X-cx)**2+(Y-cy)**2)
      if(guess[id])both++
      if(X>L)add(id-1);if(X<R)add(id+1)
      if(Y>T)add(id-w);if(Y<B)add(id+w)
    }
    if(n<Math.max(3,box.n*.00014)||!both&&dist>(r*.56)**2)continue
    if(both<n*.08&&dist>(r*.59)**2)continue
    for(let k=0;k<n;k++)include[queue[k]]=255
    total+=n;near+=both
  }
  const ratio=total/(palette.prevArea*recall)
  if(ratio<.11||ratio>2.2||near<.055*total&&total<.47*palette.prevArea)return null
  const shape=bounds(include,w,h)
  if(!shape)return null
  // Retain non-distinct interior detail on a textured object.
  if(recall<.985){
    const thick=morph(include,w,h,Math.max(2,Math.round(.037*Math.min(gw,gh))))
    for(let i=0;i<include.length;i++)if(thick[i]&&guess[i]&&table[bin(src,i*4)]>=63)include[i]=255
  }
  const left=shape.l<2,right=shape.r>w-3
  const partial=ratio<.78||shape.w<gw*.81&&shape.h<gh*1.07
  if(!partial&&!left&&!right&&ratio<1.18){
    palette.prevArea=palette.prevArea*.77+(total/recall)*.23
    palette.box={...shape,w:.74*gw+.26*shape.w,h:.74*gh+.26*shape.h}
  }
  return {mask:include,shape,partial,overlap:near/total,recall,ratio}
}

