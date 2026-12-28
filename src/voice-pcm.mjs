export const sampleRate=48000
export const minimumSamples=sampleRate/10,maximumSamples=sampleRate*60*30
export const gainFor=db=>10**(db/20)
export const decibels=n=>Math.max(-72,20*Math.log10(n/32768||1e-8))
export function peakOf(pcm,from=0,to=pcm.length){
  let peak=0
  for(let i=from;i<to;i++)peak=Math.max(peak,Math.abs(pcm[i]))
  return peak
}
// A take never mutates. Only the two partial blocks need sample-by-sample
// scans when dragging trim handles. Old takes are released by the GC.
const indexes=new WeakMap()
export function indexedPeak(pcm,from=0,to=pcm.length){
  const block=2048
  if(to-from<block*2)return peakOf(pcm,from,to)
  let peaks=indexes.get(pcm)
  if(!peaks){
    peaks=new Uint16Array(Math.floor(pcm.length/block))
    for(let i=0;i<peaks.length;i++)peaks[i]=peakOf(pcm,i*block,(i+1)*block)
    indexes.set(pcm,peaks)
  }
  const lo=Math.ceil(from/block),hi=Math.floor(to/block)
  return Math.max(peakOf(pcm,from,lo*block),peakOf(peaks,lo,hi),peakOf(pcm,hi*block,to))
}
export function envelope(pcm,bins=140){
  const step=pcm.length/bins
  return Array.from({length:bins},(_,i)=>peakOf(pcm,Math.floor(i*step),Math.floor((i+1)*step))/32768)
}
// Ignore isolated transients when detecting empty lead and tail. Never move
// the words: trimming shifts the clip in-point by the same number of frames.
export function speechBounds(pcm){
  const width=480,margin=4800
  const level=Math.max(85,peakOf(pcm)*.018)
  let start=-1,end=0
  for(let i=0;i<pcm.length;i+=width){
    let energy=0,active=0
    const n=Math.min(width,pcm.length-i)
    for(let j=0;j<n;j++){
      const v=pcm[i+j]
      energy+=v*v
      if(Math.abs(v)>=level)active++
    }
    if(active<8||energy/n<level**2)continue
    if(start===-1)start=i
    end=i+n
  }
  return start===-1?null:[Math.max(start-margin,0),Math.min(end+margin,pcm.length)]
}
export function takeRange(pcm,start,end,gain=0){
  const data=pcm.subarray(start,end)
  if(data.length<minimumSamples)throw Error('请保留至少 0.1 秒的配音。')
  if(gain===0)return data
  const factor=gainFor(gain)
  const out=new Int16Array(data.length)
  for(let i=0;i<data.length;i++)out[i]=Math.max(-32768,Math.min(32767,Math.round(data[i]*factor)))
  return out
}
export function wavOf(pcm){
  const header=new ArrayBuffer(44),d=new DataView(header),size=pcm.byteLength
  const text=(pos,str)=>{for(let i=0;i<str.length;i++)d.setUint8(pos+i,str.charCodeAt(i))}
  const w=(pos,u)=>d.setUint32(pos,u,true)
  text(0,'RIFF');w(4,36+size);text(8,'WAVEfmt ');w(16,16)
  d.setUint16(20,1,true);d.setUint16(22,1,true)
  w(24,sampleRate);w(28,2*sampleRate)
  d.setUint16(32,2,true);d.setUint16(34,16,true)
  text(36,'data');w(40,size)
  return new Blob([header,pcm],{type:'audio/wav'})
}
