import test from 'node:test'
import assert from 'node:assert/strict'
import {encodeProject,ProjectUpload} from '../src/project-encode.mjs'

async function same(doc){
  let breaks=0,transfers=0
  const encoded=await encodeProject(doc,async()=>breaks++,0)
  const ref=JSON.stringify(doc)
  if(typeof encoded==='string')assert.equal(encoded,ref)
  else{
    assert.ok(encoded instanceof ProjectUpload)
    const bytes=Buffer.from(ref)
    assert.equal(bytes.length,encoded.length)
    const view=new ArrayBuffer(bytes.length)
    await encoded.copy(view,async()=>transfers++,0)
    assert.ok(Buffer.from(view).equals(bytes),'saved bytes differ')
    assert.equal(transfers,encoded.chunks.length-1)
  }
  return {breaks,transfers,encoded}
}

test('Small project writes keep the text bridge, including object omissions and numeric order',async()=>{
  const {encoded}=await same({title:'示例',layers:[],empty:undefined,a:[undefined,null,Infinity,-0,NaN],12:false,3:'三'})
  assert.equal(typeof encoded,'string')
})
test('Bounded writes match native JSON for huge strings, surrogate boundaries, escapes and wide colors',async()=>{
  for(const count of [65532,65535,65536,65537,65535*4]){
    const {encoded}=await same({title:'影像','a\n"\x08':'x'.repeat(count)+'🎞️\ud800结束\udc00💿'+'\t\n\\'.repeat(40000),
      full:'🔭'.repeat(count),edge:'x'.repeat(count),empty:undefined})
    assert.ok(encoded instanceof ProjectUpload)
  }
})
test('Yield and transfer a whole hierarchy including oversized groups without changing keys',async()=>{
  const arr=Array.from({length:32517},(_,i)=>i%7?i/17:i%11?{time:i/4,x:42,y:-20}:['t',undefined,null])
  arr[604]='配音'.repeat(98000)
  delete arr[1008]
  const layer={k:{x:arr},id:'1',fx:[{name:'颜色',key:35.6}]}
  const {breaks,transfers}=await same({layers:[layer,layer],comps:{a:{layers:[layer]}},['__proto__']:{keys:arr}})
  assert.ok(breaks>10&&transfers>10)
})
test('Reject an oversized or incomplete upload before confirming a save',async()=>{
  const doc={a:'文'.repeat(80000)},limit=Buffer.byteLength(JSON.stringify(doc))
  await assert.rejects(encodeProject(doc,undefined,2,limit-1),/192 MB/)
  const bytes=await encodeProject(doc,undefined,2,limit)
  await assert.rejects(bytes.copy(new ArrayBuffer(limit-1)),/Invalid/)
  bytes.chunks.pop()
  await assert.rejects(bytes.copy(new ArrayBuffer(limit)),/Incomplete/)
  const loop={};loop.other=loop
  await assert.rejects(encodeProject(loop),TypeError)
})
