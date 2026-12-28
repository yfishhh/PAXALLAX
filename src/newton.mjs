// Composition units are pixels, seconds and clockwise degrees. Keep the solver in SI units.
import {World,Vec2,Box,Circle,Polygon,DistanceJoint,RopeJoint,RevoluteJoint,WeldJoint,PrismaticJoint} from 'planck'

const rad=Math.PI/180,scale=65
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
const vec=(x,y)=>new Vec2(x/scale,y/scale)
export const newtonDefaults={gravity:2300,gravityX:0,restitution:.35,friction:.5,substeps:5,linearDamping:.02,angularDamping:.05,vx:0,vy:0,spin:0,jitter:0,seed:7}

export function corners(o){
  const c=Math.cos(o.a),s=Math.sin(o.a),ux=c*o.hw,uy=s*o.hw,vx=-s*o.hh,vy=c*o.hh
  return [[o.x+ux+vx,o.y+uy+vy],[o.x-ux+vx,o.y-uy+vy],[o.x-ux-vx,o.y-uy-vy],[o.x+ux-vx,o.y+uy-vy]]
}
function project(pts,ax,ay){
  let lo=Infinity,hi=-Infinity
  for(const [x,y] of pts){const d=x*ax+y*ay;if(d<lo)lo=d;if(d>hi)hi=d}
  return [lo,hi]
}
// Separating axis test. The normal always points from A towards B.
export function overlap(A,B){
  const pa=corners(A),pb=corners(B)
  let depth=Infinity,nx=0,ny=0
  for(const o of [A,B]){
    const c=Math.cos(o.a),s=Math.sin(o.a)
    for(const [ax,ay] of [[c,s],[-s,c]]){
      const [a0,a1]=project(pa,ax,ay),[b0,b1]=project(pb,ax,ay)
      const d=Math.min(a1-b0,b1-a0)
      if(d<=0)return null
      if(d<depth){
        depth=d
        const dir=(A.x*ax+A.y*ay)<=(B.x*ax+B.y*ay)?1:-1
        nx=ax*dir;ny=ay*dir
      }
    }
  }
  return {depth,nx,ny,pa,pb}
}
function rng(seed){
  let a=(seed|0)||1
  return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
}

function boundary(world,o){
  const anchor=world.createBody({type:'static'})
  function box(x,y,w,h){
    anchor.createFixture(new Box(w/scale/2,h/scale/2,vec(x,y),0),{friction:o.friction,restitution:0,filterCategoryBits:0x4000})
  }
  const {width:w,height:h,groundY:y}=o,t=32,extent=Math.max(w,h,Math.abs(y||0),4096)*5
  if(y!=null)box(w/2,y+t/2,extent,t)
  if(o.ceiling)box(w/2,-t/2,extent,t)
  if(o.walls){box(-t/2,h/2,t,extent);box(w+t/2,h/2,t,extent)}
  return anchor
}
function create(world,b,o,random){
  const kind=b.kind||(b.static?'static':'dynamic')
  const delay=Math.max(0,Math.round(b.delay||0)),waiting=kind==='dynamic'&&delay>0
  const body=world.createBody({
    type:waiting?(b.path?'kinematic':'static'):kind,position:vec(b.x,b.y),angle:(b.angle||0)*rad,
    fixedRotation:kind==='dynamic'&&!waiting&&!!b.fixed,bullet:o.ccd!==false,allowSleep:true,
    gravityScale:b.gravityScale??1,linearDamping:b.drag??o.linearDamping,angularDamping:b.angularDrag??o.angularDamping
  })
  const category=b.group?1<<b.group:1
  const info={density:Math.max(.001,b.density??1),friction:b.friction??o.friction,restitution:b.restitution??o.restitution,
    filterCategoryBits:category,filterMaskBits:b.ghost?0x4000:b.group?0x4001|category:0xffff}
  const w=Math.max(2,b.w),h=Math.max(2,b.h)
  if(b.shape==='circle')body.createFixture(new Circle(Math.min(w,h)/scale/2),info)
  else if(b.polys?.length){
    for(const poly of b.polys)body.createFixture(new Polygon(poly.map(([x,y])=>vec(x,y))),info)
  }else body.createFixture(new Box(w/scale/2,h/scale/2),info)
  const jitter=b.jitter??o.jitter,noise=()=>(random()*2-1)*jitter
  const vx=(b.vx??o.vx)+noise()*4,vy=(b.vy??o.vy)+noise()*4,spin=(b.spin??o.spin)*rad+noise()*.04
  function release(){
    if(!body.isDynamic())body.setType('dynamic')
    body.setFixedRotation(!!b.fixed)
    if(b.mass>0){
      const data={center:new Vec2(),mass:0,I:0}
      body.getMassData(data)
      data.I*=b.mass/data.mass;data.mass=b.mass;body.setMassData(data)
    }
    const v=body.getLinearVelocity()
    body.setLinearVelocity(new Vec2((b.inherit?v.x:0)+vx/scale,(b.inherit?v.y:0)+vy/scale))
    body.setAngularVelocity(b.fixed?0:spin+(b.inherit?body.getAngularVelocity():0))
    body.setAwake(true)
  }
  if(kind==='dynamic'&&!waiting)release()
  return {b,body,kind,delay,release,rec:{id:b.id,frames:[],lastMove:-1}}
}

