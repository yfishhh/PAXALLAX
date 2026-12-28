import {live,sceneAt} from './project.mjs'
import {LINEAR,value} from './keyframes.mjs'
import {round,pos,mul,ident,chain,translate,rotate,scale,inverse,clamp} from './math.mjs'

const SOLID=['text','shape','image','video','comp','model']
export const eligible=(p,frame)=>p.layers.filter(l=>SOLID.includes(l.type)&&live(l,frame))
const hasMotion=l=>['position','rz','x','y','z'].some(k=>l.expr?.[k]&&!l.exprDisabled?.[k])||!!l.surfaceTrack||['roll','jump','dolly'].includes(l.reactive)
export const bodyKind=(l,opts)=>{
  const role=opts.bodies?.[l.id]?.kind
  if(role==='off')return 'off'
  if(l.locked){
    if(!opts.lockedAsStatic)return 'off'
    return role==='kinematic'||l.parent||hasMotion(l)||l.k.position?.length||l.k.rz?.length?'kinematic':'static'
  }
  if(role==='static'||role==='kinematic')return role
  if(!(opts.all||opts.ids?.includes(l.id)))return 'off'
  return hasMotion(l)?'kinematic':'dynamic'
}
export const protectedMotion=hasMotion
export function newtonTargets(p,frame,opts={}){
  const o={all:true,lockedAsStatic:true,...opts},dynamic=[],obstacles=[]
  for(const l of eligible(p,frame)){
    const kind=bodyKind(l,o)
    if(kind==='dynamic')dynamic.push(l)
    else if(kind!=='off')obstacles.push(l)
  }
  return {dynamic,obstacles}
}

const ranges={
  gravity:[-30000,30000],gravityX:[-30000,30000],groundY:[-30000,60000],restitution:[0,1.2],friction:[0,2],vx:[-20000,20000],vy:[-20000,20000],spin:[-5400,5400],jitter:[0,250],seed:[1,999999],substeps:[1,20],linearDamping:[0,40],angularDamping:[0,40],stagger:[0,600],frames:[1,36000],
  density:[.01,1000],mass:[0,1e5],drag:[0,40],angularDrag:[0,40],gravityScale:[-6,6],fieldScale:[-10,10],group:[0,10],delay:[0,36000],padding:[-90,300],
  start:[0,36000],end:[0,36000],strength:[-30000,30000],angle:[-3600,3600],falloff:[0,8],radius:[0,100000],
  ox:[-1e6,1e6],oy:[-1e6,1e6],x:[-1e6,1e6],y:[-1e6,1e6],ax:[-1e6,1e6],ay:[-1e6,1e6],bx:[-1e6,1e6],by:[-1e6,1e6],length:[0,1e5],motor:[-1e4,1e4],power:[1,1e6],hz:[0,40],damping:[0,1],limit:[0,1e5],breakForce:[0,1e8]
}
const pick=(src,keys)=>{
  const out={}
  for(const key of keys.split(' ')){
    const v=src?.[key]
    if(ranges[key]){if(Number.isFinite(v))out[key]=clamp(v,...ranges[key])}
    else if(typeof v==='boolean')out[key]=v
  }
  return out
}
export function physicsOptions(p,frame,ids=[],saved=p.physicsSetup){
  const remaining=Math.max(1,Math.min(p.frames-frame,36000))
  const idsInDoc=new Set(p.layers.map(l=>l.id))
  const opt={frame,ids,frames:Math.min(remaining,Math.max(450,Math.round(p.fps*12))),all:true,lockedAsStatic:true,ground:true,groundY:p.height,ceiling:false,walls:true,gravity:2300,gravityX:0,restitution:.35,friction:.5,linearDamping:.02,angularDamping:.05,vx:0,vy:0,spin:0,jitter:0,seed:7,substeps:5,stagger:0,ccd:true,
    ...pick(saved,'frames all lockedAsStatic ground walls ceiling groundY gravityX gravity restitution friction linearDamping angularDamping vx vy spin jitter seed substeps stagger ccd'),
    bodies:{},joints:[],fields:[]}
  opt.frames=clamp(Math.round(opt.frames),1,remaining)
  for(const l of p.layers){
    if(!Object.hasOwn(saved?.bodies||{},l.id))continue
    const raw=saved.bodies[l.id]
    const body=pick(raw,'ox oy vx vy spin restitution friction gravityScale density mass fixed drag angularDrag group delay ghost padding inherit fieldScale')
    if(['dynamic','static','kinematic','off'].includes(raw?.kind))body.kind=raw.kind
    if(['auto','box','circle','hull','compound'].includes(raw?.shape))body.shape=raw.shape
    opt.bodies[l.id]=body
  }
  for(const name of ['fields','joints']){
    if(!Array.isArray(saved?.[name]))continue
    const joint=name==='joints',types=joint?['distance','rope','spring','pin','weld','slide']:['pull','push','burst','vortex','wind']
    const known=new Set()
    for(const item of saved[name].slice(0,joint?4096:64)){
      if(!types.includes(item?.type)||typeof item.id!=='string'||known.has(item.id))continue
      known.add(item.id)
      if(joint&&(!idsInDoc.has(item.a)||item.b&&(!idsInDoc.has(item.b)||item.a===item.b)))continue
      opt[name].push({id:item.id,type:item.type,...(joint?{a:item.a,b:item.b||''}:{strength:1000,x:p.width/2,y:p.height/2}),...pick(item,joint?'x y ax ay bx by length collide motor power hz damping angle limit breakForce':'x y start end radius strength angle falloff')})
    }
  }
  return opt
}
export function bodyPose(scene,l){
  const m=scene.world(l.id),[x,y]=pos(m,-l.ax,-l.ay,0)
  const sx=Math.hypot(m[0],m[1]),sy=Math.hypot(m[4],m[5])
  return {x,y,angle:Math.atan2(m[1],m[0])*180/Math.PI,sx,sy}
}
const principal=angle=>angle-360*Math.round(angle/360)
export function sampleKinematics(p,opts,bodies){
  const driven=bodies.filter(b=>b.kind==='kinematic'||b.kind==='dynamic'&&b.delay>0&&b.inherit)
  if(!driven.length)return
  for(const b of driven)b.path=[{x:b.x,y:b.y,a:b.angle}]
  const count=Math.min(opts.frames,Math.max(...driven.map(b=>b.kind==='kinematic'?b.stop:b.delay+1)))
  for(let n=1;n<count;n++){
    const scene=sceneAt(p,opts.frame+n)
    for(const b of driven){
      if(n>=b.stop||b.kind==='dynamic'&&n>b.delay)continue
      const {x,y,angle}=bodyPose(scene,scene.map.get(b.id)),prev=b.path.at(-1)
      b.path.push({x,y,a:prev.a+principal(angle-prev.a)})
    }
  }
}
function localPose(parent,l,pose,prev){
  const a=parent[0],b=parent[1],c=parent[4],d=parent[5],det=a*d-b*c
  if(Math.abs(det)<1e-7)throw Error('图层「'+l.name+'」的父级侧对画面，无法还原 XY 运动')
  const phi=pose.a*Math.PI/180,ux=Math.cos(phi),uy=Math.sin(phi)
  const rx=l.three?l.rx:0,ry=l.three?l.ry:0
  const direction=Math.atan2((a*uy-b*ux)/det,(d*ux-c*uy)/det)*180/Math.PI+(Math.cos(ry*Math.PI/180)<0?180:0)
  const rz=prev+principal(direction-prev)
  const uniform=Math.max(.0001,l.scale/100),kx=Math.max(.0001,l.scaleX/100),ky=Math.max(.0001,l.scaleY/100)
  const basis=mul(rotate(rx,ry,rz),scale(uniform*kx*l.stretch/100,uniform*ky,uniform*Math.sqrt(kx*ky)))
  const [ox,oy,oz]=pos(basis,-l.ax,-l.ay,0)
  const dx=pose.x-parent[12]-parent[8]*(l.z+oz),dy=pose.y-parent[13]-parent[9]*(l.z+oz)
  const x=(d*dx-c*dy)/det-ox,y=(a*dy-b*dx)/det-oy
  return {x,y,z:l.z,rz,world:chain(parent,translate(x,y,l.z),basis)}
}

