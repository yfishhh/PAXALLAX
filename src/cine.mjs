import {clamp,sub,mix,unit,round,pos,rotate,translate,chain,mul,inverse} from './math.mjs'
import {value,SMOOTH,LINEAR} from './keyframes.mjs'

// Rail knots are offsets in the camera's parent coordinates. This leaves the
// original position and parent animation available for framing and tracking.
export const cineDefaults={travel:0,railEase:0,handheld:0,breathing:0,shakeAmount:0,shakeHz:7,focusOffset:0,shakeSeed:17}
export const cineNames={travel:'轨道进度',railEase:'运镜惯性',handheld:'肩扛起伏',breathing:'呼吸幅度',shakeAmount:'震动幅度',shakeHz:'震动频率',focusOffset:'焦点偏移'}
const add=(p,q,s=1)=>p.map((n,i)=>n+q[i]*s)
const diff=(a,b,s)=>sub(a,b).map(x=>x*s)
const vec=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7)
const validRef=id=>typeof id==='string'&&id.length<160
export function restoreCine(l){
  if(l.type!=='camera')return
  for(const [k,v] of Object.entries(cineDefaults)){
    l[k]??=v
    if(!Number.isFinite(l[k]))throw Error('摄像机运动参数无效')
  }
  if(l.focusTarget!=null&&!validRef(l.focusTarget))throw Error('对焦目标无效')
  const r=l.rail
  if(r&&(!Array.isArray(r.points)||!r.points.length||r.points.length>256||
    r.points.some(a=>!vec(a?.p)||a.in!=null&&!vec(a.in)||a.out!=null&&!vec(a.out))))throw Error('摄像机轨道无效')
}
export function cutAt(list,f){
  if(!list?.length)return null
  let low=0,high=list.length
  while(low<high){
    const mid=(low+high)>>1
    if(list[mid].f<=f)low=mid+1
    else high=mid
  }
  return list[low-1]||null
}
export function activeCamera(p,f,items=p.layers){
  const id=cutAt(p.cameraCuts,f)?.id
  let first
  for(const l of items)if(l.type==='camera'&&!l.hidden&&l.start<=f&&f<l.end){
    if(!id||l.id===id)return l
    first??=l
  }
  return first
}
export function cleanCuts(p,map=f=>f,frames=p.frames){
  if(p.cameraCuts==null)return
  if(!Array.isArray(p.cameraCuts)||p.cameraCuts.length>100000||p.cameraCuts.some(c=>!Number.isInteger(c?.f)||!validRef(c.id)))throw Error('机位切换数据无效')
  const cams=new Set(p.layers.filter(l=>l.type==='camera').map(l=>l.id)),byFrame=new Map()
  for(const c of p.cameraCuts){
    const f=map(c.f)
    if(f>=0&&f<frames&&(!c.id||cams.has(c.id)))byFrame.set(f,{f,id:c.id})
  }
  if(!byFrame.size)delete p.cameraCuts
  else p.cameraCuts=[...byFrame.values()].sort((a,b)=>a.f-b.f)
}
export function switchCamera(p,f,id){
  if(id&&!p.layers.some(l=>l.type==='camera'&&l.id===id&&!l.hidden&&l.start<=f&&l.end>f))throw Error('请先让目标摄像机在当前帧可见')
  p.cameraCuts=(p.cameraCuts||[]).filter(c=>c.f!==f)
  if(id!=null)p.cameraCuts.push({f,id})
  cleanCuts(p)
}
export function arms(nodes,i){
  const n=nodes[i],a=nodes[i-1]?.p,b=nodes[i+1]?.p
  if(!a&&!b)return {in:n.p,out:n.p}
  const len1=a?Math.sqrt(Math.hypot(...sub(a,n.p))):0,len2=b?Math.sqrt(Math.hypot(...sub(b,n.p))):0
  // Chord-weighted tangents keep short segments from overshooting long ones.
  const dir=a&&b&&len1&&len2?add(diff(n.p,a,len2/len1),diff(b,n.p,len1/len2)).map(x=>x/(len1+len2)):diff(b||n.p,a||n.p,1/(len1+len2||1))
  return {in:n.in||add(n.p,dir,-len1/3),out:n.out||add(n.p,dir,len2/3)}
}
export function frameRail(scene,id,points,cc){
  const camera=scene.map.get(id),p=scene.p
  if(!camera||!points.length)return cc
  const delta=camera.rail?.enabled!==false&&camera.rail?railAt(points,camera._travel??camera.travel):[0,0,0]
  const base=sub([camera.x,camera.y,camera.z],delta)
  const place=mul(scene.parentMatrix(camera),translate(...base))
  const basis=rotate(-cc.pitch,-cc.yaw,0),view=mul(inverse(basis),place)
  // Every cubic lies within the convex hull of its anchors and tangents.
  // Fit that hull to the short side, leaving room for the view controls.
  const hull=[]
  points.forEach((k,i)=>{
    const a=arms(points,i)
    hull.push(pos(view,...k.p))
    if(i)hull.push(pos(view,...a.in))
    if(i+1<points.length)hull.push(pos(view,...a.out))
  })
  const center=[0,1,2].map(j=>{
    const values=hull.map(v=>v[j])
    return (Math.max(...values)+Math.min(...values))*.5
  })
  const [x,y,z]=pos(basis,...center),span=Math.max(p.width,p.height)
  const lens=clamp(cc.lens||35,8,180)/36,edge=Math.min(p.width,p.height)*.32
  const distance=Math.max(...hull.map(([a,b,c])=>lens*Math.max(Math.abs(a-center[0]),Math.abs(b-center[1]))/edge+(cc.ortho?0:(center[2]-c)/span)))
  return {...cc,dist:clamp(distance||1.14,.18,64),panX:x-p.width/2,panY:y-p.height/2,panZ:z}
}
export function moveKnot(points,index,part,v,unlink=false){
  lengths.delete(points)
  const knot=points[index]
  if(part==='p'){
    const d=sub(v,knot.p)
    for(const side of ['in','out'])if(knot[side])knot[side]=add(knot[side],d)
    knot.p=v
  }else{
    const other=part==='in'?'out':'in',axis=sub(v,knot.p)
    if(!unlink&&Math.hypot(...axis)>.01){
      const len=Math.hypot(...sub(arms(points,index)[other],knot.p))
      knot[other]=add(knot.p,unit(axis),-len)
    }
    knot[part]=v
  }
}
export function railPoint(points,i,t){
  const p=points[i].p,q=points[i+1].p,a=arms(points,i).out,b=arms(points,i+1).in,u=1-t
  return p.map((v,j)=>u*u*u*v+3*u*u*t*a[j]+3*u*t*t*b[j]+t*t*t*q[j])
}
export function splitRail(points,i,t=.5){
  lengths.delete(points)
  const blend=(a,b)=>a.map((v,j)=>mix(v,b[j],t))
  const first=arms(points,i),last=arms(points,i+1)
  const a=blend(points[i].p,first.out),b=blend(first.out,last.in),c=blend(last.in,points[i+1].p)
  const m=blend(a,b),n=blend(b,c)
  Object.assign(points[i],{in:first.in,out:a})
  Object.assign(points[i+1],{in:c,out:last.out})
  points.splice(i+1,0,{p:blend(m,n),in:m,out:n})
}
const lengths=new WeakMap()
export function railTable(points){
  const cached=lengths.get(points)
  if(cached)return cached
  let prev=points[0].p,length=0
  const samples=[{p:prev,d:0,i:0,t:0}]
  for(let i=0;i<points.length-1;i++){
    for(let j=1;j<=48;j++){
      const t=j/48,p=railPoint(points,i,t)
      length+=Math.hypot(...sub(p,prev))
      samples.push({p,d:length,i,t});prev=p
    }
  }
  const r={samples,length}
  lengths.set(points,r)
  return r
}
export function railAt(points,amount){
  const {samples,length}=railTable(points)
  if(length<1e-6)return points[0].p
  const d=length*clamp(amount/100,0,1)
  let lo=1,hi=samples.length-1
  while(lo<hi){const m=(lo+hi)>>1;if(samples[m].d<d)lo=m+1;else hi=m}
  const a=samples[lo-1],b=samples[lo]
  const k=(d-a.d)/(b.d-a.d||1)
  return railPoint(points,b.i,mix(a.i===b.i?a.t:0,b.t,k))
}
export function railTiming(l,from,to,smooth=true){
  if(from>=to)throw Error('请为轨道留出至少两帧')
  const e=smooth?SMOOTH:LINEAR
  l.k.travel=[{f:from,v:0,e},{f:to,v:100,e}]
}
export function ride(l,f,p){
  if(!l.rail||l.rail.enabled===false)return l
  const points=l.rail.points
  let travel=l.travel
  // A short trailing shutter on the scalar progress gives deterministic
  // inertia on seeks, reverse playback, subframe samples and exports.
  if(l.railEase>0&&l.k.travel?.length>1){
    const span=clamp(l.railEase,0,2000)*p.fps/1000
    const raw=value(l,'travel',f)
    for(let i=1;i<=8;i++)travel+=(value(l,'travel',f-span*i/8)-raw)*(9-i)/45
  }
  const [x,y,z]=railAt(points,travel)
  const heading=l.rail.orient==='travel'&&points.length>1?sub(railAt(points,travel+.15),railAt(points,travel-.15)):null
  return {...l,x:l.x+x,y:l.y+y,z:l.z+z,_travel:travel,_heading:heading&&Math.hypot(...heading)>1e-6?unit(heading):null}
}
const wave=(t,i)=>.56*Math.sin(t*3.29+i)+.28*Math.sin(t*6.13-i*.41)+.16*Math.sin(t*9.71+i*.73)
export function drift(eye,l,f,fps){
  if(!l||!(l.handheld||l.breathing||l.shakeAmount))return eye
  const t=(f-l.origin)/fps,s=l.shakeSeed||17,h=clamp(l.handheld,0,100)*.15,b=clamp(l.breathing,0,100)*.12,j=clamp(l.shakeAmount,0,1000),hz=clamp(l.shakeHz,.1,60)
  const component=i=>j*wave(t*hz,s+i*4.2)+h*wave(t*.87,s+i*2.61)
  const breath=b*Math.sin(t*1.69+s*.7)
  const x=component(2),y=component(3)+breath,z=breath*2.2+component(5)*.33
  return chain(eye,translate(x,y,z),rotate(component(1)*.034,component(6)*.03,component(8)*.056))
}
// Convert an editor-space pointer to the chosen parent-local working plane.
export function intersectRail(scene,base,pointer,axis,depth){
  const local=mul(base,scene.eye),[x,y]=pointer.map((q,i)=>(q-[scene.p.width,scene.p.height][i]*.5)/scene.focal)
  const from=scene.ortho?pos(local,x*scene.ortho,y*scene.ortho,0):pos(local)
  const dir=scene.ortho?pos(local,0,0,1,0):pos(local,x,y,1,0)
  if(Math.abs(dir[axis])<1e-5)return null
  const distance=(depth-from[axis])/dir[axis]
  if(distance<=0)return null
  const v=add(from,dir,distance).map(n=>round(n,2))
  return vec(v)?v:null
}
