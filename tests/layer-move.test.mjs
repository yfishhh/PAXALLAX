import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,sceneAt,value,key} from '../src/project.mjs'
import {pos} from '../src/math.mjs'
import {dragLayers,slidePlan,positionPlan,stackMove} from '../src/layer-move.mjs'
function example(){
  const p={...empty(),frames:120,markers:[36]}
  p.layers='abcde'.split('').map((id,i)=>layer(p,'shape',5+i*10,{id,end:35+i*10,x:100+i*40,y:170+i*5}))
  return p
}
function draft(p,plan){return {...p,layers:p.layers.map(l=>plan.clones.get(l.id)?.(l)||l)}}
const ids=p=>p.map(l=>l.id).join('')
test('move a non-contiguous stack as one stable block at both ends, leaving unselected rows in order',()=>{
  const p=example(),chosen=['d','b']
  assert.equal(ids(stackMove(p,chosen,'d',0)),'bdace')
  assert.equal(ids(stackMove(p,chosen,'b',4)),'acebd')
  assert.equal(ids(stackMove(p,chosen,'b',3)),'acbde')
  assert.equal(stackMove(p,chosen,'b',1),null)
  assert.equal(ids(stackMove(p,chosen,'e',0)),'eabcd')
  p.layers[1].locked=true
  assert.equal(ids(dragLayers(p,chosen,'d')),'d')
  assert.equal(stackMove(p,chosen,'b',4),null)
  assert.equal(ids(p.layers),'abcde')
})
test('clip slide clamps by the whole selection, excludes its own stops, moves keys and manual slow picks exactly once',()=>{
  const p=example(),[a,b,c,d,e]=p.layers
  key(a,'x',10,3);key(e,'opacity',65,33)
  a.slowSpan={start:5,end:35}
  a.fx=[{type:'flowSlow',framePicks:{9:2}}]
  b.locked=true
  const plan=slidePlan(p,dragLayers(p,['a','b','e'],'e'),100,false)
  assert.deepEqual([plan.lo,plan.hi],[-5,45])
  assert.equal(plan.delta(-25,1,false),-5)
  assert.equal(plan.delta(80,1,true),45)
  assert.equal(plan.delta(4,1,true),1)
  assert.equal(plan.delta(4,1,false),4)
  const q=draft(p,plan)
  plan.apply(q,12)
  assert.deepEqual(q.layers.map(l=>l.start),[17,15,25,35,57])
  assert.equal(q.layers[0].k.position[0].f,22)
  assert.equal(q.layers[0].origin,a.origin+12)
  assert.equal(q.layers[4].k.opacity[0].f,77)
  assert.deepEqual(q.layers[0].slowSpan,{start:17,end:47})
  assert.deepEqual(q.layers[0].fx[0].framePicks,{21:2})
  assert.deepEqual(a.fx[0].framePicks,{9:2})
  assert.equal(a.k.position[0].f,10)
  assert.equal(q.layers[3],d)
  const r=draft(q,plan);plan.apply(r,2)
  assert.equal(r.layers[0].start,7)
  p.markers=[];p.layers=[a,e]
  assert.equal(slidePlan(p,[a,e],90,false).delta(3,1,true),3)
})
test('dragging a child moves each chosen root once, including nested, scaled, rotated parents and coupled position keys',()=>{
  const p=example(),[a,b,c,d,e]=p.layers
  for(const l of p.layers)l.three=true
  a.rz=26;a.scale=200;b.parent='a';b.ry=28;c.parent='b'
  d.rx=-20;d.ry=20;d.scale=72;e.parent='d'
  const s=sceneAt(p,12),plan=positionPlan(p,['a','c','e'],'c',s,12,true)
  const q=draft(p,plan);plan.apply(q,[18,-5,3])
  const t=sceneAt(q,12)
  const delta=id=>pos(t.world(id)).map((v,i)=>v-pos(s.world(id))[i])
  for(const id of ['b','c','e'])delta(id).forEach((v,i)=>assert.ok(Math.abs(v-delta('a')[i])<.001))
  assert.equal(plan.roots.size,2)
  assert.equal(q.layers[2],c);assert.equal(q.layers[3],d)
  assert.equal(q.layers[0].k.position[0].f,12)
  assert.equal(q.layers[4].k.position.length,1)
  assert.equal(a.k.position,undefined)
})
test('2D and locked peers stay in their planes, edits isolate keys, returning to origin restores a key-free pose',()=>{
  const p=example(),[a,b,c,d]=p.layers
  a.three=true;c.locked=true;d.type='audio'
  key(b,'x',5,2);key(b,'x',28,56)
  const before=structuredClone(b)
  const plan=positionPlan(p,['a','b','c','d'],'a',sceneAt(p,21),21,true)
  const q=draft(p,plan);plan.apply(q,[14,10,7])
  assert.equal(value(q.layers[0],'z',21),7)
  assert.equal(value(q.layers[1],'z',21),0)
  assert.equal(q.layers[2],c);assert.equal(q.layers[3],d)
  assert.equal(q.layers[1].k.position.length,3)
  assert.deepEqual(b,before)
  const restore=draft(q,plan);plan.apply(restore,[0,0,0])
  assert.deepEqual(restore.layers,p.layers)
})
