import test from 'node:test'
import assert from 'node:assert/strict'
import {curveTracks,selectedSpans,linkedArms,applyArms,linkedPoints,movePoints} from '../src/curve-links.mjs'
import {oneShape,reverseShape,copyShape,validShape,pasteShape,shapeTargets} from '../src/curve-shapes.mjs'
import {LINEAR,SMOOTH,handles,sample,speedAt} from '../src/keyframes.mjs'
const k=(f,v,e=LINEAR)=>({f,v,e})
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
function fixture(){
  const p={fps:30,layers:[
    {id:'A',k:{position:[k(0,[0,0,2]),k(20,[100,200,2]),k(60,[150,0,2])] }},
    {id:'B',k:{scale:[k(10,300),k(50,100),k(120,100)]}},
    {id:'C',locked:true,k:{opacity:[k(0,0),k(10,100)]}},
    {id:'D',k:{rz:[k(0,0,'hold'),k(10,99)]}}
  ]}
  const refs=p.layers.flatMap(l=>Object.entries(l.k).flatMap(([prop,keys])=>keys.slice(0,2).map(k=>({id:l.id,prop,f:k.f}))))
  return {p,refs,a:p.layers[0].k.position,b:p.layers[1].k.scale}
}
test('Linked in/out curves mirror a reversed layer and leave other axes, adjacent and locked keys alone',()=>{
  const {p,refs,a,b}=fixture(),tracks=curveTracks(p,refs.slice().reverse())
  assert.deepEqual(tracks.map(t=>t.l.id),['A','B','D'])
  assert.deepEqual(selectedSpans(tracks[0]),[0])
  const arms=linkedArms(tracks,refs[0],0,0,false,false)
  assert.equal(arms.length,2)
  applyArms(p,arms,false,.24,72)
  near(handles(...a.slice(0,2))[1],72)
  near(handles(...b.slice(0,2))[1],-144)
  assert.equal(a[0].h[1],undefined)
  assert.equal(b[1].h,undefined)
  const reverse=linkedArms(tracks,refs[2],0,0,true,false)
  applyArms(p,reverse,true,.6,35)
  near(handles(...a.slice(0,2))[3],-17.5)
  assert.equal(p.layers[2].k.opacity[0].h,undefined)
  assert.equal(p.layers[3].k.rz[0].e,'hold')
  const pts=linkedPoints(tracks,refs[0],0,false,false)
  movePoints(p,pts,0,10)
  assert.deepEqual(a[0].v,[10,0,2]);near(a[1].v[0],110)
  assert.equal(a[2].v[0],150)
})
test('Linked velocity respects both duration and distance, influence-only keeps each velocity',()=>{
  const {p,refs,a,b}=fixture(),tr=curveTracks(p,refs)
  const arms=linkedArms(tr,refs[0],0,-1,false,true)
  const v=Math.hypot(100,200)*.75
  applyArms(p,arms,false,.39,v,true)
  near(speedAt(a[0],a[1],-1,0,30),v)
  near(speedAt(b[0],b[1],0,0,30),-75)
  applyArms(p,arms,false,.63,0,true,true)
  near(speedAt(a[0],a[1],-1,0,30),v)
  near(speedAt(b[0],b[1],0,0,30),-75)
  near(b[0].h[0][0],.63)
})
test('Copied multi-track shapes survive JSON and do not transfer values, times, or project identifiers',()=>{
  const {p,refs,a,b}=fixture()
  a[0].h={0:[.1,40,.6,-1],1:[.45,0,.99,-65],2:[.2,4,.41,-6]}
  b[0].e=SMOOTH
  const shape=JSON.parse(JSON.stringify(copyShape(p,refs,0)))
  assert.equal(shape.tracks.length,3)
  assert.equal(shape.tracks[0].segments[0].length,3)
  assert.equal(JSON.stringify(shape).includes('"id"'),false)
  const target=fixture()
  target.a[1].v=[200,300,2];target.b[1].f=92
  const points=JSON.stringify(target.p.layers.map(l=>Object.values(l.k).flatMap(arr=>arr.map(k=>[k.f,k.v]))))
  assert.equal(pasteShape(target.p,shapeTargets(target.p,refs),shape),3)
  const points2=JSON.stringify(target.p.layers.map(l=>Object.values(l.k).flatMap(arr=>arr.map(k=>[k.f,k.v]))))
  assert.equal(points2,points)
  for(let i=0;i<=100;i++){
    const t=i*.01
    near(sample(target.a[0],target.a[1],0,t),sample(a[0],a[1],0,t)*2)
    near(sample(target.a[0],target.a[1],1,t),sample(a[0],a[1],1,t)*1.5)
    near(sample(target.a[0],target.a[1],2,t),sample(a[0],a[1],2,t))
    near(sample(target.b[0],target.b[1],0,t),sample(b[0],b[1],0,t))
  }
  assert.equal(target.p.layers[3].k.rz[0].e,'hold')
})
test('A preset repeats across selected runs. A gap and malformed curves cannot overwrite unaffected keys',()=>{
  const {p,refs,a,b}=fixture()
  const whole=[...refs,{id:'B',prop:'scale',f:120}]
  const preset=oneShape([.8,-.32,.55,2.1])
  assert.equal(pasteShape(p,shapeTargets(p,whole),preset),4)
  assert.deepEqual(a[0].e,preset.tracks[0].segments[0][0]);assert.equal(a[1].e,LINEAR)
  assert.deepEqual(b[1].e,preset.tracks[0].segments[0][0])
  assert.equal(copyShape(p,[refs[0],{id:'A',prop:'position',f:60}]),null)
  for(const v of [null,{},oneShape([-.1,0,1,0]),oneShape([0,NaN,0,1]),oneShape('bad'),oneShape([0,0])])assert.equal(validShape(v),false)
})
test('Custom timing handles retain their x offsets even for a straight line',()=>{
  const {p,refs,b}=fixture()
  pasteShape(p,shapeTargets(p,refs),oneShape([.17,.17,.93,.93]))
  const h=handles(b[0],b[1])
  near(h[0],.17);near(h[2],.93)
  near(sample(b[0],b[1],0,.28),244)
})
test('Reversing preserves overshoot, flat offsets, hold order and the source shape',()=>{
  const shape={version:1,tracks:[{axis:0,segments:[[[.125,1.5,.625,-.25]],['hold'],[[.5,.5,.75,.25,5,-2]]]}]}
  const r=reverseShape(shape)
  assert.ok(validShape(r))
  assert.deepEqual(r.tracks[0].segments,[[[.25,.75,.5,.5,-2,5]],['reverse'],[[.375,1.25,.875,-.5]]])
  assert.deepEqual(reverseShape(r),shape)
  assert.equal(validShape({version:1,tracks:[{axis:0,segments:[['hold'],['hold','hold','hold']]}]}),false)
})

