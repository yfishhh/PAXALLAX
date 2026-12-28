import test from 'node:test'
import assert from 'node:assert/strict'
import {SequenceReader,decodeCounts} from '../src/preview-decode.mjs'

// Deterministic 4K long-GOP decoder. Only decoded display frames, never
// packet submissions, count as progress. No local video or GPU is required.
function seek(t){
  t.mock.timers.enable({apis:['setTimeout']})
  const reader=new SequenceReader({asset:{width:3840,height:2160}})
  const order=Array.from({length:180},(_,i)=>i)
  reader.table={order,key:order.map(()=>0),pts:order.map(i=>Math.round(i*1e6/60))}
  reader.next=91;reader.lastOutput=-1
  reader.decoder={close(){}}
  const ctrl=new AbortController()
  const result=reader.prepare({type:'video'},1.5,ctrl.signal,{fps:60,frames:180},90)
  const output=i=>{
    reader.lastOutput=i
    if(i===90)reader.frames.set(i,{timestamp:1500000,close(){}})
    reader.settle()
  }
  return {reader,result,ctrl,output,tick:n=>t.mock.timers.tick(n)}
}
test('Long-GOP preparation can progress across two decode intervals without switching readers',async t=>{
  const {reader,result,tick,output}=seek(t)
  const count=decodeCounts.extensions
  output(40);tick(2500);output(75);tick(2500)
  assert.equal(decodeCounts.extensions-count,2)
  assert.equal(reader.view._frame,undefined)
  tick(80);output(90)
  assert.equal((await result)._frame.timestamp,1500000)
  tick(15000)
  assert.equal(reader.pending,null)
  assert.ok(!reader.failure)
  reader.close()
})
test('Queued packets alone cannot extend a stopped decoder deadline',async t=>{
  const {reader,result,tick}=seek(t)
  reader.next+=6
  tick(2500)
  await assert.rejects(result,{message:'decode deadline',retryDecode:true})
  reader.close()
})
test('Even progressing decoders have a hard bound on a single request',async t=>{
  const {reader,result,tick,output}=seek(t)
  for(const f of [4,5,6]){output(f);tick(2500)}
  await assert.rejects(result,/decode deadline/)
  reader.close()
})
test('Cancelling an extended decode never poisons a subsequent request',async t=>{
  const {reader,result,tick,output,ctrl}=seek(t)
  output(62);tick(2500)
  ctrl.abort()
  await assert.rejects(result,{name:'AbortError'})
  tick(2000)
  const request=reader.prepare({type:'video'},1.5,new AbortController().signal,{fps:60,frames:180},90)
  tick(1000);output(90)
  assert.equal((await request)._frame.timestamp,1500000)
  assert.ok(!reader.failure)
  reader.close()
})
