import {sizeError,outputGeometry} from './resolutions.mjs'
import {outputPlan,canSupersample,exportHelp} from './output.mjs'
import {mediaTracks} from './comps.mjs'
import {roleNames} from './model-spec.mjs'
import {describeCrash,logCrash} from './crash.mjs'
import * as bridge from './bridge.mjs'
import {get,patch,pause,toast,refresh,flushDraft} from './state.mjs'
import {retimed} from './retime.mjs'
import {mappedMix} from './retime-audio.mjs'
import {sourceTime} from './project.mjs'
import {resources,amplitudeFor} from './media.mjs'
import {holdAt} from './ahead-plan.mjs'
import {stillIntervals} from './export-plan.mjs'
import {ExportSource} from './export-source.mjs'
import {Renderer} from './renderer.mjs'
import {chooseEncoder,rememberEncoder,forgetEncoder} from './acceleration.mjs'
import {prepareNV12} from './nv12.mjs'
let controller
export function cancelRender(){
  const busy=get().working
  if(!controller||!busy||busy.cancelling||busy.percent>=100)return
  patch({working:{...busy,cancelling:true,name:'正在取消导出'}})
  controller.abort()
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
function abortable(value,signal){
  if(signal.aborted)return Promise.reject(signal.reason)
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason)
    signal.addEventListener('abort',abort,{once:true})
    Promise.resolve(value).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort))
  })
}
// Check only media used in the requested time range, including nested layers,
// per-part materials and custom projector images.
export function missingSource(p,start,end,includeSound){
  const assets=new Map(p.assets.map(a=>[a.id,a]))
  for(const l of mediaTracks(p,undefined,false,true)){
    if(l.hidden||(l.playOut??l.end)<=start||(l.playIn??l.start)>=end)continue
    if(l.type==='audio'&&(!includeSound||l.muted||l.volume<=0))continue
    const refs=[]
    if(l.asset)refs.push([l.asset,'素材'])
    if(l.type==='particles'&&l.particle==='image'&&l.particleAsset)refs.push([l.particleAsset,'粒子贴图'])
    if(l.type==='light'&&l.lightPattern==='image'&&l.lightType!=='point'&&l.goboAsset)refs.push([l.goboAsset,'投影图片'])
    if(l.type==='model')for(const m of [l,...Object.values(l.materials||{})]){
      for(const [role,name] of Object.entries(roleNames)){
        if(m[role]&&m[role]!=='auto'&&m[role]!=='off')refs.push([m[role],name+'贴图'])
      }
    }
    for(const [id,role] of refs)if(!resources.has(id)){
      const a=assets.get(id)
      return {id:a?.id,reason:'「'+l.name+'」缺少'+role+(a?'「'+a.name+'」':'')}
    }
  }
  return null
}
export function audioMix(p,start,end){
  return mediaTracks(p).filter(l=>!retimed(l)&&!l.hidden&&!l.muted&&l.volume>0&&(l.playOut??l.end)>start&&(l.playIn??l.start)<end&&p.assets.find(a=>a.id===l.asset)?.hasAudio).map(l=>{
    const a=p.assets.find(a=>a.id===l.asset)
    return {path:a.path,builtin:a.builtin,from:Math.max(0,sourceTime(p,l,l.start)),duration:(l.end-l.start)/p.fps,
      delay:Math.max(0,(l.playIn??l.start)-start)/p.fps,skip:(Math.max(start,l.playIn??l.start)-l.start)/p.fps,until:(Math.min(end,l.playOut??l.end)-l.start)/p.fps,speed:l.speed,volume:l.volume/100,fadeIn:l.fadeIn,fadeOut:l.fadeOut}
  })
}
export async function renderMovie(settings){
  if(get().working||controller)return
  pause()
  const {format,width,height,crf,start,end,transparent,sound,fps,smooth=false,ssaa=false}=settings
  const {p}=get(),png=format==='png'
  const preferGPU=format==='mp4'&&settings.encoder==='nvenc'
  let encoder=null,packed=null
  const signal=(controller=new AbortController()).signal
  let renderer,source,active=false,stage='检查工程',frame=null,missing=null,modal=null
  patch({modal:null,working:{percent:0,name:stage,frames:png?1:end-start}})
  try{
    const issue=sizeError(width,height)
    if(issue)throw Error(issue)
    const plan=outputPlan(p,start,png?start+1:end,png?p.fps:fps)
    const {frames,continuous}=plan
    if(ssaa&&!canSupersample(width,height))throw Error('输出尺寸过大，超采样需要更多显存')
    if(format==='mp4'&&(width%2||height%2))throw Error('MP4 导出宽高需要为偶数，请调整输出尺寸')
    const options={outputFps:plan.fps,continuous,smooth:!png&&smooth,
      ...outputGeometry(p,width,height,settings.fit,ssaa),
      transparent:transparent&&format!=='mp4',amplitudeFor,noDisplay:bridge.native}
    missing=missingSource(p,start,png?start+1:end,sound&&!png)
    if(missing)throw Error(missing.reason)
    if(!bridge.native&&!png)throw Error('视频编码需要使用 PAXALLAX3.0 Windows 版')
    stage='准备素材'
    patch({working:{percent:0,name:stage,frames}})
    if(get().dirty&&!get().backupError)await abortable(flushDraft(),signal)
    await abortable(document.fonts.ready,signal)
    await abortable(Promise.all(p.assets.map(a=>resources.get(a.id)?.waveTask)),signal)
    const candidate=bridge.native&&preferGPU?chooseEncoder({...settings,fps:plan.fps},bridge.call):null
    const canvas=document.createElement('canvas')
    stage='初始化渲染器'
    const serial=typeof TESTING!=='undefined'&&TESTING&&!!settings.serial
    const optimize=bridge.native&&!png&&!serial
    const cuts=optimize?stillIntervals(p,options):null
    source=new ExportSource(p,optimize,p.fps/plan.fps)
    renderer=new Renderer(canvas,l=>source.source(l))
    if(bridge.native){
      stage='准备变速音频'
      const tracks=sound&&!png?[...audioMix(p,start,end),...await abortable(mappedMix(p,start,end),signal)]:[]
      if(preferGPU){
        stage='检测硬件编码'
        patch({working:{percent:0,name:stage,frames}})
      }
      encoder=candidate?await abortable(candidate,signal):format==='mp4'?'x264':null
      if(encoder==='nvenc'){
        packed=prepareNV12(renderer,width,height)
        if(!packed&&width%4===0)encoder=await abortable(chooseEncoder({...settings,fps:plan.fps,pixelFormat:'rgba'},bridge.call),signal)
      }
      signal.throwIfAborted()
      stage='创建输出文件'
      const path=await bridge.call('begin',{format,encoder,pixelFormat:packed?'nv12':'rgba',name:p.title+(png?'_'+start:''),width,height,crf,fps:plan.fps,frames,tracks})
      if(!path)return
      active=true
      for(let n=0;!bridge.frameBuffer&&n<300&&!signal.aborted;n++)await sleep(10)
      signal.throwIfAborted()
      if(bridge.frameBuffer?.byteLength!==(packed?.bytes??width*height*4))throw Error('无法创建共享帧缓冲')
    }
    const time=performance.now()
    let lastProgress=0,lastCut=null,pending=null
    // The host has a single shared frame buffer. Overlap the pipe write with
    // the next decoder and draw, never with the next read into that buffer.
    async function drain(){
      if(!pending)return
      const error=await abortable(pending,signal)
      pending=null
      if(error){frame=error.at;stage='写入编码器';throw error.cause}
    }
    for(let i=0;i<frames;i++){
      signal.throwIfAborted()
      frame=plan.at(i)
      const cut=cuts&&holdAt(cuts,frame)[0],repeat=cut!=null&&cut===lastCut
      lastCut=cut
      if(!repeat){
        stage='读取素材'
        await source.prepare(p,frame,continuous,signal,i+1<frames)
        signal.throwIfAborted()
        stage='渲染画面'
        renderer.render(p,frame,{...options,amplitude:amplitudeFor(p,frame)})
        packed?.draw()
      }
      if(bridge.native){
        if(pending)await drain()
        signal.throwIfAborted()
        const bytes=bridge.frameBuffer
        if(!repeat){if(packed)packed.read(bytes);else renderer.read(bytes,width,height)}
        if(!repeat&&options.transparent){
          for(let j=0;j<bytes.length;j+=4){
            const a=bytes[j+3]
            if(!a||a===255)continue
            for(let k=j;k<j+3;k++)bytes[k]=Math.min(255,Math.round(bytes[k]*255/a))
          }
        }
        stage='写入编码器'
        const at=frame
        pending=bridge.call('frame',repeat?{repeat:true}:{}).then(()=>null,cause=>({at,cause}))
        if(serial||i===frames-1)await drain()
      }else{
        const gl=renderer.gl
        if(gl.isContextLost()||gl.getError())throw Error('显卡渲染失败')
        const image=await abortable(new Promise(r=>canvas.toBlob(r)),signal)
        if(!image)throw Error('无法编码 PNG 图片')
        bridge.download(p.title+'.png',image)
      }
      const now=performance.now(),rate=1000*(i+1)/Math.max(1,now-time)
      if(!i||now-lastProgress>=120||i===frames-1){
        lastProgress=now
        patch({working:{name:i===frames-1?'正在封装文件':'渲染中',percent:(i+1)*100/frames,frames,index:i+1,remaining:Math.ceil((frames-i-1)/rate),rate}})
      }
    }
    signal.throwIfAborted()
    if(bridge.native){
      stage='封装文件'
      const path=await bridge.call('end');active=false
      if(encoder&&settings.encoder)rememberEncoder(encoder)
      modal={type:'done',path,encoder,encoderFallback:preferGPU&&encoder!=='nvenc',fps:plan.fps,frames,width,height,seconds:(performance.now()-time)/1000}
    }
  }catch(e){
    if(signal.aborted)toast('已取消导出')
    else{
      const at=stage+(frame==null?'':' · 合成第 '+Math.floor(frame)+' 帧')
      const source=at+' · '+format.toUpperCase()+' '+width+' × '+height+' · '+(fps||p.fps)+' fps'+(ssaa?' · 4× 超采样':'')
      const info=describeCrash(e,'导出中断',source)
      if(encoder==='nvenc')forgetEncoder()
      const retryCPU=encoder==='nvenc'&&/编码失败|nvenc|broken pipe|管道已结束/i.test(info.reason)
      const advice=retryCPU?'硬件编码中断。点「调整后重试」将使用 x264 重新导出。':exportHelp(info.reason)
      modal={type:'error',message:info.reason,at,advice,settings:retryCPU?{...settings,encoder:'x264'}:settings,missing:missing?.id,detail:info.detail}
      if(!missing)logCrash({...info,advice})
    }
  }finally{
    try{
      source?.close()
      if(active)await bridge.call('abort').catch(()=>{})
      try{bridge.release()}catch{}
      if(renderer){
        packed?.dispose()
        renderer.dispose()
        renderer.gl.getExtension('WEBGL_lose_context')?.loseContext()
      }
    }finally{
      controller=null
      patch({working:null,modal});refresh()
    }
  }
}
