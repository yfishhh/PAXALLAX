// Optional isolation for a CPU-heavy composition. Tasks are posted only
// after the clock asks for the frame. At most one worker reply is outstanding.
const testing=typeof TESTING!=='undefined'&&TESTING
const limit=3840*2160
export function frameProfile(p){
  if(p.layers.length>160||p.width*p.height>limit||p.width<1||p.height<1)return null
  const expensive=[],models=[],images=[],titles=[]
  let pixels=0
  let keys=0
  for(const l of p.layers){
    // Mesh textures, paint, audio reactions and native tracking inputs
    // stay with their existing owner. Never approximate a missing input.
    if(l.type==='comp'||l.modelKind==='mesh'||l.particleAsset||l.textureAsset||l.goboAsset||
       l.reactive&&l.reactive!=='none'||l.board||l.depthMap||l.plateSync||l.surfaceTrack||
       l.paint&&Object.keys(l.paint).length||l.materials&&Object.keys(l.materials).length||
       l.normalAsset||l.roughnessAsset||l.metallicAsset||l.occlusionAsset||l.emissiveAsset||l.environmentAsset||
       l.grade?.lut?.size>33||l.masks?.some(m=>m.keys?.length>200))return null
    for(const arr of Object.values(l.k||{}))keys+=arr?.length||0
    if(keys>6000)return null
    if(l.type==='image'){
      const a=p.assets?.find(a=>a.id===l.asset)
      if(!a||!a.width||!a.height||!/(?:\.jpe?g|\.png|\.bmp)$/i.test(a.name)||l.hidden)return null
      pixels+=a.width*a.height
      if(images.length>=8||pixels>2*limit)return null
      images.push(l)
    }
    if(l.hidden)continue
    if(l.type==='text')titles.push(l)
    if(l.type==='model')models.push(l)
    if(l.type==='particles'&&(l.count>=1000||l.motionBlur||['markers','accents'].includes(l.emissionMode))||
       l.motionBlur&&p.blurSamples>=8||l.fx?.some(e=>e.enabled&&e.type==='repeater'))expensive.push(l)
  }
  if(models.length>=4)expensive.push(...models)
  return {expensive,images,titles,pixels}
}
export function frameInputs(readers){
  const inputs=[]
  for(const [key,reader] of readers){
    const el=reader.el
    // HTMLVideoElement and borrowed native optical fields cannot be cloned
    // safely. Keep those requests on the normal full-quality route.
    if(!el?._frame||el._pair?.field)return null
    const {readyState,seeking,videoWidth,videoHeight,_frame,_pair}=el
    inputs.push([key,{readyState,seeking,videoWidth,videoHeight,_frame,
      _pair:_pair?{..._pair,url:key}:null}])
  }
  return inputs
}
export class FramePresenter{
  constructor(){
    this.sequence=0
    this.images=new Map()
    this.disabled=typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'
  }
  useful(frame){
    return testing&&globalThis.forceFrameWorker===true||
      this.profile?.expensive.some(l=>l.start<=frame&&frame<l.end)
  }
  prepare(p,frame,playing){
    if(this.disabled)return
    if(this.p!==p){
      const prior=this.p
      this.blocked=this.reason=null
      this.p=p
      this.profile=frameProfile(p)
      if(testing&&globalThis.forceFrameWorker===false)this.profile=null
      clearTimeout(this.init)
      this.init=null
      const reuse=this.profile&&(this.profile.expensive.length||testing&&globalThis.forceFrameWorker)&&
        prior?.assets===p.assets&&prior?.width===p.width&&prior?.height===p.height
      // Keep a linked context across edits of the same composition. Never
      // reuse a context with a pending job or an unacknowledged document.
      if(!reuse||this.slot||this.starting)this.stop()
      this.ready=false
      this.glyphPixels=0
      this.images.clear()
    }
    const plan=this.profile
    if(!plan||this.blocked===p)return
    // A clip can end while the user is dragging, or before a deferred
    // worker launch runs. Do not create a context for the previous pose.
    this.latest=frame
    if(!this.useful(frame)){
      clearTimeout(this.init)
      this.init=null
      if(this.worker&&!this.idle)this.idle=setTimeout(()=>this.stop(),12000)
      return
    }
    if(playing&&this.init){
      clearTimeout(this.init)
      this.init=null
    }
    if(!this.ready&&!this.starting&&!this.init){
      const open=()=>{
        this.init=null
        if(this.p!==p||this.disabled||this.starting||this.ready)return
        try{
          if(!this.worker){
            const uri=new URL('./frame-worker.js',document.baseURI)
            if(typeof FRAME_VERSION!=='undefined')uri.searchParams.set('v',FRAME_VERSION)
            const worker=this.worker=new Worker(uri,{name:'PAXALLAX Render'})
            worker.onmessage=e=>this.receive(worker,e.data)
            worker.onerror=e=>{e.preventDefault();if(this.worker===worker)this.fail(e.message)}
            worker.onmessageerror=()=>{if(this.worker===worker)this.fail('invalid message')}
          }
          this.starting=true
          this.deadline=setTimeout(()=>this.fail('startup timeout'),6000)
          const needed=new Set(p.layers.map(l=>l.asset).filter(Boolean)),assets=[]
          for(const asset of p.assets||[]){
            if(!needed.size)break
            if(!needed.delete(asset.id))continue
            const {id,width,height,type,duration}=asset
            assets.push({id,width,height,type,duration})
          }
          this.worker.postMessage({current:this.latest,project:{...p,assets,comps:{},note:undefined,notes:undefined}})
        }catch(e){this.fail(e.message)}
      }
      // Coalesce slider edits. Loading shader code uses no media or frames.
      if(playing)open()
      else this.init=setTimeout(open,160)
    }
    if(playing){clearTimeout(this.idle);this.idle=null}
    else if(!this.idle)this.idle=setTimeout(()=>this.stop(),12000)
  }
  receive(worker,data){
    if(this.worker!==worker){data.bitmap?.close();return}
    if(data.error){data.bitmap?.close();this.fail(data.error);return}
    if(data.prepared){
      if(this.starting){clearTimeout(this.deadline);this.starting=false;this.ready=true}
      return
    }
    const slot=this.slot
    if(!slot||slot.id!==data.id){data.bitmap?.close();return}
    if(data.local&&data.frame===slot.frame&&!data.bitmap){
      clearTimeout(this.deadline)
      this.slot=null
      slot.resolve(data)
      return
    }
    if(!data.bitmap||data.frame!==slot.frame||data.bitmap.width!==this.p.width||data.bitmap.height!==this.p.height){
      data.bitmap?.close();this.fail('invalid output');return
    }
    clearTimeout(this.deadline)
    this.slot=null
    this.drawn=true
    slot.resolve(data)
  }
  haveImages(media,frame,cache){
    let ready=true
    for(const l of this.profile.titles){
      if(frame<l.start||frame>=l.end)continue
      // GPU glyph coverage can differ by one level across contexts. Transfer
      // the existing raster once. Text being redrawn stays on its owner.
      const title=cache?.get(l.id),last=this.images.get(l)
      // A cached stack may already have released its individual textures.
      // The worker checks the signature again at the exact requested pose.
      if(!title&&last?.ready)continue
      if(!title?.sig||!title.box||typeof createImageBitmap!=='function')return false
      const source=title.canvas
      if(last?.box===title.box){
        if(last.ready)title.stable=true
        else ready=false
        continue
      }
      const pixels=source.width*source.height,total=this.glyphPixels+pixels-(last?.pixels||0)
      if(this.profile.pixels+total>2*limit)return false
      this.glyphPixels=total
      this.sendImage(l,source,{glyph:l.id,box:title.box,sig:title.sig},pixels)
      if(!this.worker)return false
      ready=false
    }
    for(const l of this.profile.images){
      if(frame<l.start||frame>=l.end)continue
      const asset=l.asset,source=media.source(l),previous=this.images.get(asset)
      if(!source?.complete||!source.naturalWidth||typeof createImageBitmap!=='function')return false
      if(previous?.source===source){
        if(!previous.ready)ready=false
        continue
      }
      // Only share an already imported still once that layer is on screen.
      // The first use can stay on the original renderer without waiting.
      this.sendImage(asset,source,{asset})
      if(!this.worker)return false
      ready=false
    }
    return ready
  }
  sendImage(key,source,meta,pixels=0){
    // A new glyph upload has a new box. Don't retain its entire canvas.
    const item={source:meta.box?null:source,ready:false,pixels,box:meta.box}
    this.images.set(key,item)
    const shared=bitmap=>{
      if(this.images.get(key)!==item){bitmap.close();return}
      try{
        this.worker.postMessage({...meta,bitmap},[bitmap])
        item.ready=true
      }catch(e){bitmap.close();throw e}
    }
    const reject=e=>{if(this.images.get(key)===item)this.fail(e.message)}
    try{createImageBitmap(source,{premultiplyAlpha:'premultiply'}).then(shared).catch(reject)}
    catch(e){reject(e)}
  }
  submit(request,media,cache){
    if(!this.ready||this.p!==request.p||this.slot||request.checker||!this.useful(request.frame))return
    const inputs=frameInputs(media.readers)
    if(!inputs||!this.haveImages(media,request.frame,cache))return
    const id=++this.sequence,frame=request.frame
    return new Promise(resolve=>{
      this.slot={id,frame,resolve}
      this.deadline=setTimeout(()=>this.fail('frame timeout'),this.drawn?Math.max(200,4000/this.p.fps):650)
      try{this.worker.postMessage({id,frame,inputs})}
      catch(e){this.fail(e.message)}
    })
  }
  fail(reason){
    this.blocked=this.p
    if(testing)this.reason=reason
    this.stop()
  }
  stop(){
    clearTimeout(this.init);clearTimeout(this.idle);clearTimeout(this.deadline)
    this.init=this.idle=this.deadline=null
    this.ready=this.starting=this.drawn=false
    this.glyphPixels=0
    this.images.clear()
    this.slot?.resolve(null)
    this.slot=null
    this.worker?.terminate()
    this.worker=null
  }
  dispose(){
    this.stop()
    this.profile=this.p=this.blocked=null
  }
}
