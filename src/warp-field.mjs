// Inverse mapping shared by the video preview, crop solver and renderer.
// A projective transform accounts for the rigid background. The residual
// 7 x 5 displacement field is measured from nearby feature tracks.
import {clamp,mix} from './math.mjs'
import {I3,inv3,mm,warp,normH,reliableH,robustH,errorH,centerPair,similarityH} from './vision.mjs'

export const COLS=7, ROWS=5
const size=COLS*ROWS*2
const blank=()=>new Array(size).fill(0)
function localFlow(h,pairs,ratio,width){
  const residuals=[]
  for(const p of pairs){
    const [u,v]=warp(h,p[0],p[1])
    const dx=p[2]-u,dy=p[3]-v,len=Math.hypot(dx,dy)*width
    if(len>5)continue
    residuals.push([p[2],p[3],dx,dy,1/(1+(len/2.25)**2)])
  }
  const grid=blank()
  for(let j=0;j<ROWS;j++)for(let i=0;i<COLS;i++){
    const x=i/(COLS-1)-.5,y=(j/(ROWS-1)-.5)*ratio
    let sx=0,sy=0,den=.65
    for(const [u,v,dx,dy,q] of residuals){
      const d=((u-x)**2+((v-y)/ratio*.65)**2)*37
      if(d>9)continue
      const a=q/(1+d*d)
      sx+=dx*a;sy+=dy*a;den+=a
    }
    const k=(j*COLS+i)*2
    grid[k]=sx/den;grid[k+1]=sy/den
  }
  return grid
}
export function fieldStep(pairs,tracks,model,prev,pose,w,h,i){
  const ratio=h/w,sim=similarityH(model,w,h)
  const coords=pairs.map(p=>centerPair(p,w,h))
  let fit=robustH(coords,1.8/w,36,ratio)
  const delta=fit&&fit.inliers>=Math.max(9,model.inliers*.7)&&fit.rms<model.rms*1.18/w?fit.h:sim
  let H=normH(mm(delta,prev.H||I3()))
  // Re-lock directly to frame zero while it is still visible. This suppresses
  // integration drift on slow pans without guessing motion through a cut.
  if(i>1){
    const direct=[]
    for(const p of pairs){
      const first=tracks.get(p.id)?.obs[0]
      if(first?.f===0)direct.push(centerPair({...p,x0:first.x,y0:first.y},w,h))
    }
    if(direct.length>=Math.max(14,coords.length*.26)){
      const lock=robustH(direct,2.4/w,34,ratio)
      if(lock&&lock.inliers>=direct.length*.62&&reliableH(H,ratio)){
        const err=direct.reduce((s,p)=>s+Math.min(.02,errorH(H,p)),0)
        const next=direct.reduce((s,p)=>s+Math.min(.02,errorH(lock.h,p)),0)
        if(next<err*1.12)H=lock.h
      }
    }
  }
  pose.H=reliableH(H,ratio)?H:similarityH(pose,w,h)
  const field=localFlow(delta,coords,ratio,w)
  pose.field=field.map((d,k)=>clamp(d+.94*(prev.field?.[k]||0),-.03,.03))
}
const similarity=(s,width)=>{
  const a=s.s*Math.cos(s.rot),b=s.s*Math.sin(s.rot)
  return [a,-b,s.tx/width,b,a,s.ty/width,0,0,1]
}
export function residualWarp(src,target,key,width,{invert,method}){
  if(!src.H||!target.H)return
  const hi=inv3(invert?src.H:target.H)
  const delta=hi&&normH(mm(invert?target.H:src.H,hi))
  if(!reliableH(delta))return
  const inv=inv3(similarity(key,width))
  const map=normH(mm(inv,delta))
  if(!reliableH(map))return
  const grid=blank()
  if(method==='subspace'){
    for(let j=0;j<size;j+=2){
      const x=(src.field?.[j]||0)-(target.field?.[j]||0),y=(src.field?.[j+1]||0)-(target.field?.[j+1]||0)
      grid[j]=(x*inv[0]+y*inv[1])*(invert?-1:1)
      grid[j+1]=(x*inv[3]+y*inv[4])*(invert?-1:1)
    }
  }
  key.map=map.concat(grid).map(x=>Math.round(x*1e7)/1e7)
  key.perspX=key.perspY=key.subspace=0
}
export function warpAt(field,t){
  if(!field?.frames?.length||!Array.isArray(field.maps)||t<field.frames[0]||t>field.frames.at(-1))return null
  let a=0,b=field.frames.length-1
  while(b-a>1){const i=(a+b)>>1;if(t<field.frames[i])b=i;else a=i}
  const u=field.maps[a],v=field.maps[b]
  if(!Array.isArray(u)||!Array.isArray(v)||u.length!==9+size||v.length!==9+size)return null
  const f=clamp((t-field.frames[a])/Math.max(1,field.frames[b]-field.frames[a]),0,1)
  const m=u.map((x,i)=>mix(x,v[i],f))
  return m.every(Number.isFinite)?m:null
}
export function warpCoord(k,x,y,W,H,crop=1){
  x/=crop;y/=crop
  let u=x/(W*.5),v=y/(H*.5)
  if(k.map){
    const mx=clamp((u+1)*3,0,6),my=clamp((v+1)*2,0,4)
    const i=Math.min(mx|0,5),j=Math.min(my|0,3),off=9+(j*7+i)*2
    const m=k.map,z=m[6]*x/W+m[7]*y/W+1
    const offset=o=>mix(mix(m[o],m[o+2],mx-i),mix(m[o+14],m[o+16],mx-i),my-j)
    const a=(m[0]*x+m[1]*y+m[2]*W)/z+offset(off)*W
    y=(m[3]*x+m[4]*y+m[5]*W)/z+offset(off+1)*W;x=a
  }
  const sw=1+(k.subspace||0)*.0015*(u*u+v*v)
  x*=sw;y*=sw;x+=(k.shutter||0)*.002*y
  const s=k.s/Math.max(.25,1+(k.perspX||0)*.0025*u+(k.perspY||0)*.0025*v)
  const a=s*Math.cos(k.rot),b=s*Math.sin(k.rot)
  return [x*a-y*b+k.tx,x*b+y*a+k.ty]
}
export function containsFrame(k,zoom,w,h){
  const n=k.map?12:4
  for(let i=0;i<=n;i++){
    const x=(i/n-.5)*w,y=(i/n-.5)*h
    for(const [u,v] of [[x,-h*.5],[x,h*.5],[-w*.5,y],[w*.5,y]]){
      const [a,b]=warpCoord(k,u,v,w,h,zoom)
      if(Math.abs(a)>w*.5||Math.abs(b)>h*.5)return false
    }
  }
  return true
}
export function smoothExtras(out,samples,strength){
  if(!samples[0]?.H)return out
  const N=samples.length,span=samples.at(-1).f-samples[0].f,sigma=Math.max(.01,strength/100*clamp(span/6,2,36))
  const radius=Math.ceil(sigma*4)
  for(let i=0;i<N;i++){
    const H=Array(9).fill(0),field=blank()
    let total=0
    for(let j=Math.max(0,i-radius);j<=Math.min(N-1,i+radius);j++){
      const s=samples[j]
      if(!s.H)continue
      const w=Math.exp(-.5*((s.f-samples[i].f)/sigma)**2)
      total+=w
      for(let k=0;k<9;k++)H[k]+=s.H[k]*w
      if(s.field)for(let k=0;k<size;k++)field[k]+=s.field[k]*w
    }
    out[i].H=H.map(x=>x/total)
    out[i].field=field.map(x=>x/total)
  }
  return out
}

