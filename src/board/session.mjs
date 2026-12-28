import {resources} from '../media.mjs'
import {sourceTime} from '../retime.mjs'
import {clamp} from '../math.mjs'
import {native,call} from '../bridge.mjs'
import {base64,from64,uid,unpack,pack,stamp,matteAt} from './data.mjs'
import {surface} from './ink.mjs'
import {iou,colorRegion,bounds} from './mask.mjs'
import {locate} from './follow.mjs'
import {extentPrompt,combine,followPrompt} from './subject.mjs'
export function makeMedia(p,l,dimensions=null){
  const resource=resources.get(l.asset)
  const video=l.type==='video'
  const el=video?document.createElement('video'):resource?.el
  const abort=new AbortController()
  let id=0,chain=Promise.resolve(),last=null
  const wait=event=>new Promise((resolve,reject)=>{
    const ok=()=>finish(resolve),fail=()=>finish(()=>reject(Error('素材无法解码，请重新链接，或转成常见的视频格式。')))
    function finish(fn){clearTimeout(timer);el.removeEventListener(event,ok);el.removeEventListener('error',fail);abort.signal.removeEventListener('abort',fail);fn()}
    const timer=setTimeout(fail,15000)
    el.addEventListener(event,ok,{once:true})
    el.addEventListener('error',fail,{once:true})
    abort.signal.addEventListener('abort',fail,{once:true})
  })
  if(video&&resource){el.preload='auto';el.muted=true;el.crossOrigin='anonymous';el.src=resource.url;el.load()}
  const W=resource?.asset.width||l.w,H=resource?.asset.height||l.h,ratio=Math.min(1,4096/Math.max(W,H),Math.sqrt(8388608/(W*H)))
  const image=dimensions?surface(...dimensions):surface(Math.max(1,Math.round(W*ratio)),Math.max(1,Math.round(H*ratio)))
  async function seek(f,key){
    if(key!==id||abort.signal.aborted)return null
    if(l.board?.blank)return image
    if(!resource)throw Error('没有找到图像，请先重新链接原始素材。')
    if(video){
      if(el.readyState<1)await wait('loadedmetadata')
      const time=clamp(sourceTime(p,l,f)+.0005,0,Math.max(0,el.duration-.001))
      if(Math.abs(el.currentTime-time)>.0001)el.currentTime=time
      if(el.seeking)await wait('seeked')
      if(el.readyState<2)await wait('loadeddata')
    }
    if(key!==id||abort.signal.aborted)return null
    if(last==null||video&&last!==f){
      const g=image.getContext('2d',{willReadFrequently:true})
      g.clearRect(0,0,image.width,image.height);g.drawImage(el,0,0,image.width,image.height)
      last=f
    }
    return image
  }
  return {
    read(f){const key=++id;chain=chain.catch(()=>{}).then(()=>seek(f,key));return chain},
    dispose(){abort.abort();if(video){el.pause();el.removeAttribute('src');el.load()}image.width=image.height=1}
  }
}
export function pixels(image,w,h){
  const s=surface(w,h),g=s.getContext('2d',{willReadFrequently:true})
  g.drawImage(image,0,0,w,h)
  const data=g.getImageData(0,0,w,h).data
  s.width=s.height=1
  return data
}
export function analyzer(){
  let worker,serial=0,known='',generation=0
  const pending=new Map(),token=uid()
  function abort(){
    ++generation
    if(worker)worker.terminate()
    worker=null;known=''
    for(const v of pending.values()){clearTimeout(v.timer);v.reject(new DOMException('已停止分析','AbortError'))}
    pending.clear()
    if(native)call('segmentStop').catch(()=>{})
  }
  function run(data){
    if(!worker){
      worker=new Worker(new URL('board-worker.js',import.meta.url),{type:'module'})
      worker.onmessage=({data:r})=>{
        const p=pending.get(r.id)
        if(p){clearTimeout(p.timer);pending.delete(r.id);r.error?p.reject(Error(r.error)):p.resolve(r.result)}
      }
      worker.onerror=e=>{
        e.preventDefault()
        for(const v of pending.values()){clearTimeout(v.timer);v.reject(Error('分析进程未能运行，请检查程序文件后重试。'))}
        pending.clear();worker?.terminate();worker=null
      }
    }
    return new Promise((resolve,reject)=>{
      const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('这帧分析用时过长，请降低精度重试。'))},60000)
      pending.set(id,{resolve,reject,timer})
      worker.postMessage({id,...data})
    })
  }
  async function infer(image,key,cut,cues,previous=null,detail=.86){
    if(!native)throw Error('智能选区需要桌面版。可用颜色选区或手动笔刷。')
    const gen=generation,{w,h}=cut,scale=1024/Math.max(image.width,image.height)
    const ew=Math.max(1,Math.round(image.width*scale)),eh=Math.max(1,Math.round(image.height*scale))
    const points=new Uint32Array(cues.length*3)
    cues.forEach(([x,y,label],i)=>points.set([clamp(Math.round(x*ew/w),0,ew-1),clamp(Math.round(y*eh/h),0,eh-1),label],i*3))
    const request={w:ew,h:eh,points:base64(new Uint8Array(points.buffer)),frameKey:token+'-'+key}
    if(known!==request.frameKey)request.rgba=base64(pixels(image,ew,eh))
    let result=await call('segment',request)
    if(gen!==generation)throw new DOMException('分析已停止','AbortError')
    if(result.refresh)result=await call('segment',{...request,rgba:base64(pixels(image,ew,eh))})
    if(gen!==generation)throw new DOMException('分析已停止','AbortError')
    known=request.frameKey
    const data=from64(result.masks)
    if(data.length!==196620)throw Error('智能选区数据不完整，请在当前帧重新标记。')
    return run({kind:'segment',w,h,ew,eh,cues,previous,detail,rgba:pixels(image,w,h),scores:Array.from(new Float32Array(data.buffer,0,3)),masks:data.subarray(12)})
  }
  async function subject(image,key,cut,cues,detail){
    const first=await infer(image,key,cut,cues,null,detail)
    const {w,h}=cut,box=extentPrompt(cues,first,w,h)
    if(!box)return first
    const wide=await infer(image,key,cut,box,null,detail)
    return combine(first,wide,w,h)
  }
  return {run,infer,subject,abort}
}
export function hintPoints(points,w,h,label,existing=[]){
  const out=existing.slice(-58)
  const distance=Math.max(5,Math.min(w,h)*.055)
  const next=[points[0]]
  for(const p of points)if(Math.hypot(next.at(-1)[0]-p[0],next.at(-1)[1]-p[1])>distance)next.push(p)
  const k=Math.min(12,next.length)
  for(let i=0;i<k;i++){
    const p=next[k===1?0:Math.round(i*(next.length-1)/(k-1))]
    for(let n=out.length-1;n>=0;n--)if(Math.hypot(out[n][0]-p[0],out[n][1]-p[1])<distance*.28)out.splice(n,1)
    out.push([Math.round(p[0]),Math.round(p[1]),label])
  }
  return out
}
export function localSelect(rgba,cut,entry,points,keep,tolerance,connected){
  const {w,h}=cut,mask=unpack(entry?.map,w,h)
  const list=hintPoints(points,w,h,keep?1:0).slice(0,9)
  for(const [x,y] of list){
    const region=colorRegion(rgba,w,h,x,y,tolerance,connected)
    for(let i=0;i<mask.length;i++)if(region[i])mask[i]=keep?255:0
  }
  return pack(mask)
}

