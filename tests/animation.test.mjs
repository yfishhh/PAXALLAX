import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {id,empty,layer,sceneAt,key,setParent,canParent,resizeProject,normalize,value,setValue,toggleKey,bakeGravity,applyShot} from '../src/project.mjs'
import {vectors,sample,speedAt,handles,setSpeed,setHandle,indexAt,part,setMode,modeOf,SMOOTH,LINEAR,putKey,evaluateTrack,unifyVectors,splitVectors} from '../src/keyframes.mjs'
import {newMask,makePath,segments,subdivide,cubicPoint,changeTopology,removeMask,setVertex,nearestParameter} from '../src/mask-path.mjs'
import {pos,easePresets,clamp,localFromScreen} from '../src/math.mjs'
function near(a,b,epsilon=1e-6){
  if(Array.isArray(a)){
    assert.equal(a.length,b.length)
    a.forEach((x,i)=>near(x,b[i],epsilon))
  }else assert.ok(Math.abs(a-b)<=epsilon,'difference '+a+' vs '+b)
}
test('edits on one axis create a single grouped key at that frame; remove final key preserves all values',()=>{
  const p=empty(),l=layer(p,'text')
  toggleKey(l,'x',0);setValue(l,'x',31,800);setValue(l,'z',31,220);setValue(l,'y',31,690)
  assert.deepEqual(Object.keys(l.k),['position'])
  assert.deepEqual(l.k.position.map(k=>k.v),[[960,540,0],[800,690,220]])
  near(value(l,'position',15.5),[880,615,110])
  toggleKey(l,'z',0);toggleKey(l,'position',31)
  assert.deepEqual(l.k,{})
  near([l.x,l.y,l.z],[800,690,220])
})
test('unifying disjoint legacy tracks preserves continuous, overshoot and hold channels independently',()=>{
  const p={...empty(),version:1},l=layer(p,'null')
  delete l.masks
  p.layers=[l]
  for(const [axis,points] of Object.entries({x:[[0,0,'缓入缓出'],[41,55,'过冲'],[110,-45]],y:[[8,32,'保持'],[60,-67,'缓入'],[75,12]],z:[[30,-50,'缓出'],[130,70]]})){
    for(const [f,v,curve] of points)putKey(l,axis,f,v,easePresets[curve])
  }
  const old=structuredClone(l.k)
  normalize(p)
  assert.equal(p.version,2)
  assert.deepEqual(l.k.position.map(k=>k.f),[0,8,30,41,60,75,110,130])
  for(let f=-1;f<=132;f+=.23){
    near(value(l,'position',f),['x','y','z'].map(axis=>evaluateTrack(old[axis],f)),.000005)
  }
  splitVectors(l);unifyVectors(l)
  for(let f=0;f<130;f+=.78)near(value(l,'position',f),['x','y','z'].map(axis=>evaluateTrack(old[axis],f)),.000005)
  const reopened=normalize(JSON.parse(JSON.stringify(p)))
  for(let f=0;f<130;f++)near(value(reopened.layers[0],'position',f),value(l,'position',f))
})
test('subdivision preserves the pre-insertion curve and untouched axes',()=>{
  const p=empty(),l=layer(p,'shape')
  key(l,'position',0,[20,50,-5],easePresets['过冲']);key(l,'position',60,[940,730,1000])
  const old=structuredClone(l)
  toggleKey(l,'position',25)
  for(let t=0;t<=60;t+=.125)near(value(l,'position',t),value(old,'position',t),.00001)
  setValue(l,'x',45,630)
  for(let t=0;t<=60;t+=.25)near(value(l,'position',t).slice(1),value(old,'position',t).slice(1),.00001)
})
test('linked speed is vector magnitude in px/s; graph edits control actual derivatives at both endpoints',()=>{
  const a={v:[0,0,0],e:LINEAR,f:0},b={v:[3,4,12],e:LINEAR,f:60}
  near(speedAt(a,b,-1,.7,30),6.5)
  setSpeed(a,b,-1,false,.31,27,30)
  setSpeed(a,b,-1,true,.44,15,30)
  near(speedAt(a,b,-1,0,30),27);near(speedAt(a,b,-1,1,30),15)
  near(speedAt(a,b,0,0,30),27*3/13)
  setSpeed(a,b,2,false,.3,-80,30)
  near(speedAt(a,b,2,0,30),-80)
  const t=.68,step=.000001
  for(let i=0;i<3;i++)near(speedAt(a,b,i,t,30),(sample(a,b,i,t+step)-sample(a,b,i,t-step))/(4*step),.0001)
  const u={f:0,v:100,e:SMOOTH},v={f:30,v:100,e:SMOOTH}
  setHandle(u,v,0,false,.33,100)
  assert.ok(sample(u,v,0,.5)>100)
  const ks=[u,v]
  setMode(ks,0,'hold');assert.equal(sample(u,v,0,.8),100);assert.equal(speedAt(u,v,0,.3,30),0)
  setMode(ks,0,'linear');v.v=250;near(sample(u,v,0,.25),137.5)
  setMode(ks,0,'ease');near(speedAt(u,v,0,0,30),0)
})
test('two-node tracking, manual POI animation, focus lock, parenting and perspective inverse',()=>{
  const p=empty(),cam=layer(p,'camera',0,{nodeMode:'two',dof:true,aperture:44,focusLock:true,x:190}),obj=layer(p,'shape',0,{x:750,y:780,z:250,rx:21,ry:30,three:true}),rig=layer(p,'null',0,{three:true})
  p.layers=[cam,rig,obj]
  cam.target=obj.id
  let s=sceneAt(p,0)
  near(s.info(obj).project(0,0).slice(0,2),[960,540])
  near(s.focus,Math.hypot(cam.x-obj.x,cam.y-obj.y,cam.z-obj.z));near(s.aperture,44)
  cam.nodeMode='one';cam.focus=748
  s=sceneAt(p,0);near(s.focus,748);assert.equal(s.poi,null)
  assert.ok(s.info(obj).project(0,0)[0]>1100)
  cam.target='';cam.nodeMode='two'
  key(cam,'poi',0,[960,540,0]);key(cam,'poiX',60,1200)
  near(sceneAt(p,30).poi,[1080,540,0])
  setParent(p,cam,rig.id,0);rig.ry=34
  s=sceneAt(p,30)
  const info=s.info(obj)
  for(const [x,y] of [[4,20],[-121,33],[23,234],[-32,-43]]){
    const [u,v,z]=info.project(x,y)
    near(localFromScreen(info.mat,p,info.zoom,u,v),[x,y])
    const iz=info.inverseDepth
    near(iz[0]*(u/p.width-.5)+iz[1]*(v/p.height-.5)+iz[2],1/z,1e-9)
  }
  resizeProject(p,1280,720,60,900)
  near(cam.k.poi.map(k=>k.f),[0,120]);near(cam.k.poi[0].v,[640,360,0])
  normalize(JSON.parse(JSON.stringify(p)))
})
test('mask vertex subdivision preserves geometry and animation on closed and open edges',()=>{
  const p=empty(),l=layer(p,'shape'),a=makePath([-120,-85],[120,85],true),b=makePath([-180,-33],[120,55])
  p.layers=[l]
  const id=newMask(l,a),prop=id+'_path'
  key(l,prop,0,a);key(l,prop,60,b);toggleKey(l,prop,23)
  const before=structuredClone(l)
  changeTopology(l,id,3,false,.37)
  for(const f of [0,8,23,38,49,60]){
    const orig=value(before,prop,f),path=value(l,prop,f)
    near(path,subdivide(orig,3,.37),.0001)
    for(let t=0;t<1;t+=.01){
      const seg=segments(orig)[3],u=cubicPoint(seg,t),v=cubicPoint(segments(path)[t<.37?3:4],t<.37?t/.37:(t-.37)/.63)
      near(u,v,.0001)
    }
  }
  assert.ok(normalize(JSON.parse(JSON.stringify(p))))
  assert.equal(l.k[prop][0].v.length,30)
  removeMask(l,id)
  assert.equal(l.masks.length,0);assert.equal(l.k[prop],undefined);assert.equal(l[prop],undefined)
})
test('legacy geometry and invalid animation inputs are checked before loading',()=>{
  const p=empty(),l=layer(p,'shape');p.layers=[l]
  key(l,'position',0,[1,2,3]);key(l,'position',30,[5,7,9])
  const bad=structuredClone(p)
  bad.layers[0].k.position[0].v=[1,2]
  assert.throws(()=>normalize(bad))
  const m=newMask(l,makePath([0,0],[100,100]))
  l[m+'_path'].push(9);assert.throws(()=>normalize(p))
})


