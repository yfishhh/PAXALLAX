import {projectH} from './vision.mjs'

// A sequential optical flow estimate accumulates error. Re-register a fixed
// first-frame patch independently on each sampled image. The homography
// supplies only the patch shape and a second initial guess, not its motion.
function sample(a,w,x,y){
  const i=x|0,j=y|0,dx=x-i,dy=y-j,b=i+j*w
  return (1-dy)*((1-dx)*a[b]+dx*a[b+1])+dy*((1-dx)*a[b+w]+dx*a[b+w+1])
}
function reference(image,w,h,q,r){
  if(q.x<r||q.y<r||q.x>=w-r-1||q.y>=h-r-1)return
  const n=(2*r+1)**2,u=new Float64Array(n),v=u.slice(),value=u.slice()
  let k=0,avg=0,var0=0,xx=0,yy=0,xy=0
  for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
    u[k]=i;v[k]=j;value[k]=sample(image,w,q.x+i,q.y+j);avg+=value[k++]
  }
  avg/=n
  for(let i=0;i<n;i++){value[i]-=avg;var0+=value[i]**2}
  for(let i=0;i<n;i++){
    if(Math.abs(u[i])===r||Math.abs(v[i])===r)continue
    const dx=value[i+1]-value[i-1],dy=value[i+2*r+1]-value[i-2*r-1]
    xx+=dx*dx;yy+=dy*dy;xy+=dx*dy
  }
  if(var0<16*n||(xx*yy-xy*xy)<.003*(xx+yy)**2)return
  return {n,u,v,value,var0,r}
}
function register(a,w,h,t,shape,centres){
  const {n,u,v,value,var0,r}=t,[sx,sy,tx,ty]=shape
  const rx=r*(Math.abs(sx)+Math.abs(tx)),ry=r*(Math.abs(sy)+Math.abs(ty))
  if(rx>r*4||ry>r*4||rx<r*.25||ry<r*.25)return
  const du=new Float32Array(n),dv=du.slice()
  for(let i=0;i<n;i++){du[i]=u[i]*sx+v[i]*tx;dv[i]=u[i]*sy+v[i]*ty}
  let best=null,score=-1
  function check(x,y){
    if(!(x>=rx&&y>=ry&&x<w-1-rx&&y<h-1-ry))return
    let sum=0,s2=0,dot=0
    for(let i=0;i<n;i++){
      const g=sample(a,w,x+du[i],y+dv[i])
      sum+=g;s2+=g*g;dot+=value[i]*g
    }
    const var1=s2-sum*sum/n
    if(var1<n*6)return
    const ncc=dot/Math.sqrt(var0*var1)
    if(ncc>score){best={x,y,ncc};score=ncc}
  }
  const visited=[]
  for(const centre of centres){
    if(!centre||visited.some(p=>Math.hypot(p.x-centre.x,p.y-centre.y)<1.5))continue
    visited.push(centre)
    const r=score>.87?1:2
    for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++)check(centre.x+i,centre.y+j)
    if(score>.992)break
  }
  if(!best||best.ncc<.52)return
  for(let step=.5;step>=.03125;step*=.5){
    const {x,y}=best
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)if(i||j)check(x+i*step,y+j*step)
  }
  if(best.ncc>=.72)return best
}
export function refineFeature(frames,w,h,seed,poses,path,observations=[]){
  const t=reference(frames[0],w,h,seed,6)||reference(frames[0],w,h,seed,4)
  if(!t)return []
  const history=new Map(observations.map(o=>[o.f,o]))
  let last={x:0,y:0},missing=0
  return frames.map((a,f)=>{
    if(!f)return {x:seed.x,y:seed.y,ncc:1}
    const H=poses?.[f]?.H
    const project=(x,y)=>H?projectH(H,x,y,w,h):{x,y}
    const q=project(seed.x,seed.y),u=project(seed.x+1,seed.y),v=project(seed.x,seed.y+1)
    const prediction={x:q.x+last.x,y:q.y+last.y}
    const obs=history.get(f),flow=path?.[f]
    const centres=[obs,flow?.ok&&flow,prediction,q]
    const match=register(a,w,h,t,[u.x-q.x,u.y-q.y,v.x-q.x,v.y-q.y],centres)
    if(match&&(missing<2||match.ncc>.83)){
      missing=0;last={x:match.x-q.x,y:match.y-q.y}
      return match
    }
    missing++
    return null
  })
}
