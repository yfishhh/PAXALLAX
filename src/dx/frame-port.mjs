import {frozen} from '../frozen-frames.mjs'
import {pictureTracks,playingAt} from '../comps.mjs'
import {stillImage,stillPacket} from '../still-images.mjs'
import {takePackets} from './avc-packets.mjs'
import {call} from '../bridge.mjs'

// The isolated planner owns only its sources. Native optical-flow fields,
// live paint and imported mesh textures stay with their original owner.
export function isolatedPlan(p){
  if(frozen.entries.size&&p.layers.some(l=>l.type==='comp'))return false
  for(const c of [p,...Object.values(p.comps||{})]){
    for(const l of c.layers){
      if(l.modelKind==='mesh'||l.textureAsset||l.particleAsset||l.goboAsset||
        l.reactive&&l.reactive!=='none'||l.board||l.depthMap||l.plateSync||l.surfaceTrack||
        l.paint&&Object.keys(l.paint).length||l.materials&&Object.keys(l.materials).length||
        l.normalAsset||l.roughnessAsset||l.metallicAsset||l.occlusionAsset||l.emissiveAsset||l.environmentAsset)return false
    }
  }
  return true
}

function snapshot(p){
  const assets=(p.assets||[]).map(({id,name,type,width,height,duration})=>({id,name,type,width,height,duration}))
  return {...p,assets,note:undefined,notes:undefined}
}
const timed=(op,ms)=>setTimeout(()=>op(Error('Direct3D worker timeout')),ms)

