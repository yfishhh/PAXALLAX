import {mul,lookAt,inverse,pos,translate,rotate,ident,round,clamp,rad} from './math.mjs'
import {offsetPivot} from './pivot.mjs'
import {sceneAt,setValue,spatial} from './project.mjs'

// Position tracks live in the parent's coordinate system. Translation uses
// the selected gizmo space: parent (legacy), the layer's own rotated axes, or
// world-aligned axes converted into the parent frame.
export const axes=['x','y','z']
const norm=v=>Math.hypot(...v)
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
const direction=a=>[Math.cos(a),Math.sin(a)]
export const rotationProps=['rx','ry','rz']
const basis=[[1,0,0],[0,1,0],[0,0,1]]
const norm3=v=>Math.hypot(v[0],v[1],v[2])||1
const unit3=v=>{const n=Math.hypot(v[0],v[1],v[2])||1;return [v[0]/n,v[1]/n,v[2]/n]}
const vecOf=(m,v)=>pos(m,v[0],v[1],v[2],0)
const fmt=n=>round(n,2)
function axisAngle(axis,deg){
  const [x,y,z]=unit3(axis),a=deg*rad,c=Math.cos(a),s=Math.sin(a),t=1-c
  return [
    t*x*x+c,t*x*y+s*z,t*x*z-s*y,0,
    t*x*y-s*z,t*y*y+c,t*y*z+s*x,0,
    t*x*z+s*y,t*y*z-s*x,t*z*z+c,0,
    0,0,0,1
  ]
}
const unwrapDeg=(a,n)=>{const d=((a-n)%360+540)%360-180;return n+d}
export function eulerFromMatrix(m,near=[0,0,0]){
  const [nx,ny,nz]=near
  const sy=clamp(-m[2],-1,1),y=Math.asin(sy),cs=Math.cos(y)
  const list=[]
  if(Math.abs(cs)>1e-5){
    const x=Math.atan2(m[6],m[10]),z=Math.atan2(m[1],m[0])
    list.push([x,y,z])
    list.push([x+Math.PI,Math.PI-y,z+Math.PI])
  }else{
    const x=nx*rad
    const z=sy>0?x-Math.atan2(m[4],m[5]):Math.atan2(-m[4],m[5])-x
    list.push([x,y,z])
  }
  let best=null,bestDistance=Infinity
  for(const [x,y,z] of list){
    const cand=[unwrapDeg(x/rad,nx),unwrapDeg(y/rad,ny),unwrapDeg(z/rad,nz)]
    const distance=cand.reduce((sum,v,i)=>sum+(v-near[i])**2,0)
    if(distance<bestDistance){best=cand;bestDistance=distance}
  }
  return best
}
// Compose a rotation around one gizmo axis and return Euler angles near the
// previous values so dragging never flips to an equivalent branch.
export function rotateEuler(rx,ry,rz,axisIndex,deltaDeg,mode,axisVec,near){
  const R0=rotate(rx,ry,rz)
  const global=mode==='global'&&axisVec
  const delta=axisAngle(global?axisVec:basis[axisIndex],deltaDeg)
  const R=global?mul(delta,R0):mul(R0,delta)
  return eulerFromMatrix(R,near||[rx,ry,rz])
}
export function positionGizmo(scene,l,scale,top=false,spaceMode='parent',size=1){
  const mode=spaceMode==='local'||spaceMode==='global'?spaceMode:'parent'
  const origin=pos(scene.world(l.id))
  const anchor=top?[origin[0],origin[2],1]:pos(scene.view,...origin)
  const [x,y,z]=anchor
  if(z<1||!Number.isFinite(z))return null
  const parent=scene.parentMatrix(l)
  const viewParent=top?parent:mul(scene.view,parent)
  const ratio=top?1:scene.focal/(scene.ortho||z)
  const point=top?[x,y]:[scene.p.width/2+x*ratio,scene.p.height/2+y*ratio]
  const invParent=inverse(parent)
  const rotation=rotate(l.three?l.rx:0,l.three?l.ry:0,l.rz)
  const aimed=l.type==='camera'&&l.nodeMode==='two'&&l===scene.camera&&scene.poi
  const aim=aimed?lookAt(origin,scene.poi):null
  const R=aim?mul(mul(invParent,aim),rotation):rotation
  const localVecs=basis.map((_,i)=>unit3([R[i*4],R[i*4+1],R[i*4+2]]))
  const rotationBasis=aim?inverse(aim):invParent
  const worldVecs=basis.map((_,i)=>vecOf(invParent,basis[i]))
  const vecs=mode==='local'?localVecs:mode==='global'?worldVecs:basis
  // Present the main 3D gizmo in the standard visual frame: X right, Y up,
  // Z toward the viewer (the layer axes rotated 180° around X). Overview keeps
  // its existing X-right / Z-down orthographic screen mapping.
  const flip=top?[1,1,1]:[1,-1,-1]
  const list=axes.map((prop,i)=>{
    const vec=vecs[i].map(n=>n*flip[i])
    const q=top?null:vecOf(viewParent,vec)
    const w=top?vecOf(parent,vec):null
    const d=top?[w[0],w[2]]:scene.ortho?[q[0],q[1]]:[q[0]-x*q[2]/z,q[1]-y*q[2]/z]
    const length=Math.hypot(d[0],d[1]),full=norm3(top?w:q)
    const qz=top?0:q[2]
    return {prop,index:i,vec,unit:length?[d[0]/length,d[1]/length]:[0,0],relative:length/full,
      sign:flip[i],rate:scale*ratio*length,base:scale*ratio*full,depth:z,depthStep:top||scene.ortho?0:q[2],perspective:top||scene.ortho?0:q[2]/z,
      qz,foreshorten:top?0:clamp(Math.abs(qz)/full,0,1),toward:qz<0}
  })
  // An axis looking straight through the lens has no 2D length. Give it a
  // separate diagonal drag handle, also when two projected axes coincide.
  const used=[]
  const virtualOrder=top?[-1,-3,3,1,0,2,4,-2]:[3,1,-3,-1,2,0,-2,4]
  for(const axis of [...list].sort((a,b)=>b.relative-a.relative)){
    const clear=d=>used.every(u=>dot(u,d)<.81)
    if(axis.relative<.28||!clear(axis.unit)){
      const candidates=virtualOrder.map(t=>direction(t*Math.PI/4))
      axis.unit=candidates.find(clear)||candidates[0]
      axis.rate=axis.base;axis.perspective=0;axis.virtual=true
    }
    used.push(axis.unit)
  }
  // All handles live in screen pixels. Keep the true projected directions and
  // depth ordering, but avoid runaway handle size at the camera near plane.
  const ringPx=(top?42:52)*size
  const worldR=ringPx/Math.max(.000001,scale*ratio)
  const visual=list.map(a=>{
    const len=a.virtual?.68:clamp(a.relative,.42,1)
    const depth=top?vecOf(parent,a.vec)[1]/norm3(vecOf(parent,a.vec)):a.qz/norm3(vecOf(viewParent,a.vec))
    return [a.unit[0]*len,a.unit[1]*len,a.virtual?-.73:depth]
  })
  const rings=rotationProps.map((prop,k)=>{
    const u=visual[(k+1)%3],v=visual[(k+2)%3]
    let A=u.slice(0,2).map(q=>q*ringPx),B=v.slice(0,2).map(q=>q*ringPx)
    // Edge-on rings still need a usable rotation surface. Move their minor
    // axis away from the crossing without changing how translations project.
    const area=A[0]*B[1]-A[1]*B[0]
    const required=ringPx*ringPx*.21
    if(Math.abs(area)<required){
      const d=((area<0?-1:1)*required-area)/Math.max(1,dot(A,A))
      B=[B[0]-d*A[1],B[1]+d*A[0]]
    }
    const pt=(t,r=1)=>[0,1].map(j=>r*(Math.cos(t)*A[j]+Math.sin(t)*B[j]))
    const N=96,pieces=[],ticks=[]
    for(let i=0;i<N;i++){
      const a=i*2*Math.PI/N,b=(i+1)*2*Math.PI/N,mid=(a+b)*.5
      const d=Math.cos(mid)*u[2]+Math.sin(mid)*v[2]
      pieces.push({p:pt(a),q:pt(b),d})
      if(i%4===0){
        const major=i%12===0,[x1,y1]=pt(a,major?.855:.93),[x2,y2]=pt(a)
        ticks.push({x1,y1,x2,y2,major})
      }
    }
    const stroke=filter=>{
      let open=false,path=''
      for(const s of pieces){
        if(!filter(s)){open=false;continue}
        if(!open)path+='M'+s.p.map(fmt).join(' ')
        path+='L'+s.q.map(fmt).join(' ')
        open=true
      }
      return path
    }
    const fullPath=stroke(()=>true)+'Z'
    const frontPath=stroke(s=>s.d<=0),backPath=stroke(s=>s.d>0)
    const plen=Math.hypot(...A)||1
    return {prop,index:k,name:prop.slice(1).toUpperCase(),sign:flip[k],A,B,ringPx,worldR,degenerate:false,
      perp:[-A[1]/plen,A[0]/plen],fullPath,frontPath,backPath,hitPath:fullPath,ticks,
      space:mode==='global'?'global':'local',axisVec:mode==='global'?unit3(vecOf(rotationBasis,basis[k])):null}
  })
  const planes=[[0,1,2,'XY'],[1,2,0,'YZ'],[0,2,1,'XZ']].map(([ia,ib,normalIdx,name])=>{
    const axisA=list[ia],axisB=list[ib]
    const va=axisA.unit.map(x=>x*axisA.rate),vb=axisB.unit.map(x=>x*axisB.rate)
    const det=va[0]*vb[1]-va[1]*vb[0]
    const angle=dot(axisA.unit,axisB.unit)
    if(Math.abs(det)<1e-7||Math.abs(angle)>.81||axisA.virtual||axisB.virtual)return {name,ia,ib,normalIdx,hidden:true}
    const r=(top?9:11)*size
    const pt=(a,b)=>[0,1].map(i=>(a*axisA.unit[i]+b*axisB.unit[i])*r)
    const points=[pt(1,1),pt(2.18,1),pt(2.18,2.18),pt(1,2.18)]
    return {name,ia,ib,normalIdx,points,hidden:false,center:pt(1.59,1.59),va,vb,det,axisA,axisB,
      path:'M'+points.map(p=>p.map(fmt).join(' ')).join('L')+'Z',depth:(visual[ia][2]+visual[ib][2])*.5}
  })
  for(const axis of list)axis.mesh=handleMesh(axis,visual[axis.index][2],top,size)
  return {point,list,rings,planes,ringPx,space:mode}
}