test('orbit follows an offset or moving target through a camera parent, preserving the lens and look direction',()=>{
  for(const attached of [false,true]){
    const p=empty(),parent=layer(p,'null'),target=layer(p,'shape')
    const c=layer(p,'camera',0,{nodeMode:'two',x:210,y:640,z:270,poiX:530,poiY:325,poiZ:1200,focusLock:true})
    p.layers=[c,parent,target]
    assert.ok(setParent(p,c,parent.id,0))
    parent.x+=85;parent.ry=7
    if(attached){
      c.target=target.id
      key(target,'position',0,[540,455,1300]);key(target,'position',19,[820,280,1250]);key(target,'position',45,[1120,450,1180])
    }else{
      key(c,'poi',0,[530,325,1200]);key(c,'poi',45,[730,225,1560])
    }
    const before=sceneAt(p,0),initial=pos(before.eye)
    assert.ok(applyShot(p,c,0,'orbit',1.5,155,true))
    near(pos(sceneAt(p,0).eye),initial,.0001)
    assert.equal(c.k.ry,undefined)
    for(const k of c.k.position){
      const s=sceneAt(p,k.f)
      near(s.focus,before.focus,.001)
      near(pos(s.view,...s.poi),[0,0,s.focus],.001)
    }
    if(attached)assert.ok(c.k.position.some(k=>k.f===19))
  }
})
test('a rolled single-node camera orbits the point on its optical axis',()=>{
  const p=empty(),c=layer(p,'camera',0,{x:124,y:433,z:-250,rx:19,ry:-54,rz:25,focus:860})
  p.layers=[c]
  const aim=pos(sceneAt(p,0).eye,0,0,860)
  applyShot(p,c,0,'orbit',1,95)
  for(const k of c.k.position)near(pos(sceneAt(p,k.f).eye,0,0,860),aim,.002)
})

