import test from 'node:test'
import assert from 'node:assert/strict'
import {horizon,nextCold} from '../src/ahead-plan.mjs'
import {frameCache as cache} from '../src/frame-cache.mjs'
import {mediaTracks,playingAt} from '../src/comps.mjs'
const p={layers:[{}],fps:24,frames:100}
test('Lookahead is bounded by work area, loop, frame rate and memory',()=>{
  const plan=(head,loop=true,secs=3)=>horizon(p,head,12,95,loop,secs,1e8,4e5)
  const list=h=>{const found=new Set();for(;;){const f=nextCold(h,x=>found.has(x));if(f==null)return [...found];found.add(f)}}
  assert.deepEqual(list(plan(91,false)),[92,93,94])
  assert.equal(list(plan(94))[0],12)
  assert.equal(list(plan(20)).length,72)
  assert.equal(list(plan(20,true,-1)).length,82)
  assert.equal(list(plan(0))[0],12)
  assert.equal(list(plan(5,true,0)).length,0)
  assert.equal(list(horizon(p,5,0,100,false,5,100,10)).length,7)
})
test('Lookahead avoids evicting the next frames and invalidates stale generations',()=>{
  cache.clear();cache.limit=400;let disposed=[]
  for(const f of [3,4,5,0])cache.set(p,10,10,false,f,{bytes:100,dispose:()=>disposed.push(f)})
  cache.horizon=horizon(p,3,0,100,false,3,400,100)
  cache.set(p,10,10,false,6,{bytes:100,dispose(){}})
  assert.deepEqual(disposed,[0])
  const g=cache.generation
  cache.clear()
  assert.ok(cache.generation>g)
  assert.equal(cache.usage().bytes,0)
})
test('A hidden video used by a matte decodes but remains silent, also in precomps',()=>{
  const base={start:0,end:90,origin:0,volume:100,source:0,speed:1,muted:false}
  const src={...base,id:'v',asset:'file',type:'video',hidden:true}
  const layers=[src,{...base,id:'plate',type:'shape',matteSource:'v'}]
  const doc={fps:30,frames:90,layers}
  const v=mediaTracks(doc,5)[0]
  assert.ok(playingAt(v,5)&&v.muted&&v.matteOnly)
  assert.ok(src.hidden&&!src.muted)
  const nested=mediaTracks({...doc,layers:[{...base,id:'outer',compId:'sub',type:'comp'}],comps:{sub:doc}},5)
  assert.ok(playingAt(nested[0],5)&&nested[0].muted)
  layers[1].matteEnabled=false
  assert.ok(!playingAt(mediaTracks(doc,5)[0],5))
})

import {holdCuts,holdAt} from '../src/ahead-plan.mjs'
test('Only time-invariant pictures share results. Hard cuts have separate results',()=>{
  const l={type:'text',anim:'none',out:'none',start:10,end:20,k:{}}
  const q={...p,layers:[l,{type:'shape',start:0,end:75}]}
  assert.deepEqual(holdCuts(q),[0,10,20,75,100])
  assert.deepEqual(holdAt(holdCuts(q),20),[20,75])
  for(const v of [{type:'video'},{type:'comp'},{type:'particles'},{anim:'whip'},{out:'whipOut'},{physics:'layer'},{reactive:'jump'},{surfaceTrack:{}},{fx:[{enabled:true}]},{k:{opacity:[{},{}]}},{expr:{scale:'time'}},{board:{}}])
    assert.equal(holdCuts({...q,layers:[{...l,...v}]}),null)
})
test('One backing surface covers a still hold, wraps precisely and is released exactly once',()=>{
  const c={...p,frames:90},owner={},closed=[]
  cache.clear();cache.limit=1e5
  const item=i=>({bytes:4e3,owner,dispose:()=>closed.push(i)})
  cache.set(c,100,10,false,82,item(1))
  const h=horizon(c,82,0,90,true,1,cache.limit,4000)
  assert.equal(cache.reuse(h,0,90,83),true)
  assert.equal(cache.reuse(h,0,90,0),true)
  assert.deepEqual(cache.spans(c),[[0,13],[82,90]])
  assert.equal(cache.usage().bytes,4000)
  cache.set(c,100,10,false,82,item(2))
  assert.deepEqual(closed,[])
  assert.equal(cache.usage().bytes,8000)
  cache.release(owner);cache.drop()
  assert.deepEqual(closed,[1,2])
  assert.equal(cache.usage().bytes,0)
})