function connect(world,j,bodies,ground){
  const A=bodies.get(j.a)?.body,B=j.b?bodies.get(j.b)?.body:ground
  if(!A||!B||A===B)return null
  const pa=A.getPosition(),pb=B.getPosition(),x=j.x??(j.b?(pa.x+pb.x)*scale/2:pa.x*scale),y=j.y??(j.b?(pa.y+pb.y)*scale/2:pa.y*scale-180)
  const mid=vec(x,y),a=vec(j.ax??pa.x*scale,j.ay??pa.y*scale),b=j.b?vec(j.bx??pb.x*scale,j.by??pb.y*scale):mid
  const dist=Math.hypot(a.x-b.x,a.y-b.y),length=Math.max(.012,j.length>0?j.length/scale:dist)
  const opt={collideConnected:!!j.collide},speed=j.motor||0
  let joint
  if(j.type==='rope')joint=new RopeJoint({...opt,bodyA:A,bodyB:B,localAnchorA:A.getLocalPoint(a),localAnchorB:B.getLocalPoint(b),maxLength:length})
  else if(j.type==='pin'){
    joint=new RevoluteJoint({...opt,enableMotor:!!speed,motorSpeed:-speed*rad,maxMotorTorque:j.power||8000,enableLimit:!!j.limit,lowerAngle:-(j.limit||0)*rad,upperAngle:(j.limit||0)*rad},A,B,mid)
  }else if(j.type==='weld')joint=new WeldJoint({...opt,frequencyHz:j.hz??0,dampingRatio:j.damping??.6},A,B,mid)
  else if(j.type==='slide'){
    const phi=(j.angle||0)*rad
    joint=new PrismaticJoint({...opt,enableMotor:!!speed,motorSpeed:-speed/scale,maxMotorForce:j.power||8000,enableLimit:!!j.limit,lowerTranslation:-(j.limit||0)/scale,upperTranslation:(j.limit||0)/scale},A,B,mid,new Vec2(Math.cos(phi),Math.sin(phi)))
  }else joint=new DistanceJoint({...opt,length,frequencyHz:j.type==='spring'?(j.hz??2):0,dampingRatio:j.damping??.4},A,B,a,b)
  world.createJoint(joint)
  return {joint,def:j}
}

