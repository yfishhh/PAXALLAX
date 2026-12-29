import {LocalFrameIndex} from './ready-ranges.mjs'
import {native,call} from './bridge.mjs'

// Read once on context creation. A recreated canvas can move to another GPU.
export function previewDevice(gl){
  try{
    const ext=gl?.getExtension('WEBGL_debug_renderer_info')
    const renderer=ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
    return renderer?JSON.stringify([renderer,gl.getParameter(gl.VERSION),navigator.userAgent]):null
  }catch{return null}
}

export const DISK_GB=[0,5,10,20]
const saved='paxallax.preview.local-v1'
function stored(){
  if(!native)return 0
  try{const n=Number(localStorage.getItem(saved));if(DISK_GB.includes(n))return n}catch{}
  return 0
}
const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
const randomKey=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const digest=async text=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))))

// Cross-session reads are opt-in and restricted to inputs we can reidentify
// completely. A linked font, simulation, brush, nested comp, movable clock
// or externally loaded texture is sufficient to make it session-only.
export function portableInputs(p){
  const ids=new Set()
  for(const l of p.layers){
    if(l.type==='audio'||l.hidden)continue
    if(!['video','image','shape','adjust'].includes(l.type)||l.three||l.board||l.depthMap||l.planePin||l.parent||l.matteSource||
        l.musicDrive||l.reactive&&l.reactive!=='none'||l.puppet||l.physics&&l.physics!=='off'||Object.values(l.expr||{}).some(Boolean)||
        l.fx?.some(f=>f.enabled&&['flowSlow','flowBlur'].includes(f.type))||
        l.asset&&l.type!=='image'&&l.type!=='video'||l.textureAsset||l.particleAsset||l.goboAsset)return null
    if(l.type==='image'||l.type==='video'){
      if(!l.asset)return null
      ids.add(l.asset)
    }
  }
  const assets=[...ids].map(id=>p.assets?.find(a=>a.id===id))
  if(assets.length>12||assets.some(a=>!a?.path||!(/\.(mp4|mov|m4v|png|bmp|jpe?g)$/i.test(a.path))))return null
  return assets
}
export class PreviewArchive{
  constructor(cache){
    this.cache=cache
    this.quota=stored();this.keep=!!this.quota
    this.info=null;this.index=new LocalFrameIndex();this.serial=0;this.pending=0
    this.initialized=false;this.sessionKey='';this.message=''
    this.revisions=new WeakMap();this.identity=null
  }
  get writable(){return !!(this.quota&&this.identity&&this.info?.write&&!this.disabled)}
  cancel(){
    this.serial++
    if((this.pending||this.opening!=null)&&native)call('previewCancel').catch(()=>{})
  }
  invalidate(session=false){
    this.serial++;this.index.clear()
    this.initialized=false;this.identity=null;this.disabled=false
    if(session){this.sessionKey='';this.revisions=new WeakMap()}
  }
  async group(s){
    if(s?.path)return (await digest('project/'+s.path.toLowerCase())).slice(0,32)
    if(!this.sessionKey)this.sessionKey=randomKey().slice(0,32)
    return this.sessionKey
  }
  async configure(quota,keep=false){
    if(!native||!DISK_GB.includes(quota))return
    this.invalidate()
    this.info=await call('previewConfigure',{quota,keep:!!keep})
    this.quota=quota
    this.keep=!!(quota&&keep)
    this.message=this.info.warning||''
    try{localStorage.setItem(saved,String(this.keep?quota:0))}catch{}
  }
  async infoOnly(){
    if(native)this.info=await call('previewInfo')
    this.cache.notify()
    return this.info
  }
  async choose(){
    if(!native)return
    const next=await call('previewChoose')
    if(next){this.cache.store.cancel();this.cache.store.staged=new WeakSet();this.invalidate();this.info=next;this.message=next.warning||'';this.cache.notify();this.cache.store.wake()}
  }
  async open(s){
    if(!native||!this.quota||this.initialized||!s?.p||!this.cache.w)return
    const begin=this.serial
    if(this.opening===begin)return
    this.opening=begin
    const c=this.cache,p=s.p
    try{
      if(!this.info?.active)this.info=await call('previewConfigure',{quota:this.quota,keep:this.keep})
      if(this.serial!==begin)return
      const group=await this.group(s)
      const spec=[c.w,c.h,c.checker,1,'RGBA8 premultiplied top-down',p.fps,p.frames,s.trail?.at(-1)?.id||'']
      const assets=this.keep&&s.path?portableInputs(p):null
      let persistent=false,key
      const epoch=this.info.generation
      if(assets){
        try{
          const hashes=[]
          for(const a of assets){
            if(this.serial!==begin)return
            const media=this.resources?.get(a.id)
            if(!media?.previewStamp||media.asset?.path!==a.path)throw Error('素材来源无法确认')
            // A decoder resource is immutable until reimport. Never spend a
            // new full-file read on each small timeline edit.
            const stamp=media.previewStamp
            if(!media.previewDigest){
              const digest=await call('previewSourceDigest',{path:a.path,stamp})
              if(this.serial!==begin||this.resources?.get(a.id)!==media)return
              media.previewDigest=digest
            }
            hashes.push([stamp,media.previewDigest])
          }
          const device=c.device
          if(!device)throw Error('无法确认设备')
          if(this.serial!==begin)return
          key=await digest(JSON.stringify([this.info.build,device,p,spec,hashes]))
          persistent=true
        }catch{this.message='来源未能完整验证，仅限本次会话'}
      }
      if(this.serial!==begin)return
      if(!key){
        if(!this.revisions.has(p))this.revisions.set(p,randomKey())
        key=await digest(JSON.stringify([this.revisions.get(p),spec,c.device||c.session]))
      }
      const identity={key,group,epoch,persistent,width:c.w,height:c.h}
      const result=await call('previewIndex',identity)
      if(this.serial!==begin||c.comp!==p)return
      this.index.clear()
      for(const row of result.rows||[])if(row.f>=0&&row.f<p.frames)this.index.set(row.f,row)
      this.identity=identity;this.initialized=true
      this.info={...this.info,...result.status}
      this.message=this.info.warning||(this.keep&&!persistent?'此画面的外部依赖未完全确认，仅限本次会话':'')
    }catch(e){
      if(this.serial===begin){
        this.disabled=true;this.initialized=true
        this.message='磁盘缓存已暂停 · '+e.message
      }
    }finally{
      if(this.opening===begin)this.opening=null
      c.notify()
    }
  }
  async save(f,record,valid){
    if(!this.writable||!valid()||this.pending>=2||record.pixels.byteLength>32*1048576)return false
    const serial=this.serial,identity=this.identity
    this.pending++
    try{
      const result=await call('previewStore',{...identity,f,cost:record.cost,pixels:record.pixels})
      if(this.serial!==serial||this.identity!==identity)return false
      if(result?.saved){
        this.index.set(f,{f,cost:record.cost})
        this.info={...this.info,...result.status}
        return true
      }
      if(result?.status){this.info={...this.info,...result.status};this.message=this.info.warning||''}
    }catch(e){
      if(this.serial===serial){this.disabled=true;this.message='磁盘缓存已暂停 · '+e.message}
    }finally{this.pending--;this.cache.notify()}
    return false
  }
  async read(f){
    const item=this.index.get(f),id=this.identity,serial=this.serial
    if(!id||!item||this.pending>=2)return
    this.pending++
    try{
      const pixels=await call('previewRestore',{...id,f})
      if(this.serial!==serial||id!==this.identity)return
      if(!(pixels instanceof Uint8Array)||pixels.byteLength!==id.width*id.height*4)throw Error('缓存块不完整')
      return {pixels,w:id.width,h:id.height,cost:item.cost,samples:1}
    }catch{
      if(this.serial===serial){
        this.index.delete(f);this.message='本地副本无效，已改为重绘'
        this.cache.stats.count('restoreFail')
      }
    }finally{this.pending--;this.cache.notify()}
  }
  async clear(scope,s){
    if(!native)return
    this.cancel()
    const group=await this.group(s)
    this.info=await call('previewClear',{scope,group})
    this.invalidate()
    this.message='已清理 '+(this.info.removed||0)+' 个本地预览块'
  }
}
