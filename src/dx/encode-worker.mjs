import {Renderer} from '../renderer.mjs'
import {resources} from '../media.mjs'
import {CommandDevice} from './command-device.mjs'
import {SurfaceReader} from './surface-reader.mjs'
import {writePackets} from './avc-packets.mjs'

// There is one mutable slot. The next message arrives only after the native
// thread acknowledges consumption, including for holds, cancellation and seek.
let device,engine,area,project,inputs,decoded
let currentFrames=new Map()
const source=l=>l.type==='image'?resources.get(l.asset)?.el:inputs.get(l.id)
const silence=()=>0
function replaceInputs(data){
  const next=new Map()
  inputs=new Map(data.inputs)
  for(const [key,v] of inputs){
    const cached=next.get(v.identity)||currentFrames.get(v.identity)
    if(cached){
      // The same decoded frame can be referenced by a pair and by a
      // separate layer. Keep exactly one owner across both paths.
      if(v._frame!==cached){
        if(v._pair){
          if(v._pair.a===v._frame)v._pair.a=cached
          if(v._pair.b===v._frame)v._pair.b=cached
        }
        v._frame.close()
        v._frame=cached
      }
    }
    next.set(v.identity,v._frame)
  }
  for(const [id,f] of currentFrames)if(!next.has(id))f.close()
  currentFrames=next
  for(const [alias,key] of data.aliases)inputs.set(alias,inputs.get(key))
}
function frame(data){
  const start=performance.now()
  if(data.project){
    // Reuse the current context and untouched texture signatures across
    // property edits, as the interactive renderer does on the UI thread.
    if(data.retired.length){
      engine.invalidate()
      for(const id of data.retired){
        resources.get(id)?.el.close()
        resources.delete(id)
      }
    }
    project=data.project
  }
  for(const [id,el] of data.pictures){
    if(resources.has(id)){engine.invalidate();resources.get(id).el.close()}
    resources.set(id,{el})
  }
  if(data.inputs)replaceInputs(data)
  device.begin(area)
  device.video=data.decoded?.state===1?{source:inputs.values().next().value._frame,
    id:data.video.id,rank:data.video.rank}:null
  engine.render(project,data.frame,{
    width:project.width,height:project.height,playing:false,fastDraft:false,onDemand:true,
    onDemandRevision:data.revision,allocations:{touched:false},inputFor:source,
    amplitude:silence,amplitudeFor:()=>silence
  })
  const bytes=device.end(engine.stages[engine.output].texture)
  return {bytes,still:engine.stillHit,encodeMs:performance.now()-start,
    video:data.decoded&&{...data.decoded,used:!!device.video?.used,bytes:data.videoBytes}}
}
self.onmessage=async({data})=>{
  if(data.decoded){
    decoded(data.decoded);decoded=null
    return
  }
  try{
    if(data.open){
      area=new Uint8Array(data.open)
      device=new CommandDevice(data.layout)
      device.surfaceReader=new SurfaceReader()
      engine=new Renderer(null,source,device)
      self.postMessage({ready:true})
    }else if(typeof TESTING!=='undefined'&&TESTING&&data.read){
      const pixels=area.slice(0,data.read)
      self.postMessage({pixels},[pixels.buffer])
    }else if(data.capture){
      replaceInputs(data)
    }else if(data.close){
      device.surfaceReader.close()
      self.postMessage({release:area.buffer},[area.buffer])
      self.close()
    }else{
      if(data.video){
        data.videoBytes=writePackets(area,data.video)
        data.decoded=await new Promise(ready=>{decoded=ready;self.postMessage({decode:data.videoBytes})})
      }
      // Decode only the currently requested large still. Moving a canvas
      // texture through the UI process can stall that process for a frame.
      for(const item of data.pictures)if(item[1] instanceof Blob){
        item[1]=await createImageBitmap(item[1],{premultiplyAlpha:'premultiply'})
      }
      self.postMessage(frame(data))
    }
  }catch(e){self.postMessage({error:e?.message||String(e)})}
  finally{
    if(!data.capture&&!data.close&&inputs){
      const keep=new Set(currentFrames.values())
      for(const input of inputs.values()){
        const pair=input?._pair
        if(pair)for(const f of new Set([pair.a,pair.b,...(pair.outer||[])])){
          if(!keep.has(f))f?.close()
        }
      }
    }
  }
}
