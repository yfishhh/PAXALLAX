// Self-contained DSP probes: single decaying test impulses at known sample
// positions. No external audio, instrument samples or song material.
import {beatRate as rate} from '../src/beat-analysis.mjs'
export function signal(seconds,hits,bed=''){
  let seed=117103
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2147483648-1)
  const a=new Float32Array(Math.ceil(rate*seconds))
  const tau=2*Math.PI
  for(let j=0;j<a.length;j++){
    const t=j/rate
    if(bed==='tone')a[j]=.25*Math.sin(tau*t*440)
    if(bed==='noise')a[j]=.025*random()
    if(bed==='voice')a[j]=.12*Math.sin(tau*(t*310+Math.sin(31*t)*.21))*(.66+.3*Math.sin(7*t))+.045*Math.sin(tau*t*105)+.006*random()
  }
  for(const [t,kind='bass',amp=1] of hits){
    const at=Math.round(t*rate)
    let last=0
    for(let j=0;j<rate*.34&&at+j<a.length;j++){
      const s=j/rate
      const bit=random()
      let y
      if(kind==='bass')y=.85*Math.exp(-s*24)*Math.sin(tau*(54*s+1.3-1.3*Math.exp(-s*60)))+.08*bit*Math.exp(-s*80)
      if(kind==='snare')y=(.65*bit+.3*Math.sin(tau*184*s))*Math.exp(-s*29)
      if(kind==='hat')y=(bit-last)*.45*Math.exp(-s*60)
      if(kind==='pulse')y=j===0?.93:0
      if(kind==='mid')y=.85*Math.sin(tau*310*s)*Math.exp(-s*36)
      last=bit
      a[at+j]+=amp*y
    }
  }
  return Int16Array.from(a,v=>Math.round(Math.max(-1,Math.min(1,v))*32767))
}
export function analyzePattern(){
  const hits=[]
  for(let i=0;i<16;i++){
    const t=.325+.5*i
    hits.push([t,i%2?'snare':'bass',i%4===0?.96:i%2?.65:.54])
    if(i<15)hits.push([t+.25,'hat',.115])
  }
  return hits
}
export function testWave(pcm){
  const data=Buffer.alloc(44+pcm.byteLength)
  data.write('RIFF');data.writeUInt32LE(data.length-8,4)
  data.write('WAVEfmt ',8);data.writeUInt32LE(16,16)
  data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28)
  data.writeUInt16LE(2,32);data.writeUInt16LE(16,34)
  data.write('data',36);data.writeUInt32LE(pcm.byteLength,40)
  Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength).copy(data,44)
  return data
}