// WebView transfers ownership of the mapped packet area to the worker once.
// Only an acknowledgement crosses back per frame. No pixels travel over JSON.
export class FramePort{
  constructor(area,ready,failed){
    this.identity=new WeakMap()
    this.nextId=1
    this.images=new Map()
    this.entered=new Set()
    this.failed=failed
    const url=new URL('./dx-worker.js',document.baseURI)
    if(typeof FRAME_VERSION!=='undefined')url.searchParams.set('v',FRAME_VERSION)
    const w=this.worker=new Worker(url,{name:'PAXALLAX Direct3D'})
    w.onmessage=({data})=>{
      if(data.release){
        clearTimeout(this.exit)
        try{window.chrome.webview.releaseBuffer(data.release)}catch{}
        w.terminate()
        return
      }
      if(this.closed)return
      clearTimeout(this.deadline)
      if(data.error){this.fail(Error(data.error));return}
      if(data.ready){ready();return}
      const slot=this.slot
      if(data.decode&&slot){
        // Ownership stays with the decoder until it explicitly releases
        // the packet area. No new commands may overwrite the allocation.
        this.deadline=timed(err=>this.fail(err),10000)
        call('dxVideo',{ticket:area.ticket,bytes:data.decode}).then(result=>{
          if(this.closed||this.slot!==slot)return
          this.lastVideo=result
          if(result.state<0&&slot.reader){
            slot.reader.videoBlocked=true
            slot.reader.avc=null
          }
          w.postMessage({decoded:result})
        }).catch(e=>this.fail(e))
        return
      }
      this.slot=null
      if(slot)slot.resolve(data)
    }
    w.onerror=e=>{e.preventDefault();this.fail(Error(e.message||'Direct3D worker stopped'))}
    w.onmessageerror=()=>this.fail(Error('Direct3D transfer failed'))
    this.deadline=timed(err=>this.fail(err),7000)
    try{w.postMessage({open:area.view.buffer,layout:area.layout},[area.view.buffer])}
    catch(e){clearTimeout(this.deadline);w.terminate();throw e}
  }
  fail(e){
    if(this.closed)return
    const slot=this.slot
    this.slot=null
    if(slot)slot.reject(e)
    else this.failed(e)
  }
  close(){
    if(this.closed)return
    this.closed=true
    clearTimeout(this.deadline)
    this.slot?.reject(Error('Direct3D worker closed'))
    this.slot=null
    this.exit=setTimeout(()=>this.worker.terminate(),3000)
    this.worker.postMessage({close:true})
  }
  read(size){
    if(typeof TESTING==='undefined'||!TESTING)throw Error('Capture disabled')
    return new Promise((resolve,reject)=>{
      this.slot={resolve,reject}
      this.deadline=timed(e=>this.fail(e),5000)
      this.worker.postMessage({read:size})
    })
  }
  needsUpload({p,frame},media){
    if(this.project!==p)this.entered.clear()
    let pending=this.project!==p
    for(const l of p.layers){
      if(l.hidden||l.start>frame||frame>=l.end)continue
      if(l.type==='image'){
        if(!this.images.has(l.asset)&&media.source(l))pending=true
      }else if(l.type==='comp'&&!this.entered.has(l.id)){
        this.entered.add(l.id)
        pending=true
      }
    }
    if(!pending&&this.hasImages&&this.nested){
      const tracks=pictureTracks(p,frame)
      this.current={p,frame,tracks}
      pending=tracks.some(l=>l.type==='image'&&playingAt(l,frame)&&this.images.get(l.asset)!==media.source(l))
    }
    return pending
  }
  async encode({p,frame,revision},media){
    const changed=this.project!==p
    const pictures=[],temporary=[],missing=[],retired=[]
    try{
      // Transfer a still once, when it actually appears. Keep the original
      // ImageBitmap available to the paused canvas and to the export path.
      if(changed){
        const valid=new Set(p.assets.map(x=>x.id))
        for(const [id,el] of this.images){
          if(valid.has(id)&&media.source({type:'image',asset:id})===el)continue
          this.images.delete(id)
          retired.push(id)
        }
        this.hasImages=[p,...Object.values(p.comps||{})].some(c=>c.layers.some(l=>l.type==='image'))
        this.nested=p.layers.some(l=>l.type==='comp')
      }
      if(this.hasImages){
        const tracks=this.current?.p===p&&this.current.frame===frame?this.current.tracks:pictureTracks(p,frame)
        this.current=null
        for(const l of tracks){
          if(l.type!=='image'||!playingAt(l,frame))continue
          const src=media.source(l)
          if(!src||this.images.get(l.asset)===src)continue
          const packet=stillPacket(src)
          if(packet)pictures.push([l.asset,packet])
          else missing.push([l.asset,stillImage(src)])
          this.images.set(l.asset,src)
        }
      }
      if(this.closed)throw Error('Direct3D worker closed')
      const inputs=[]
      const stream=media.readers.size===1?media.readers.values().next().value:null
      const video=takePackets(stream?.reader,stream?.el)
      for(const [key,{el}] of media.readers){
        if(!el||el._pair?.field)throw Error('Native optical input')
        const {readyState,seeking,videoWidth,videoHeight,_pair}=el
        let pixels=el._frame
        if(!pixels){
          pixels=new VideoFrame(el,{timestamp:Math.round(el.currentTime*1e6)})
          temporary.push(pixels)
        }
        if(!this.identity.has(pixels))this.identity.set(pixels,this.nextId++)
        const identity=this.identity.get(pixels)
        inputs.push([key,{readyState,seeking,videoWidth,videoHeight,identity,_frame:pixels,
          _pair:_pair?{..._pair,url:key}:null}])
      }
      const aliases=media.aliases?[...media.aliases]:[]
      const project=changed?snapshot(p):null
      this.project=p
      if(missing.length){
        // Keep a reference to this instant even if the canvas decoder moves
        // on before the first still transfer has completed.
        this.worker.postMessage({capture:true,inputs,aliases})
        for(const [id,src] of missing)pictures.push([id,await createImageBitmap(src)])
        if(this.closed)throw Error('Direct3D worker closed')
      }
      return new Promise((resolve,reject)=>{
        this.slot={resolve,reject,reader:stream?.reader}
        this.deadline=timed(e=>this.fail(e),15000)
        const transfer=pictures.map(q=>q[1]).filter(x=>x instanceof ImageBitmap)
        if(video)for(const item of video.list)transfer.push(item.sample.buffer)
        this.worker.postMessage({frame,revision,project,inputs:missing.length?null:inputs,aliases,pictures,video,retired},transfer)
      })
    }finally{
      for(const [,bitmap] of pictures)bitmap.close?.()
      for(const f of temporary)f.close()
    }
  }
}
