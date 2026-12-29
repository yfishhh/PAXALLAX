import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,sceneAt,layer,normalize,setParent,canParent,resizeProject,reframeProject} from '../src/project.mjs'
import {key,LINEAR} from '../src/keyframes.mjs'
import {pos} from '../src/math.mjs'
import {railAt,railTiming,railPoint,railTable,splitRail,activeCamera,switchCamera,moveKnot,cleanCuts,drift,intersectRail} from '../src/cine.mjs'
import {response,addLink,removeControl} from '../src/links.mjs'
import {pathMap,pathPose,attachPath,followAllowed,morphPaths,flatten} from '../src/path-flow.mjs'
import {combineShapes,matchMorph,animateVector,reverseContour} from '../src/vector-ops.mjs'
import {shapePaths} from '../src/shape-style.mjs'
import {captureLayers,planLayerPaste} from '../src/layer-clipboard.mjs'
import {createShot,insertShot,planShot,shotFields,shotLength,renderSnapshot} from '../src/shot.mjs'
import {precompose,related,compView,childFrame} from '../src/comps.mjs'
import {holdCuts} from '../src/ahead-plan.mjs'
import {impact,affected} from '../src/preview-impact.mjs'

const make=(v={})=>({...empty(),width:960,height:540,frames:180,fps:30,bpm:120,title:'MIRROR',...v})
const add=(p,type,params={},start=0)=>{
  const l=layer(p,type,start,params)
  p.layers.push(l)
  return l
}
const trip=doc=>normalize(JSON.parse(JSON.stringify(doc)))
function near(actual,want,eps=1e-4){
  if(Array.isArray(want)){assert.equal(actual.length,want.length);want.forEach((v,i)=>near(actual[i],v,eps));return}
  assert.ok(Math.abs(actual-want)<=eps,actual+' vs '+want)
}
const rail=()=>[{p:[0,0,0]},{p:[45,80,210]},{p:[250,165,80]},{p:[495,130,300]}]
const line=[-120,0,0,0,0,0,120,0,0,0,0,0]
const control=(p,props={})=>add(p,'null',{controls:[{name:'Impact',prop:'ctl_impact'}],ctl_impact:0,...props})
const bind=(l,ctrl,prop,a,b,mode='set')=>{
  assert.ok(addLink(l,ctrl.id,'ctl_impact',prop))
  Object.assign(l.links.at(-1),{a,b,mode})
}

