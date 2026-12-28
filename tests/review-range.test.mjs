import assert from 'node:assert/strict'
import test from 'node:test'
import {planReview,continuousWindow,comparisonLimit} from '../src/review-range.mjs'
import {FrameCache} from '../src/frame-cache.mjs'
const p={frames:240,fps:24,bpm:120,beatOffset:0,markers:[],layers:[{id:'title',start:96,end:144,type:'text'},{id:'a',start:0,end:240,type:'audio'}]}
const defaults={p,frame:120,ranges:[[96,144]],changed:['title']}
const span=options=>{const {start,end}=planReview({...defaults,...options});return [start,end]}
test('PV at 120 BPM, two beats, four, full phrase and immutable work area',()=>{
  const req=structuredClone(defaults)
  assert.deepEqual(span({}),[108,132])
  assert.deepEqual(span({mode:'four'}),[96,144])
  assert.deepEqual(span({expanded:true}),[84,156])
  assert.deepEqual(span({workStart:118,workEnd:126}),[118,126])
  assert.deepEqual(span({mode:'manual',manual:[15,201],workStart:34}),[34,201])
  const selected=planReview({...defaults,frame:8,mode:'manual',manual:[73,112],workStart:40})
  assert.deepEqual([selected.start,selected.end,selected.at,selected.outside],[73,112,73,false])
  assert.equal(planReview({...defaults,mode:'manual',manual:[32,49]}).at,48)
  assert.deepEqual(span({mode:'fixed',seconds:.04}),[120,121])
  assert.deepEqual(span({workStart:225,workEnd:226}),[225,226])
  assert.deepEqual(defaults,req)
})
test('track choice, hand marks, real intervals, missing and overlapping beats',()=>{
  const music={...p,markers:[96,105,107,119,121,128,135,144],beatTracks:[
    {id:'a',beats:[96,107,135,144],accents:[119]},
    {id:'b',beats:[105,128,144],accents:[119]}]}
  assert.deepEqual(span({p:music,track:'a'}),[107,135])
  const automatic={...music,markers:music.markers.filter(f=>f!==121)}
  assert.deepEqual(span({p:automatic,track:'a'}),[107,135])
  assert.deepEqual(span({p:automatic,track:'b'}),[105,128])
  assert.deepEqual(span({p:automatic}),[107,128])
  const sparse={...p,beatTracks:[{id:'a',beats:[84,96,108,144,156],accents:[120]}]}
  assert.deepEqual(span({p:sparse}),[108,132])
})
test('nearest edits, no music, adjacent key pairs, cut limit and fixed fallback',()=>{
  const title={...p.layers[0],k:{position:[{f:112},{f:120},{f:130}]}}
  assert.deepEqual(span({p:{...p,layers:[title]}}),[112,130])
  assert.deepEqual(span({p:{...p,layers:[{...title,k:{}}]}}),[96,144])
  assert.deepEqual(span({p:{...p,layers:[]}}),[108,132])
  const q={...defaults,ranges:[[8,15],[95,98],[131,140],[160,167]]}
  assert.equal(planReview(q).at,131)
  assert.equal(planReview({...q,index:1}).at,97)
  assert.equal(planReview({...q,workStart:134}).at,134)
})
test('count completed prefixes across one wrap, never cross a hole in either branch',()=>{
  const c=new FrameCache(),s={p,workStart:108,workEnd:132,frame:129,loop:true}
  const fill=i=>c.set(p,100,60,false,i,{bytes:24000,dispose(){}})
  for(let i=108;i<132;i++)fill(i)
  assert.equal(continuousWindow(s,c).count,24)
  assert.equal(continuousWindow(s,c).gap,null)
  c.lockBefore(true,true)
  c.removeBefore(111)
  const review={start:108,end:132,mode:'split'}
  assert.equal(continuousWindow({...s,review},c).gap,111)
  assert.equal(continuousWindow({...s,review},c).count,6)
  c.remove(115)
  assert.equal(continuousWindow(s,c).gap,115)
  assert.equal(continuousWindow({...s,loop:false},c).count,3)
  c.previous.diff.retimed=true
  assert.ok(comparisonLimit(c,review).still)
  c.clear()
})
