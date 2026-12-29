import {AudioMonitor,monitorFrame} from './audio-monitor.mjs'
import {packetAudio,stopPacketAudio,closePacketAudio} from './direct-audio.mjs'
export {packetAudioStats} from './direct-audio.mjs'
import {frameCache} from './frame-cache.mjs'
import {SequenceReader,importVideoIndex,warmIndex,sequentialEligible,decodeCounts,captureVideoColor} from './preview-decode.mjs'
import {clearMotionFields,warmMotion} from './motion-fields.mjs'
import {releasePair,schedulePair,seekPair,pairReady,flowOptions} from './flow-pair.mjs'
import {nextSlowShot} from './motion-budget.mjs'
import {retimed,rate} from './retime.mjs'
import {stopMapped,syncMapped,discardMapped} from './retime-audio.mjs'
import {videoStamp,matchesStamp} from './plate-clock.mjs'
import {id,sourceTime,volumeAt} from './project.mjs'
import {clamp} from './math.mjs'
import {call,native} from './bridge.mjs'
const parsing=new Set()
export function cancelModelReads(){
  for(const cancel of [...parsing])cancel()
}
export function readGeometry(buffer,name,path,companions=[]){
  const worker=typeof TESTING==='undefined'
    ?new Worker(new URL('./model-worker.mjs',import.meta.url),{type:'module',name:'PAXALLAX Model'})
    :new Worker(new URL('./model-worker.js',document.baseURI),{name:'PAXALLAX Model'})
  return new Promise((resolve,reject)=>{
    let done=false
    const finish=(fn,v)=>{
      if(done)return
      done=true
      clearTimeout(timer);parsing.delete(cancel);worker.terminate()
      fn(v)
    }
    const cancel=()=>finish(reject,new DOMException('已取消读取模型','AbortError'))
    const timer=setTimeout(()=>finish(reject,Error('模型解析超过两分钟，请简化几何或拆分部件')),120000)
    parsing.add(cancel)
    worker.onerror=e=>{e.preventDefault();finish(reject,Error(e.message||'后台模型解析中断，请重新导入'))}
    worker.onmessageerror=()=>finish(reject,Error('无法取得网格数据，请降低细分或简化模型'))
    worker.onmessage=async({data})=>{
      if(data.request){
        let bytes=null
        try{
          if(native&&path){
            const url=await call('modelCompanion',{path,name:data.request})
            if(url){const res=await fetch(url);if(res.ok)bytes=await res.arrayBuffer()}
          }else{
            const files=Array.from(companions||[],x=>x?.file||x)
            const match=files.find(f=>[f?.webkitRelativePath,f?.name].some(n=>n&&n.toLowerCase()===data.request.toLowerCase()))
            if(match?.size<=256*1024*1024)bytes=await match.arrayBuffer()
          }
        }catch(e){finish(reject,e)}
        if(!done)worker.postMessage({response:true,bytes},bytes?[bytes]:[])
      }else if(data.error)finish(reject,Error(data.error))
      else finish(resolve,data.result)
    }
    try{worker.postMessage({buffer,name},[buffer])}catch(e){finish(reject,e)}
  })
}
export const resources=new Map()
let mediaVersion=0
const waveQueue=[]
let activeWaves=0,refreshWave=0
function enqueueWave(resource){
  const current=()=>resources.get(resource.asset.id)===resource
  return new Promise(resolve=>{
    waveQueue.push({cancel:resolve,run:async()=>{
      try{
        if(!current())return
        await wave(resource)
        if(current()&&!refreshWave)refreshWave=requestAnimationFrame(()=>{
          refreshWave=0
          redraw()
        })
      }catch{if(current())notice(resource.asset.name+' 的波形暂不可用')}
      finally{resolve()}
    }})
    pumpWaves()
  })
}
function pumpWaves(){
  while(activeWaves<2&&waveQueue.length){
    activeWaves++
    waveQueue.shift().run().finally(()=>{activeWaves--;pumpWaves()})
  }
}
import {frozen} from './frozen-frames.mjs'
function commitResource(version,item){
  if(version!==mediaVersion){
    releaseResource(item)
    throw new DOMException('项目已切换','AbortError')
  }
  if(frozen.entries.size)frozen.invalidateAsset(item.asset.id)
  releaseImage(resources.get(item.asset.id)?.el)
  resources.set(item.asset.id,item)
}
function thumbnail(el,a){
  const canvas=document.createElement('canvas')
  canvas.width=180;canvas.height=Math.max(30,Math.min(200,Math.round(180*a.height/a.width)))
  canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/webp',.82)
}
const clips=new Map(),monitor=new AudioMonitor()
let redraw=()=>{},notice=()=>{}
export function mediaHooks(draw,toast){redraw=draw;notice=toast}
function waitFor(el,event,timeout=18000,signal){
  return new Promise((resolve,reject)=>{
    const ok=()=>{clear();resolve()}
    const error=()=>{clear();reject(Error('无法解码素材，建议转为 H.264、AAC 或 PNG 后导入'))}
    const abort=()=>{clear();reject(new DOMException('已取消导出','AbortError'))}
    const timer=setTimeout(error,timeout)
    function clear(){clearTimeout(timer);el.removeEventListener(event,ok);el.removeEventListener('error',error);signal?.removeEventListener('abort',abort)}
    if(signal?.aborted)return abort()
    signal?.addEventListener('abort',abort,{once:true})
    el.addEventListener(event,ok);el.addEventListener('error',error)
  })
}
function mediaEl(type,url){
  const el=document.createElement(type)
  el.preload=type==='video'?'metadata':'auto';el.playsInline=true;el.crossOrigin='anonymous';el.src=url
  return el
}
export function registerArt(file){
  const el=file.artCanvas
  if(!file.basis||!(el instanceof HTMLCanvasElement)||!el.width||!el.height)throw Error('基础素材尺寸或编号有误')
  const asset={id:file.id||id(),name:file.name,basis:file.basis,type:'image',hasAudio:false,width:el.width,height:el.height}
  let thumb
  commitResource(mediaVersion,{el,asset,get thumb(){return thumb??=thumbnail(el,asset)}})
  return asset
}
export async function makeAsset(file,previewOnly=false){
  if(file.basis&&file.artCanvas)return registerArt(file)
  const companions=file.companions,originalFile=file.file,version=mediaVersion
  if(file.file){
    const f=file.file,nm=f.name||'文件',isModel=/\.(glb|gltf|obj|fbx)$/i.test(nm)
    if(isModel&&f.size>268435456)throw Error('模型文件过大，请控制在 256 MB 以内')
    file={name:nm,type:isModel?'model':file.type||f.type.split('/')[0],url:URL.createObjectURL(f),hasAudio:f.type.startsWith('audio')?true:undefined}
  }
  let {url,path,name,type,hasAudio,builtin}=file
  if(!type&&/\.(glb|gltf|obj|fbx)$/i.test(name||''))type='model'
  if(!['video','audio','image','model'].includes(type))throw Error('暂不支持 '+name)
  const a={id:file.id||id(),name,type,path,builtin,hasAudio},location=builtin?'assets/'+builtin:url
  if(file.basis)a.basis=file.basis
  if(file.shelfKey)a.shelfKey=file.shelfKey
  if(type==='model'){
    let parsed
    try{
      const res=await fetch(location)
      if(!res.ok)throw Error('读取失败 ('+res.status+')')
      if(Number(res.headers.get('content-length'))>268435456)throw Error('模型文件超过 256 MB')
      parsed=await readGeometry(await res.arrayBuffer(),file.shelfKey||name||path||'',path,companions)
    }catch(e){
      if(location?.startsWith('blob:'))URL.revokeObjectURL(location)
      if(e?.name==='AbortError')throw e
      throw Error('无法读取模型。'+(e?.message||e))
    }
    const textures=new Map(),revoke=[]
    let imagePixels=0
    for(const [key,desc] of Object.entries(parsed.textures||{})){
      let turl=null
      try{
        turl=URL.createObjectURL(new Blob([desc.bytes],{type:desc.mime||'image/png'}))
        const img=new Image()
        img.crossOrigin='anonymous';img.src=turl
        await img.decode()
        imagePixels+=img.naturalWidth*img.naturalHeight
        if(!img.naturalWidth||!img.naturalHeight||imagePixels>134217728)throw Error('纹理分辨率过高')
        textures.set(key,img);revoke.push(turl)
      }catch{if(turl)URL.revokeObjectURL(turl);parsed.notes.push('有贴图无法读取或纹理过大，可以手动替换')}
    }
    for(const part of parsed.parts){
      part.material=part.material||{color:[1,1,1,1],textureKey:null,texture:null}
      const key=part.material.textureKey
      part.material.texture=key?textures.get(key)||null:null
      for(const prefix of ['normal','orm','ao','emissive']){
        const id=part.material[prefix+'Key']
        if(id)part.material[prefix+'Image']=textures.get(id)||null
      }
    }
    a.width=Math.max(1,Math.round(parsed.bounds.w))
    a.height=Math.max(1,Math.round(parsed.bounds.h))
    a.depth=Math.max(1,Math.round(parsed.bounds.d))
    a.triCount=parsed.triCount||0
    a.vertexCount=parsed.vertexCount||0
    a.format=parsed.format
    a.hasTexture=parsed.parts.some(part=>!!part.material?.texture)
    a.notes=[...new Set(parsed.notes||[])].slice(0,24)
    if(parsed.rig){
      a.jointCount=parsed.rig.bones.length
      a.jointMap=parsed.rig.bones.map(i=>[i,parsed.rig.nodes[i].name,parsed.rig.nodes[i].up])
      a.motionClips=parsed.rig.clips.map(c=>({name:c.name,duration:c.duration}))
    }
    commitResource(version,{url:location,asset:a,model:{parts:parsed.parts,bounds:parsed.bounds,rig:parsed.rig},revoke})
    return a
  }
  let el=type==='image'?new Image():mediaEl(type,location)
  if(type==='image'){
    el.crossOrigin='anonymous';el.src=location
    // A saved asset already has its dimensions. Start the bounded static
    // texture conversion alongside the editor's own decode so the GPU
    // upload doesn't land on the first few frames of playback. The
    // decoded element remains authoritative, even for a relinked file.
    if(file.id)prepareImage(el,file,originalFile,true)
    try{await el.decode()}catch{releaseImage(el);throw Error('无法解码图片，建议转为 PNG 或 JPG 后导入')}
    if(file.width!==el.naturalWidth||file.height!==el.naturalHeight)releaseImage(el)
    if(!el.naturalWidth||!el.naturalHeight)throw Error('无法读取图片尺寸')
    a.width=el.naturalWidth;a.height=el.naturalHeight
  }else{
    try{
      if(el.readyState<2)await waitFor(el,'loadeddata')
    }catch(err){
      if(!native||!path)throw err
      notice('正在为 '+name+' 生成兼容预览…')
      const proxy=await call('proxy',{path})
      el=mediaEl(type,proxy);await waitFor(el,'loadeddata',30000)
    }
    a.duration=el.duration
    if(!(a.duration>0&&isFinite(a.duration)))throw Error('无法读取时长')
    if(type==='video'){a.width=el.videoWidth;a.height=el.videoHeight}
  }
  const resource={url:el.src,el,asset:a,previewStamp:el.src===location?file.previewStamp:null}
  if(type==='video'&&typeof VideoFrame==='function'&&!captureVideoColor(resource)){
    // With preload=metadata Chromium may suspend at loadeddata, before a
    // drawable surface exists. A single seek to frame 0 also fixes thumbnails
    // without turning on continuous downloads for unused project media.
    try{
      el.currentTime=0
      if(el.seeking)await waitFor(el,'seeked',1500)
      captureVideoColor(resource)
    }catch{}
  }
  if(type==='video')resource.thumb=thumbnail(el,a)
  else if(type==='image'){
    // The library reuses the decoded source. Only a shelf save needs a
    // separate portable WebP. Avoid N synchronous encodes during open.
    let value
    Object.defineProperty(resource,'thumb',{get(){return value??=thumbnail(el,a)}})
  }
  commitResource(version,resource)
  if(type==='image')prepareImage(el,a,originalFile)
  if(hasAudio&&!previewOnly||type==='audio')resource.waveTask=enqueueWave(resource)
  return a
}
async function wave(item){
  let peaks
  if(native&&item.asset.path){
    const base64=await call('peaks',{path:item.asset.path})
    if(resources.get(item.asset.id)!==item)return
    const binary=atob(base64)
    peaks=new Float32Array(binary.length)
    for(let i=0;i<binary.length;i++)peaks[i]=binary.charCodeAt(i)/255
  }else{
    const raw=await (await fetch(item.url)).arrayBuffer()
    if(resources.get(item.asset.id)!==item)return
    const ctx=new OfflineAudioContext(1,1,16000)
    const audio=await ctx.decodeAudioData(raw)
    if(resources.get(item.asset.id)!==item)return
    let pcm=audio.getChannelData(0)
    const stride=160
    peaks=new Float32Array(Math.ceil(pcm.length/stride))
    for(let i=0;i<pcm.length;i++)peaks[Math.floor(i/stride)]=Math.max(peaks[Math.floor(i/stride)],Math.abs(pcm[i]))
  }
  item.peaks=peaks
}
// Estimate periodicity from transient energy at 100 Hz. Leave manual correction to the editor.
export function detectTempo(peaks){
  if(!peaks?.length||peaks.length<240)throw Error('分析需要至少 2.4 秒的音频波形')
  const n=Math.min(18000,peaks.length)
  const env=new Float32Array(n)
  let mean=0
  for(let i=0;i<n;i++){env[i]=Math.max(0,peaks[i]-mean);mean=.87*mean+.13*peaks[i]}
  let best=0,bpm=120,offset=0
  for(let b=65;b<=200;b++){
    let score=0
    for(let beat=1;beat<=4;beat++){
      const d=Math.round(6000/b*beat)
      for(let i=d;i<n;i++)score+=env[i]*env[i-d]/Math.sqrt(beat)
    }
    if(score>best){best=score;bpm=b}
  }
  if(!best)throw Error('没有检测到清晰的节奏')
  const step=6000/bpm
  let top=0
  for(let t=0;t<step;t++){
    let val=0
    for(let i=t;i<n-.5;i+=step)val+=env[Math.round(i)]
    if(val>top){top=val;offset=t/100}
  }
  return {bpm,offset}
}
export function amplitudeFor(p,f){
  const sounds=mediaTracks(p,f).filter(l=>l.asset&&playingAt(l,f)&&!l.muted&&resources.get(l.asset)?.peaks)
  let held
  return (source,pose)=>{
    if(pose!=null&&pose!==f){
      if(held?.f!==pose)held={f:pose,read:amplitudeFor(p,pose)}
      return held.read(source)
    }
    const l=sounds.find(l=>l.id===source||l.id.startsWith(source+'/'))||sounds.find(l=>l.type==='audio')||sounds[0]
    if(!l)return 0
    const peaks=resources.get(l.asset).peaks,i=Math.floor(sourceTime(p,l,f)*100)
    let a=0
    for(let j=0;j<20;j++)a=Math.max(a,(peaks[i-j]||0)*(1-j/20))
    return a*volumeAt(p,l,f)
  }
}
// A layer may borrow the library's decoder or own a temporary duplicate.
// Replacing the layer must not clear a library source needed by undo, another
// layer, a later reinsert or a tracking pass.
const clipOwners=new WeakMap()
function onClipSeeked({currentTarget:v}){
  if(v._nextTime!=null&&Math.abs(v.currentTime-v._nextTime)>.0005){
    const next=v._nextTime;v._nextTime=null;v.currentTime=next
  }else{
    v._nextTime=null;redraw()
  }
}
function onClipReady(){redraw()}
function releaseClip(el){
  const library=resources.get(clipOwners.get(el))?.el===el
  clipOwners.delete(el)
  el.removeEventListener('seeked',onClipSeeked)
  el.removeEventListener('loadeddata',onClipReady)
  el._nextTime=null;el._priorTarget=null;el._syncAt=0
  monitor.detach(el);releasePair(el);el.pause()
  if(!library){el.removeAttribute('src');el.load()}
}
function playElement(l){
  const r=resources.get(l.asset)
  if(!r)return
  if(l.type==='image')return r.el
  const old=clips.get(l.id)
  if(old?.src===r.url&&!monitor.failed(old))return old
  if(old)releaseClip(old)
  const v=l._soundOnly||monitor.failed(r.el)||Array.from(clips.values()).includes(r.el)?mediaEl(l.type,r.url):r.el
  clipOwners.set(v,l.asset)
  v.addEventListener('seeked',onClipSeeked)
  v.addEventListener('loadeddata',onClipReady)
  clips.set(l.id,v)
  return v
}
export function sourceOf(l){return l.type==='image'?resources.get(l.asset)?.el:clips.get(l.id)}
// Follow a live, forward audio stream during playback, including the latency
// of the audio device. A stalled or missing player must never trap the playhead.
let audioClock=null
export const followsAudio=p=>audioClock?.p===p
export function playbackFrame(p,now,expected){
  const c=audioClock
  if(!c||c.p!==p)return null
  const el=c.el,pos=el.currentTime
  if(el.error||el.paused||el.ended||!Number.isFinite(pos)){
    audioClock=null;return null
  }
  if(!el.seeking&&pos>c.last+1e-5){c.last=pos;c.progress=now}
  const f=c.frame+(pos-c.position)*p.fps/c.rate
  if(now-c.progress>240||Math.abs(f-expected)>.42*p.fps){
    audioClock=null;return null
  }
  const value=native&&monitor.routes.has(el)?monitorFrame(c,now,f,p.fps):f
  return Math.max(c.frame,value)
}
export function stopAll(){
  audioClock=null
  stopPacketAudio()
  monitor.pause()
  stopMapped()
  for(const v of clips.values())if(!v.paused)v.pause()
}
export function sync(p,f,playing,mute,cachedPicture=false,priming=false,onDemand=false){
  syncMapped(p,f,playing&&!mute,notice)
  const ids=new Set(),split=hasCadence(p),tracks=split?mediaTracks(p,f,false,false,true).filter(l=>l.type==='video'):mediaTracks(p,f)
  if(split){
    // A held element must stay paused. Keep a separate continuous audio
    // player across the boundaries of a short adjustment to avoid dropouts.
    const detached=new Set(tracks.filter(l=>l._detached).map(l=>l.id))
    for(const l of mediaTracks(p,f)){
      if(l.type==='audio')tracks.push(l)
      else if(detached.has(l.id)&&!l.muted&&!retimed(l)&&l.volume>0&&resources.get(l.asset)?.asset?.hasAudio!==false)
        tracks.push({...l,id:'@sound/'+l.id,type:'audio',_soundOnly:true})
    }
  }
  if(!playing||mute||audioClock?.p!==p)audioClock=null
  let buffered,hasClock=false,preferred=null,packet=null
  // Preserve each layer's own parent gain, fades and mute state. Add
  // them in the Web Audio mixer, allowing gain above unity for identical
  // overlapping copies. Never replace a running media element mid-clip.
  const group=native&&onDemand&&playing&&!mute&&!priming&&!split&&repeatedSound(tracks,l=>
    !clips.has('@live/'+l.id)&&resources.get(l.asset)?.asset?.hasAudio===true)
  if(group){
    const first=group[0],gain=group.reduce((sum,l)=>sum+volumeAt(p,l,f),0)
    const clock=audioClock
    const offset=clock?.p===p&&!clock.el.seeking&&!clock.el.paused?
      clamp((clock.frame-f)/p.fps+(clock.el.currentTime-clock.position)/clock.rate,-.01,.04):null
    packet=packetAudio(resources.get(first.asset),first.id,first.sampleSeconds,gain,monitor,offset)
  }
  for(const l of tracks){
    if(group&&packet&&group.includes(l))continue
    if(!['video','audio'].includes(l.type)||!playingAt(l,f)||l.type==='audio'&&(!playing||mute||l.muted||retimed(l)))continue
    // Direct mode owns video via the timestamp reader. Only run an audio
    // element here, never a second video decoder or a speculative pair seek.
    if(onDemand&&l.type==='video'&&(!playing||mute||l.muted||l._detached||retimed(l)||resources.get(l.asset)?.asset?.hasAudio===false))continue
    if(onDemand&&tracks.length===1&&!clips.has('@live/'+l.id)&&l.type==='video'&&l.speed===1&&!l.pathRetime&&!l.id.includes('/')&&!l._stepped){
      const position=sourceTime(p,l,l.sampleFrame??f)
      packet=packetAudio(resources.get(l.asset),l.id,position,volumeAt(p,l,f))
      if(packet){
        if(audioClock?.el===packet)hasClock=true
        else preferred={p,el:packet,type:l.type,frame:f,position,rate:1,last:position,progress:performance.now()}
        continue
      }
    }
    const clip=onDemand&&l.type==='video'?{...l,id:'@live/'+l.id,type:'audio',_soundOnly:true}:l
    const el=playElement(clip)
    if(!el)continue
    ids.add(clip.id)
    const silent=!!(mute||l.muted||l._detached||resources.get(l.asset)?.asset?.hasAudio===false)
    // Retimed sound is already played by syncMapped (or the independent
    // sound track for cadence). A cached picture needs no live seek at all.
    if(cachedPicture&&l.type==='video'&&(l._stepped||retimed(l))){
      if(!el.paused)el.pause()
      el._nextTime=null
      decodeCounts.savedLiveFrames++
      continue
    }
    // A fully cached silent picture doesn't need a second, hidden decoder
    // playing the same 4K stream. Leave an ample runway for live fallback.
    if(playing&&cachedPicture&&l.type==='video'&&silent){
      const max=Math.max(12,Math.ceil(p.fps*.85))
      buffered??=frameCache.contiguous(p,f,max)
      if(buffered>=(el._heldByCache?Math.ceil(max*.46):max)){
        if(!el.paused)el.pause()
        el._heldByCache=true;el._nextTime=null
        decodeCounts.savedLiveFrames++
        continue
      }
    }
    el._heldByCache=false
    // On a cold start let the sequential reader fetch the index first.
    // Downloading the entire silent plate during preroll can delay a tail
    // index by hundreds of milliseconds in an embedded media host.
    if((playing||priming&&!silent)&&el.preload==='metadata')el.preload='auto'
    // A new audio element may still have duration=NaN. The imported
    // duration is already known. A guessed one-second end sends mid-clip
    // starts to 0.999 s until the normal drift correction kicks in.
    const duration=el.duration||resources.get(l.asset)?.asset?.duration||1
    const target=clamp(sourceTime(p,l,l.sampleFrame??f)+.0005,0,Math.max(0,duration-.001))
    const freePlay=playing&&!l._stepped&&!retimed(l),starting=freePlay&&el.paused
    el.muted=!!(mute||l.muted||!freePlay||l._detached);el.volume=volumeAt(p,l,f);el.playbackRate=l.speed
    if(!freePlay&&!el.paused)el.pause()
    // Repeated seeks during preroll throw away the audio and video that
    // the player is still decoding. Give a correction time to take effect.
    const running=freePlay&&!starting,clock=performance.now(),drift=Math.abs(el.currentTime-target)
    const discontinuity=running&&(target<(el._priorTarget??0)-.001||Math.abs(target-(el._priorTarget??target))>.25)
    const audible=freePlay&&!el.muted&&!l.pathRetime&&!l.id.includes('/')&&l.speed>0&&
      (l.type==='audio'||resources.get(l.asset)?.asset?.hasAudio!==false)
    if(audible){
      if(el===audioClock?.el&&!discontinuity&&!starting)hasClock=true
      if((starting||discontinuity)&&(!preferred||l.type==='audio'&&preferred.type!=='audio')){
        preferred={p,el,type:l.type,frame:f,position:target,rate:l.speed,last:target,progress:clock}
      }
    }
    const syncReady=!running||discontinuity||(!el.seeking&&el.readyState>=3&&clock>=(el._syncAt||0))
    if(el.readyState>=1&&syncReady&&drift>(running?Math.max(.068*l.speed,1.55*l.speed/p.fps):.0005)){
      if(!freePlay&&el.seeking)el._nextTime=target
      else{el._nextTime=null;el.currentTime=target;el._syncAt=clock+180}
    }
    el._priorTarget=target
    if(!onDemand&&l.type==='video'&&!cachedPicture)schedulePair(el,l,Math.max(0,target-.0005),p.fps,redraw,l.sampleEffectFrame??l.sampleLocalFrame??f,p)
    if(starting){
      // Set the default playback position before the demuxer has metadata.
      // Repeated metadata listeners otherwise initiate competing seeks.
      if(!el.readyState&&target>.0005)el.currentTime=target
      if(native&&clip.type==='audio'&&!el.muted)monitor.start(el)
      el._nextTime=null;el._syncAt=clock+450;el.play().catch(()=>{})
    }
    if(!el.readyState&&!freePlay)el.addEventListener('loadedmetadata',()=>{el.currentTime=target},{once:true})
  }
  if(!packet)stopPacketAudio()
  if(!hasClock)audioClock=preferred
  for(const [key,el] of clips){
    if(ids.has(key))continue
    if(!tracks.some(l=>l.id===key)){
      releaseClip(el);clips.delete(key)
    }else{
      if(!el.paused)el.pause()
      monitor.detach(el)
    }
  }
}
export function videosReady(p,f){
  for(const l of pictureTracks(p,f)){
    if(l.type!=='video'||!playingAt(l,f))continue
    const el=clips.get(l.id)
    if(!el||el.readyState<2||el.seeking||el._nextTime!=null||!pairReady(el))return false
    const target=clamp(sourceTime(p,l,l.sampleFrame??f)+.0005,0,Math.max(0,el.duration-.001))
    if(!el.paused&&!matchesStamp(videoStamp(el),target))return false
    if(el.paused&&Math.abs(el.currentTime-target)>.0006)return false
  }
  return true
}
export async function seekExact(p,f,continuous=false,signal){
  await Promise.all(pictureTracks(p,f,continuous).filter(l=>playingAt(l,f)&&l.type==='video').map(async l=>{
    const v=playElement(l)
    if(!v)throw Error(l.name+' 素材缺失')
    v.pause();v._nextTime=null
    if(v.readyState<1)await waitFor(v,'loadedmetadata',18000,signal)
    const target=clamp(sourceTime(p,l,l.sampleFrame??f)+.0005,0,Math.max(0,v.duration-.001))
    if(Math.abs(v.currentTime-target)>.0001)v.currentTime=target
    if(v.seeking)await waitFor(v,'seeked',18000,signal)
    if(v.readyState<2)await waitFor(v,'loadeddata',18000,signal)
    await seekPair(v,l,Math.max(0,target-.0005),p.fps,redraw,waitFor,signal,l.sampleEffectFrame??l.sampleLocalFrame??f,p)
  }))
}
function releaseResource(r){
  monitor.detach(r.el)
  releaseImage(r.el)
  if(r.url?.startsWith('blob:'))URL.revokeObjectURL(r.url)
  for(const u of r.revoke||[])URL.revokeObjectURL(u)
  if(r.el instanceof HTMLMediaElement){r.el.pause();r.el.removeAttribute('src');r.el.load()}
}
export function discardAsset(id){
  const r=resources.get(id)
  if(r)releaseResource(r)
  if(frozen.entries.size)frozen.invalidateAsset(id)
  resources.delete(id)
}
export function clearMedia(){
  mediaVersion++
  for(const task of waveQueue)task.cancel()
  waveQueue.length=0
  if(refreshWave){cancelAnimationFrame(refreshWave);refreshWave=0}
  clearMotionFields()
  cancelModelReads()
  stopAll();for(const v of clips.values())releaseClip(v);clips.clear()
  monitor.clear();closePacketAudio();discardMapped()
  for(const r of resources.values())releaseResource(r)
  resources.clear()
}