test('3.2 · split a 3D Bezier rail without changing its shape or neighboring tangents',()=>{
  const origin=rail(),points=structuredClone(origin)
  splitRail(points,1,.4)
  for(let i=0;i<=20;i++){
    const t=i/20
    near(railPoint(origin,1,t),t<.4?railPoint(points,1,t/.4):railPoint(points,2,(t-.4)/.6))
    near(railPoint(origin,0,t),railPoint(points,0,t))
    near(railPoint(origin,2,t),railPoint(points,3,t))
  }
  const p=structuredClone(points[1])
  moveKnot(points,1,'p',p.p.map(n=>n+10))
  for(const k of ['in','out'])near(points[1][k],p[k].map(n=>n+10))
  const before=points[1].out
  moveKnot(points,1,'in',[0,0,0],true)
  near(points[1].out,before)
})
test('3.2 · rail travel is proportional to arc length and safe on coincident knots',()=>{
  const points=rail(),samples=Array.from({length:21},(_,i)=>railAt(points,5*i))
  const distance=railTable(points).length/20
  near(samples[0],points[0].p);near(samples.at(-1),points.at(-1).p)
  for(let i=1;i<samples.length;i++)near(Math.hypot(...samples[i].map((n,k)=>n-samples[i-1][k])),distance,distance*.07)
  near(railAt([{p:[5,1,3]},{p:[5,1,3]}],30),[5,1,3])
})
test('3.2 · camera follows a parent, rides a rail and focuses independently from the look target',()=>{
  const p=make(),c=add(p,'camera',{nodeMode:'two',dof:true,focusOffset:15,rail:{points:rail()}})
  const rig=add(p,'null',{three:true}),look=add(p,'null',{three:true}),face=add(p,'shape',{three:true,z:75,x:320})
  c.target=look.id;c.focusTarget=face.id
  const start=sceneAt(p,0).eye
  assert.ok(setParent(p,c,rig.id,0));near(sceneAt(p,0).eye,start)
  key(rig,'x',0,480,LINEAR);key(rig,'x',120,580,LINEAR)
  railTiming(c,0,120,false)
  const s=sceneAt(trip(p),120)
  near(pos(s.eye),[c.x+595,c.y+130,c.z+300])
  near(s.poi,pos(s.world(look.id)))
  near(s.focus,pos(s.view,...pos(s.world(face.id)))[2]+15)
  c.railEase=500
  assert.ok(sceneAt(p,80).camera._travel<sceneAt(p,80).camera.travel)
  const a=sceneAt(p,70)
  const hit=intersectRail(a,a.view,[p.width/2,p.height/2],2,100)
  near(hit,[0,0,100])
})
test('3.2 · deterministic shoulder, breathing and shake bypass static holds even without authored keys',()=>{
  const p=make(),c=add(p,'camera')
  add(p,'shape',{three:true})
  assert.deepEqual(holdCuts(p),[0,p.frames])
  for(const prop of ['handheld','breathing','shakeAmount']){
    c[prop]=12
    const a=sceneAt(p,15).eye,b=sceneAt(trip(p),15).eye
    near(a,b)
    assert.notDeepEqual(sceneAt(p,30).eye,a)
    assert.equal(holdCuts(p),null)
    assert.deepEqual(drift(a,c,12,30),drift(a,c,12,30))
    c[prop]=0
  }
})
test('3.2 · cuts follow timebase and fallback at hidden, trimmed or missing cameras',()=>{
  const p=make(),a=add(p,'camera'),b=add(p,'camera',{focal:65})
  switchCamera(p,10,b.id);switchCamera(p,40,'')
  assert.deepEqual(holdCuts(p),[0,10,40,180])
  assert.equal(activeCamera(p,9),a);assert.equal(activeCamera(p,10),b)
  assert.equal(sceneAt(p,39.5).camera.id,b.id)
  assert.equal(sceneAt(p,40).camera.id,a.id)
  b.hidden=true
  assert.equal(activeCamera(p,15),a)
  assert.throws(()=>switchCamera(p,15,b.id))
  b.hidden=false;resizeProject(p,960,540,60,360)
  assert.deepEqual(p.cameraCuts.map(c=>c.f),[20,80])
  p.layers.pop();cleanCuts(p)
  assert.ok(!p.cameraCuts.some(c=>c.id===b.id))
})
test('3.2 · cutting a nested composition keeps the active shot before its first visible cut',()=>{
  const p=make(),a=add(p,'camera',{},12),b=add(p,'camera',{},8)
  switchCamera(p,10,b.id);switchCamera(p,29,a.id)
  b.start=14
  const comp=precompose(p,[a.id,b.id],{name:'Trimmed'})
  const child=compView(trip(p),comp.compId)
  assert.deepEqual(child.cameraCuts.map(c=>c.f),[0,17])
  assert.equal(activeCamera(child,3).id,b.id)
  assert.equal(activeCamera(child,17).id,a.id)
  assert.equal(p.cameraCuts,undefined)
})