// One transaction for the whole pass. Manual corrections are protected and
// serve as fresh references when tracking crosses them in either direction.
export async function trace({p,l,start,first,last,direction,cut,reader,ai,signal,level,detail,interval,progress}){
  const {w,h}=cut,frames={...cut.frames},cuts=new Set(cut.breaks||[])
  const origin=stamp(p,l,start,true),initial=matteAt(cut,origin,true)
  if(!initial?.map||!bounds(unpack(initial.map,w,h),w,h))throw Error('请先在当前帧标出需要保留的主体。')
  const seed=async(rgba,entry,reset=true)=>ai.run({kind:'seed',rgba,w,h,map:entry.map,level,detail,reset})
  const paths=direction==='both'?[1,-1]:[direction==='back'?-1:1]
  const total=paths.reduce((a,k)=>a+Math.max(0,k===1?last-start:start-first),0)
  if(!total)throw Error('这个方向没有画面。请先移动到范围内，或切换跟踪方向。')
  const notes=[]
  let completed=0,visible=0,scans=0,uncertain=0,lastFrame=start
  frames[origin]=initial
  let bytes=Object.values(frames).reduce((sum,entry)=>sum+(entry.map?.length||0),0)
  const rescan=native&&interval?Math.max(1,Math.round(p.fps*interval)):0
  try{
    for(const dir of paths){
      if(signal.aborted)break
      const source=await reader.read(start)
      if(!source||signal.aborted)break
      await seed(pixels(source,w,h),initial)
      let prevKey=origin,gap=0,weak=0,anchor=locate(cut,initial)
      for(let f=start+dir;dir>0?f<=last:f>=first;f+=dir){
        if(signal.aborted)break
        const key=stamp(p,l,f,true),current=frames[key]
        completed++
        if(key===prevKey){lastFrame=f;progress({frame:f,entry:current,completed,total,uncertain,scans});continue}
        const cv=await reader.read(f)
        if(!cv||signal.aborted)break
        const data=pixels(cv,w,h)
        let entry
        if(current?.manual){
          entry=current;gap=weak=0
          if(bounds(unpack(entry.map,w,h),w,h)){
            await seed(data,entry);anchor=locate(cut,entry)
          }
        }else{
          let {map,confidence,occluded,stop,boundary,motion}=await ai.run({kind:'step',rgba:data})
          if(stop){
            if(boundary)cuts.add((prevKey+key)*.5)
            notes.push('第 '+(f+1)+' 帧'+stop+(boundary?'，已隔开两个镜头':''))
            break
          }
          gap++
          if(rescan&&!occluded&&gap>=rescan){
            const before=unpack(map,w,h),cues=followPrompt(before,w,h)
            if(cues.some(q=>q[2]===1))try{
              progress({frame:f,entry:{map},completed,total,uncertain,scans,refining:true})
              const [better]=await ai.infer(cv,key,cut,cues,before,detail)
              const agreed=iou(before,unpack(better.map,w,h))
              if(agreed>.59&&agreed<.988&&better.score>.78&&confidence<.94&&(confidence<.78||agreed<.79)){
                map=better.map;confidence=confidence<.7?confidence:Math.max(confidence,agreed)
                await seed(data,{map},false)
              }else if(agreed<.59)confidence=Math.min(confidence,agreed<.39?.49:.65)
              scans++
            }catch(e){
              if(signal.aborted)break
              if(!notes.includes('已使用运动跟踪继续'))notes.push('已使用运动跟踪继续')
            }
            gap=0
          }
          if(signal.aborted)break
          const check=confidence<.7||!!occluded
          weak=confidence<.42&&!occluded?weak+1:0
          if(weak>2){notes.push('第 '+(f+1)+' 帧匹配较差，请补笔后继续');break}
          if(motion&&anchor)anchor=anchor.map((v,i)=>Math.round((v+motion[i])*1000)/1000)
          entry={map,confidence:Math.round(confidence*100),check,track:anchor,occluded:!!occluded}
          if(check)uncertain++
          bytes+=entry.map.length-(current?.map?.length||0)
          if(bytes>34*1024*1024){notes.push('抠图数据较大，请分段导出透明视频后继续。');break}
          frames[key]=entry;visible++
        }
        lastFrame=f;prevKey=key
        progress({frame:f,entry,completed,total,uncertain,scans})
      }
    }
  }catch(e){
    if(!signal.aborted){if(!visible)throw e;notes.push(e.message)}
  }
  return {frames,breaks:[...cuts].sort((a,b)=>a-b),visible,uncertain,scans,lastFrame,notes,aborted:signal.aborted}
}

