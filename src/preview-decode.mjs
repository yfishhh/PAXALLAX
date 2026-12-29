import {clamp} from './math.mjs'
import {native,previewRange} from './bridge.mjs'
import {flowActive,sourceTime,slowOf} from './retime.mjs'
import {flowOptions} from './flow-pair.mjs'
import {movieDirectory} from './movie-directory.mjs'
import {orderedAvc} from './avc-order.mjs'
import {retainPacket} from './dx/avc-packets.mjs'
import {requestMotion} from './motion-fields.mjs'

const audioTables=new WeakMap()
export const directAudioIndex=r=>audioTables.get(r)
const tables=new WeakMap(),failedWarmups=new WeakSet()
const retryable=message=>Object.assign(Error(message),{retryDecode:true})
export const decodeCounts={indexes:0,opens:0,packets:0,frames:0,reads:0,resets:0,fallbacks:0,lastError:'',warmups:0,savedLiveFrames:0,directReads:0,colorRetries:0,extensions:0,recoveries:0}
const BLOCK=2*1024*1024
async function range(url,start,length,signal){
  if(!Number.isSafeInteger(start)||start<0||length<=0||length>33554432)throw Error('invalid media range')
  if(native&&length<=BLOCK&&url.startsWith('https://media.tideframe.local/')){
    try{
      const data=await previewRange(url,start,length,signal)
      decodeCounts.directReads++
      return data
    }catch{signal.throwIfAborted()}
  }
  const r=await fetch(url,{headers:{Range:'bytes='+start+'-'+(start+length-1)},signal})
  if(r.status!==206||Number(r.headers.get('content-length'))>length){
    r.body?.cancel().catch(()=>{})
    throw Error('unsupported range request '+r.status)
  }
  const data=await r.arrayBuffer()
  if(!data.byteLength||data.byteLength>length)throw Error('empty byte range')
  return data
}
function readIndex(url,metadata=false){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('decode-worker.js'),controller=new AbortController()
    let total=0,steps=0,last=-1
    const timer=setTimeout(()=>finish(null,retryable('MP4 index timeout')),8500)
    function finish(t,error){
      clearTimeout(timer);controller.abort();worker.terminate()
      if(error)reject(error)
      else resolve(t)
    }
    worker.onerror=e=>{e.preventDefault();finish(null,Error('media worker unavailable'))}
    worker.onmessage=({data})=>{
      if(data.table){decodeCounts.indexes++;finish(data.table)}
      else if(data.error)finish(null,Error(data.error))
      else if(metadata)finish(null,Error('incomplete MP4 directory'))
      else read(data.next)
    }
    async function read(start){
      try{
        if(++steps>80||total>48*1024*1024||start<=last)throw Error('unsupported index layout')
        last=start
        const bytes=await range(url,start,start===0?256*1024:1024*1024,controller.signal)
        total+=bytes.byteLength
        worker.postMessage({bytes,start},[bytes])
      }catch(e){if(!controller.signal.aborted)finish(null,e)}
    }
    if(metadata){
      movieDirectory((offset,n)=>range(url,offset,n,controller.signal)).then(bytes=>{
        if(!controller.signal.aborted)worker.postMessage({bytes,start:0},[bytes])
      }).catch(error=>{if(!controller.signal.aborted)finish(null,error)})
    }else read(0)
  })
}
// A native video element can signal loadeddata before the compositor has made
// the first decoded surface available to VideoFrame. Read the actual matrix
// from that player, including for untagged HD assets. Guessing a matrix can
// change colours every time a blue cached span starts or stops.
export function captureVideoColor(resource){
  if(resource.videoColor)return resource.videoColor
  if(typeof VideoFrame!=='function'||resource.el?.readyState<2)return
  let frame
  try{
    frame=new VideoFrame(resource.el)
    const value=frame.colorSpace.toJSON()
    if(value.matrix)return resource.videoColor=value
  }catch{}finally{frame?.close()}
}
async function playbackColor(resource){
  for(const delay of [0,8,16,32,64]){
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay))
    const color=captureVideoColor(resource)
    if(color)return color
    decodeCounts.colorRetries++
  }
  // Falling back to a second video element keeps the colour conversion
  // consistent on hosts that cannot expose frames to WebCodecs.
  throw retryable('unavailable video colour space')
}
async function indexFor(resource,metadata=false){
  if(!tables.has(resource)){
    const item=readIndex(resource.url,metadata).then(async t=>{
      // Non-square pixels make videoWidth differ from the coded width.
      // The layer already carries the display aspect. Sampling uses normalised UVs.
      if(!t.config.codedWidth||!t.config.codedHeight)throw Error('missing frame size')
      t.config.colorSpace=await playbackColor(resource)
      const support=await VideoDecoder.isConfigSupported(t.config)
      if(!support.supported)throw Error('no decoder')
      if(t.audio)audioTables.set(resource,t.audio)
      return t
    }).catch(error=>{
      // A temporarily unavailable surface must not disable sequential decoding
      // until the project is re-opened. Only actual requests may retry it.
      if((metadata||error?.retryDecode)&&tables.get(resource)===item){
        failedWarmups.add(resource)
        tables.delete(resource)
      }
      throw error
    })
    tables.set(resource,item)
    if(metadata)return item
  }
  const entry=tables.get(resource),directory=directoryJobs.has(resource)
  try{return await entry}
  catch(error){
    // If a live request arrived while the optional directory was being
    // inspected, retry its regular path on layouts that need the full parser.
    if(!metadata&&directory&&tables.get(resource)!==entry)return indexFor(resource)
    throw error
  }
}
const directoryJobs=new WeakSet()
export function importVideoIndex(resource){
  if(!resource?.url?.startsWith('https://media.tideframe.local/')||!/[.](mp4|mov|m4v)$/i.test(resource.asset.name)||
    directoryJobs.has(resource)||tables.has(resource)||!resource.videoColor)return
  directoryJobs.add(resource)
  return indexFor(resource,true).catch(()=>{}).finally(()=>directoryJobs.delete(resource))
}
export function sequentialEligible(resource,l,p){
  const asset=resource?.asset
  return typeof VideoDecoder==='function'&&typeof Worker==='function'&&asset?.type==='video'&&
    (asset.width*asset.height>=720*480||p.fps>=48||asset.duration>60)&&
    !l.reversed&&!/\.(?:webm|avi|mkv|wmv|flv|ts)$/i.test(asset.name)
}
// Build the index while waiting for edits to settle. No video surfaces are
// allocated until the prefetcher actually needs the first adjacent frame.
let warming=0
export function warmIndex(resource){
  if(tables.has(resource)||failedWarmups.has(resource)||warming>=2)return
  decodeCounts.warmups++;warming++
  indexFor(resource).catch(()=>{}).finally(()=>{warming--})
}
function findSample(t,target){
  let lo=0,hi=t.order.length
  while(lo+1<hi){
    const m=(lo+hi)>>>1
    if(t.pts[t.order[m]]<=target)lo=m
    else hi=m
  }
  return lo
}
function packetClass(t,i){
  if(t.inOrder)return
  const packet=t.order[i]
  if(t.key[packet]===packet)return 'key'
  const distance=i-packet
  if(Math.abs(distance)<=16)return distance
}
function duration(t,rank){
  const next=t.order[rank+1]
  return next==null?t.duration:t.pts[next]-t.pts[t.order[rank]]
}