import {mediaTracks,pictureTracks,hasCadence,playingAt} from './comps.mjs'

// The preview cache never seeks, pauses or attaches audio to the live player.
// One muted decoder per active instance, including repeated nested comps.
// A nested project does not need to build a movie index in the middle of
// a cut. Gather at most four unique sources while the document is at rest.
// No timestamps, VideoDecoder, preview frames or audio are requested here.
export async function importMovieDirectories(p,current){
  if(!p.comps||!native||!p.layers.some(l=>l.type==='comp'&&!l.hidden))return
  const documents=new Set([p]),seen=new Set()
  for(const doc of documents){
    for(const l of doc.layers){
      if(l.hidden)continue
      if(l.type==='comp'&&p.comps[l.compId])documents.add(p.comps[l.compId])
      if(l.type!=='video'||seen.has(l.asset)||!current())continue
      const resource=resources.get(l.asset)
      if(!sequentialEligible(resource,l,p))continue
      seen.add(l.asset)
      await importVideoIndex(resource)
      if(!current()||seen.size>=4)return
    }
  }
}

export function primeVideoIndex(l,p){
  const resource=resources.get(l.asset)
  if(!sequentialEligible(resource,l,p))return false
  warmIndex(resource)
  return true
}
// A saved project already describes the source size and enabled effects.
// Start only a graph needed at the opening timestamp. No media reader,
// future frame lookup or pixel cache participates in graph initialization.
export function prepareCurrentMotion(p,frame){
  if(!native)return
  for(const l of p.layers){
    if(l.type!=='video'||l.hidden||!l.fx?.some(e=>e.enabled&&e.type==='flowSlow')||l.expr&&Object.keys(l.expr).length||
        !playingAt(l,frame)||rate(l)>=1||l.end<=frame+1)continue
    const a=p.assets.find(v=>v.id===l.asset)
    if(!a||![a.width,a.height].every(n=>Number.isInteger(n)&&n>0&&n<=65536))continue
    const q=flowOptions(l,frame,p).quality
    if(q>=2)return warmMotion(a.width,a.height,q)
  }
}
import {prepareImage,releaseImage,pendingImage,converting} from './still-images.mjs'
import {sharedInputs,repeatedSound} from './shared-inputs.mjs'
export function hasPreparingImage(p,f){
  return converting()&&p.layers.some(l=>l.type==='image'&&playingAt(l,f)&&pendingImage(resources.get(l.asset)?.el))
}
export class AheadMedia{
  constructor(onDemand=false){this.onDemand=onDemand;this.readers=new Map()}
  source(l){return l.type==='image'?resources.get(l.asset)?.el:this.readers.get(this.aliases?.get(l.id)??l.id)?.el}
  close(key){
    const q=this.readers.get(key)
    if(!q)return
    q.reader?.close()
    if(q.el instanceof HTMLVideoElement){releasePair(q.el);q.el.pause();q.el.removeAttribute('src');q.el.load()}
    this.readers.delete(key)
  }
  clear(){this.aliases=null;for(const id of this.readers.keys())this.close(id)}
  prime(p,f,start=0,end=p.frames,loop=false,lookahead=0,warm=lookahead){
    if(this.onDemand)return
    let budget=2
    const tracks=pictureTracks(p,f)
    const next=native&&warm>0&&nextSlowShot(tracks,f,start,end,loop,warm)
    if(next?.lead>0){
      const l=next.track,a=resources.get(l.asset)?.asset
      // Warped layers do not have a predictable future local sample.
      if(a&&!l.pathRetime&&rate(l)<1){
        const local=l.sampleLocalFrame==null?l.start:Math.max(0,l.sampleLocalFrame+next.lead)
        warmMotion(a.width,a.height,flowOptions(l,local,p).quality)
        if(next.lead<lookahead&&primeVideoIndex(l,p))budget--
      }
    }
    for(const l of tracks){
      if(l.type!=='video'||!playingAt(l,f))continue
      if(native&&rate(l)<1&&l.end>f+1){
        const a=resources.get(l.asset)?.asset
        if(a)warmMotion(a.width,a.height,flowOptions(l,l.sampleEffectFrame??l.sampleLocalFrame??f,p).quality)
      }
      if(primeVideoIndex(l,p)&&!--budget)break
    }
  }
  tracks(p,f){
    return this.onDemand&&!this.originals&&frozen.entries.size
      ?pictureTracks(p,f,false,(p,id,t)=>frozen.covers(p,id,t))
      :pictureTracks(p,f)
  }
  matches(p,f){
    // An audio waveform may invalidate the scene at the same timestamp.
    // Reuse the video inputs only when every current resource still matches.
    const tracks=this.tracks(p,f).filter(l=>l.type==='video'&&playingAt(l,f))
    if(tracks.length!==this.readers.size+(this.aliases?.size||0))return false
    const aliases=sharedInputs(tracks)
    return tracks.every(l=>{
      if(aliases?.get(l.id)!==this.aliases?.get(l.id))return false
      const q=this.readers.get(this.aliases?.get(l.id)??l.id),r=resources.get(l.asset)
      return !!q?.el&&q.resource===r&&q.url===r?.url&&q.sample===sourceTime(p,l,l.sampleFrame??f)
    })
  }
  async prepare(p,f,signal){
    const all=this.tracks(p,f)
    const convertingImage=converting()&&all.find(l=>l.type==='image'&&playingAt(l,f)&&pendingImage(resources.get(l.asset)?.el))
    const tracks=all.filter(l=>l.type==='video'&&playingAt(l,f))
    const aliases=this.aliases=sharedInputs(tracks)
    const active=new Set(tracks.map(l=>l.id))
    for(const k of this.readers.keys())if(!active.has(k)||aliases?.has(k))this.close(k)
    if(!tracks.length&&!convertingImage)return
    const jobs=tracks.map(async l=>{
      if(aliases?.has(l.id))return
      const resource=resources.get(l.asset),url=resource?.url
      if(!url&&this.onDemand){this.close(l.id);return}
      if(!url)throw Error('预读缺少素材')
      let q=this.readers.get(l.id)
      if(q?.url!==url||q.resource!==resource){
        this.close(l.id)
        this.readers.set(l.id,q={url,resource})
      }
      const sample=sourceTime(p,l,l.sampleFrame??f)
      const seconds=clamp(sample,0,Math.max(0,resource.asset.duration-.001))
      q.sample=null
      if(this.onDemand&&native&&q.compiledFor!==p&&rate(l)<1){
        // Compile the currently selected effect with a blank input. This
        // launches no future media requests or composition renders.
        q.compiledFor=p
        const a=resource.asset
        warmMotion(a.width,a.height,flowOptions(l,l.sampleEffectFrame??l.sampleLocalFrame??f,p).quality)
      }
      // Nested time maps can alternate between forward, still and reverse.
      // Decide from consecutive source times, including expression-driven maps.
      if(l.remapOn||l.pathRetime){
        if(q.probeFrame+1!==f)q.backward=false
        else if(Math.abs(seconds-q.probeTime)>1e-7)q.backward=seconds<q.probeTime
        q.probeFrame=f;q.probeTime=seconds
      }else q.backward=false
      if(!q.fallback&&(!q.retryAfter||performance.now()>=q.retryAfter)&&!q.backward&&sequentialEligible(resource,l,p)){
        if(q.el instanceof HTMLVideoElement){
          releasePair(q.el);q.el.pause();q.el.removeAttribute('src');q.el.load();q.el=null
        }
        let reader=q.reader??=new SequenceReader(resource,this.onDemand,q.original)
        reader.directVideo=this.directVideo&&tracks.length-(aliases?.size||0)===1
        if(!reader.directVideo)reader.avc=null
        try{
          let result
          try{result=await reader.prepare(l,seconds,signal,p,f)}
          catch(error){
            if(signal.aborted||!reader.ordered||q.reader!==reader)throw error
            // Retry the exact same timestamp with the original container
            // settings on hardware that rejects the low-delay description.
            reader.close()
            q.original=true
            reader=q.reader=new SequenceReader(resource,true,true)
            result=await reader.prepare(l,seconds,signal,p,f)
          }
          signal.throwIfAborted()
          if(q.retryAfter){q.retryAfter=0;decodeCounts.recoveries++}
          q.el=result;q.sample=sample
          return
        }catch(err){
          if(signal.aborted)throw err
          reader.close()
          if(q.reader!==reader)throw err
          q.reader=null;q.el=null
          // Serve the current frame via the compatibility reader. Once the
          // device settles, give the fast reader one retry per active clip.
          if(err?.retryDecode&&!q.retried){
            q.retried=true;q.retryAfter=performance.now()+1200
          }else q.fallback=true
          decodeCounts.fallbacks++;decodeCounts.lastError=err.message
        }
      }
      if(q.reader){q.reader.close();q.reader=null;q.el=null}
      if(!q.el){
        const el=q.el=mediaEl('video',url)
        el.muted=true;el.defaultMuted=true
      }
      const v=q.el
      if(v.readyState<1)await waitFor(v,'loadedmetadata',4800,signal)
      if(signal.aborted)return
      const t=clamp(sourceTime(p,l,l.sampleFrame??f)+.0005,0,Math.max(0,v.duration-.001))
      if(Math.abs(v.currentTime-t)>.0001&&!matchesStamp(videoStamp(v),t))v.currentTime=t
      if(v.seeking)await waitFor(v,'seeked',4800,signal)
      if(v.readyState<2)await waitFor(v,'loadeddata',4800,signal)
      if(signal.aborted)return
      const stamp=videoStamp(v)
      if(stamp?.[1]>0&&!matchesStamp(stamp,t)&&Math.abs(v.currentTime-t)>.0001)throw Error('预读画面尚未就绪')
      await seekPair(v,l,Math.max(0,t-.0005),p.fps,()=>{},waitFor,signal,l.sampleEffectFrame??l.sampleLocalFrame??f,p)
      if(!pairReady(v)||v.seeking||v.readyState<2)throw Error('预读未能取得相邻帧')
      q.sample=sample
    })
    if(convertingImage){
      const ready=pendingImage(resources.get(convertingImage.asset)?.el)
      let timer
      const limit=new Promise(resolve=>{timer=setTimeout(resolve,260)})
      jobs.push(Promise.race([ready,limit]).finally(()=>clearTimeout(timer)))
    }
    await Promise.all(jobs)
  }
}
