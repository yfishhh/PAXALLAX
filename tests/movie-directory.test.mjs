import test from 'node:test'
import assert from 'node:assert/strict'
import {createFile} from 'mp4box'
import {movieDirectory} from '../src/movie-directory.mjs'

function box(kind,body=Buffer.alloc(0),wide=false,length){
  const header=Buffer.alloc(wide?16:8)
  const n=length??body.length+header.length
  header.writeUInt32BE(wide?1:n)
  header.write(kind,4,4,'ascii')
  if(wide)header.writeBigUInt64BE(BigInt(n),8)
  return Buffer.concat([header,body])
}
const ftyp=box('ftyp',Buffer.from('isom0000'))
const lookup=data=>async (a,n)=>Uint8Array.from(data.subarray(a,a+n)).buffer
test('Desktop import visits index bytes and structural headers without touching any compressed samples',async()=>{
  const size=6*1024**3+33,moov=box('moov',Buffer.alloc(2097184,0x68),true)
  const free=box('free'),head=Buffer.concat([ftyp,free,box('mdat',undefined,true,size)])
  const base=ftyp.length+free.length+size
  const found=await movieDirectory(async(a,n)=>{
    assert.ok(n<=2097152)
    assert.ok(a+n<=head.length||a>=base,'a sample payload was accessed')
    return a<base?lookup(head)(a,n):lookup(moov)(a-base,n)
  })
  assert.deepEqual(Buffer.from(found),Buffer.concat([ftyp,moov]))
  const start=Buffer.concat([ftyp,box('moov'),box('mdat',Buffer.alloc(80))])
  assert.deepEqual(Buffer.from(await movieDirectory(lookup(start))),start.subarray(0,24))
})
test('Refuse truncated, duplicate, endless, oversized and unsafe box ranges',async()=>{
  const bad=[Buffer.alloc(7),box('moov'),ftyp,Buffer.concat([ftyp,ftyp]),box('ftyp'),
    box('ftyp',Buffer.alloc(4100)),box('free',undefined,true,Number.MAX_SAFE_INTEGER+1),
    ...[box('free',undefined,false,0),box('free',undefined,true,8),box('moov',undefined,false,9*1024**2),
    box('moov',undefined,false,1024),Buffer.concat(Array.from({length:40},()=>box('free')))].map(b=>Buffer.concat([ftyp,b]))]
  for(const data of bad)await assert.rejects(movieDirectory(lookup(data)),/MP4/)
})

function indexFixture(){
  // Structural data only, with three dummy sample offsets and no picture data.
  const f=createFile()
  const header=Uint8Array.from(Buffer.from('01640034ffe1001b67640034ac2b200500193602d404040500000303e80003a980840001000468eb8f2c','hex'))
  const id=f.addTrack({type:'avc1',width:1280,height:720,timescale:1000,avcDecoderConfigRecord:header.buffer})
  f.moov.boxes=f.moov.boxes.filter(b=>b.type!=='mvex')
  const stbl=f.getTrackById(id).mdia.minf.stbl
  Object.assign(stbl.stts,{sample_counts:[3],sample_deltas:[40]})
  Object.assign(stbl.stsc,{first_chunk:[1],samples_per_chunk:[3],sample_description_index:[1]})
  stbl.stco.chunk_offsets=[3145728]
  stbl.stsz.sample_size=0
  stbl.stsz.sample_sizes=[64,24,16]
  const source=Buffer.from(f.getBuffer().buffer)
  const tag=Buffer.from([0,0,0,16,117,100,116,97,0,0,0,8,169,84,73,77])
  const moov=source.indexOf('moov')-4
  source.writeUInt32BE(source.readUInt32BE(moov)+tag.length,moov)
  return Uint8Array.from(Buffer.concat([source,tag])).buffer
}
test('Legacy QuickTime user tags do not invalidate the sample table in the decoder worker',async t=>{
  const before=Object.getOwnPropertyDescriptor(globalThis,'self')
  t.after(()=>before?Object.defineProperty(globalThis,'self',before):delete globalThis.self)
  const messages=[]
  globalThis.self={postMessage:msg=>messages.push(msg)}
  await import('../src/decode-worker.mjs')
  const bytes=await movieDirectory(lookup(Buffer.from(indexFixture())))
  self.onmessage({data:{bytes,start:0}})
  assert.equal(messages.length,1)
  const {table,error}=messages[0]
  assert.equal(error,undefined)
  assert.equal(table.config.codec,'avc1.640034')
  assert.equal(table.config.codedWidth,1280)
  assert.deepEqual([...table.offset],[3145728,3145792,3145816])
  assert.deepEqual([...table.pts],[0,40000,80000])
  assert.deepEqual([...table.size],[64,24,16])
})
