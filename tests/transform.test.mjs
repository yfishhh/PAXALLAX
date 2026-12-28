import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,sceneAt,key,ensureSplitScale,isSplitScale,normalize} from '../src/project.mjs'
import {centerLayer,axisDisplacement,positionGizmo,rotateEuler} from '../src/transform.mjs'
import {rotate,mul} from '../src/math.mjs'
const close=(a,b,eps=.0001)=>a.forEach((x,i)=>assert.ok(Math.abs(x-b[i])<eps,x+' != '+b[i]))
function scene(){
  const p=empty(),parent=layer(p,'null',0,{x:150,y:80,ry:25,rz:16,scale:73,stretch:150,three:true})
  const l=layer(p,'shape',0,{x:820,y:418,z:300,scale:185,stretch:81,ax:82,ay:-77,rx:33,ry:35,rz:26,parent:parent.id,three:true})
  const child=layer(p,'null',0,{parent:l.id,x:63,y:100,z:-20,three:true})
  const cam=layer(p,'camera',0,{x:730,y:620,z:-1430,rx:-8,ry:17,focal:54})
  p.layers=[cam,parent,l,child]
  return {p,l,parent,child,cam}
}
test('centering the pivot preserves content and descendants under rotated, stretched parents',()=>{
  const {p,l,child}=scene(),before=sceneAt(p,0)
  const mat=before.info(l).mat,childMat=before.world(child.id)
  assert.ok(centerLayer(p,l,0,false,true))
  assert.equal(l.ax,0);assert.equal(l.ay,0)
  const after=sceneAt(p,0)
  close(after.info(l).mat,mat)
  close(after.world(child.id),childMat)
  assert.equal(centerLayer(p,l,0,false,true),false)
})
test('camera centering preserves projected depth and the custom anchor',()=>{
  for(const three of [true,false]){
    const {p,l}=scene()
    l.three=three
    const d=sceneAt(p,0).info(l).project(0,0)[2]
    assert.ok(centerLayer(p,l,0,false,false))
    close(sceneAt(p,0).info(l).project(0,0),[960,540,d])
    assert.deepEqual([l.ax,l.ay],[82,-77])
  }
})
test('screen-space and position-axis deltas agree under perspective and overview zoom',()=>{
  const {p,l}=scene()
  for(const top of [false,true])for(const scale of [.2,1.5]){
    const s=sceneAt(p,0),g=positionGizmo(s,l,scale,top)
    for(const a of g.list){
      if(a.virtual)continue
      const step=a.sign*20
      l[a.prop]+=step
      const moved=positionGizmo(sceneAt(p,0),l,scale,top)
      const delta=moved.point.map((v,i)=>(v-g.point[i])*scale)
      assert.equal(axisDisplacement(a,...delta),20)
      l[a.prop]-=step
    }
  }
})
test('face-on view has three usable, non-overlapping grips and a fine drag mode',()=>{
  const p=empty(),l=layer(p,'null',0,{three:true});p.layers=[l]
  const {point,list}=positionGizmo(sceneAt(p,0),l,.5)
  close(point,[960,540]);assert.ok(list[2].virtual)
  for(const a of list){
    for(const b of list)if(a!==b)assert.ok(Math.hypot(...a.unit.map((x,i)=>x-b.unit[i]))>.5)
    const d=a.unit.map(n=>n*40)
    assert.equal(axisDisplacement(a,...d),80)
    assert.equal(axisDisplacement(a,...d,true),8)
  }
})
test('animated centering writes one XYZ key and respects locked layers and a following camera',()=>{
  const {p,l,cam}=scene()
  key(l,'position',0,[930,410,58]);key(l,'position',50,[1380,640,-50])
  const prev=l.k.position.map(k=>k.v.slice())
  centerLayer(p,l,10,false,false)
  assert.deepEqual(l.k.position.map(k=>k.f),[0,10,50])
  assert.deepEqual([l.k.position[0].v,l.k.position[2].v],prev)
  const s=sceneAt(p,10)
  close(s.info(s.map.get(l.id)).project(0,0).slice(0,2),[960,540])
  l.locked=true;assert.equal(centerLayer(p,l,20,false,false),false)
  l.locked=false;cam.parent=l.id
  assert.throws(()=>centerLayer(p,l,20,false,false),/跟随/)
})
test('splitting proportional scale into independent X and Y tracks preserves world matrices and centering',()=>{
  const p=empty(),l=layer(p,'shape',0,{x:780,y:460,z:120,ax:45,ay:-30,rx:18,ry:-22,rz:35})
  p.layers=[l]
  assert.equal(isSplitScale(l),false)
  key(l,'scale',0,60)
  key(l,'scale',30,180)
  const before=[0,10,15,24,30].map(f=>sceneAt(p,f).world(l.id))
  ensureSplitScale(l)
  l.scaleLink=false
  assert.equal(isSplitScale(l),true)
  assert.equal(l.k.scale,undefined)
  assert.equal(l.k.scaleX.length,2)
  assert.equal(l.k.scaleY.length,2)
  ;[0,10,15,24,30].forEach((f,i)=>close(sceneAt(p,f).world(l.id),before[i]))

  // Now scale X independently to 240% at frame 30 while Y stays 180%
  key(l,'scaleX',30,240)
  const s30=sceneAt(p,30).map.get(l.id)
  assert.equal(s30.scaleX,240)
  assert.equal(s30.scaleY,180)
  // Anchor centering still preserves visual pose under independent scaleX / scaleY
  const sBefore=sceneAt(p,30),poseBefore=sBefore.info(sBefore.map.get(l.id)).mat
  assert.ok(centerLayer(p,l,30,true,true))
  const sAfter=sceneAt(p,30)
  close(sAfter.info(sAfter.map.get(l.id)).mat,poseBefore)
  // Project round-trip preserves split scale state
  const copy=normalize(JSON.parse(JSON.stringify(p)))
  assert.equal(copy.layers[0].scaleLink,false)
  assert.equal(copy.layers[0].k.scaleX[1].v,240)
})

