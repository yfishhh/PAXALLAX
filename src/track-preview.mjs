import {clamp} from './math.mjs'
import {warpCoord} from './warp-field.mjs'

// Sample the same inverse mapping as the compositor on the small analysis
// preview. No canvas transform can approximate a spatially varying warp.
export function previewWarp(ctx,img,frame,plan,size){
  const {w,h,scaleX:sx,scaleY:sy}=size,W=w/sx,H=h/sy
  const k=plan.keys[frame],crop=plan.edgeMode===1?1:k.crop||1
  ctx.drawImage(img,0,0,w,h)
  const src=ctx.getImageData(0,0,w,h),a=src.data,out=ctx.createImageData(w,h),b=out.data
  const mirror=(x,n)=>n-1-Math.abs((x%(2*n-2)+(2*n-2))%(2*n-2)-(n-1))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const offset=(y*w+x)*4
    const u=(x+.5)/w-.5,v=(y+.5)/h-.5
    const q=warpCoord(k,u*W,v*H,W,H,crop)
    let px=q[0]*sx+w/2-.5,py=q[1]*sy+h/2-.5
    if(plan.edgeMode===2){px=mirror(px,w);py=mirror(py,h)}
    b[offset+3]=255
    if(plan.edgeMode===1&&Math.max(Math.abs(u),Math.abs(v))*2*plan.safeWindow>1)continue
    if(px<-.5||py<-.5||px>w-.5||py>h-.5)continue
    px=clamp(px,0,w-1.001);py=clamp(py,0,h-1.001)
    const x0=px|0,y0=py|0,ix=px-x0,iy=py-y0
    const i=(y0*w+x0)*4,j=i+w*4
    for(let c=0;c<3;c++)b[offset+c]=((1-ix)*a[i+c]+ix*a[i+c+4])*(1-iy)+((1-ix)*a[j+c]+ix*a[j+c+4])*iy
  }
  ctx.putImageData(out,0,0)
}
