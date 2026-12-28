import {native,call,createMotionArea,closeMotionArea} from './bridge.mjs'

// Two layers referencing the same source/time (e.g. a masked foreground and
// a background correction) can share analysis but have independent rendering.
// No source pixels are persisted or sent to a network service.
const limit=64*1024*1024
const fields=new Map(),pending=new Map(),compiled=new Set()
// The helper retains two shape-specialized sessions. Record only completed
// calls and never retain the frames used for warm-up.
const shape=(w,h)=>Math.ceil(w/64)*1024+Math.ceil(h/64)
function remember(w,h){
  const k=shape(w,h)
  compiled.delete(k);compiled.add(k)
  if(compiled.size>2)compiled.delete(compiled.values().next().value)
}
let bytes=0,tail=Promise.resolve(),area,canvas,inputPair,idle,retryAt=0,epoch=0
let warming=null,status=native?'idle':'web'
const stats={done:0,failures:0,hits:0,stale:0,direct:0,preserved:0,ms:0,warmMs:0,inputMs:0,runMs:0,firstMs:0,reused:0,repeat:0,advance:0}
export const motionStats=()=>({...stats,status,bytes,pending:pending.size})
export const motionStatus=()=>status
const listeners=new Set()
export function observeMotion(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
function notify(mode){
  if(mode===status)return
  status=mode;for(const fn of listeners)fn()
}
// The direct player holds one requested picture per reader until its
// WebGL submission. Let it use the helper's split output mapping, without
// allocating a second 9-byte-per-pixel buffer for every in-between frame.
// Multiple layers, paused redraw and helper teardown must retain their own
// copy before a later inference can touch the mapping.
let borrowed=null
function releaseOutput(){
  if(!borrowed)return
  const {field,current}=borrowed
  borrowed=null
  if(!current())return
  const n=field.w*field.h
  const data=area.output.slice(0,n*9)
  field.flow=new Uint16Array(data.buffer,0,n*4)
  field.visibility=data.subarray(n*8)
  stats.preserved++
}
function drop(){
  releaseOutput()
  clearTimeout(idle);compiled.clear();closeMotionArea(area);area=null;canvas=null;inputPair=null
}
function retire(){
  clearTimeout(idle)
  idle=setTimeout(()=>{if(!pending.size&&!warming)drop()},45000)
}
export function clearMotionFields(){
  epoch++;fields.clear();bytes=0;inputPair=null
  if(!pending.size&&!warming)drop()
}
export function analysisSize(w,h,q){
  // Match the trained spatial scale and pad only at the network boundary.
  // In particular, a portrait plate must not be squeezed into a 16:9 tensor.
  const edge=q>=2.5?1280:704
  let s=Math.min(1,edge/Math.max(w,h),1024/Math.sqrt(w*h))
  for(;;){
    const W=Math.max(1,Math.round(s*w)),H=Math.max(1,Math.round(s*h))
    if(Math.ceil(W/64)*Math.ceil(H/64)<=256)return [W,H]
    s*=.97
  }
}
// The first DirectML graph compile is independent of pixel content. Overlap
// it with building the MP4 index and decoding the first GOP. Only a cold,
// actually enabled slow-motion preview can start this single warm-up.
// The scratch result is never entered into either cache.
export function warmMotion(width,height,quality){
  if(!native||!width||!height||quality<2||performance.now()<retryAt)return
  const [w,h]=analysisSize(width,height,quality)
  const key=shape(w,h),session=epoch
  if(compiled.has(key))return
  // Only the graph for the actual opening pose may hold the audio clock.
  // Other layers, an abandoned document or a running inference do not.
  if(warming)return warming.session===session&&warming.key===key?warming:undefined
  if(pending.size)return
  const ticket=warming={key,session,active:true}
  tail=tail.then(async()=>{
    if(session!==epoch||compiled.has(shape(w,h)))return
    const started=performance.now()
    notify('loading')
    if(!area)area=await createMotionArea()
    if(session!==epoch)return
    inputPair=null
    releaseOutput()
    area.view.fill(0,0,w*h*8)
    const kind=await call('motionRun',{ticket:area.ticket,width:w,height:h,sample:500000})
    remember(w,h)
    stats.warmMs+=performance.now()-started
    if(session===epoch)notify(kind===1?'gpu':'cpu')
  }).catch(()=>{
    // A real sample still gets the ordinary recovery path.
    drop();notify('idle')
  }).finally(()=>{
    ticket.active=false
    warming=null
    if(session!==epoch&&!pending.size)drop()
    else retire()
  })
  return ticket
}
// A long pan produces many locally valid but conflicting block matches.
// Estimate the global direction from sparse target-to-source vectors. The
// fraction is independent of plate resolution and of the requested time.
export function localRepair(flow,w,h){
  const half=x=>((x&32768)?-1:1)*(1024+(x&1023))*2**(((x>>10)&31)-25)
  let sx=0,sy=0,n=0
  const limit=Math.max(2,Math.max(w,h)*.022)
  for(let j=0;j<14;j++)for(let i=0;i<22;i++){
    const k=(Math.floor((j+.5)*h/14)*w+Math.floor((i+.5)*w/22))*4
    const x=half(flow[k+2])-half(flow[k]),y=half(flow[k+3])-half(flow[k+1])
    const s=Math.max(limit,Math.hypot(x,y))
    sx+=x/s;sy+=y/s;n++
  }
  const t=Math.min(1,Math.max(0,(Math.hypot(sx,sy)/n-.38)/.30))
  return 1-t*t*(3-2*t)
}
const keyOf=(pair,w,h)=>[pair.url||pair.a.currentSrc||pair.a.src,Math.round(pair.lo*1e6),Math.round(pair.hi*1e6),Math.round(pair.fraction*1e6),w,h].join('|')
let serial=0
export function requestMotion(pair,quality,current,signal=null){
  if(!native||performance.now()<retryAt||!pair||!pair.url&&(!pair.a.videoWidth||!pair.b.videoWidth))return
  const [w,h]=analysisSize(pair.width||pair.a.videoWidth,pair.height||pair.a.videoHeight,quality)
  const key=epoch+'|'+keyOf(pair,w,h),cached=fields.get(key)
  if(cached){stats.hits++;fields.delete(key);fields.set(key,cached);return {field:cached}}
  const consumer={pair,current,signal}
  let job=pending.get(key)
  if(job){job.consumers.push(consumer);return job}
  job={key,w,h,consumers:[consumer],sample:Math.round(pair.fraction*1e6),session:epoch}
  pending.set(key,job)
  job.promise=tail.then(()=>compute(job)).catch(e=>{
    if(job.session!==epoch||job.cancelled)return
    // A missing runtime or a driver failure must not abort the composition.
    ++stats.failures;retryAt=performance.now()+60000;drop();notify('fallback')
    console.warn('本地动作分析暂不可用，已切换到多帧光流。',e.message)
  }).finally(()=>{
    if(pending.get(key)===job)pending.delete(key)
    job.consumers.length=0
    if(job.session!==epoch&&!pending.size&&!warming)drop()
    else retire()})
  tail=job.promise
  return job
}
// Use the same video-frame conversion for the playback element and the
// packet decoder. Canvas otherwise picks different YUV scaling kernels.
function paint(g,frame,y,w,h){
  let owned
  try{
    if(typeof VideoFrame==='function'&&frame instanceof HTMLVideoElement){
      try{owned=new VideoFrame(frame)}catch{}
    }
    g.drawImage(owned||frame,0,y,w,h)
  }finally{owned?.close()}
}
async function runMotion(job,options){
  // Rebuilding a model is expensive. Normal scrubs cancel the JS consumer
  // only. Interrupt a stuck, abandoned direct request after a grace period.
  const signals=job.consumers.map(c=>c.signal).filter(Boolean)
  if(!signals.length)return call('motionRun',options)
  const preview=String(++serial),start=performance.now()
  let timer
  const cancel=()=>{
    if(job.consumers.some(c=>c.current())||pending.get(job.key)!==job)return
    job.cancelled=true
    pending.delete(job.key)
    inputPair=null
    compiled.clear()
    call('motionCancel',{ticket:options.ticket,preview}).catch(()=>{})
  }
  const stop=()=>{
    clearTimeout(timer)
    timer=setTimeout(cancel,Math.max(0,750-(performance.now()-start)))
  }
  for(const signal of signals)signal.addEventListener('abort',stop,{once:true})
  try{return await call('motionRun',{...options,preview})}
  finally{
    clearTimeout(timer)
    for(const signal of signals)signal.removeEventListener('abort',stop)
  }
}
async function compute(job){
  const {w,h,key,sample,consumers,session}=job
  if(session!==epoch||performance.now()<retryAt||!consumers.some(c=>c.current())){stats.stale++;return}
  clearTimeout(idle)
  if(!area){notify('loading');area=await createMotionArea()}
  const active=consumers.find(c=>c.current())
  if(!active||session!==epoch){stats.stale++;return}
  const {a,b,url}=active.pair
  const start=performance.now()
  releaseOutput()
  // Sequential VideoFrame objects are immutable. Several slow-motion
  // samples share the exact same two inputs, but each still gets its own
  // inference at its own fraction. Never reuse a mutable HTMLVideoElement.
  const immutable=url&&typeof VideoFrame==='function'&&a instanceof VideoFrame&&b instanceof VideoFrame
  const previous=immutable&&inputPair?.w===w&&inputPair.h===h?inputPair:null
  const same=!!previous&&previous.a===a&&previous.b===b
  const repeat=area.split&&same
  const advance=area.split&&!same&&previous?.b===a
  if(same){
    if(repeat)stats.repeat++
    else area.view.set(previous.data)
    stats.reused+=2
  }else{
    if(!canvas)canvas=document.createElement('canvas')
    if(canvas.width!==w||canvas.height!==2*h){canvas.width=w;canvas.height=2*h}
    const g=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
    g.imageSmoothingEnabled=true;g.imageSmoothingQuality='medium'
    let data
    if(previous?.b===a){
      if(advance)stats.advance++
      data=previous.data
      data.copyWithin(0,w*h*4)
      paint(g,b,h,w,h)
      data.set(g.getImageData(0,h,w,h).data,w*h*4)
      stats.reused++
    }else{
      paint(g,a,0,w,h);paint(g,b,h,w,h)
      data=g.getImageData(0,0,w,h*2).data
    }
    if(data.buffer!==area.view.buffer)area.view.set(data)
    // In split mode the helper never overwrites these source pixels, even
    // on a failed call. Legacy hosts still need a private input copy.
    inputPair=immutable?{w,h,a,b,data:area.split?area.view.subarray(0,w*h*8):data}:null
  }
  if(typeof TESTING!=='undefined'&&TESTING)globalThis.motionProof?.('input',sample,w,h,area.view.subarray(0,w*h*8))
  const submitted=performance.now()
  stats.inputMs+=submitted-start
  const kind=await runMotion(job,{ticket:area.ticket,width:w,height:h,sample,input:repeat?'reuse':advance?'next':'set'})
  if(job.cancelled)return
  remember(w,h)
  stats.runMs+=performance.now()-submitted
  if(!stats.done)stats.firstMs=performance.now()-start
  if(session!==epoch){inputPair=null;return}
  if(kind!==1&&kind!==2)throw Error('补帧引擎状态异常')
  const direct=area.split&&consumers.length===1&&active.signal&&active.current()
  const count=w*h,copy=direct?area.output.subarray(0,count*9):area.output.slice(0,count*9)
  const field={w,h,flow:new Uint16Array(copy.buffer,copy.byteOffset,4*count),visibility:copy.subarray(count*8)}
  if(typeof TESTING!=='undefined'&&TESTING)globalThis.motionProof?.('result',sample,w,h,direct?copy.slice():copy)
  field.repair=localRepair(field.flow,w,h)
  ++stats.done;stats.ms+=performance.now()-start
  if(direct){
    borrowed={field,current:active.current}
    stats.direct++
  }else{
    fields.set(key,field);bytes+=copy.byteLength
  }
  while(fields.size>1&&bytes>limit){
    const first=fields.keys().next().value
    bytes-=fields.get(first).flow.buffer.byteLength
    fields.delete(first)
  }
  notify(kind===1?'gpu':'cpu')
  return field
}
