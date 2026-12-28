import {clamp} from '../math.mjs'
import {MAX_SAMPLES,packDepth,decodeDepth} from './codec.mjs'

// Four-connected fill, always compared to the original pick. Comparing with
// the previous pixel instead would leak all the way across gradual ramps.
export function selectDepthRegion(rgba,w,h,u,v,tolerance,feather){
  const n=w*h
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>4096||h>4096||n>MAX_SAMPLES||
    rgba.length!==n*4||![u,v,tolerance,feather].every(Number.isFinite))throw Error('深度图采样数据无效。')
  const x=clamp(Math.floor(u*w),0,w-1),y=clamp(Math.floor(v*h),0,h-1),seed=x+y*w
  const diff=Math.round(255*clamp(tolerance,0,100)/100)
  const [r,g,b,a]=rgba.subarray(4*seed,4*seed+4)
  const seen=new Uint8Array(n),queue=new Uint32Array(n)
  let count=0,minX=x,maxX=x,minY=y,maxY=y
  function visit(i){
    if(seen[i])return
    seen[i]=1
    const k=i*4
    if(Math.abs(rgba[k]-r)>diff||Math.abs(rgba[k+1]-g)>diff||
      Math.abs(rgba[k+2]-b)>diff||Math.abs(rgba[k+3]-a)>diff)return
    seen[i]=2
    queue[count++]=i
  }
  visit(seed)
  for(let at=0;at<count;at++){
    const i=queue[at],px=i%w,py=(i-px)/w
    if(px<minX)minX=px
    if(px>maxX)maxX=px
    if(py<minY)minY=py
    if(py>maxY)maxY=py
    if(px>0)visit(i-1)
    if(px<w-1)visit(i+1)
    if(py>0)visit(i-w)
    if(py<h-1)visit(i+w)
  }
  const width=maxX-minX+1,height=maxY-minY+1
  const mask=new Uint16Array(width*height)
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    if(seen[(minY+j)*w+minX+i]===2)mask[j*width+i]=65535
  }
  const radius=clamp(feather,0,32)
  if(radius>0){
    // Two chamfer passes, measured in thirds of a pixel. Feather inward
    // only. The outside of the canvas is not a border of the selection.
    for(let j=0;j<height;j++)for(let i=0;i<width;i++){
      const k=j*width+i
      if(!mask[k])continue
      let m=1024
      if(i)m=Math.min(m,mask[k-1]+3)
      else if(minX)m=3
      if(j){
        m=Math.min(m,mask[k-width]+3)
        if(i)m=Math.min(m,mask[k-width-1]+4)
        if(i+1<width)m=Math.min(m,mask[k-width+1]+4)
      }else if(minY)m=3
      mask[k]=m
    }
    for(let j=height-1;j>=0;j--)for(let i=width-1;i>=0;i--){
      const k=j*width+i
      let m=mask[k]
      if(!m)continue
      if(i+1<width)m=Math.min(m,mask[k+1]+3)
      else if(maxX<w-1)m=3
      if(j+1<height){
        m=Math.min(m,mask[k+width]+3)
        if(i)m=Math.min(m,mask[k+width-1]+4)
        if(i+1<width)m=Math.min(m,mask[k+width+1]+4)
      }else if(maxY<h-1)m=3
      mask[k]=m
    }
    for(let i=0;i<mask.length;i++)if(mask[i]){
      const t=clamp((mask[i]/3-.5)/radius,0,1)
      mask[i]=Math.round(65535*t*t*(3-2*t))
    }
  }
  return {region:{w,h,x:minX,y:minY,mask:packDepth(mask,width,height,12)},count}
}

export function validateRegion(r){
  if(!r||!r.mask||![r.w,r.h,r.x,r.y].every(Number.isInteger)||r.w<1||r.h<1||
    r.x<0||r.y<0||r.w>4096||r.h>4096||r.w*r.h>MAX_SAMPLES||
    r.x+r.mask.w>r.w||r.y+r.mask.h>r.h)throw Error('深度图设置无效。')
  decodeDepth(r.mask,true)
}

// The stored mask follows source coordinates, including on a different
// analysis resolution, without sampling the RGB image again during export.
export function applyDepthRegion(field,w,h,line,mask){
  const r=line.region
  const u=r.w/w,v=r.h/h,target=line.value*65535
  const x0=Math.floor(r.x/u),x1=Math.min(w,Math.ceil((r.x+r.mask.w)/u))
  const y0=Math.floor(r.y/v),y1=Math.min(h,Math.ceil((r.y+r.mask.h)/v))
  for(let j=y0;j<y1;j++){
    const y=Math.floor((j+.5)*v)-r.y
    if(y<0||y>=r.mask.h)continue
    for(let i=x0;i<x1;i++){
      const x=Math.floor((i+.5)*u)-r.x
      if(x<0||x>=r.mask.w)continue
      const t=mask[y*r.mask.w+x]*line.amount/65535
      if(t){
        const k=j*w+i
        field[k]=Math.round(field[k]+t*(target-field[k]))
      }
    }
  }
}