test('3.2 · one null can parent a camera while its keyed slider drives a lens, tracking and particles',()=>{
  const p=make(),ctrl=control(p,{three:true}),cam=add(p,'camera'),text=add(p,'text'),field=add(p,'particles')
  const old=sceneAt(p,0).eye
  assert.ok(setParent(p,cam,ctrl.id,0))
  key(ctrl,'ctl_impact',0,0,LINEAR);key(ctrl,'ctl_impact',100,100,LINEAR)
  bind(cam,ctrl,'focal',20,80)
  bind(text,ctrl,'tracking',0,40,'add')
  bind(field,ctrl,'count',100,900)
  bind(field,ctrl,'particleSize',100,200,'multiply')
  assert.equal(addLink(cam,ctrl.id,'ctl_impact','focal'),false)
  assert.equal(addLink(ctrl,ctrl.id,'ctl_impact','scale'),false)
  assert.equal(addLink(text,ctrl.id,'ctl_impact','z'),false)
  assert.equal(addLink(text,ctrl.id,'ctl_impact','ctl_impact'),false)
  const s=sceneAt(trip(p),50)
  near(s.eye,old);near(s.camera.focal,50)
  near(s.map.get(text.id).tracking,text.tracking+20)
  near(s.map.get(field.id).count,500);near(s.map.get(field.id).particleSize,field.particleSize*1.5)
  ctrl.hidden=true;near(sceneAt(p,50).camera.focal,cam.focal)
  ctrl.hidden=false;ctrl.controls[0].enabled=false
  near(sceneAt(p,50).camera.focal,cam.focal)
  removeControl(p,ctrl,'ctl_impact')
  assert.ok(p.layers.every(l=>!l.links));assert.equal(ctrl.k.ctl_impact,undefined)
  assert.equal(cam.parent,ctrl.id)
})
test('3.2 · stagger, reverse, threshold and eased response stay within the selected input interval',()=>{
  const b={a:15,b:-5,start:20,end:70}
  near(response(0,b),15);near(response(20,b),15);near(response(100,b),-5)
  for(const [curve,v] of [['smooth',5],['linear',5],['in',10],['out',0],['step',-5]])near(response(45,{...b,curve}),v)
  near(response(44.9,{...b,curve:'step'}),15)
})
test('3.2 · controller edits invalidate dependents including a hidden guide and its visible text',()=>{
  const p=make(),ctrl=control(p),guide=add(p,'shape',{hidden:true}),t=add(p,'text')
  bind(guide,ctrl,'x',10,90)
  attachPath(t,guide,'glyph',[t.x,t.y,0])
  const q=structuredClone(p)
  q.layers[0].ctl_impact=78
  const out=impact(p,q)
  for(const l of [ctrl,guide,t])assert.ok(out.changed.includes(l.id),l.type)
  assert.ok(affected(out.ranges,82))
})
test('3.2 · paste reconnects parent, focus, path and multiple bindings to the new layers only',()=>{
  const p=make(),ctrl=control(p,{three:true}),cam=add(p,'camera'),guide=add(p,'shape'),title=add(p,'text')
  cam.focusTarget=title.id
  setParent(p,cam,ctrl.id,0);bind(cam,ctrl,'focal',35,55);bind(title,ctrl,'tracking',0,10)
  attachPath(title,guide,'glyph',[title.x,title.y,0])
  const clip=captureLayers({p,selected:cam.id,layerIds:p.layers.map(t=>t.id)})
  const {copies:[c,b,g,t]}=planLayerPaste(clip,{p,frame:20})
  assert.equal(t.links[0].source,c.id);assert.equal(b.links[0].source,c.id)
  assert.equal(b.parent,c.id);assert.equal(b.focusTarget,t.id);assert.equal(t.pathFollow.source,g.id)
  assert.notEqual(t.id,title.id);assert.equal(t.start,20)
  assert.deepEqual(new Set(related(p,[cam.id])),new Set(p.layers.map(l=>l.id)))
})
test('3.2 · mixed parent/path cycles cannot be authored or loaded, even through intermediate layers',()=>{
  const p=make(),guide=add(p,'shape'),joint=add(p,'null'),t=add(p,'shape')
  assert.ok(setParent(p,joint,t.id,0))
  attachPath(t,guide,'layer',[t.x,t.y,0])
  assert.ok(!canParent(p,guide,joint.id))
  assert.ok(!followAllowed(p,guide,joint.id))
  guide.parent=joint.id
  assert.throws(()=>trip(p),/互相引用/)
  guide.parent='';p.layers.shift()
  assert.equal(trip(p).layers[1].pathFollow,undefined)
})

