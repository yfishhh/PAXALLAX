import {id} from './project.mjs'
import {decodeLarge,ProjectChunks,slicedSize} from './large-project.mjs'
const bridge=globalThis.window?.chrome?.webview
export const native=!!bridge
const waiting=new Map(),listeners=new Map(),receipts=new Map()
import {projectBudget,ProjectUpload} from './project-encode.mjs'
export {projectBudget}
const isProject=cmd=>cmd==='shotSave'||cmd==='queueAdd'||cmd==='packProject'||cmd==='save'||cmd==='backup'||cmd==='rescueWrite'
function receipt(ticket){
  const cached=receipts.get(ticket)
  if(cached)return cached
  let done
  const value=new Promise(r=>{done=r})
  const timer=setTimeout(()=>{
    receipts.delete(ticket)
    done({error:'工程传输超时，请重新打开。'})
  },60000)
  const entry={value,done,timer}
  receipts.set(ticket,entry)
  return entry
}
async function projectText(data,segmented){
  if(!data?.projectTicket)return data
  const r=receipt(data.projectTicket)
  try{
    const q=await r.value
    if(q.error)throw Error(q.error)
    return !segmented&&q.text instanceof ProjectChunks?String(q.text):q.text
  }finally{
    clearTimeout(r.timer)
    receipts.delete(data.projectTicket)
  }
}
async function unpackProject(data,segmented){
  if(Array.isArray(data))return Promise.all(data.map(v=>unpackProject(v,segmented)))
  if(data?.project?.projectTicket)return {...data,project:await projectText(data.project,segmented)}
  return projectText(data,segmented)
}
const canLoad=new Set(['shotRead','queueRead','init','recent','open','recover','rescueRead','import','resolve','drop'])
export function on(name,fn){listeners.set(name,fn)}
export let frameBuffer
if(native){
  bridge.addEventListener('message',({data:m})=>{
    if(m.event){listeners.get(m.event)?.(m.data);return}
    const task=waiting.get(m.id)
    if(task){
      waiting.delete(m.id)
      if(m.error)task.reject(Error(m.error));else task.resolve(canLoad.has(task.cmd)?unpackProject(m.data,task.segmented):m.data)
    }
  })
  bridge.addEventListener('sharedbufferreceived',async e=>{
    // File and frame buffers can arrive concurrently while a movie renders.
    const meta=e.additionalData
    if(meta?.purpose==='dx11'){
      const task=waiting.get(meta.request),area=e.getBuffer()
      if(task?.cmd==='dxOpen')waiting.delete(meta.request)
      try{
        if(task?.cmd!=='dxOpen'||area.byteLength!==256*1024*1024)throw Error('Invalid Direct3D mapping')
        task.resolve({ticket:meta.ticket,adapter:meta.adapter,view:new Uint8Array(area),layout:JSON.parse(meta.layout)})
      }catch(error){
        bridge.releaseBuffer(area)
        call('dxClose',{ticket:meta.ticket}).catch(()=>{})
        if(task?.cmd==='dxOpen')task.reject(error)
      }
      return
    }
    if(meta?.purpose==='previewCache'){
      const slot=waiting.get(meta.request),view=e.getBuffer()
      let ok=0
      try{
        if(!slot||slot.epoch!==meta.epoch||!slot.previewLength||view.byteLength!==slot.previewLength||slot.f!==meta.frame)return
        if(slot.cmd==='previewStore'&&meta.direction==='write'&&slot.bytes?.length===view.byteLength){
          new Uint8Array(view).set(slot.bytes)
          slot.bytes=null;ok=1
        }else if(slot.cmd==='previewRestore'&&meta.direction==='read'){
          const data=new Uint8Array(view.slice(0))
          waiting.delete(meta.request);slot.resolve(data);ok=1
        }
      }catch(err){
        if(slot){waiting.delete(meta.request);slot.reject(err)}
      }finally{
        bridge.releaseBuffer(view)
        bridge.postMessage({cmd:'previewAck',ticket:meta.ticket,epoch:meta.epoch,ok})
      }
      return
    }
    if(meta?.purpose==='previewRange'){
      const slot=waiting.get(meta.request),view=e.getBuffer()
      try{
        if(slot?.cmd!=='previewRange')return
        waiting.delete(meta.request)
        // Detach our copy before the worker transfers it to its own thread.
        if(!view.byteLength||view.byteLength>slot.max)throw Error('invalid preview buffer')
        slot.resolve(view.slice(0))
      }catch(err){slot?.reject(err)}
      finally{bridge.releaseBuffer(view)}
      return
    }
    if(meta?.purpose==='depth'){
      const slot=waiting.get(meta.request),buffer=e.getBuffer()
      if(slot?.cmd==='depthOpen')waiting.delete(meta.request)
      if(slot?.cmd!=='depthOpen'||buffer.byteLength!==8*1024*1024){
        bridge.releaseBuffer(buffer)
        call('depthClose',{ticket:meta.ticket}).catch(()=>{})
        if(slot?.cmd==='depthOpen')slot.reject(Error('深度图缓冲区无效'))
      }else slot.resolve({ticket:meta.ticket,view:new Uint8Array(buffer,0,4194304),output:new Float32Array(buffer,4194304)})
      return
    }
    if(meta?.purpose==='motion'){
      const view=e.getBuffer()
      const offset=meta.split?8*1024*1024:0
      if(!motionOpen||view.byteLength!==offset+9*1024*1024){bridge.releaseBuffer(view);return}
      motionOpen({ticket:meta.ticket,split:!!offset,view:new Uint8Array(view,0,8*1024*1024),output:new Uint8Array(view,offset)})
      motionOpen=null
      return
    }
    if(meta?.purpose==='pvxUpload'||meta?.purpose==='voiceUpload'){
      const slot=waiting.get(meta.request),view=e.getBuffer()
      let ok=0
      try{
        if(slot?.bytes&&(slot.cmd==='voiceSave')===(meta.purpose==='voiceUpload')&&slot.bytes.length===view.byteLength){
          if(slot.bytes instanceof ProjectUpload)await slot.bytes.copy(view)
          else new Uint8Array(view).set(slot.bytes)
          ok=1
        }
      }catch{
        // Confirm failure to the native owner. It must discard the view.
      }finally{
        if(slot)slot.bytes=null
        bridge.releaseBuffer(view)
        bridge.postMessage({cmd:'pvxReady',ticket:meta.ticket,ok})
      }
      return
    }
    if(meta?.purpose==='pvxDownload'){
      const slot=receipt(meta.ticket),view=e.getBuffer()
      if(view.byteLength>=slicedSize){
        // The shared view stays alive until all UTF-8 chunks were decoded.
        // Retain only JS strings past this point. Never save a partial read.
        decodeLarge(view).then(text=>slot.done({text}),()=>slot.done({error:'工程数据损坏，无法解码。请尝试打开备份。'}))
          .finally(()=>bridge.releaseBuffer(view))
        return
      }
      try{slot.done({text:new TextDecoder('utf-8',{fatal:true}).decode(view)})}
      catch{slot.done({error:'工程数据损坏，无法解码。请尝试打开备份。'})}
      finally{bridge.releaseBuffer(view)}
      return
    }
    if(frameBuffer)release()
    frameBuffer=new Uint8Array(e.getBuffer())
  })
}
export function release(){
  if(frameBuffer)bridge.releaseBuffer(frameBuffer.buffer)
  frameBuffer=null
}
export function previewRange(url,start,length,signal){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const token=id(),cmd='previewRange'
    const finish=(fn,value)=>{
      waiting.delete(token)
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      fn(value)
    }
    const abort=()=>finish(reject,signal.reason)
    const timer=setTimeout(()=>finish(reject,Error('media range timeout')),1200)
    signal.addEventListener('abort',abort,{once:true})
    waiting.set(token,{cmd,max:length,resolve:data=>finish(resolve,data),reject:err=>finish(reject,err)})
    try{bridge.postMessage({id:token,cmd,url,start,length})}catch(err){finish(reject,err)}
  })
}
// Editor opens can consume separate text blocks. Existing call() users,
// including recovery copies, still receive the complete original string.
export const projectCall=(cmd,data,files)=>call(cmd,data,files,true)
export function call(cmd,data={},files=null,segmented=false){
  if(!native)throw Error('此功能请在 PAXALLAX3.2 桌面版中使用')
  return new Promise((resolve,reject)=>{
    const token=id()
    const msg={id:token,cmd,...data}
    let bytes=null
    if(cmd==='voiceSave'){
      const pcm=data.pcm
      if(!(pcm instanceof Int16Array)||pcm.length<4800||pcm.length>48000*60*30)throw Error('配音时长应在 0.1 秒到 30 分钟之间')
      bytes=new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength)
      msg.sampleCount=pcm.length
      delete msg.pcm
    }
    if(isProject(cmd)&&data.json instanceof ProjectUpload){
      bytes=data.json
      msg.projectBytes=bytes.length
      delete msg.json
    }else if(isProject(cmd)&&typeof data.json==='string'&&data.json.length>1024*1024){
      if(data.json.length>projectBudget)throw Error('工程超过 192 MB，请缩短抠图和烘焙范围。原文件保持不变。')
      bytes=new TextEncoder().encode(data.json)
      if(bytes.length>projectBudget)throw Error('工程超过 192 MB，请缩短抠图和烘焙范围。原文件保持不变。')
      msg.projectBytes=bytes.length
      delete msg.json
    }
    if(cmd==='aiHttp'&&data.method==='GET'){
      const timer=setTimeout(()=>{waiting.delete(token);reject(Error('AI GET timeout'))},Math.min(300000,Number(data.timeoutMs)||12000)+3000)
      waiting.set(token,{cmd,resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}})
    }else if(cmd==='dxOpen'||cmd==='dxFrame'||cmd==='dxVideo'){
      const timer=setTimeout(()=>{waiting.delete(token);reject(Error('Direct3D 11 timeout'))},9000)
      waiting.set(token,{cmd,resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}})
    }else if(cmd==='depthOpen'){
      const timer=setTimeout(()=>{waiting.delete(token);reject(Error('深度图缓冲区未就绪，请重新分析。'))},9000)
      waiting.set(token,{cmd,resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}})
    }else if(cmd==='previewStore'||cmd==='previewRestore'){
      const previewLength=data.width*data.height*4
      if(!Number.isSafeInteger(previewLength)||previewLength<4||previewLength>33554432)throw Error('预览副本尺寸不受支持')
      if(cmd==='previewStore'){
        if(!(data.pixels instanceof Uint8Array)||data.pixels.byteLength!==previewLength)throw Error('预览画面传输不完整')
        bytes=data.pixels
        delete msg.pixels
      }
      const timer=setTimeout(()=>{waiting.delete(token);reject(Error('本机预览缓存超时'))},6000)
      waiting.set(token,{cmd,bytes,epoch:data.epoch,f:data.f,previewLength,resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}})
    }else waiting.set(token,{resolve,reject,cmd,bytes,segmented})
    try{
      if(files)bridge.postMessageWithAdditionalObjects(msg,Array.from(files))
      else bridge.postMessage(msg)
    }catch(e){waiting.delete(token);reject(e)}
  })
}
export function download(name,content){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(content);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
export function pick(accept,multiple=false){
  return new Promise(r=>{
    const input=document.createElement('input')
    input.type='file';input.accept=accept;input.multiple=multiple
    input.onchange=()=>r(Array.from(input.files));input.oncancel=()=>r([])
    input.click()
  })
}

let motionOpen=null
export async function createMotionArea(){
  let timer,received
  const ready=new Promise((resolve,reject)=>{
    motionOpen=data=>{received=data;resolve(data)}
    timer=setTimeout(()=>reject(Error('动作分析缓冲区未就绪')),9000)
  })
  try{
    const [ticket,area]=await Promise.all([call('motionOpen',{protocol:'split'}),ready])
    if(ticket!==area.ticket)throw Error('动作缓冲区已过期')
    return area
  }catch(e){
    if(received)closeMotionArea(received)
    throw e
  }finally{clearTimeout(timer);motionOpen=null}
}
export function closeDepthArea(area){
  if(!area)return
  try{bridge.releaseBuffer(area.view.buffer)}catch{}
  call('depthClose',{ticket:area.ticket}).catch(()=>{})
}
export function closeDirectArea(area){
  if(!area)return
  try{bridge.releaseBuffer(area.view.buffer)}catch{}
  call('dxClose',{ticket:area.ticket}).catch(()=>{})
}
export function closeMotionArea(area){
  if(!area)return
  try{bridge.releaseBuffer(area.view.buffer)}catch{}
  call('motionClose',{ticket:area.ticket}).catch(()=>{})
}
