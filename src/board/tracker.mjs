import {background,motionEdge} from './differential.mjs'
import {appearance,recover} from './appearance.mjs'
import {clamp} from '../math.mjs'
import {bounds,fit,morph,cleanIslands,iou} from './mask.mjs'
import {attachEdge} from './edge.mjs'
function samples(frame,mask,w,h,box){
  const inner=morph(mask,w,h,-1)
  const edge=[],core=[],side=[]
  const spread=Math.max(1,Math.floor(Math.sqrt(box.n/220)))
  for(let y=box.t;y<=box.b;y++){
    for(let x=box.l;x<=box.r;x++){
      const i=y*w+x
      if(!mask[i])continue
      const pt=(wgt)=>[x-box.x,y-box.y,frame[4*i],frame[4*i+1],frame[4*i+2],wgt]
      if(!inner[i]){
        edge.push(pt(.87))
        let ox=0,oy=0
        for(const d of [1,2,3]){
          if(x>=d&&x+d<w)ox+=Math.sign(mask[i-d]-mask[i+d])
          if(y>=d&&y+d<h)oy+=Math.sign(mask[i-d*w]-mask[i+d*w])
        }
        if(ox||oy){
          const X=clamp(x+Math.sign(ox),0,w-1),Y=clamp(y+Math.sign(oy),0,h-1)
          const j=Y*w+X
          if(!mask[j])side.push([X-box.x,Y-box.y,frame[4*j],frame[4*j+1],frame[4*j+2],.98])
        }
      }else if(!(x%spread)&&!(y%spread))core.push(pt(1.34))
    }
  }
  const take=(list,n)=>list.length<=n?list:Array.from({length:n},(_,i)=>list[Math.floor(i*list.length/n)])
  return [...take(core,148),...take(edge,180),...take(side,158)]
}
function motion(a,b,mask,w,h,box,guess,reach){
  const track=samples(a,mask,w,h,box)
  let best={cost:Infinity},base=0
  for(const s of track)base+=s[5]
  function test(dx,dy,angle,scale){
    const c=Math.cos(angle)*scale,s=Math.sin(angle)*scale
    let dist=(Math.hypot(dx-guess.x,dy-guess.y)*.0013+Math.abs(scale-1)*.21+Math.abs(angle)*.025)*base
    for(let i=0;i<track.length;i++){
      const q=track[i],x=Math.round(box.x+dx+c*q[0]-s*q[1]),y=Math.round(box.y+dy+s*q[0]+c*q[1])
      if(x<0||y<0||x>=w||y>=h)dist+=q[5]*.9
      else{
        const j=(y*w+x)*4
        const d=Math.abs(b[j]-q[2])+Math.abs(b[j+1]-q[3])+Math.abs(b[j+2]-q[4])
        dist+=q[5]*Math.min(1,d/170)
      }
      if(dist>=best.cost)return
    }
    best={cost:dist,x:dx,y:dy,scale,angle,c,s}
  }
  test(0,0,0,1)
  const step=Math.max(1,Math.floor(Math.min(reach/8,Math.min(box.w,box.h)*.23)))
  for(let y=-reach;y<=reach;y+=step)for(let x=-reach;x<=reach;x+=step)test(x+Math.round(guess.x),y+Math.round(guess.y),0,1)
  test(guess.x,guess.y,0,1)
  if(best.cost>base*.095)for(let y=-12;y<=12;y+=2)for(let x=-12;x<=12;x+=2)test(x+Math.round(guess.x),y+Math.round(guess.y),0,1)
  for(let j=Math.max(1,Math.ceil(step*.5));;j=Math.max(1,Math.floor(j*.5))){
    const b=best
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)test(b.x+x*j,b.y+y*j,b.angle,b.scale)
    if(j<=1)break
  }
  for(const da of [.135,.064,.029,.014]){
    let p=best
    for(const a1 of [-da,0,da])for(const s1 of [-da*.72,0,da*.72])test(p.x,p.y,p.angle+a1,p.scale+s1)
    p=best
    for(const x of [-1,0,1])for(const y of [-1,0,1])test(p.x+x,p.y+y,p.angle,p.scale)
  }
  best.error=best.cost/Math.max(.01,base)
  best.to=(x,y)=>[box.x+best.x+best.c*(x-box.x)-best.s*(y-box.y),box.y+best.y+best.s*(x-box.x)+best.c*(y-box.y)]
  best.from=(x,y)=>{
    const X=x-box.x-best.x,Y=y-box.y-best.y,r=best.scale**2
    return [box.x+(best.c*X+best.s*Y)/r,box.y+(best.c*Y-best.s*X)/r]
  }
  return best
}
// Estimate residual motion on a regular grid after a global similarity fit.
// A conservative fit on flat blocks and neighbour smoothing fight rubber edges.
function flow(a,b,mask,w,h,warp,box){
  const gap=10,W=Math.ceil(w/gap)+1,H=Math.ceil(h/gap)+1
  const pts=new Float32Array(W*H*2),weights=new Float32Array(W*H)
  const radius=Math.min(8,Math.max(2,Math.round(Math.min(box.w,box.h)*.09)))
  const pad=gap+radius+Math.max(box.w,box.h)*.25
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const x=i*gap,y=j*gap,[u,v]=warp.from(x,y)
    if(u<box.l-pad||u>box.r+pad||v<box.t-pad||v>box.b+pad)continue
    const base=[],samples=[]
    for(let dy=-6;dy<=6;dy+=2)for(let dx=-6;dx<=6;dx+=2){
      const X=x+dx,Y=y+dy
      if(X<0||Y<0||X>=w||Y>=h)continue
      const [p,q]=warp.from(X,Y)
      const a0=Math.round(p),b0=Math.round(q)
      if(a0<0||a0>=w||b0<0||b0>=h)continue
      const from=b0*w+a0
      if(mask[from])base.push(from)
      samples.push([a0,b0,(Y*w+X)*4,mask[from]?1:.37])
    }
    if(base.length<3||base.length>=samples.length-1)continue
    let best=Infinity,ox=0,oy=0
    const check=(du,dv)=>{
      let cost=(du**2+dv**2)*.0065*samples.length
      if(cost>=best)return
      for(const p of samples){
        const X=p[0]+du,Y=p[1]+dv,k=p[2]
        if(X<0||X>=w||Y<0||Y>=h){cost+=p[3];continue}
        const t=(Y*w+X)*4
        cost+=p[3]*Math.min(1,(Math.abs(b[k]-a[t])+Math.abs(b[k+1]-a[t+1])+Math.abs(b[k+2]-a[t+2]))/138)
        if(cost>=best)return
      }
      if(cost<best){best=cost;ox=du;oy=dv}
    }
    check(0,0)
    for(let y=-radius;y<=radius;y+=2)for(let x=-radius;x<=radius;x+=2)check(x,y)
    const p=ox,q=oy
    for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++)check(p+x,q+y)
    const k=j*W+i
    pts[k*2]=ox;pts[k*2+1]=oy;weights[k]=clamp(1.-best/samples.length,.05,1)
  }
  const smooth=new Float32Array(pts.length)
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    let gx=0,gy=0,n=1
    for(let j=Math.max(0,y-1);j<=Math.min(H-1,y+1);j++)for(let i=Math.max(0,x-1);i<=Math.min(W-1,x+1);i++){
      const k=j*W+i,t=(i===x&&j===y?4:1)*weights[k]
      gx+=pts[k*2]*t;gy+=pts[k*2+1]*t;n+=t
    }
    const k=2*(y*W+x);smooth[k]=gx/n;smooth[k+1]=gy/n
  }
  return (x,y,axis)=>{
    const X=x/gap,Y=y/gap,k=((Y|0)*W+(X|0))*2+axis,s=W*2,fx=X%1,fy=Y%1
    return ((1.-fx)*smooth[k]+fx*smooth[k+2])*(1.-fy)+((1.-fx)*smooth[k+s]+fx*smooth[k+s+2])*fy
  }
}
export function reduceRGB(image,w,h,W,H){
  const out=new Uint8ClampedArray(W*H*4)
  for(let y=0,p=0;y<H;y++)for(let x=0;x<W;x++,p+=4){
    const i=(Math.floor((y+.5)*h/H)*w+Math.floor((x+.5)*w/W))*4
    out[p]=image[i];out[p+1]=image[i+1];out[p+2]=image[i+2];out[p+3]=image[i+3]
  }
  return out
}
function difference(a,b){
  let sum=0,flips=0,n=0
  for(let i=0;i<a.length;i+=4*13){
    const d=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])
    sum+=d/3;n++;if(d>155)flips++
  }
  return {mean:sum/n,changed:flips/n}
}
export class MatteTracker{
  constructor(w,h,level=1,detail=.78){
    this.w=w;this.h=h;this.detail=detail;this.level=level
    const k=Math.min(1,[288,400,560][level]/Math.max(w,h))
    this.W=Math.max(1,Math.round(k*w));this.H=Math.max(1,Math.round(k*h))
    this.velocity={x:0,y:0}
    this.small=image=>reduceRGB(image,w,h,this.W,this.H)
  }
  seed(src,mask,reset=true){
    this.prev=this.small(src);this.mask=mask
    if(reset)this.velocity={x:0,y:0}
    this.missed=0
    this.color=appearance(src,mask,this.w,this.h)
    this.prevRGB=src
    this.center=bounds(mask,this.w,this.h)
    this.forward={x:0,y:0}
  }
  step(src){
    const {w,h,W,H,detail,level}=this
    const smaller=this.small(src),previous=this.prev
    const change=difference(smaller,previous)
    if(change.mean>57&&change.changed>.51)return {stop:'检测到切镜',boundary:true,confidence:0}
    const mask=fit(this.mask,w,h,W,H),box=bounds(mask,W,H)
    if(!box)return {stop:'当前帧没有可追踪的主体',confidence:0}
    const reach=Math.ceil(Math.max(7,Math.min(W*.16,Math.max(W*.103,box.w*.9))))
    const warp=motion(previous,smaller,mask,W,H,box,this.velocity,reach)
    if(warp.error>.58){
      ++this.missed
      if(this.missed>5)return {stop:'连续多帧未找到主体，请在新位置标记一次',confidence:0}
      this.velocity={x:this.velocity.x+clamp(this.velocity.x/this.missed,-reach,reach),y:this.velocity.y+clamp(this.velocity.y/this.missed,-reach,reach)}
      return {mask:new Uint8Array(w*h),occluded:true,confidence:.08}
    }
    const offsets=level===0||warp.error<.018?null:flow(previous,smaller,mask,W,H,warp,box)
    const guess=new Uint8Array(w*h),sx=W/w,sy=H/h
    for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++){
      const px=x*sx,py=y*sy
      const [u,v]=warp.from(px,py)
      const X=Math.round((u+(offsets?offsets(px,py,0):0))/sx)
      const Y=Math.round((v+(offsets?offsets(px,py,1):0))/sy)
      if(X>=0&&Y>=0&&X<w&&Y<h)guess[k]=this.mask[Y*w+X]
    }
    const radius=Math.max(2,Math.round(Math.min(Math.min(box.w,box.h)*.16,level===2?6:4)/sx))
    let out=attachEdge(src,guess,w,h,radius,detail)
    if(level)out=attachEdge(src,out,w,h,Math.max(2,Math.floor(radius*.42)),detail)
    out=cleanIslands(out,w,h,Math.max(2,Math.round(box.n*.00016)))
    if(!this.color&&level){
      const bg=background(previous,smaller,mask,W,H,warp)
      if(bg)out=motionEdge(this.prevRGB,src,this.mask,out,w,h,{x:warp.x/sx,y:warp.y/sy},{x:Math.round(bg.x/sx),y:Math.round(bg.y/sy),error:bg.error},radius*1.6)
    }
    const expected={x:this.center.x+this.forward.x*(this.missed+1),y:this.center.y+this.forward.y*(this.missed+1)}
    const recall=this.color&&recover(this.color,src,guess,w,h,expected)
    if(recall&&(recall.overlap>.36||recall.partial||iou(out,recall.mask)>.22)){
      out=recall.mask
      if(recall.recall<.985){
        out=attachEdge(src,out,w,h,Math.max(2,Math.round(radius*.6)),detail)
        // Recover tiny interior details from the motion estimate while
        // preserving genuine holes such as handles and gaps between fingers.
        const closed=morph(morph(out,w,h,Math.max(1,Math.round(radius*.65))),w,h,-Math.max(1,Math.round(radius*.65)))
        for(let i=0;i<out.length;i++)if(!out[i]&&closed[i]&&guess[i])out[i]=255
        out=cleanIslands(out,w,h,Math.max(3,Math.round(box.n/sx/sy*.00048)))
      }
    }
    const found=bounds(out,w,h)
    if(!found)return {stop:'主体已离开画面',confidence:0}
    const turnover=iou(out,guess),scale=found.n/(this.center.n*warp.scale**2)
    let confidence=clamp((1.-warp.error)*.74+.26*turnover,0,1)
    if(scale<.85||scale>1.21||turnover<.64||recall?.partial&&recall.ratio<.75||warp.error>.27||this.missed)confidence=Math.min(confidence,.66)
    const strength=recall?.partial?.09:.76
    const nextX=expected.x*(1-strength)+found.x*strength
    const nextY=expected.y*(1-strength)+found.y*strength
    this.forward.x=.64*this.forward.x+.36*(nextX-this.center.x)/(this.missed+1)
    this.forward.y=.64*this.forward.y+.36*(nextY-this.center.y)/(this.missed+1)
    this.center={x:nextX,y:nextY,n:found.n}
    this.velocity={x:warp.x/(this.missed+1),y:warp.y/(this.missed+1)}
    this.missed=0;this.mask=out;this.prev=smaller;this.prevRGB=src
    return {mask:out,confidence,motion:[warp.x/sx,warp.y/sy,warp.scale,warp.angle]}
  }
}

