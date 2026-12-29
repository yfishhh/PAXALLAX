import {call,native} from './bridge.mjs'
import {id} from './project.mjs'
import {beatRate as rate,selectDrums,drumTempo} from './beat-analysis.mjs'
import {musicEvents,musicWave,sourceAt} from './beat-clock.mjs'

// PCM lives only in memory. Each block carries extra context on both sides
// so a drum exactly at the boundary has the same baseline and attack as any
// other drum. Keep lightweight analysis only while its asset is in the bin.
const span=24,halo=2,cache=new WeakMap()
const abort=()=>new DOMException('已取消分析','AbortError')
const blockAt=t=>Math.floor(Math.max(0,t)/span)
function touch(map,k,v,limit){
  map.delete(k);map.set(k,v)
  while(map.size>limit)map.delete(map.keys().next().value)
  return v
}
export class BeatScan{
  constructor(item){
    this.item=item
    this.samples=new Map()
    this.results=cache.get(item)||new Map()
    cache.set(item,this.results)
  }
  async webAudio(signal){
    if(!this.web){
      const raw=await (await fetch(this.item.url,{signal})).arrayBuffer()
      signal.throwIfAborted()
      const audio=await new OfflineAudioContext(1,1,rate).decodeAudioData(raw)
      signal.throwIfAborted()
      const pcm=new Int16Array(audio.length),a=audio.getChannelData(0)
      const b=audio.numberOfChannels>1?audio.getChannelData(1):a
      for(let i=0;i<a.length;i++)pcm[i]=Math.round(Math.max(-1,Math.min(1,(a[i]+b[i])*.5))*32767)
      this.web=pcm
    }
    return this.web
  }
  async block(k,signal){
    signal.throwIfAborted()
    if(this.samples.has(k))return touch(this.samples,k,this.samples.get(k),5)
    const start=Math.max(0,k*span-halo),end=Math.min((k+1)*span+halo,this.item.asset.duration)
    if(end<=start)return {start,samples:new Int16Array(0)}
    let samples
    if(native&&this.item.asset.path){
      const ticket=id(),cancel=()=>call('beatCancel',{ticket}).catch(()=>{})
      signal.addEventListener('abort',cancel,{once:true})
      try{
        const base64=await call('beatSamples',{ticket,path:this.item.asset.path,start,seconds:end-start})
        signal.throwIfAborted()
        const raw=atob(base64),bytes=new Uint8Array(raw.length)
        for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
        samples=new Int16Array(bytes.buffer)
      }finally{signal.removeEventListener('abort',cancel)}
    }else{
      const decoded=await this.webAudio(signal)
      // Structured cloning a subarray also clones the complete backing file.
      // Only copy the requested analysis window into the worker message.
      samples=decoded.slice(start*rate,Math.ceil(end*rate))
    }
    return touch(this.samples,k,{start,samples},5)
  }
  async scan(plan,signal,onProgress=()=>{},spectrum=false){
    const required=new Set()
    for(const [a,b] of plan.intervals){
      for(let k=blockAt(a);k<Math.ceil(b/span);k++)required.add(k)
    }
    const events=[],blocks=[]
    let worker,used=0,decoded=false
    try{
      for(const k of required){
        signal.throwIfAborted()
        let block=this.results.get(k)
        if(!block){
          const {start,samples}=await this.block(k,signal)
          signal.throwIfAborted()
          if(!worker)worker=typeof TESTING==='undefined'
            ?new Worker(new URL('./beat-worker.mjs',import.meta.url),{type:'module',name:'PAXALLAX Beats'})
            :new Worker(new URL('./beat-worker.js',document.baseURI),{name:'PAXALLAX Beats'})
          const result=await process(worker,samples,signal)
          const low=k*span,high=(k+1)*span
          const trim=Math.round((low-start)*100)
          block={start:low,end:high,decoded:samples.length>0,peaks:result.peaks.slice(trim,trim+span*100),
            energy:result.energy?.slice(3*trim,3*(trim+span*100)),
            events:result.events.map(e=>({...e,t:start+e.t})).filter(e=>e.t>=low&&e.t<high)}
          touch(this.results,k,block,320)
        }
        if(block.decoded)decoded=true
        events.push(...block.events);blocks.push(block)
        onProgress(++used/required.size)
      }
      if(!decoded)throw Error('这段素材没有可读的音频，请换一条音轨。')
      const projected=musicEvents(plan,events)
      const pulse=drumTempo(selectDrums(projected,plan,{sense:52,spacing:100}))
      return {events:projected,pulse,...musicWave(plan,blocks,spectrum)}
    }finally{worker?.terminate()}
  }
  // Sample an audition in the edited clock. A reverse or repeated section
  // sounds in the same order as its markers. This never controls the normal
  // preview player, changes layer audio flags or writes an audio file.
  async audition(plan,start,end,signal){
    const length=Math.max(1,Math.round((end-start)*rate))
    const data=new Float32Array(length)
    for(const q of plan.sections){
      if(q.end<=start)continue
      if(q.start>=end)break
      const first=Math.max(0,Math.round((q.start-start)*rate))
      const last=Math.min(length,Math.round((q.end-start)*rate))
      let bucket=-1,pcm
      for(let i=first;i<last;i++){
        const src=sourceAt(q,start+(i+.5)/rate)
        const k=blockAt(src)
        if(k!==bucket){pcm=await this.block(k,signal);bucket=k}
        const pos=(src-pcm.start)*rate-.5,base=Math.floor(pos),frac=pos-base
        const a=pcm.samples[base]||0,b=pcm.samples[base+1]??a
        data[i]=(a+(b-a)*frac)/32768
      }
    }
    return data
  }
}
function process(worker,samples,signal){
  return new Promise((resolve,reject)=>{
    const finish=(fn,result)=>{
      signal.removeEventListener('abort',cancel)
      worker.onmessage=worker.onerror=worker.onmessageerror=null
      fn(result)
    }
    const cancel=()=>finish(reject,abort())
    signal.addEventListener('abort',cancel,{once:true})
    worker.onerror=worker.onmessageerror=e=>{
      e.preventDefault?.()
      finish(reject,Error('后台声音分析中断，请重试或重新打开工程。'))
    }
    worker.onmessage=({data})=>data.error?finish(reject,Error(data.error)):finish(resolve,data)
    try{worker.postMessage({samples})}catch(e){finish(reject,e)}
  })
}

