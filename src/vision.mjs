// Calibrated motion geometry. 3x3 matrices here are row major, in image
// coordinates centred on the frame, with one unit equal to the image width.
import {clamp, cross, dot, unit} from './math.mjs'

export const I3=()=>[1,0,0,0,1,0,0,0,1]
export const transpose=m=>[m[0],m[3],m[6],m[1],m[4],m[7],m[2],m[5],m[8]]
export const mv=(m,[x,y,z])=>[m[0]*x+m[1]*y+m[2]*z,m[3]*x+m[4]*y+m[5]*z,m[6]*x+m[7]*y+m[8]*z]
export const mm=(a,b)=>{
  const c=[]
  for(let i=0;i<9;i+=3)for(let j=0;j<3;j++)c.push(a[i]*b[j]+a[i+1]*b[j+3]+a[i+2]*b[j+6])
  return c
}
export function inv3(m){
  const [a,b,c,d,e,f,g,h,i]=m,t=[e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d]
  const det=a*t[0]+b*t[3]+c*t[6]
  return Math.abs(det)<1e-12?null:t.map(x=>x/det)
}
export function normH(m){return m&&Math.abs(m[8])>1e-8?m.map(x=>x/m[8]):null}
export function warp(m,x,y){
  const z=m[6]*x+m[7]*y+m[8]
  return [(m[0]*x+m[1]*y+m[2])/z,(m[3]*x+m[4]*y+m[5])/z]
}
export function quantile(a,q=.5){
  if(!a.length)return 0
  const b=a.slice().sort((x,y)=>x-y)
  return b[Math.floor((b.length-1)*q)]
}
export function normal(n){
  const M=new Float64Array(n*(n+1))
  return {
    add(row,y,w=1){
      for(let i=0;i<n;i++){
        const a=w*row[i],off=(n+1)*i
        if(a===0)continue
        for(let j=i;j<n;j++)M[off+j]+=a*row[j]
        M[off+n]+=a*y
      }
    },
    solve(damping=0){
      const s=n+1,b=M.slice()
      for(let i=0;i<n;i++){
        b[i*s+i]+=damping*(b[i*s+i]+1e-6)
        for(let j=i+1;j<n;j++)b[j*s+i]=b[i*s+j]
      }
      for(let i=0;i<n;i++){
        let best=i
        for(let j=i+1;j<n;j++)if(Math.abs(b[s*j+i])>Math.abs(b[s*best+i]))best=j
        if(!(Math.abs(b[s*best+i])>1e-13))return null
        if(best!==i)for(let j=i;j<=n;j++){const t=b[i*s+j];b[i*s+j]=b[best*s+j];b[best*s+j]=t}
        const inv=1/b[i*s+i]
        for(let j=i;j<=n;j++)b[i*s+j]*=inv
        for(let r=0;r<n;r++){
          if(r===i)continue
          const k=b[r*s+i]
          for(let j=i;j<=n;j++)b[r*s+j]-=b[i*s+j]*k
        }
      }
      return Array.from({length:n},(_,i)=>b[i*s+n])
    }
  }
}
export function so3([x,y,z]){
  const angle=Math.hypot(x,y,z)
  if(angle<1e-12)return I3()
  const c=Math.cos(angle),s=Math.sin(angle),t=1-c
  x/=angle;y/=angle;z/=angle
  return [c+x*x*t,x*y*t-z*s,x*z*t+y*s,y*x*t+z*s,c+y*y*t,y*z*t-x*s,z*x*t-y*s,z*y*t+x*s,c+z*z*t]
}
export function axesOf(a,b){
  const x=unit(a),z=unit(cross(x,b))
  return [...x,...cross(z,x),...z]
}
export function cameraEuler(R,prev){
  // R maps world to camera. The columns of the camera's world basis are its rows.
  const rad=180/Math.PI,ry=Math.asin(clamp(-R[2],-1,1))*rad
  const rx=Math.atan2(R[5],R[8])*rad,rz=Math.atan2(R[1],R[0])*rad
  const near=(a,b)=>b==null?a:a+Math.round((b-a)/360)*360
  return {rx:near(rx,prev?.rx),ry:near(ry,prev?.ry),rz:near(rz,prev?.rz)}
}