import {particlesAt} from '../src/particle-field.mjs'
const area=path=>{
  const pts=flatten(path)
  return Math.abs(pts.slice(1).reduce((s,[x,y],i)=>s+pts[i][0]*y-pts[i][1]*x,0)/2)
}
test('3.2 · Boolean operations in projected space preserve source layers and contour holes on roundtrip',()=>{
  const p=make(),a=add(p,'shape',{w:120,h:100,x:360,y:150}),b=add(p,'shape',{w:120,h:100,x:400,y:150})
  const before=JSON.stringify(p)
  for(const [op,expected] of [['union',16000],['intersection',8000],['difference',4000],['xor',8000]]){
    const result=combineShapes(sceneAt(p,0),[a,b],op)
    near(result.path.reduce((s,path)=>s+area(path),0),expected,.01)
    assert.deepEqual(trip({...p,layers:[result]}).layers[0].path,result.path)
  }
  assert.equal(JSON.stringify(p),before)
  Object.assign(a,{w:60,h:60,x:400})
  const hole=combineShapes(sceneAt(p,0),[a,b],'difference')
  assert.equal(hole.path.length,2);assert.equal(hole.winding,'evenodd')
  near(Math.abs(area(hole.path[0])-area(hole.path[1])),8400,.01)
  assert.throws(()=>combineShapes(sceneAt(p,0),[b,a],'difference'),/为空/)
  a.locked=true
  assert.throws(()=>combineShapes(sceneAt(p,0),[a,b],'union'),/未锁定/)
})
test('3.2 · morph matches contour density, winding, open ends and a changing number of holes',()=>{
  const p=make(),a=add(p,'shape',{w:140,h:120,shape:'ellipse'}),b=add(p,'shape',{w:260,h:260,shape:'star',sides:8})
  const src=shapePaths(a),dest=shapePaths(b)
  const shape=matchMorph(src,dest)
  assert.equal(shape.a[0].length,shape.b[0].length)
  near(area(shape.a[0]),area(src[0]),65)
  const same=matchMorph(src,[reverseContour(src[0])])
  near(same.a[0],same.b[0],.0001)
  const morph=matchMorph(src,shapePaths({...b,shape:'ring'}))
  assert.equal(morph.a.length,2)
  assert.equal(area(morph.a[1]),0)
  Object.assign(a,{morph,morphAmount:50})
  const result=morphPaths(a)
  near(shapePaths(sceneAt(trip(p),0).map.get(a.id)),result)
  const open=matchMorph([line],[[-100,20,0,0,0,0,0,-20,-30,0,30,0,105,40,0,0,0,0]],{open:true,fit:false})
  assert.equal(open.a[0].length,18)
  near(pathMap(open.a[0],true).length,240)
  near(open.b[0].slice(0,2),[-100,20])
})
test('3.2 · stroke trim and flowing dashes create real keyframes with finite geometry',()=>{
  const p=make(),l=add(p,'shape',{shape:'path',path:[line],openPath:true,stroke:0})
  animateVector(l,'trimB',10,70);animateVector(l,'dashOffset',20,120)
  const result=trip(p).layers[0]
  assert.ok(result.hollow&&result.dash>0&&result.stroke>0)
  near(result.k.trimB.map(k=>k.v),[0,100])
  near(result.k.dashOffset.map(k=>k.v),[0,-6*(l.dash+l.gap)])
  assert.throws(()=>animateVector(l,'trimB',20,20))
})
test('3.2 · open path follows a hidden oriented guide, supports normal and transform offsets',()=>{
  const p=make(),g=add(p,'shape',{shape:'path',path:[line],openPath:true,x:330,y:200,rz:90,hidden:true}),t=add(p,'text')
  attachPath(t,g,'layer',[t.x,t.y,0],25)
  t.followNormal=12
  near(pos(sceneAt(p,0).world(t.id)),[318,140,0])
  t.x+=35
  near(pos(sceneAt(p,0).world(t.id)),[353,140,0])
  t.followProgress=150
  near(pos(sceneAt(p,0).world(t.id)),[353,320,0])
  const tab=pathMap(line,true)
  assert.deepEqual(pathPose(tab,-10,5),{x:-120,y:5,angle:0})
  assert.deepEqual(pathPose(tab,200,5),{x:120,y:5,angle:0})
  reframeProject(p,1160,640)
  near(pos(sceneAt(p,0).world(t.id)),[453,370,0])
})
test('3.2 · path text and particles retain depth on demand, including lazy scenes with inactive layers',()=>{
  const p=make(),g=add(p,'shape',{shape:'path',path:[line],openPath:true,hidden:true})
  const text=add(p,'text'),field=add(p,'particles',{count:9,three:true,wind:0,flow:0,pNoise:0,pOrbit:0})
  attachPath(text,g,'glyph',[text.x,text.y,0]);attachPath(field,g,'emit',[field.x,field.y,0])
  Object.assign(field.pathFollow,{fit:true,depth:true})
  for(let i=0;i<36;i++)add(p,'shape',{hidden:true})
  const a=sceneAt(trip(p),0,undefined,null,null,null,true)
  const particle=a.lookup(field.id)
  assert.equal(a.lookup(text.id)._pathRun.length,240)
  const dots=particlesAt(particle,0,p,0)
  assert.equal(dots.length,9)
  near(dots.map(d=>d.x),[-120,-90,-60,-30,0,30,60,90,120])
  assert.ok(dots.some(d=>d.z>0)&&dots.some(d=>d.z<0))
  field.pathFollow.depth=false
  assert.ok(particlesAt(sceneAt(p,0).map.get(field.id),0,p,0).every(d=>d.z===0))
})

