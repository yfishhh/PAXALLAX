import {call,native,closeDepthArea,download} from '../bridge.mjs'
import {depthSize} from './analyze.mjs'
import {binary64} from './codec.mjs'

const cancelled=()=>new DOMException('已停止分析','AbortError')
function resized(source,{w,h,W,H},canvas){
  if(canvas.width!==w)canvas.width=w
  if(canvas.height!==h)canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
  ctx.fillStyle='#808080';ctx.fillRect(0,0,w,h)
  ctx.drawImage(source,0,0,w,h)
  const input=ctx.getImageData(0,0,w,h).data
  if(w===W&&h===H)return input
  const all=new Uint8Array(W*H*4),dx=Math.floor((W-w)/2),dy=Math.floor((H-h)/2)
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=(Math.max(0,Math.min(y-dy,h-1))*w+Math.max(0,Math.min(x-dx,w-1)))*4
    all.set(input.subarray(i,i+4),(y*W+x)*4)
  }
  return all
}
export function depthEngine(){
  const canvas=document.createElement('canvas')
  let worker=null,serial=0,epoch=0,area=null,preference=''
  const queue=new Map()
  function close(){
    epoch++
    if(area)closeDepthArea(area)
    area=null
    for(const item of queue.values())item.reject(cancelled())
    queue.clear()
    worker?.terminate();worker=null
    canvas.width=canvas.height=1
  }
  function task(data,buffers=[]){
    if(!worker){
      worker=new Worker(new URL('depth-worker.js',import.meta.url),{type:'module'})
      worker.onmessage=({data})=>{
        const slot=queue.get(data.id)
        if(!slot)return
        queue.delete(data.id)
        if(data.error)slot.reject(Error(data.error))
        else slot.resolve(data.result)
      }
      worker.onerror=event=>{
        event.preventDefault()
        for(const item of queue.values())item.reject(Error('无法运行深度图处理程序。'))
        close()
      }
    }
    return new Promise((resolve,reject)=>{
      const id=++serial
      const timer=setTimeout(()=>{queue.delete(id);reject(Error('处理时间过长，请缩小范围后重试。'))},90000)
      queue.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}})
      try{worker.postMessage({...data,id},buffers)}
      catch(e){clearTimeout(timer);queue.delete(id);reject(e)}
    })
  }
  async function analyze(source,config,follow=false,bits=16){
    if(!native)throw Error('智能深度需要 Windows 桌面版。也可以导入灰度图或手绘。')
    const stamp=epoch,shape=depthSize(source.width,source.height,config.quality)
    if(!area||preference!==config.device){
      if(area)closeDepthArea(area)
      area=null
      const next=await call('depthOpen',{device:config.device})
      if(stamp!==epoch){closeDepthArea(next);throw cancelled()}
      area=next;preference=config.device
    }
    const {W,H}=shape,rgba=resized(source,shape,canvas)
    area.view.set(rgba)
    const device=await call('depthRun',{ticket:area.ticket,width:W,height:H})
    if(epoch!==stamp)throw cancelled()
    if(device!==1&&device!==2)throw Error('深度分析结果无效。')
    const raw=area.output.slice(0,W*H)
    const record=await task({type:'analyze',continue:follow,raw,rgba,shape,amount:config.temporal,bits},[raw.buffer,rgba.buffer])
    if(stamp!==epoch)throw cancelled()
    return {device:device===1?'GPU':'CPU',record}
  }
  return {analyze,close,load:file=>task({type:'file',file}),
    fill(source,u,v,tolerance,feather){
      const {width:w,height:h}=source
      const rgba=source.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data
      return task({type:'fill',rgba,w,h,u,v,tolerance,feather},[rgba.buffer])
    },
    async save(values,w,h,title){
      const stamp=epoch
      const png=await task({type:'png',data:values,w,h},[values.buffer])
      if(stamp!==epoch)throw cancelled()
      const name=title.replace(/[\\/:*?"<>|]/g,'-').slice(0,80)+'-depth.png'
      if(!native){download(name,png);return true}
      const base64=binary64(new Uint8Array(await png.arrayBuffer()))
      if(stamp!==epoch)throw cancelled()
      return !!(await call('depthSave',{name,base64}))
    }}
}
