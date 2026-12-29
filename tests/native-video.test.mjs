import test from 'node:test'
import assert from 'node:assert/strict'
import {retainPacket,takePackets,writePackets} from '../src/dx/avc-packets.mjs'

function mock(){
  const colorSpace={matrix:'bt709',primaries:'bt709',transfer:'bt709',fullRange:false}
  const config={colorSpace,codedWidth:1920,codedHeight:1080,codec:'avc1.64002a',
    description:new Uint8Array([1,100,0,42,255,225,0,4,103,100,0,42,1,0,2,104,6])}
  const table={config,key:[0,0,0,0,4],pts:[0,66667,33333,16667,83333],order:[0,3,2,1,4],rank:[0,3,2,1,4]}
  const reader={directVideo:true,table,currentSample:1}
  const source={_frame:{format:'NV12',timestamp:16667,colorSpace,visibleRect:{x:0,y:0,width:1920,height:1080},displayWidth:1920,displayHeight:1080}}
  const bytes=new Uint8Array([0,0,0,3,101,4,6,0,0,0,1,9])
  return {reader,source,bytes,table}
}
test('the compressed tap never reads ahead or rewrites WebCodecs data',()=>{
  const {reader,source,bytes,table}=mock()
  const original=bytes.slice()
  for(let i=0;i<4;i++)retainPacket(reader,table,i,bytes)
  assert.deepEqual(bytes,original)
  const q=takePackets(reader,source)
  assert.equal(q.rank,1)
  assert.deepEqual(q.list.map(a=>a.rank),[0,3,2,1])
  assert.deepEqual([...q.list[0].sample],[0,0,0,1,103,100,0,42,0,0,0,1,104,6,0,0,0,1,101,4,6,0,0,0,1,9])
  const area=new Uint8Array(512)
  const n=writePackets(area,q)
  assert.equal(n,28+16*4+28+12*3)
  assert.deepEqual([...new Uint32Array(area.buffer,0,7)],[0x31435641,q.id,1920,1080,1,0,4])
  assert.equal(takePackets(reader,source),undefined)
  reader.currentSample=2;source._frame.timestamp=33333
  assert.equal(takePackets(reader,source).list.length,0)
})
test('a discontinuity requires a fresh random access point',()=>{
  const {reader,source,bytes,table}=mock()
  retainPacket(reader,table,0,bytes)
  const id=reader.avc.id
  retainPacket(reader,table,3,bytes)
  assert(!takePackets(reader,source))
  retainPacket(reader,table,4,bytes)
  assert.notEqual(reader.avc.id,id)
  assert.equal(reader.avc.list.length,1)
})
test('untagged color, crop, rotation, converted input and optical pairs retain the verified browser input',()=>{
  for(const override of [{format:'I420'},{timestamp:1},{rotation:90},{flip:true},{displayWidth:2530},{visibleRect:{x:4,y:0,width:1920,height:1080}},{colorSpace:{matrix:'smpte170m'}}]){
    const {reader,source,bytes,table}=mock()
    retainPacket(reader,table,0,bytes)
    Object.assign(source._frame,override)
    assert(!takePackets(reader,source))
  }
  const {reader,source,bytes,table}=mock()
  table.config.colorSpace.fullRange=true
  retainPacket(reader,table,0,bytes)
  assert(!reader.avc)
  table.config.colorSpace.fullRange=false
  retainPacket(reader,table,0,bytes)
  source._pair={}
  assert(!takePackets(reader,source))
  retainPacket(reader,table,1,new Uint8Array([0,0,0,128,1]))
  assert(!reader.avc)
})