function drive({body,b},n,step,sub,fps){
  const a=b.path?.[n],c=b.path?.[n+1]||a
  if(!a||!c)return
  const t=step/sub,dx=c.x-a.x,dy=c.y-a.y,da=c.a-a.a
  // Correct long jumps and maintain contact velocity between sampled poses.
  if(!step||Math.abs(dx)+Math.abs(dy)>scale*sub)body.setTransform(vec(a.x+dx*t,a.y+dy*t),(a.a+da*t)*rad)
  body.setLinearVelocity(vec(dx*fps,dy*fps))
  body.setAngularVelocity(da*rad*fps)
}
function applyField(field,body,b,n,step){
  const age=n-(field.start||0)
  if(age<0||field.end!=null&&n>=field.end||field.type==='burst'&&(age||step))return
  const center=body.getWorldCenter(),dx=center.x*scale-field.x,dy=center.y*scale-field.y,d=Math.max(.01,Math.hypot(dx,dy))
  if(field.radius>0&&d>=field.radius)return
  const fade=field.radius>0?Math.pow(1-d/field.radius,field.falloff??1):1
  const amount=fade*field.strength*(b.fieldScale??1),theta=(field.angle||0)*rad
  let x=dx/d,y=dy/d
  if(field.type==='wind'){x=Math.cos(theta);y=Math.sin(theta)}
  if(field.type==='pull'){x=-x;y=-y}
  if(field.type==='vortex'){const ox=x;x=-y;y=ox}
  const factor=body.getMass()*amount
  if(!factor)return
  const v=vec(x*factor,y*factor)
  if(field.type==='burst')body.applyLinearImpulse(v,center,true)
  else body.applyForceToCenter(v,true)
}

export function simulate(bodies,opts={},onProgress){
  const o={...newtonDefaults,width:1920,height:1080,frames:60,fps:30,walls:true,ceiling:false,...Object.fromEntries(Object.entries(opts).filter(([,v])=>v!==undefined))}
  if(o.groundY===undefined)o.groundY=o.height
  const frames=Math.max(1,Math.round(o.frames)),fps=Math.max(1,o.fps),sub=clamp(Math.round(o.substeps),1,20),dt=1/(fps*sub)
  if(!Number.isFinite(frames+dt)||frames*bodies.length>1250000)throw Error('模拟帧数与物体数量过多，请缩短模拟区间或减少运动图层')
  const world=new World(vec(o.gravityX,o.gravity))
  world.setContinuousPhysics(o.ccd!==false)
  const ground=boundary(world,o),rand=rng(o.seed)
  const list=bodies.map(b=>create(world,b,o,rand))
  const index=new Map(list.map(t=>[t.b.id,t]))
  const joints=(o.joints||[]).map(j=>connect(world,j,index,ground)).filter(Boolean)
  const cuttable=joints.filter(t=>t.def.breakForce>0)
  const fields=o.fields||[]
  for(let n=0;n<frames;n++){
    if((n%15)===0)onProgress?.(n/frames)
    for(const t of list){
      const {b,body,kind,rec}=t
      if(kind==='dynamic'&&t.delay===n&&n>0)t.release()
      if(n===(b.stop??Infinity)){body.setActive(false);t.ended=true}
      const pos=body.getPosition(),prev=rec.frames.at(-1)
      const pose=kind==='static'?{x:b.x,y:b.y,a:b.angle||0}:b.path?.[n]&&(kind==='kinematic'||n<t.delay)?b.path[n]:{x:pos.x*scale,y:pos.y*scale,a:body.getAngle()/rad}
      if(!Number.isFinite(pose.x+pose.y+pose.a))throw Error('物理计算超出范围，请检查图层尺寸和力场强度')
      if(!prev||Math.abs(pose.x-prev.x)+Math.abs(pose.y-prev.y)+Math.abs(pose.a-prev.a)>.0002)rec.lastMove=n
      rec.frames.push(pose)
    }
    if(n===frames-1)break
    for(let step=0;step<sub;step++){
      for(const t of list){
        if(t.ended)continue
        if(t.body.isKinematic())drive(t,n,step,sub,fps)
        else if(t.body.isDynamic()&&fields.length)for(const field of fields)applyField(field,t.body,t.b,n,step)
      }
      world.step(dt,10,6)
      for(const t of cuttable)if(!t.cut){
        const f=t.joint.getReactionForce(1/dt)
        if(Math.hypot(f.x,f.y)>t.def.breakForce){
          world.destroyJoint(t.joint);t.cut=n+1
          const record=index.get(t.def.a).rec
          ;(record.breaks??=[]).push({id:t.def.id,frame:n+1})
        }
      }
    }
  }
  return list.map(t=>t.rec)
}