test('3.2 · template slots preserve linked expressions, camera cuts and nested timing in independent copies',()=>{
  const p=make({frames:120,bpm:100})
  const title=add(p,'text',{text:'ORBIT',expr:{rz:'time * 12'}}),ctrl=control(p)
  bind(title,ctrl,'tracking',0,36)
  const child=precompose(p,[title.id,ctrl.id],{name:'Lettering',trim:false})
  const first=add(p,'camera'),next=add(p,'camera',{rail:{points:rail()}})
  switchCamera(p,10,next.id)
  const original=JSON.stringify(p),shot=trip(createShot(p,null,'Pan')),other=make({frames:40,bpm:120})
  assert.equal(JSON.stringify(p),original)
  const [field]=shotFields(shot)
  const plan=planShot(other,shot,{start:8,mode:'bpm',fields:{[field.slot]:'New'}})
  const copy=planShot(other,shot,{start:120,mode:'beats',beats:8})
  insertShot(other,plan)
  insertShot(other,copy)
  assert.equal(plan.frames,100)
  assert.equal(copy.frames,120)
  assert.equal(other.frames,240)
  assert.equal(shotLength({...other,fps:60},shot,'original',0),240)
  assert.equal(childFrame(other,plan.wrapper,107,true),119)
  const placed=trip(other),view=compView(placed,plan.wrapper.compId),peer=compView(placed,copy.wrapper.compId)
  assert.notEqual(view.layers[0].compId,peer.layers[0].compId)
  assert.notEqual(view.layers[0].compId,child.compId)
  assert.equal(activeCamera(view,11).id,next.id)
  assert.equal(activeCamera(peer,9).id,first.id)
  const content=compView(placed,view.layers[0].compId)
  assert.equal(content.layers[0].text,'New')
  assert.equal(content.layers[0].links[0].source,content.layers[1].id)
  assert.equal(content.layers[0].expr.rz,'time * 12')
  assert.equal(compView(placed,peer.layers[0].compId).layers[0].text,'ORBIT')
  assert.throws(()=>shotLength(other,shot,'beats',0))
})
test('3.2 · snapshots keep referenced assets only and map replacements by type without mutating originals',()=>{
  const p=make(),asset={id:'file',type:'image',name:'sky.png',path:'old'},unused={...asset,id:'skip'}
  p.assets=[asset,unused]
  const hero=add(p,'image',{asset:'file',w:370,h:200}),field=add(p,'particles',{particle:'image',particleAsset:'file'})
  const excluded=add(p,'text',{text:'Not included'})
  precompose(p,[excluded.id],{name:'Unused'})
  const before=JSON.stringify(p)
  const shot=createShot(p,[hero.id,field.id],'Still',false)
  assert.deepEqual(shot.assets,[asset]);assert.equal(Object.keys(shot.comps).length,0)
  assert.equal(renderSnapshot(p).assets.length,1)
  const other=make({assets:[{...asset,id:'new',path:'new'}]})
  const plan=planShot(other,shot,{replace:{file:'new'}}),result=plan.comps[plan.wrapper.compId]
  assert.equal(result.layers[0].asset,'new');assert.equal(result.layers[1].particleAsset,'new')
  assert.equal(plan.assets.length,0)
  assert.equal(JSON.stringify(p),before)
  assert.throws(()=>planShot(other,shot,{replace:{file:'none'}}))
})
test('3.2 · invalid rail, slider, guide, cut and morph data fail before playback',()=>{
  for(const [type,extra] of [
    ['camera',{rail:{points:[{p:[1,2]}]}}],
    ['null',{controls:[{name:'A',prop:'bad'}]}],
    ['text',{links:[{source:'id',control:'ctl_aaab',prop:'x',start:30,end:5,mode:'set',curve:'linear',a:0,b:5}]}],
    ['shape',{morph:{a:[line],b:[[0]]},morphAmount:25}],
    ['text',{pathFollow:{source:'oops',origin:[]}}]
  ]){
    const p=make()
    add(p,type,extra)
    assert.throws(()=>trip(p))
  }
  assert.throws(()=>trip(make({cameraCuts:[{id:'broken',f:1.9}]})))
})