test('Normalized easing values survive repeated transfers between rising and falling tracks exactly',()=>{
  const p={layers:[{id:'model',k:{breakProgress:[k(0,0),k(24,100),k(48,0)]}}]}
  const pair=f=>[f,f+24].map(t=>({id:'model',prop:'breakProgress',f:t}))
  const controls=[.2711,.8784,.36,1]
  let shape=oneShape(controls)
  for(let i=0;i<48;i++){
    const refs=pair(i%2*24)
    assert.equal(pasteShape(p,shapeTargets(p,refs),shape),1)
    shape=copyShape(p,refs)
    assert.deepEqual(shape,oneShape(controls))
  }
  assert.notEqual(shape.tracks[0].segments[0][0],p.layers[0].k.breakProgress[1].e)
})


test('Ordinary straight segments stay linear through nonintegral and flat ranges',()=>{
  const {p,b,refs}=fixture()
  const scale=refs.filter(r=>r.id==='B')
  b[0].v=1.7;b[1].v=205
  for(const end of [205,1.7,-3.95]){
    b[1].v=end
    const shape=copyShape(p,scale)
    assert.deepEqual(shape,oneShape([1/3,1/3,2/3,2/3]))
    assert.equal(pasteShape(p,shapeTargets(p,scale),shape),1)
    assert.equal(b[0].mode,'linear')
    assert.ok(!b[0].h)
  }
})

