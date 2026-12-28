import {morph} from './mask.mjs'

// Separate camera translation from independently moving foreground detail.
// Reject ambiguous estimates instead of eroding the selected object.
export function background(a,b,mask,w,h,guess){
  const samples=[],skip=Math.max(2,Math.round(Math.sqrt(w*h/740)))
  for(let y=0;y<h;y+=skip)for(let x=0;x<w;x+=skip){
    const id=y*w+x
    if(!mask[id])samples.push([x,y,id*4])
  }
  if(samples.length<30)return null
  let best={error:1},n=samples.length
  function test(dx,dy){
    let cost=0
    for(const [x,y,p] of samples){
      const X=x+dx,Y=y+dy
      if(X<0||Y<0||X>=w||Y>=h){cost+=.2;continue}
      const k=(Y*w+X)*4
      cost+=Math.min(1,(Math.abs(a[p]-b[k])+Math.abs(a[p+1]-b[k+1])+Math.abs(a[p+2]-b[k+2]))/78)
      if(cost>best.error*n)return
    }
    if(cost/n<best.error)best={x:dx,y:dy,error:cost/n}
  }
  test(0,0)
  if(best.error>.05){
    test(Math.round(guess.x),Math.round(guess.y))
    for(let y=-16;y<=16;y+=4)for(let x=-16;x<=16;x+=4)test(x,y)
    const p=best
    for(let y=-3;y<=3;y++)for(let x=-3;x<=3;x++)test(p.x+x,p.y+y)
  }
  return best.error<.24?best:null
}
export function motionEdge(a,b,last,mask,w,h,warp,bg,radius){
  if(!bg)return mask
  const dx=warp.x-bg.x,dy=warp.y-bg.y,dist=Math.hypot(dx,dy)
  if(dist<1.8)return mask
  const r=Math.min(14,Math.max(2,Math.round(Math.min(.8*dist,radius))))
  const inner=morph(mask,w,h,-r),outer=morph(mask,w,h,r)
  const result=mask.slice()
  const threshold=10+bg.error*82
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x
    if(inner[i]||!outer[i])continue
    const X=x-bg.x,Y=y-bg.y
    if(X<1||Y<1||X>=w-1||Y>=h-1)continue
    const j=Y*w+X,k=i*4,p=j*4
    const mismatch=Math.abs(a[p]-b[k])+Math.abs(a[p+1]-b[k+1])+Math.abs(a[p+2]-b[k+2])
    if(mismatch<threshold&&!last[j]){
      const k1=k+4,p1=p+4
      if(Math.abs(a[p1]-b[k1])+Math.abs(a[p1+2]-b[k1+2])<threshold)result[i]=0
    }else if(mismatch>threshold*2.7&&!last[j])result[i]=255
  }
  return result
}