function fitH(pairs,weights){
  const ls=normal(8)
  for(let i=0;i<pairs.length;i++){
    const [x,y,u,v]=pairs[i],w=weights?weights[i]:1
    if(w<=0)continue
    ls.add([x,y,1,0,0,0,-x*u,-y*u],u,w)
    ls.add([0,0,0,x,y,1,-x*v,-y*v],v,w)
  }
  const m=ls.solve(1e-10)
  return m&&[...m,1]
}
export const errorH=(m,[x,y,u,v])=>{
  const z=m[6]*x+m[7]*y+m[8]
  return Math.hypot((m[0]*x+m[1]*y+m[2])/z-u,(m[3]*x+m[4]*y+m[5])/z-v)
}
export function reliableH(m,ratio=.5625){
  if(!m?.every(Number.isFinite)||Math.abs(m[6])*.5+Math.abs(m[7])*ratio*.5>.78)return false
  const det=(m[0]-m[2]*m[6])*(m[4]-m[5]*m[7])-(m[1]-m[2]*m[7])*(m[3]-m[5]*m[6])
  return det>.12&&det<8&&Math.abs(m[2])<3&&Math.abs(m[5])<3
}
// Deterministic MSAC followed by iteratively reweighted geometric fitting.
// The score is truncated so a moving foreground cannot pull the consensus.
export function robustH(pairs,tol=.003,iterations=48,ratio=.5625){
  const n=pairs.length
  if(n<6)return null
  let seed=9133437,best=null,cost=n
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>0)/4294967296
  for(let it=-1;it<iterations;it++){
    let subset=pairs
    if(it>=0){
      subset=[]
      while(subset.length<4){
        const p=pairs[Math.floor(rand()*n)]
        if(!subset.includes(p))subset.push(p)
      }
    }
    const h=fitH(subset)
    if(!reliableH(h,ratio))continue
    let score=0
    for(const p of pairs){
      const d=errorH(h,p)/tol
      score+=Math.min(1,d*d)
      if(score>cost)break
    }
    if(score<cost){cost=score;best=h}
    if(cost<.07*n)break
  }
  if(!best)return null
  for(let pass=0;pass<4;pass++){
    const weights=pairs.map(p=>{
      const d=errorH(best,p)/tol,z=best[6]*p[0]+best[7]*p[1]+1
      return d>2.25?0:1/((1+d*d*2)*z*z)
    })
    const h=fitH(pairs,weights)
    if(!reliableH(h,ratio))break
    best=h
  }
  const errs=pairs.map(p=>errorH(best,p)),inliers=errs.filter(e=>e<=tol)
  if(inliers.length<Math.max(6,n*.27))return null
  return {h:best,inliers:inliers.length,rms:Math.sqrt(inliers.reduce((a,e)=>a+e*e,0)/inliers.length),median:quantile(errs)}
}
export function similarityH(pose,w,h){
  return [pose.a,-pose.b,(pose.a-1)*.5-pose.b*h/(2*w)+pose.tx/w,pose.b,pose.a,pose.b*.5+(pose.a-1)*h/(2*w)+pose.ty/w,0,0,1]
}
export function projectH(m,x,y,w,h){
  const [a,b]=warp(m,x/w-.5,(y-h*.5)/w)
  return {x:a*w+w*.5,y:b*w+h*.5}
}
export function centerPair(p,w,h){
  return [(p.x0-w*.5)/w,(p.y0-h*.5)/w,(p.x1-w*.5)/w,(p.y1-h*.5)/w,p.id]
}