test('local and global gizmo axes follow the layer rotation or world axes',()=>{
  const p=empty(),l=layer(p,'shape',0,{x:500,y:300,z:100,rx:20,ry:-35,rz:48,three:true})
  p.layers=[l]
  const s=sceneAt(p,0),R=rotate(20,-35,48)
  const local=positionGizmo(s,l,1,false,'local')
  const flip=[1,-1,-1]
  for(let i=0;i<3;i++)close(local.list[i].vec,[flip[i]*R[i*4],flip[i]*R[i*4+1],flip[i]*R[i*4+2]],.0001)
  const global=positionGizmo(s,l,1,false,'global')
  const basis=[[1,0,0],[0,1,0],[0,0,1]]
  for(let i=0;i<3;i++)close(global.list[i].vec,basis[i].map(n=>n*flip[i]))
  assert.equal(local.rings[0].space,'local')
  assert.equal(global.rings[0].space,'global')
  close(global.rings[0].axisVec,[1,0,0])
  // A pure in-plane rotation also matches the local X vector directly.
  const flat=layer(p,'shape',0,{x:400,y:300,z:0,rz:48,three:true});p.layers=[flat]
  const flatLocal=positionGizmo(sceneAt(p,0),flat,1,false,'local')
  close(flatLocal.list[0].vec,[Math.cos(48*Math.PI/180),Math.sin(48*Math.PI/180),0],.0001)
  // Under a rotated parent the global axes are converted into parent space.
  const parent=layer(p,'null',0,{rz:90,three:true}),child=layer(p,'shape',0,{parent:parent.id,rz:20,three:true})
  p.layers=[parent,child]
  const nested=positionGizmo(sceneAt(p,0),child,1,false,'global')
  close(nested.list[0].vec,[0,-1,0],.0001)
})
test('new layers default to 2D except particles/camera/light and 3D gizmo emits faceted cone meshes',()=>{
  const p=empty()
  for(const t of ['text','shape','null','image','video','comp','adjust','audio']){
    assert.equal(layer(p,t).three,false,`${t} should default to 2D`)
  }
  for(const t of ['particles','camera','light']){
    assert.equal(layer(p,t).three,true,`${t} should default to 3D`)
  }
  const l=layer(p,'shape',0,{x:960,y:540,z:0,rx:18,ry:-24,three:true})
  p.layers=[l]
  const g=positionGizmo(sceneAt(p,0),l,1,false,'local')
  assert.equal(g.list.length,3)
  assert.equal(g.planes.length,3)
  for(const a of g.list){
    assert.ok(a.mesh && Array.isArray(a.mesh.faces) && a.mesh.faces.length===10,`${a.key} should have 10-sided 3D cone mesh`)
  }
})
test('edge-on rotation rings keep a visible drag plane that matches their arc direction',()=>{
  const p=empty(),l=layer(p,'shape',0,{x:960,y:540,z:0,three:true});p.layers=[l]
  for(const top of [false,true]){
    const g=positionGizmo(sceneAt(p,0),l,.5,top,'local')
    assert.equal(g.rings.length,3)
    for(const ring of g.rings){
      const det=ring.A[0]*ring.B[1]-ring.A[1]*ring.B[0]
      const mag=Math.hypot(...ring.A)*Math.hypot(...ring.B)
      assert.equal(ring.degenerate,false,`${ring.prop} ring has a visible drag plane (top=${top})`)
      assert.ok(Math.abs(det)>mag*.35,`${ring.prop} ring drag basis stays usable (top=${top})`)
    }
    if(!top){
      const rx=g.rings.find(r=>r.prop==='rx'),ry=g.rings.find(r=>r.prop==='ry'),rz=g.rings.find(r=>r.prop==='rz')
      assert.ok(rx.A[1]<0&&rx.B[0]<0&&rx.B[1]>0,'RX ring sweeps from visual +Y up toward visual +Z down-left')
      assert.ok(ry.A[0]<0&&ry.A[1]>0&&ry.B[0]>0&&Math.abs(ry.B[1])<1e-6,'RY ring sweeps from visual +Z down-left toward +X right')
      assert.ok(rz.A[0]>0&&Math.abs(rz.A[1])<1e-6&&rz.B[1]<0,'RZ ring sweeps from +X right toward visual +Y up')
      assert.deepEqual([rx.sign,ry.sign,rz.sign],[1,-1,-1])
    }else{
      const rz=g.rings.find(r=>r.prop==='rz')
      assert.ok(rz.A[0]>0&&Math.abs(rz.A[1])<1e-6&&rz.B[0]>0&&rz.B[1]<0,'top-view RZ ring keeps its visible diagonal drag plane')
      assert.deepEqual(g.rings.map(r=>r.sign),[1,1,1])
    }
  }
})
test('rotation rings compose in local or global space near the current Euler branch',()=>{
  const R0=rotate(30,-26,8)
  const local=rotateEuler(30,-26,8,2,20,'local',null,[30,-26,8])
  close(rotate(...local),mul(R0,rotate(0,0,20)),.0005)
  const global=rotateEuler(30,-26,8,2,20,'global',[0,0,1],[30,-26,8])
  close(rotate(...global),mul(rotate(0,0,20),R0),.0005)
  const wrapped=rotateEuler(0,0,170,2,30,'local',null,[0,0,170])
  assert.ok(Math.abs(wrapped[2]-200)<.001,'Euler output stays continuous across 180°: '+wrapped[2])
  const yGlobal=rotateEuler(12,0,-8,1,35,'global',[0,1,0],[12,0,-8])
  close(rotate(...yGlobal),mul(rotate(0,35,0),rotate(12,0,-8)),.0005)
})