// The decoder walks packets in coding order and retains only a short window
// in display order. The same decoded frame becomes its neighbour in the next
// optical pass, including reordered B frames and nonuniform source intervals.
export class SequenceReader {
  constructor(resource,onDemand=false,original=false){
    this.original=original
    this.onDemand=onDemand
    this.resource=resource;this.frames=new Map();this.start=0
    this.view={readyState:4,seeking:false,videoWidth:resource.asset.width,videoHeight:resource.asset.height}
    this.capacity=clamp(Math.floor(24e6/(resource.asset.width*resource.asset.height)),5,12)
  }
  close(){
    this.closed=true;this.reset()
    this.bytes=null;this.table=null
  }
  reset(){
    this.job?.abort();this.job=null
    if(this.decoder&&this.decoder.state!=='closed')this.decoder.close()
    this.decoder=null;this.pumping=false;this.flushed=false
    for(const frame of this.frames.values())frame.close()
    this.frames.clear()
    this.avc=null
    this.view._frame=null;this.view._pair=null
    this.settle(Error('decoder stopped'))
  }
  init(index){
    this.reset()
    const t=this.table,job=this.job=new AbortController()
    this.next=t.key[t.order[index]]
    this.end=this.next-1;this.lastOutput=-1
    const decoder=this.decoder=new VideoDecoder({
      output:frame=>{
        if(job.signal.aborted){frame.close();return}
        const i=findSample(t,frame.timestamp)
        if(t.pts[t.order[i]]!==frame.timestamp){frame.close();this.fail(Error('decoder timestamp mismatch'));return}
        // Some platform decoders retain a fixed number of packets even
        // for I/P streams. Observe the smallest input depth actually needed
        // for output, excluding queueing during random access and EOF drain.
        if(this.onDemand&&!this.flushed&&i>=this.start&&t.key[this.next-1]===t.key[t.order[i]]){
          const depth=this.next-1-i
          if(depth>=0&&depth<=16){
            this.delay=Math.min(this.delay??16,depth)
            // Reference pictures and B pictures can need different depths.
            // Learn from requested output, excluding random seek backlogs.
            // A nested cut may have shown frame zero from a poster. Its
            // key can still teach us the delay when decoding frame one.
            const shift=packetClass(t,i),cmd=this.pending
            const posterKey=shift==='key'&&i===0&&this.frames.has(0)&&cmd?.supplied&&
              cmd.required.length===1&&cmd.required[0]===1
            if(shift!=null&&cmd&&(cmd.required.at(-1)===i||posterKey)){
              const prior=this.reorderDepth?.get(shift)
              if(prior!=null||cmd.supplied||depth<=2&&this.end===this.next-1){
                this.reorderDepth??=new Map()
                this.reorderDepth.set(shift,Math.min(prior??16,depth))
              }
            }
          }
        }
        this.lastOutput=Math.max(this.lastOutput,i)
        if(i<this.start||this.frames.has(i))frame.close()
        else this.frames.set(i,frame)
        this.settle()
        this.pump()
      },
      error:e=>{if(!job.signal.aborted)this.fail(e)}
    })
    decoder.ondequeue=()=>{if(!job.signal.aborted)this.pump()}
    if(!this.onDemand)decoder.configure(t.config)
    else{
      if(!this.original&&this.ordered===undefined)this.ordered=orderedAvc(t.config,t.inOrder)||null
      if(this.ordered)this.delay=0
      decoder.configure({...t.config,description:this.ordered||t.config.description,optimizeForLatency:true})
    }
    decodeCounts.opens++
  }
  fail(e){
    this.failure=e
    this.settle(e)
  }
  settle(err){
    const cmd=this.pending
    if(!cmd)return
    if(!err&&!cmd.required.every(i=>this.frames.has(i)))return
    this.pending=null;clearTimeout(cmd.timeout);clearTimeout(cmd.supply)
    cmd.signal.removeEventListener('abort',cmd.cancel)
    if(err)cmd.reject(err)
    else cmd.resolve()
  }
  async pump(origin=false){
    // The imported frame can satisfy an exact request immediately. Feed
    // its own key packet while the GPU draws it so codec startup need not
    // delay the next request. Without a pending request stop at packet 0.
    const wanted=()=>!this.onDemand||this.pending||(origin&&this.next===0)
    if(this.closed||this.failure||this.pumping||this.flushed||!this.job||!wanted())return
    const {signal}=this.job,t=this.table,decoder=this.decoder
    this.pumping=true
    try{
      // Feed a small number of compressed samples beyond the requested pair.
      // Do not hold an unbounded set of decoder surfaces when playback pauses.
      while(!signal.aborted&&decoder.decodeQueueSize<6&&this.frames.size<this.capacity){
        // A compressed stream may need reference packets in decode order
        // after its target PTS. Stop when the current request is satisfied.
        if(this.onDemand?!wanted():this.next>this.end+this.capacity-2&&!this.pending)break
        if(this.onDemand&&this.next>this.end&&this.next<t.order.length){
          if(this.ordered||decoder.decodeQueueSize>=1)break
          // Give the decoder time to return this timestamp. A new codec
          // configuration may require a deeper pipeline. Supply one more
          // packet only if this exact request is still outstanding.
          if(this.delay!=null||!t.inOrder){
            const cmd=this.pending
            if(!cmd.supply)cmd.supply=setTimeout(()=>{
              if(this.pending!==cmd||signal.aborted)return
              cmd.supply=0
              this.end=this.next
              cmd.supplied=true
              // Never unleash an entire decoder queue to discover a
              // single dependency. Permit just one more coding packet.
              if(t.inOrder)this.delay=undefined
              this.pump()
            },t.inOrder?14:this.delay==null?1:4)
            break
          }
        }
        if(this.next>=t.order.length){
          this.flushed=true
          await decoder.flush()
          if(!signal.aborted&&this.pending)this.fail(Error('incomplete tail'))
          break
        }
        const i=this.next,a=t.offset[i],n=t.size[i]
        if(!this.bytes||a<this.base||a+n>this.base+this.bytes.byteLength){
          // Normal caching amortizes I/O over a block. Live mode requests
          // only the bytes up to the packet needed for this picture.
          const last=Math.max(i,this.end)
          const length=this.onDemand?Math.max(n,Math.min(BLOCK,t.offset[last]+t.size[last]-a)):Math.max(n,BLOCK)
          const bytes=await range(this.resource.url,a,length,signal)
          if(signal.aborted||!wanted())return
          if(bytes.byteLength<n)throw Error('truncated packet')
          this.bytes=bytes;this.base=a;decodeCounts.reads++
        }
        const chunk=new Uint8Array(this.bytes,a-this.base,n)
        retainPacket(this,t,i,chunk)
        decoder.decode(new EncodedVideoChunk({
          type:t.key[i]===i?'key':'delta',timestamp:t.pts[i],duration:duration(t,t.rank[i]),data:chunk
        }))
        this.next++;decodeCounts.packets++
      }
    }catch(e){if(!signal.aborted)this.fail(e)}
    finally{if(!signal.aborted)this.pumping=false}
  }
  // The project browser may already own this exact first picture. It
  // can be presented while the decoder starts, without reading a frame
  // past the cut. Never present a scaled thumbnail or a moving player.
  firstPicture(t){
    const el=this.resource.el
    if(!el||!el.paused||el.seeking||el.readyState<2||el.currentTime!==0||el.error||
      t.order[0]!==0||t.pts[0]!==0||!t.config.colorSpace||typeof VideoFrame!=='function')return
    let frame
    try{
      frame=new VideoFrame(el)
      if(frame.timestamp===0&&frame.displayWidth===this.view.videoWidth&&frame.displayHeight===this.view.videoHeight&&
        ['matrix','primaries','transfer','fullRange'].every(name=>frame.colorSpace[name]===t.config.colorSpace[name])){
        this.frames.set(0,frame)
        return
      }
    }catch{}
    frame?.close()
  }
  async prepare(l,seconds,signal,p,f,step=1){
    if(!this.table)this.table=await indexFor(this.resource)
    signal.throwIfAborted()
    if(this.closed||this.failure)throw this.failure||Error('closed decoder')
    const t=this.table,last=t.order.length-1
    const index=findSample(t,(seconds+.0005)*1e6),pair=flowActive(l)&&last>0
    const other=pair?(index<last?index+1:index-1):index
    const first=Math.min(index,other),final=Math.max(index,other)
    const lo=t.pts[t.order[first]]/1e6,hi=t.pts[t.order[final]]/1e6
    const fraction=pair?clamp((seconds-lo)/(hi-lo),0,1):0
    const {quality,extended}=pair&&fraction>.0001&&fraction<.9999?flowOptions(l,l.sampleEffectFrame??l.sampleLocalFrame??f,p,hi-lo):{}
    // Pure slow motion does not sample a neighbour on an exact source
    // picture. Motion blur still needs the actual adjacent exposure.
    const blend=pair&&(!this.onDemand||fraction>.0001&&fraction<.9999||l.fx.some(fx=>fx.enabled&&fx.type==='flowBlur'))
    const required=blend?[first,final]:[index]
    if(extended){
      if(first>0)required.unshift(first-1)
      if(final<last)required.push(final+1)
    }
    const begin=required[0],missing=!required.every(i=>this.frames.has(i))
    const from=t.key[t.order[begin]]
    if(!this.decoder||missing&&(begin<this.start||begin<this.lastOutput&&!this.frames.has(begin)||from>this.next+4||this.flushed&&!this.pumping)){
      if(this.decoder)decodeCounts.resets++
      this.init(begin)
      if(this.onDemand&&begin===0&&required.length===1&&!t.inOrder&&l.id?.includes('/'))this.firstPicture(t)
    }
    this.start=Math.max(0,begin-(extended?0:1))
    this.end=Math.max(...required.map(i=>t.order[i]))
    // Group packets on the critical path for *this* output in a single
    // bridge call. Never request a following composition timestamp.
    if(this.onDemand&&!this.ordered){
      const target=required.at(-1)
      const depth=this.reorderDepth?.get(packetClass(t,target))??this.delay
      if(depth)this.end=Math.min(last,Math.max(this.end,target+depth))
    }
    for(const [i,frame] of this.frames)if(i<this.start){frame.close();this.frames.delete(i)}
    if(!required.every(i=>this.frames.has(i)))await new Promise((resolve,reject)=>{
      const cancel=()=>this.settle(signal.reason||Error('cancelled'))
      // A seek into a long GOP can decode dozens of real pictures before
      // reaching the first one we keep. Extend only on verified output, never
      // on packet submission. A stalled decoder still falls back after 2.5 s.
      const cmd=this.pending={required,signal,resolve,reject,cancel}
      let output=this.lastOutput,extensions=0
      const check=()=>{
        if(this.pending!==cmd)return
        if(this.lastOutput<=output||extensions>=2)return this.fail(retryable('decode deadline'))
        extensions++;decodeCounts.extensions++;output=this.lastOutput
        cmd.timeout=setTimeout(check,2500)
      }
      cmd.timeout=setTimeout(check,this.ordered?850:2500)
      signal.addEventListener('abort',cancel,{once:true})
      this.pump()
    })
    else this.pump(this.onDemand&&begin===0&&this.end===0&&this.next===0)
    signal.throwIfAborted()
    decodeCounts.frames++
    this.view._frame=this.frames.get(index)
    this.currentSample=index
    if(typeof TESTING!=='undefined'&&TESTING&&!decodeCounts.color)decodeCounts.color=[t.config.colorSpace,this.view._frame.colorSpace.toJSON()]
    this.view._pair=null
    if(blend){
      const view=this.view._pair={a:this.frames.get(first),b:this.frames.get(final),lo,hi,
        fraction,reverse:index===last,url:this.resource.url,width:this.view.videoWidth,height:this.view.videoHeight}
      if(extended)view.outer=[first-1,final+1].map((i,j)=>{
        const target=j?hi+(hi-lo):lo-(hi-lo)
        return this.frames.has(i)&&Math.abs(t.pts[t.order[i]]/1e6-target)<.18*(hi-lo)?this.frames.get(i):null
      })
      if(quality){
        const motion=requestMotion(view,quality,()=>!signal.aborted&&!this.closed&&this.view._pair===view,this.onDemand?signal:null)
        if(motion)view.field=motion.field||await motion.promise
        signal.throwIfAborted()
      }
      // Bridge a pair boundary as well as several samples in one pair.
      // Never delay the requested frame for speculative decoding. Use only
      // immutable, already decoded neighbours and the real output clock.
      const at=f+step
      if(!this.onDemand&&step>0&&native&&slowOf(l)?.enabled&&l.sampleSeconds==null&&!l.remapOn&&
        !l.pathRetime&&at<l.end&&at<p.frames&&hi>lo){
        const next=sourceTime(p,l,at)
        if(next>seconds){
          const i=findSample(t,(next+.0005)*1e6)
          const a=this.frames.get(i),b=this.frames.get(i+1)
          if(a&&b){
            const lo=t.pts[t.order[i]]/1e6,hi=t.pts[t.order[i+1]]/1e6
            const fraction=(next-lo)/(hi-lo)
            if(fraction>.0001&&fraction<.9999){
              const q=flowOptions(l,at,p).quality
              const sample={url:view.url,width:view.width,height:view.height,a,b,lo,hi,fraction}
              if(q)requestMotion(sample,q,()=>!signal.aborted&&!this.closed&&this.view._pair===view)
            }
          }
        }
      }
    }
    return this.view
  }
}
