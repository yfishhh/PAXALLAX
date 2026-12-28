import {clamp} from '../math.mjs'
import {unpack} from './data.mjs'

export function fit(mask,w,h,W,H){
  if(w===W&&h===H)return mask
  const out=new Uint8Array(W*H)
  for(let y=0,j=0;y<H;y++){
    const offset=Math.min(h-1,Math.floor((y+.5)*h/H))*w
    for(let x=0;x<W;x++)out[j++]=mask[offset+Math.min(w-1,Math.floor((x+.5)*w/W))]
  }
  return out
}
export function bounds(mask,w,h){
  let l=w,r=-1,t=h,b=-1,n=0,xsum=0,ysum=0
  for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++)if(mask[i]>127){
    if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>b)b=y;n++;xsum+=x;ysum+=y
  }
  return n?{l,r,t,b,n,x:xsum/n,y:ysum/n,w:r-l+1,h:b-t+1}:null
}
export function iou(a,b){
  let both=0,any=0
  for(let i=0;i<a.length;i++)if(a[i]>=128||b[i]>=128){any++;if(a[i]>=128&&b[i]>=128)both++}
  return both/Math.max(1,any)
}
// A horizontal scan stores the last foreground pixel and the last background
// pixel. Two scans dilate or erode a binary mask with constant work per pixel.
export function morph(mask,w,h,radius){
  const n=Math.round(Math.abs(radius))
  if(!n)return mask
  const v=radius>0?255:0,other=255-v,tmp=new Uint8Array(w*h),out=new Uint8Array(w*h)
  for(let y=0;y<h;y++){
    let last=-n-1,base=y*w
    for(let x=-n;x<w;x++){
      if(x+n<w&&mask[base+x+n]===v)last=x+n
      if(x>=0)tmp[base+x]=last>=x-n?v:other
    }
  }
  for(let x=0;x<w;x++){
    let last=-n-1
    for(let y=-n;y<h;y++){
      if(y+n<h&&tmp[x+(y+n)*w]===v)last=y+n
      if(y>=0)out[x+y*w]=last>=y-n?v:other
    }
  }
  return out
}
export function soften(data,w,h,r=1){
  if(!r)return data
  const size=r*2+1,tmp=new Uint8Array(data.length),final=new Uint8Array(data.length)
  for(let y=0;y<h;y++){
    let b=y*w,s=0
    for(let i=-r;i<=r;i++)s+=data[b+clamp(i,0,w-1)]
    for(let x=0;x<w;x++){
      tmp[b+x]=Math.round(s/size)
      s+=data[b+Math.min(w-1,x+r+1)]-data[b+Math.max(0,x-r)]
    }
  }
  for(let x=0;x<w;x++){
    let s=0
    for(let i=-r;i<=r;i++)s+=tmp[x+clamp(i,0,h-1)*w]
    for(let y=0;y<h;y++){
      final[y*w+x]=Math.round(s/size)
      s+=tmp[Math.min(h-1,y+r+1)*w+x]-tmp[Math.max(0,y-r)*w+x]
    }
  }
  return final
}
export function cleanIslands(mask,w,h,area=24,keepHoles=false){
  if(!area)return mask
  const out=mask.slice(),seen=new Uint8Array(mask.length),queue=new Int32Array(mask.length)
  for(let i=0;i<mask.length;i++){
    if(seen[i]||keepHoles&&!mask[i])continue
    const v=mask[i];let n=1,touches=false
    queue[0]=i;seen[i]=1
    for(let k=0;k<n;k++){
      const j=queue[k],x=j%w,y=Math.floor(j/w)
      if(!x||!y||x===w-1||y===h-1)touches=true
      if(x&&!seen[j-1]&&mask[j-1]===v){seen[j-1]=1;queue[n++]=j-1}
      if(x+1<w&&!seen[j+1]&&mask[j+1]===v){seen[j+1]=1;queue[n++]=j+1}
      if(y&&!seen[j-w]&&mask[j-w]===v){seen[j-w]=1;queue[n++]=j-w}
      if(y+1<h&&!seen[j+w]&&mask[j+w]===v){seen[j+w]=1;queue[n++]=j+w}
    }
    if(n<area&&(v||!touches))for(let k=0;k<n;k++)out[queue[k]]=255-v
  }
  return out
}
export function finishMatte(cut,entry,scale=1){
  const {w,h}=cut
  let data=unpack(entry.map,w,h)
  if(entry.empty)return data
  if(cut.fillHoles)data=cleanIslands(data,w,h,clamp(cut.fillHoles,0,8000))
  const shrink=clamp(cut.edge,-150,150)*scale
  const radius=Math.trunc(shrink)
  data=morph(data,w,h,radius)
  const delta=Math.abs(shrink-radius)
  if(delta>.01){
    const v=morph(data,w,h,Math.sign(shrink))
    for(let i=0;i<data.length;i++)data[i]=Math.round(data[i]*(1.-delta)+delta*v[i])
  }
  const f=clamp(cut.feather,0,150)*scale
  if(f>.005){
    const r=Math.max(1,Math.round(f*.62)),soft=soften(data,w,h,r)
    if(f<1)for(let i=0;i<data.length;i++)data[i]=Math.round(soft[i]*f+data[i]*(1-f))
    else data=f<=1.35?soft:soften(soft,w,h,Math.max(1,Math.round(.5*f)))
  }
  if(cut.invert||cut.contrast){
    const k=1+clamp(cut.contrast,-90,100)*.02
    for(let i=0;i<data.length;i++){
      const v=clamp(Math.round((data[i]-127.5)*k+127.5),0,255)
      data[i]=cut.invert?255-v:v
    }
  }
  return data
}
export function paintMask(mask,w,h,points,radius,value,shape='draw'){
  const out=mask.slice()
  if(!points.length)return out
  if(shape==='lasso'){
    let top=h,bottom=0
    for(const [x,y] of points){top=Math.min(top,y);bottom=Math.max(bottom,y)}
    for(let y=Math.max(0,Math.floor(top));y<=Math.min(h-1,bottom);y++){
      const xs=[]
      for(let i=0;i<points.length;i++){
        const p=points[i],q=points[(i+1)%points.length]
        if((p[1]>y)!==(q[1]>y))xs.push(p[0]+(y-p[1])*(q[0]-p[0])/(q[1]-p[1]))
      }
      xs.sort((a,b)=>a-b)
      for(let i=0;i+1<xs.length;i+=2)out.fill(value,y*w+clamp(Math.ceil(xs[i]),0,w),y*w+clamp(Math.ceil(xs[i+1]),0,w))
    }
    return out
  }
  const draw=(cx,cy,r)=>{
    for(let y=Math.max(0,Math.ceil(cy-r));y<=Math.min(h-1,cy+r);y++){
      const dx=Math.sqrt(Math.max(0,r*r-(y-cy)**2))
      out.fill(value,y*w+clamp(Math.ceil(cx-dx),0,w),y*w+clamp(Math.floor(cx+dx+1),0,w))
    }
  }
  const rad=Math.max(1,radius)
  for(let i=0;i<points.length;i++){
    const a=points[Math.max(0,i-1)],b=points[i],d=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/Math.max(.65,rad*.48)))
    for(let k=1;k<=d;k++)draw(a[0]+(b[0]-a[0])*k/d,a[1]+(b[1]-a[1])*k/d,rad*Math.max(.25,b[2]??1))
  }
  return out
}
export function colorRegion(rgba,w,h,x,y,tolerance,connected=true){
  const a=clamp(Math.round(y),0,h-1)*w+clamp(Math.round(x),0,w-1)
  const p=a*4,red=rgba[p],green=rgba[p+1],blue=rgba[p+2],alpha=rgba[p+3],limit=(tolerance*2.55)**2*3
  const ok=k=>{
    const i=k*4,ad=rgba[i+3]-alpha
    return (alpha===0&&rgba[i+3]===0)||(rgba[i]-red)**2+(rgba[i+1]-green)**2+(rgba[i+2]-blue)**2+ad*ad*2<=limit
  }
  const mask=new Uint8Array(w*h)
  if(!connected){
    for(let i=0;i<mask.length;i++)if(ok(i))mask[i]=255
    return mask
  }
  const queue=new Int32Array(w*h),seen=new Uint8Array(mask.length)
  let n=0
  const tryPixel=k=>{if(seen[k])return;seen[k]=1;if(ok(k)){mask[k]=255;queue[n++]=k}}
  tryPixel(a)
  for(let i=0;i<n;i++){
    const j=queue[i]
    if(j%w)tryPixel(j-1)
    if(j%w!==w-1)tryPixel(j+1)
    if(j>=w)tryPixel(j-w)
    if(j<mask.length-w)tryPixel(j+w)
  }
  return mask
}