import {gridPivot,offsetPivot} from '../src/pivot.mjs'
test('All nine anchors with keyframed motion preserve bezier trajectory, child and two-node target under a transformed parent',()=>{
  const {p,l,child,cam}=scene()
  cam.nodeMode='two';cam.target=l.id
  l.scaleX=153;l.scaleY=74
  key(l,'position',0,[423,630,240]);key(l,'position',30,[940,420,-70])
  l.k.position[0].h={0:[.1,300,.78,-11]}
  const at=f=>{const s=sceneAt(p,f);return [...s.info(s.map.get(l.id)).mat,...s.world(child.id),...s.poi]}
  const times=[0,3,9.4,15,24,30,45],before=times.map(at)
  for(let n=0;n<9;n++){
    const pt=gridPivot(n,l)
    assert.equal(offsetPivot(p,l,sceneAt(p,14),pt,14,false,true),true)
    assert.deepEqual([l.ax,l.ay],pt)
    assert.equal(l.k.position.length,2)
    times.forEach((f,i)=>close(at(f),before[i]))
  }
  const restored=normalize(JSON.parse(JSON.stringify(p)))
  close(sceneAt(restored,4).poi,sceneAt(p,4).poi)
})
test('Pivot tools respect auto key, drive from an expression, and support moving the artwork instead',()=>{
  const {p,l}=scene(),f=15
  const at=()=>{const s=sceneAt(p,f);return s.info(s.map.get(l.id)).mat}
  key(l,'ry',0,-29);key(l,'ry',30,38)
  const base=at()
  offsetPivot(p,l,sceneAt(p,f),[22,77],f,true,true)
  assert.equal(l.k.position.length,1)
  assert.equal(l.k.ax[0].v,22)
  close(at(),base)
  l.expr.position='[140, 270, 33]'
  const current=at()
  offsetPivot(p,l,sceneAt(p,f),[-22,77],f,false,true)
  close(at(),current)
  offsetPivot(p,l,sceneAt(p,f),[-3,0],f,false,false)
  assert.notDeepEqual(at(),current)
})

