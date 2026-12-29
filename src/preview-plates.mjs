import {equalValue} from './preview-impact.mjs'
import {beatFx} from './fx3/beat.mjs'
import {videoFx} from './retime.mjs'

// Store only a finished RGBA8 background at a 2D boundary. Never retain
// partial depth or restore a subset of a lighting pass. In particular, the
// sole supported solid is completely shaded before the 2D overlays begin.
function independent(l){
  return !(l.parent||l.motionBlur||l.board||l.depthMap||l.surfaceTrack||l.planePin||l.matteSource||
    l.musicDrive||l.reactive&&l.reactive!=='none'||l.blend!=='normal'||l.masks?.length||l.mask&&l.mask!=='none'||
    l.puppet||l.physics&&l.physics!=='off'||Object.values(l.expr||{}).some(Boolean)||l.fx?.some(f=>f.enabled&&f.type==='stepTime'))
}
function shaded(p,layers){
  const lights=layers.filter(l=>l.type==='light')
  const visible=layers.filter(l=>l.type!=='light'),base=visible.at(-1)
  if(!lights.length||visible.length<2||base.type!=='model'||!base.three||base.modelKind==='mesh'||
    base.shadowOnly||base.grade||base.fx?.length||Object.keys(base.materials||{}).length||
    Object.keys(base.paint||{}).length||Object.keys(base).some(k=>/asset$/i.test(k)&&base[k]))return null
  if(lights.some(l=>l.lightType!=='point'||l.lightTarget||l.goboAsset||l.scattering||l.k?.scattering?.length||
    l.fx?.length||l.lightPattern!=='none')||visible.slice(0,-1).some(l=>l.three||!['text','shape'].includes(l.type))||
    !layers.every(independent))return null
  const {layers:ignored,assets,comps,title,markers,beatTracks,...root}=p
  return {base,lights,root,resolved:true}
}
// A video with only post-projection blur/glow passes has a second safe
// boundary. Retain the projected, ungraded source *instead* of the finished
// background. A seek, missing reference, flow setting, changed key or any
// change to geometry still revokes it. Only namespaced post controls are
// excluded from the key. Never cache a second input for the same frame.
function effectInput(l){
  const fx=l.fx||[],post=fx.filter(f=>f.enabled&&!videoFx(f.type))
  if(!post.length||post.some(f=>!['glow','deepGlow','blur'].includes(f.type)||!f.id)||
      new Set(fx.map(f=>f.id)).size!==fx.length)return null
  const ids=new Set(post.map(f=>f.id))
  const base={...l,k:{...l.k},fx:fx.map(f=>ids.has(f.id)?{id:f.id,type:f.type,enabled:f.enabled}:f)}
  for(const field of [base,base.k]){
    for(const key of Object.keys(field)){
      const at=key.lastIndexOf('_')
      if(at>0&&ids.has(key.slice(0,at))&&/^\d+$/.test(key.slice(at+1)))delete field[key]
    }
  }
  return base
}
function eligible(p){
  const layers=p.layers.filter(l=>!l.hidden&&l.type!=='audio')
  if(!layers.length)return null
  const base=layers.at(-1)
  if(base.type!=='video')return base.type==='model'||base.type==='light'?shaded(p,layers):null
  if(layers.slice(0,-1).some(l=>!['text','shape','adjust','image'].includes(l.type)))return null
  if(layers.some(l=>l.three||!independent(l)))return null
  const asset=p.assets?.find(a=>a.id===base.asset)
  if(!asset)return null
  const flow=base.fx?.some(f=>f.enabled&&['flowSlow','flowBlur'].includes(f.type))
  if(!flow&&!(asset.width*asset.height>=1920*1080))return null
  const {layers:ignored,assets,comps,title,markers,beatTracks,...root}=p
  // A finished video plate can include a beat-driven pass. Keep marker
  // dependencies for that plate, but reuse it when only upper layers pulse.
  if(base.fx?.some(f=>f.enabled!==false&&beatFx(f.type)))Object.assign(root,{markers,beatTracks})
  const input=effectInput(base)
  if(input)return {base:input,asset,root,flow,input:true}
  return layers.length>=2?{base,asset,root,flow}:null
}
export class PreviewPlates{
  constructor(cache){
    this.cache=cache
    this.items=new Map()
    this.bytes=0
    this.current=null
    this.id=0
  }
  ensure(p){
    const prev=this.current
    const current=this.cache.inherit&&this.cache.intermediate?eligible(p):null
    if(!equalValue(current,prev))this.clear()
    this.current=current
    this.doc=p
  }
  draft(p,f){
    if(!this.items.has(f)||!this.current||!equalValue(eligible(p),this.current))return
    return this.request(this.doc,f,false)
  }
  request(p,f,allowCapture=false){
    if(this.doc!==p||!this.current||!this.cache.intermediate)return
    const {base,input=false,resolved=false}=this.current
    if(f<base.start||f>=base.end||!Number.isInteger(f))return
    const hit=this.items.get(f)
    if(hit&&!hit.handle.owner.disposed){
      hit.used=performance.now();hit.hits++
      this.items.delete(f);this.items.set(f,hit)
      return {id:this.id,layer:base.id,resolved,input,handle:hit.handle,f}
    }
    if(!allowCapture||!this.fits())return
    return {id:this.id,layer:base.id,resolved,input,f}
  }
  fits(){
    const c=this.cache,size=c.w*c.h*4
    return size>0&&size<=c.limit*.15&&c.bytes+c.pendingBytes()+size*3<=c.limit*.90
  }
  accept(plate,elapsed){
    if(!plate)return
    if(plate.used){
      this.cache.stats.count('intermediate')
      return
    }
    const h=plate.saved
    if(!h)return
    plate.saved=null
    if(!this.current||this.id!==plate.id||h.owner.disposed||this.items.has(plate.f)||!this.fits()||
        h.w!==this.cache.w||h.h!==this.cache.h||h.owner.gl!==this.cache.gl||elapsed<(this.current.flow?.6:this.current.resolved?1:2.5)){
      h.dispose();return
    }
    this.items.set(plate.f,{handle:h,hits:0,used:performance.now(),expense:elapsed})
    this.cache.stats.count('plateSaved')
    this.bytes+=h.bytes
    this.trim(this.cache.limit*.15)
  }
  discard(plate){
    if(plate?.saved){plate.saved.dispose();plate.saved=null}
  }
  drop(f){
    const item=this.items.get(f)
    if(item){
      this.items.delete(f);this.bytes-=item.handle.bytes
      item.handle.dispose()
    }
  }
  trim(limit){
    const max=Math.max(0,limit)
    while(this.bytes>max&&this.items.size){
      let oldest,lowest=Infinity
      const now=performance.now()
      for(const [f,item] of this.items){
        const value=(1+Math.min(4,item.hits))*Math.min(item.expense,120)/(item.handle.bytes*(1+(now-item.used)/1000))
        if(value<lowest){lowest=value;oldest=f}
      }
      this.drop(oldest??this.items.keys().next().value)
    }
  }
  release(owner){for(const [f,e] of this.items)if(e.handle.owner===owner)this.drop(f)}
  clear(){
    for(const f of this.items.keys())this.drop(f)
    this.current=null;this.doc=null;this.id++
  }
}
