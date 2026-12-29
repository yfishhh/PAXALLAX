import test from 'node:test'
import assert from 'node:assert/strict'
import {curveMagnet,curveDistance,nearestControl} from '../src/curve-snap.mjs'

test('a small negative slope can be released and flattened even near a large speed spike',()=>{
  const base=-90*60/58
  for(const ratio of [1,3,8,19,23,31,48,150,7000]){
    const snap=curveMagnet(ratio,165)
    assert.deepEqual(snap(0,0,base,{keep:true}),{value:0,kind:'flat'})
    assert.equal(snap(base,0,base).value,base)
    assert.equal(snap(0,0,base).value,0)
    assert.equal(snap(ratio*9,0,base).value,ratio*9)
    assert.equal(snap(base-ratio*9,0,base).value,base-ratio*9)
    assert.equal(snap(base,0,base,{forceFlat:true}).value,0)
    assert.equal(snap(base+.012,0,base,{keep:true}).value,base+.012)
    assert.equal(snap(.01,0,base,{enabled:false}).value,.01)
    assert.equal(snap(base+.05,0,base,{enabled:false}).value,base+.05)
  }
})
test('straight ease and horizontal ease remain reachable on an uncongested curve',()=>{
  const snap=curveMagnet(1,220)
  assert.equal(snap(105,0,100).value,100)
  assert.equal(snap(107,0,100).value,100)
  assert.equal(snap(109,0,100).value,109)
  assert.equal(snap(15.3,15,17).value,15)
  assert.equal(snap(16.9,15,17).value,17)
  assert.equal(snap(14.9,15,15).value,15)
  assert.equal(snap(11,15,15).value,11)
})
test('precision toggles mid-drag avoid large discontinuities',()=>{
  const distance=curveDistance()
  assert.equal(distance(50,false),50)
  assert.equal(distance(51,true),50.1)
  assert.equal(distance(49,true),49.9)
  assert.equal(distance(49,false),49.9)
})
test('the nearest visible handle or key wins overlapping transparent hit targets',()=>{
  const a={x:119,v:400},b={x:120,v:409},k={x:123,v:408},sy=n=>n/2
  assert.equal(nearestControl([k],[a,b],119,200,sy).arm,a)
  assert.equal(nearestControl([k],[b,a],120,205,sy).arm,b)
  assert.equal(nearestControl([k],[a,b],123,204,sy).dot,k)
  assert.equal(nearestControl([k],[b,a],120,205,sy,true).dot,k)
  assert.equal(nearestControl([k],[b,a],129,218,sy),undefined)
})
