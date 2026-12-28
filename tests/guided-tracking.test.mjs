import {test} from 'node:test'
import assert from 'node:assert/strict'
import {trackFeature,buildPointTrack} from '../src/tracking.mjs'
import {guidedPoints,inspectTrack} from '../src/track-guides.mjs'
const n=65,frames=Array.from({length:n},(_,i)=>i),pixels={scaleX:1,scaleY:1}
test('Two-point rotations stay continuous in both directions through ±180° and across full turns',()=>{
  const points=sign=>frames.map(i=>{
    const angle=(i-28)*.255+3.05
    return {x:140+sign*50*Math.cos(angle),y:100+sign*50*Math.sin(angle)}
  })
  const a={points:points(-1),refIndex:28},b={points:points(1)}
  const plan=buildPointTrack(a,b,frames,pixels,{fps:30})
  for(let i=0;i<n;i++)assert.ok(Math.abs(plan.keys[i].rz-(i-28)*.255*180/Math.PI)<1e-7)
  const smooth=buildPointTrack(a,b,frames,pixels,{fps:30},{smooth:25})
  for(let i=1;i<n;i++)assert.ok(Math.abs(smooth.keys[i].rz-smooth.keys[i-1].rz)<17)
})
test('Guided flow pins positions through an occlusion, remains bounded, and preserves explicit repairs with smoothing',()=>{
  const input=frames.map(()=>new Uint8Array(160*90))
  const seed={x:80,y:50},options={refIndex:25,guides:[{f:7,x:24,y:19},{f:47,x:144,y:73},{f:47,x:134.26,y:62.375}]}
  const a=trackFeature(input,160,90,seed,options)
  assert.equal(a.points[47].manual,true)
  assert.equal(a.points[47].x,134.26)
  assert.equal(a.points[7].y,19)
  assert.equal(a.points[25].x,80)
  assert.equal(a.points[16].ok,false)
  assert.equal(a.points[16].x,52)
  const smooth=buildPointTrack(a,null,frames,pixels,{fps:30},{smooth:80})
  for(const i of [7,25,47]){
    assert.equal(smooth.keys[i].x,a.points[i].x);assert.equal(smooth.keys[i].y,a.points[i].y)
  }
  let visited=0
  const many=frames.filter(i=>!(i%3)).map(f=>({f,x:f+50,y:35}))
  const points=guidedPoints(input,160,90,seed,{guides:many,refIndex:21},(images,w,h,s,o)=>{
    visited+=images.length-1
    return {points:images.map((_,i)=>({x:s.x+i-o.refIndex,y:35,ncc:.98,ok:true}))}
  })
  assert.ok(visited<=2*(n-1))
  points.forEach((p,i)=>assert.ok(Math.abs(p.x-(i+50))<1e-5))
})
test('Tracking review shows weak spans, cuts, real units and manually repaired marks separately',()=>{
  const data={samples:frames.map(f=>({f,rms:.21,valid:f!==3&&f!==4,cut:f===30})),analysisSize:{scaleX:.5}}
  const flow=inspectTrack(data,'stabilize')
  assert.deepEqual(flow.issues,[3,4,30])
  assert.deepEqual(flow.spans.map(s=>[s.from,s.to]),[[3,4],[30,30]])
  assert.match(flow.entries[2].label,/0.42 px/)
  data.structure={frames:frames.map(i=>({rms:.5,count:i===14?8:65}))}
  const space=inspectTrack(data,'camera',{solved:true})
  assert.deepEqual(space.issues,[14,30])
  assert.match(space.entries[1].label,/1.00 px/)
  const track={points:frames.map(i=>({x:i,y:i,manual:i===5,ok:i!==8,ncc:.9}))}
  const checked=inspectTrack(data,'point2d',null,track)
  assert.deepEqual(checked.repairs,[5]);assert.deepEqual(checked.issues,[8,30])
})

