import {readModelFiles} from './model-loader.mjs'
let reply=null
function sidecar(name){
  return new Promise(resolve=>{
    reply=resolve
    self.postMessage({request:name})
  })
}
self.onmessage=async({data})=>{
  if(data.response){
    const r=reply;reply=null
    r?.(data.bytes)
    return
  }
  try{
    const result=await readModelFiles(data.buffer,data.name,sidecar)
    // Share transfer lists when several textures are slices of one GLB.
    const transfer=new Set()
    for(const p of result.parts)for(const arr of Object.values(p))if(ArrayBuffer.isView(arr))transfer.add(arr.buffer)
    for(const t of Object.values(result.textures||{}))if(t.bytes?.buffer)transfer.add(t.bytes.buffer)
    for(const clip of result.rig?.clips||[])for(const channel of clip.channels){
      transfer.add(channel.times.buffer);transfer.add(channel.values.buffer)
    }
    self.postMessage({result},Array.from(transfer))
  }catch(e){self.postMessage({error:e.message||'读取模型失败'})}
}
