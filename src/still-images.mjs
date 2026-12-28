// A small pool of full-sized, premultiplied static assets. This contains
// neither timeline frames nor timestamps. The imported element stays the
// source of truth for editing, export and fallback.
const jobs=new Map()
const pixelBudget=32*1024*1024
let reserved=0,busy=false

export const converting=()=>busy
export function stillImage(el){
  return jobs.get(el)?.bitmap||el
}
export function releaseImage(el){
  const item=jobs.get(el)
  if(!item)return
  jobs.delete(el)
  reserved-=item.size
  item.controller.abort()
  item.bitmap?.close()
  item.done?.()
}
function raster(item,blob){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('still-worker.js')
    const signal=item.controller.signal
    const finish=()=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      worker.terminate()
    }
    const abort=()=>{finish();reject(Error('image conversion stopped'))}
    const timer=setTimeout(abort,5000)
    signal.addEventListener('abort',abort,{once:true})
    worker.onerror=e=>{e.preventDefault();abort()}
    worker.onmessage=e=>{finish();resolve(e.data)}
    try{worker.postMessage(blob)}catch{abort()}
  })
}
async function pump(){
  if(busy)return
  busy=true
  try{
    for(const [el,item] of jobs){
      if(item.bitmap)continue
      item.started=true
      const {signal}=item.controller
      const deadline=setTimeout(()=>item.controller.abort(),8000)
      try{
        let blob=item.file
        if(!blob){
          const response=await fetch(el.src,{signal})
          if(!response.ok||Number(response.headers.get('content-length'))>64*1024*1024)throw Error()
          blob=await response.blob()
        }
        item.file=null
        signal.throwIfAborted()
        if(blob.size>64*1024*1024)throw Error()
        const output=await raster(item,blob)
        if(!output||signal.aborted||output.width!==item.width||output.height!==item.height){
          output?.close()
          throw Error()
        }
        item.bitmap=output
        item.done()
      }catch{
        if(jobs.get(el)===item)releaseImage(el)
      }finally{clearTimeout(deadline)}
    }
  }finally{busy=false}
}

export function prepareImage(el,asset,file,restoring=false){
  if(!el||jobs.has(el)||typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||
    !/\.(png|jpe?g|bmp)$/i.test(asset.name)||!file&&!/^(blob:|https:\/\/media\.tideframe\.local\/)/.test(el.src))return
  const size=asset.width*asset.height
  if(!Number.isSafeInteger(asset.width)||!Number.isSafeInteger(asset.height)||asset.width<1||asset.height<1||
    !Number.isSafeInteger(size)||size<2048*1024||size+reserved>pixelBudget||
    !restoring&&(asset.width!==el.naturalWidth||asset.height!==el.naturalHeight))return
  reserved+=size
  const item={size,width:asset.width,height:asset.height,controller:new AbortController(),file}
  item.ready=new Promise(resolve=>{item.done=resolve})
  jobs.set(el,item)
  pump()
}

// When the current picture needs an image that is already converting,
// leave the UI responsive. Never wait for unrelated assets or a queue.
export function pendingImage(el){
  const item=jobs.get(el)
  return item&&!item.bitmap&&item.started?item.ready:null
}