// Orthographic handle geometry with a camera-facing bevel and a shaded base.
// The stylised end caps stay large enough to acquire on foreshortened axes.
function handleMesh(axis,z,top,size){
  const [x,y]=axis.unit
  const D=(top?.82:1)*size
  const len=(103-12*Math.abs(z))*D
  const at=(a,b=0)=>[a*x-b*y,a*y+b*x]
  const coneBase=len-19*D,shaftA=at(6*D),shaftB=at(coneBase),apex=at(len)
  const coneR=6.8*D,ring=[],faces=[]
  for(let j=0;j<10;j++){
    const a=j*Math.PI/5
    const u=Math.sin(a)*coneR,v=Math.cos(a)*coneR
    ring.push({xy:at(coneBase+z*u,v),depth:-u})
  }
  for(let j=0;j<10;j++){
    const a=ring[j],b=ring[(j+1)%10]
    faces.push({path:'M'+[apex,a.xy,b.xy].map(p=>p.map(fmt).join(' ')).join('L')+'Z',z:a.depth+b.depth,
      shade:clamp(.72+Math.cos((j+.5)*Math.PI/5)*.32,.25,1.16)})
  }
  faces.sort((a,b)=>b.z-a.z)
  const capPath='M'+ring.map(p=>p.xy.map(fmt).join(' ')).join('L')+'Z'
  const cubePos=at(len*.64)
  const path=vs=>'M'+vs.map(([a,b])=>at(a*D+len*.64,b*D).map(fmt).join(' ')).join('L')+'Z'
  const cubeFaces=[
    {path:path([[-6,-3],[-1,-6],[6,-3],[1,0]]),shade:1.4},
    {path:path([[-6,-3],[1,0],[1,6],[-6,3]]),shade:.96},
    {path:path([[1,0],[6,-3],[6,3],[1,6]]),shade:.58}
  ]
  return {shaftA,shaftB,apex,labelPos:at(len+Math.max(15,14*D)),len,coneBase,coneR,faces,capPath,
    showCap:z>.1,behindOrigin:z>.15,cube:{pos:cubePos,faces:cubeFaces},z}
}
export function planeDisplacement(plane,dx,dy,fine=false){
  if(!plane||plane.hidden||Math.abs(plane.det)<1e-8)return [0,0]
  const k=fine?.1:1,sx=dx*k,sy=dy*k
  const {va,vb,det}=plane
  const da=clamp((sx*vb[1]-sy*vb[0])/det,-100000,100000)
  const db=clamp((va[0]*sy-va[1]*sx)/det,-100000,100000)
  return [round(da,4),round(db,4)]
}
export function axisDisplacement(axis,dx,dy,fine=false){
  const travel=dot(axis.unit,[dx,dy])*(fine?.1:1)
  // Invert the perspective divide for this particular axis. At the vanishing
  // point the ray and the axis become parallel, so cap the travel there.
  const divisor=Math.max(.00001,axis.rate*.05,axis.rate-travel*axis.perspective)
  let delta=clamp(travel/divisor,-100000,100000)
  if(axis.depth+delta*axis.depthStep<1)delta=(1-axis.depth)/axis.depthStep
  return round(delta,4)
}
function affectsCamera(scene,id){
  const camera=scene.camera
  if(!camera)return false
  for(let k of [camera.id,camera.nodeMode==='two'&&camera.target]){
    while(k){
      if(k===id)return true
      k=scene.map.get(k)?.parent
    }
  }
  return false
}
function applyDelta(layer,source,delta,f,auto){
  let changed=false
  for(const [i,k] of axes.entries())if(Math.abs(delta[i])>1e-8){
    setValue(layer,k,f,round(source[k]+delta[i],7),auto)
    changed=true
  }
  return changed
}
export function centerLayer(p,layer,frame,auto,anchorOnly,amplitude,retainDepth=null){
  if(!layer||layer.locked||!spatial(layer)||layer.type==='camera')return false
  const scene=sceneAt(p,frame,amplitude),l=scene.map.get(layer.id)
  const parent=scene.parentMatrix(l)
  if(anchorOnly)return offsetPivot(p,layer,scene,typeof anchorOnly==='object'?anchorOnly.xy:[0,0],frame,auto,anchorOnly.keep!==false)
  if(l.three&&affectsCamera(scene,l.id))throw Error('当前镜头跟随此图层，请先解除镜头绑定或目标跟踪')
  // Place the source centre, even if the pivot is deliberately off-centre.
  // Keep camera-space depth, except for an object behind the near plane.
  const {mat,zoom}=scene.info(l),[x,y,z]=pos(mat)
  const space=mul(l.three?scene.view:scene.flat,parent)
  const delta=pos(inverse(space),-x,-y,retainDepth!=null?retainDepth-z:z<1?zoom-z:0,0)
  return applyDelta(layer,l,delta,frame,auto)
}
