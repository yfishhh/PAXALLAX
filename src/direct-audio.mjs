import {native,previewRange} from './bridge.mjs'
import {directAudioIndex} from './preview-decode.mjs'

// A WebView media element can start demuxing all of a UHD video to obtain
// a few ms of AAC. Use the current MP4 index to feed the audio device
// directly, and only during playback. Other formats keep the normal player.
const refused=new WeakSet()
let active=null,context=null,idle
let lastStats=null
export function packetAudioStats(){
  return {...lastStats,active:!!active,seconds:active?.currentTime,
    inputSeconds:active?.origin==null?null:active.sample/active.rate+active.ctx.currentTime-active.origin,
    held:!!active?.bus,level:active?.gain.gain.value}
}
function retire(){
  if(!context)return
  clearTimeout(idle)
  context.suspend().catch(()=>{})
  idle=setTimeout(closePacketAudio,6000)
}
export function stopPacketAudio(){
  if(!active)return
  const own=!active.bus
  active.close()
  active=null
  if(own)retire()
}
export function closePacketAudio(){
  stopPacketAudio()
  clearTimeout(idle)
  context?.close().catch(()=>{});context=null
}
// The first AAC output and the imported picture of a cold cut both
// arrive on the same event loop. Give the short device callback a chance
// to run before a large draw. Bound this to a few milliseconds, once.
export const startingMix=()=>active?.first?.promise
export function packetAudio(resource,clip,position,volume,bus=null,elapsed=null){
  if(!native||typeof AudioDecoder!=='function'||typeof AudioContext!=='function'||!resource||refused.has(resource))return
  if(active?.ctx.state==='closed')stopPacketAudio()
  if(bus?.blocked)return
  const index=directAudioIndex(resource)
  if(!index)return
  if(position>=index.samples/index.config.sampleRate){
    if(active?.resource===resource&&active.clip===clip)return active
    return
  }
  if(active&&(active.resource!==resource||active.bus!==bus||active.clip!==clip||position<active.target-.001||position>active.target+.25))stopPacketAudio()
  try{
    if(!active){
      let ctx
      if(bus)ctx=bus.hold()
      else{
        clearTimeout(idle)
        if(!context||context.state==='closed')context=new AudioContext({latencyHint:'interactive'})
        ctx=context
      }
      if(!ctx)return
      active=new PacketAudio(resource,clip,index,position,ctx)
      active.bus=bus
      if(bus&&elapsed!=null)active.anchor=ctx.currentTime-elapsed
      active.start()
    }
    active.target=position
    active.gain.gain.value=volume
    return active
  }catch(e){
    refused.add(resource)
    if(active)active.fail(e)
    else retire()
  }
}

// AAC-LC carries 1,024 samples per packet at 44.1 or 48 kHz. Keep the
// original three-packet launch budget. After the device starts, about
// 0.11 s of audio tolerates a busy UI callback without delaying playback.
// No request crosses the media boundary or includes intervening pictures.
export function audioQueueEnd(sample,rate,origin,now,total){
  const seconds=origin==null?0:Math.max(0,now-origin)
  const current=Math.ceil((sample+seconds*rate)/1024)
  return Math.min(total,current+(origin==null?3:5))
}

