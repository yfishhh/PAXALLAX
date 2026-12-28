import assert from 'node:assert/strict'
import test from 'node:test'
import {minimumSamples,sampleRate as rate,decibels,envelope,peakOf,indexedPeak,takeRange,speechBounds,wavOf} from '../src/voice-pcm.mjs'
test('trim ignores silence, a quiet floor and isolated sample spikes, with 100 ms shoulder',()=>{
  const clip=new Int16Array(rate*2)
  assert.equal(speechBounds(clip),null)
  clip.fill(40);clip[110]=32767;clip[90100]=-32125
  assert.equal(speechBounds(clip),null)
  clip.fill(-1200,rate*.4,rate*1.5)
  assert.deepEqual(speechBounds(clip),[rate*.3,rate*1.6])
  assert.deepEqual(speechBounds(clip.slice(rate*.42,rate*.72)),[0,rate*.30])
})
test('indexed peaks equal direct trim on arbitrary sample and block boundaries',()=>{
  const clip=Int16Array.from({length:rate*3+5},(_,i)=>Math.round(25000*Math.cos(i*.017)*Math.sin(i*.211)))
  clip[8192]=-32768
  for(let i=0;i<120;i++){
    const a=i*537,b=Math.min(clip.length,a+(i*5637)%80000)
    assert.equal(indexedPeak(clip,a,b),peakOf(clip,a,b))
  }
  assert.equal(indexedPeak(clip,4096,8192),peakOf(clip,4096,8192))
  assert.equal(indexedPeak(clip,8192,8193),32768)
  assert.equal(decibels(indexedPeak(clip)),0)
  assert.equal(decibels(0),-72)
  assert.equal(Math.max(...envelope(clip)),1)
})
test('lossless 48 kHz mono RIFF from a subview, clipped gain, no mutation',async()=>{
  const clip=Int16Array.from({length:rate},(_,i)=>i%2?-32000:31800)
  assert.throws(()=>takeRange(clip,0,minimumSamples-1),/0.1/)
  const data=takeRange(clip,201,rate-99)
  assert.equal(data.buffer,clip.buffer)
  assert.deepEqual(Array.from(takeRange(clip,201,rate-99,6).slice(0,2)),[-32768,32767])
  assert.equal(data[0],-32000)
  const bytes=await wavOf(data).arrayBuffer()
  const header=new DataView(bytes)
  assert.equal(header.getUint32(4,true),bytes.byteLength-8)
  assert.equal(header.getUint32(24,true),48000)
  assert.equal(header.getUint16(22,true),1)
  assert.equal(header.getUint16(34,true),16)
  assert.equal(header.getUint32(40,true),data.byteLength)
  assert.deepEqual(new Int16Array(bytes,44),data.slice())
})