// Resolve the whole hierarchy together. Parent and child may both be simulated.
export function localTracks(p,opts,bodies,results){
  const records=new Map(results.map(r=>[r.id,r])),tracks=new Map()
  for(const b of bodies)if(b.kind==='dynamic'&&records.has(b.id))tracks.set(b.id,{id:b.id,position:[],rz:[],stop:b.stop??opts.frames})
  if(!tracks.size)return []
  for(let n=0;n<opts.frames;n++){
    const scene=sceneAt(p,opts.frame+n),cache=new Map()
    function world(id){
      if(!id)return ident()
      if(cache.has(id))return cache.get(id)
      const l=scene.map.get(id)
      if(!l)return ident()
      const t=tracks.get(id),parent=l.parent?mul(world(l.parent),l.bind):l.bind
      let m
      if(t&&n<t.stop){
        const pose=records.get(id).frames[n]
        const local=localPose(parent,l,pose,t.rz.at(-1)??l.rz)
        t.position.push([round(local.x,4),round(local.y,4),l.z])
        t.rz.push(round(local.rz,5))
        m=local.world
      }else m=l.parent?chain(parent,inverse(scene.parentMatrix(l)),scene.world(l.id)):scene.world(l.id)
      cache.set(id,m);return m
    }
    for(const t of tracks.values())if(n<t.stop)world(t.id)
  }
  return [...tracks.values()]
}
const same=(a,b)=>Array.isArray(a)?a.every((v,i)=>v===b[i]):a===b
function replaceRange(l,prop,start,samples){
  const stop=start+samples.length
  const original=l.k[prop]||[],kept=original.filter(k=>k.f<start||k.f>=stop)
  const key=(f,v)=>({f,v,e:LINEAR.slice()})
  const end=samples.length-1
  // Remove only truly static runs, preserving the last frame before movement resumes.
  const keys=samples.flatMap((v,i)=>i>0&&i<end&&same(samples[i-1],v)&&same(v,samples[i+1])?[]:[key(start+i,v)])
  if(start>l.start&&!kept.some(k=>k.f===start-1))kept.push(key(start-1,value(l,prop,start-1)))
  if(stop<l.end&&original.some(k=>k.f>=stop)&&!kept.some(k=>k.f===stop))kept.push(key(stop,value(l,prop,stop)))
  l.k[prop]=kept.concat(keys).sort((a,b)=>a.f-b.f)
}
export function bakeNewton(p,opts,tracks){
  let count=0
  for(const t of tracks||[]){
    const l=p.layers.find(l=>l.id===t.id)
    if(!l||l.locked||hasMotion(l)||!t.position.length||t.position.length!==t.rz.length)continue
    for(const prop of ['position','rz'])replaceRange(l,prop,opts.frame,t[prop])
    l.physics='off'
    if(l.anim==='drop')l.anim='none'
    count++
  }
  if(count){const {ids,frame,...setup}=opts;p.physicsSetup=structuredClone(setup)}
  return count
}