class PacketAudio{
  constructor(resource,clip,index,position,ctx){
    this.resource=resource;this.clip=clip;this.index=index;this.ctx=ctx
    this.rate=index.config.sampleRate
    this.sample=Math.round(position*this.rate)
    this.startPacket=Math.floor(this.sample/1024)
    // AAC needs the preceding packet to reconstruct the overlap on a seek.
    this.next=Math.max(0,this.startPacket-1)
    this.written=this.next
    this.origin=null;this.played=0
    this.nodes=new Set()
    this.control=new AbortController()
    this.stats=lastStats={packets:0,reads:0,blocks:0,underruns:0,maximum:0,error:'',startMs:null,lateSamples:0}
  }
  start(){
    this.called=performance.now()
    if(this.anchor!=null){
      let done
      const promise=new Promise(resolve=>{done=resolve})
      this.first={promise,done,timer:setTimeout(()=>this.firstReady(),6)}
    }
    const ctx=this.ctx
    this.gain=ctx.createGain()
    this.gain.gain.value=0
    this.gain.connect(ctx.destination)
    this.decoder=new AudioDecoder({output:data=>this.queue(data),error:e=>this.fail(e)})
    this.decoder.configure(this.index.config)
    ctx.resume().catch(e=>this.fail(e))
    this.watch=setTimeout(()=>this.fail(Error('Audio device unavailable')),350)
    this.pump()
  }
  firstReady(){
    if(!this.first)return
    clearTimeout(this.first.timer)
    this.first.done()
    this.first=null
  }
  close(){
    this.firstReady()
    this.control.abort()
    clearTimeout(this.task);clearTimeout(this.watch)
    if(this.decoder&&this.decoder.state!=='closed')this.decoder.close()
    this.gain?.disconnect()
    this.bus?.release(this.ctx)
    for(const node of this.nodes){node.onended=null;node.stop();node.disconnect()}
    this.nodes.clear()
  }
  fail(e){
    if(this.control.signal.aborted)return
    this.stats.error=e.message||'AAC'
    refused.add(this.resource)
    if(active===this)stopPacketAudio()
  }
  get currentTime(){
    if(this.origin==null)return this.sample/this.rate
    const ctx=this.ctx
    const stamp=ctx.getOutputTimestamp?.()
    let audible=ctx.currentTime-(ctx.outputLatency||ctx.baseLatency||0)
    if(stamp?.contextTime>0){
      const elapsed=Math.max(0,Math.min(.05,(performance.now()-stamp.performanceTime)*.001))
      audible=Math.min(ctx.currentTime,stamp.contextTime+elapsed)
    }
    const end=(Math.min(this.index.samples,this.written*1024)-this.sample)/this.rate
    this.played=Math.max(this.played,Math.min(end,audible-this.origin))
    return this.sample/this.rate+this.played
  }
  get ended(){return this.currentTime>=this.index.samples/this.rate-.00001}
  queue(data){
    try{
      if(this.control.signal.aborted)return
      const {ctx,rate}=this
      const index=this.written++
      if(data.numberOfFrames!==1024||data.sampleRate!==rate||data.numberOfChannels!==this.index.config.numberOfChannels||
        Math.abs(data.timestamp-index*1024000000/rate)>2000)throw Error('Unexpected AAC sample layout')
      if(index<this.startPacket)return
      const b=ctx.createBuffer(data.numberOfChannels,1024,rate)
      for(let i=0;i<data.numberOfChannels;i++)data.copyTo(b.getChannelData(i),{planeIndex:i,format:'f32-planar'})
      const node=ctx.createBufferSource()
      node.buffer=b;node.connect(this.gain)
      node.onended=()=>{node.disconnect();this.nodes.delete(node)}
      this.nodes.add(node)
      const point=index*1024-this.sample,elapsed=Math.max(0,point)/rate
      if(this.origin==null){
        this.firstReady()
        this.origin=this.anchor==null?ctx.currentTime+(this.bus ? .003 : .01):
          Math.max(this.anchor,ctx.currentTime+.003)
        this.stats.startDelay=this.anchor==null?null:1000*(this.origin-this.anchor)
        this.stats.startMs=performance.now()-this.called
        clearTimeout(this.watch)
      }else if(this.anchor==null&&this.origin+elapsed<ctx.currentTime){
        this.stats.underruns++
        this.origin=ctx.currentTime+.008-elapsed
      }
      // A second soundtrack must stay aligned with the live bus even
      // when a cold cut delayed its first packet. Never push subsequent
      // audio back by that cost. The primary playback clock is unchanged.
      const available=Math.min(1024,this.index.samples-index*1024)
      let skip=Math.max(0,-point),when=this.origin+elapsed
      if(this.anchor!=null&&when<ctx.currentTime){
        const missed=Math.min(available-skip,Math.ceil((ctx.currentTime-when)*rate-1e-6))
        if(missed>0){
          if(this.stats.blocks)this.stats.underruns++
          this.stats.lateSamples+=missed
          skip+=missed;when+=missed/rate
        }
      }
      if(skip>=available){node.disconnect();this.nodes.delete(node);return}
      node.start(when,skip/rate,(available-skip)/rate)
      this.stats.blocks++
      this.stats.maximum=Math.max(this.stats.maximum,this.nodes.size)
    }catch(e){this.fail(e)}
    finally{data.close()}
  }
  async pump(){
    const {control:{signal},rate,index:{offset,size}}=this
    try{
      while(!signal.aborted&&this.next<size.length){
        const first=this.next
        // Only the short device queue is filled. No picture data is
        // fetched here. Join adjoining audio packets, never intervening video.
        const target=audioQueueEnd(this.sample,rate,this.origin,this.ctx.currentTime,size.length)
        if(first>=target){
          this.task=setTimeout(()=>this.pump(),9)
          return
        }
        let last=first
        while(last+1<target&&offset[last]+size[last]===offset[last+1])last++
        const length=offset[last]+size[last]-offset[first]
        const bytes=await previewRange(this.resource.url,offset[first],length,signal)
        if(signal.aborted)return
        this.stats.reads++
        for(let i=first;i<=last;i++){
          const packet=new Uint8Array(bytes,offset[i]-offset[first],size[i])
          this.decoder.decode(new EncodedAudioChunk({type:'key',timestamp:Math.round(i*1024000000/rate),data:packet}))
          this.stats.packets++;this.next++
        }
      }
      if(!signal.aborted)await this.decoder.flush()
    }catch(e){if(!signal.aborted)this.fail(e)}
  }
}
