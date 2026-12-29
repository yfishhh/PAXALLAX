import {Renderer} from './renderer.mjs'
import {RenderTrace} from './render-trace.mjs'
import {frameCache} from './frame-cache.mjs'
import {AheadMedia,amplitudeFor,resources} from './media.mjs'
import {compView,childFrame} from './comps.mjs'
import {heldChild} from './comp-surfaces.mjs'
import {pendingImage} from './still-images.mjs'
import {TileBook,freezeLimit,frozen} from './frozen-frames.mjs'
import {missingSource} from './asset-readiness.mjs'

const now=()=>performance.now()
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const yieldTask=()=>globalThis.scheduler?.yield?.()??delay(0)
async function finish(gl,signal){
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
  if(!fence)throw Error('无法等待当前画面，请检查显存占用。')
  gl.flush()
  try{
    let until=now()+60000
    while(true){
      signal.throwIfAborted()
      const result=gl.clientWaitSync(fence,0,0)
      if(result===gl.ALREADY_SIGNALED||result===gl.CONDITION_SATISFIED)break
      if(result===gl.WAIT_FAILED||gl.isContextLost()||now()>until)throw Error('显卡未能完成这一帧，请检查图形设备。')
      await delay(1)
    }
    if(gl.getError()!==gl.NO_ERROR)throw Error('显卡未能完成这一帧，请检查图形设备。')
  }finally{gl.deleteSync(fence)}
}
async function renderJob(p,from,end,signal,fn){
  signal.throwIfAborted()
  const used=new Set(),missing=missingSource(p,from,end,false,used)
  if(missing)throw Error(missing.reason)
  await document.fonts.ready
  await Promise.all(Array.from(used,id=>{
    const item=resources.get(id)
    return item?.waveTask||item?.el&&pendingImage(item.el)
  }))
  signal.throwIfAborted()
  const media=new AheadMedia(true)
  media.originals=true
  const canvas=document.createElement('canvas')
  let engine
  try{
    engine=new Renderer(canvas,l=>media.source(l))
    const opts={width:p.width,height:p.height,noDisplay:true,playing:false,amplitudeFor,originals:true,inputFor:l=>media.source(l)}
    return await fn(engine,media,opts)
  }finally{
    media.clear()
    if(engine){
      engine.dispose()
      engine.gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    canvas.width=canvas.height=1
  }
}
export function workInside(p,l,[from,end]){
  const start=Math.max(from,l.start,0),stop=Math.min(end,l.end,p.frames)
  if(stop<=start)return
  const child=p.comps[l.compId]
  let a=Infinity,b=-1
  const put=f=>{
    const n=childFrame(p,l,f)
    if(n>=0&&n<child.frames){a=Math.min(a,Math.floor(n));b=Math.max(b,Math.ceil(n))}
  }
  if(l.remapOn||l.reversed||l.speed!==1){
    if(stop-start>250000)return
    for(let i=start;i<stop;i++)put(i)
  }else{
    const x=childFrame(p,l,start),y=childFrame(p,l,stop-1)
    a=Math.max(0,x);b=Math.min(child.frames-1,y)
  }
  if(a<=b)return [a,Math.min(b+1,child.frames)]
}
export async function freezeComp(p,id,from,end,signal,progress=()=>{}){
  const child=compView(p,id),{width:w,height:h}=child
  if(!Number.isInteger(from)||!Number.isInteger(end)||from<0||end>child.frames||end<=from)throw Error('请检查冻结范围。')
  const budget=freezeLimit(frameCache.limitMB)-frozen.bytes
  const book=new TileBook(w,h,from,end,budget)
  const mark=now()
  let last=0
  try{
    await renderJob(child,from,end,signal,async(r,media,opts)=>{
      const bytes=new Uint8Array(w*h*4)
      let f=from
      opts.transparent=true
      while(f<end){
        signal.throwIfAborted()
        const hold=heldChild(child,f)
        const until=hold?Math.min(end,Math.max(f+1,Math.floor(hold[1]))):f+1
        await media.prepare(child,f,signal)
        signal.throwIfAborted()
        r.render(child,f,{...opts,amplitude:amplitudeFor(child,f)})
        await finish(r.gl,signal)
        r.read(bytes)
        book.write(f,until,bytes)
        f=until
        if(now()-last>70||f>=end){
          frameCache.reserveFreeze(book.bytes)
          last=now()
          progress({frames:f-from,total:end-from,bytes:book.bytes,seconds:(last-mark)/1000})
          await yieldTask()
        }
      }
      signal.throwIfAborted()
    })
    return book
  }finally{frameCache.reserveFreeze(0)}
}
// Warm pipelines on the exact requested sample. Measure an uninstrumented
// redraw separately from the pass breakdown. Never infer GPU time by
// subtracting the CPU total from wall-clock time.
export async function inspectFrame(p,f,signal,progress=()=>{},useFrozen=true){
  return renderJob(p,f,f+1,signal,async(r,media,opts)=>{
    const gl=r.gl,start=now()
    media.originals=!useFrozen
    progress({phase:'正在读取当前帧'})
    await media.prepare(p,f,signal)
    const mediaMs=now()-start
    signal.throwIfAborted()
    const config={...opts,preview:true,originals:!useFrozen,uncachedChildren:true,amplitude:amplitudeFor(p,f)}
    const draw=()=>r.render(p,f,config)
    progress({phase:'正在准备着色器'})
    await yieldTask()
    draw()
    await finish(gl,signal)
    progress({phase:'正在测量完整画面'})
    await yieldTask()
    signal.throwIfAborted()
    // Force the last pixel out once for a single end-to-end reference.
    // The trace below never performs one blocking read per effect.
    const before=now()
    draw()
    const dispatch=now()-before
    gl.bindFramebuffer(gl.FRAMEBUFFER,r.stages[r.output].fb)
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
    const wall=now()-before
    if(gl.getError()||gl.isContextLost())throw Error('无法读取当前帧。')
    progress({phase:'正在分析图层与效果'})
    await yieldTask()
    signal.throwIfAborted()
    const trace=new RenderTrace(gl)
    try{
      r.render(p,f,{...config,trace})
      trace.stop()
      await finish(gl,signal)
      const report=await trace.resolve(signal)
      return {report,wall,dispatch,mediaMs,frame:f,fps:p.fps,width:p.width,height:p.height,useFrozen}
    }finally{trace.dispose()}
  })
}
