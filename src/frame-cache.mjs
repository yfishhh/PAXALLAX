import {frozen,freezeLimit} from './frozen-frames.mjs'
import {ReadyRanges} from './ready-ranges.mjs'
import {decodeCounts} from './preview-decode.mjs'
// LRU preview cache. A finished frame is kept on the GPU (the preview
// renderer hands over a framebuffer), so revisiting it is a single blit: no pixel
// readback and no upload. It stays rendered until the composition or the viewport
// format changes.
const DEFAULT_LIMIT_MB=1536
export const AHEAD_OPTIONS={0:'关闭',1:'1 秒',3:'3 秒',6:'6 秒',12:'12 秒','-1':'整个工作区'}
function aheadLimit(){
  try{
    const value=localStorage.getItem('paxallax.preview.ahead')
    if(value!=null&&Object.hasOwn(AHEAD_OPTIONS,value))return Number(value)
  }catch{}
  return 3
}
const STORE_KEY='tf-frame-cache-mb'
export const CACHE_SIZES=Object.freeze([512,1536,3072,6144,8192,12288,16384,20480,24576])
export const MAX_CACHE_MB=CACHE_SIZES.at(-1)
const boundedMB=n=>Math.max(128,Math.min(MAX_CACHE_MB,Math.round(n)))
function storedLimit(){
  try{
    const mb=+localStorage.getItem(STORE_KEY)
    if(Number.isFinite(mb)&&mb>=128)return boundedMB(mb)
  }catch{}
  return DEFAULT_LIMIT_MB
}

import {impact,affected,previousContains} from './preview-impact.mjs'
import {previewDevice} from './preview-archive.mjs'
import {PreviewStore} from './preview-store.mjs'
import {PreviewPlates} from './preview-plates.mjs'
import {PreviewStats} from './preview-stats.mjs'

export const isUsable=(entry,request={})=>{
  const h=entry?.handle
  if(!h||h.owner?.disposed||h.previewBlur||h.draft||(h.samples??1)<(request.samples??1))return false
  if(request.gl&&h.owner?.gl&&h.owner.gl!==request.gl)return false
  if(request.w&&h.w&&request.w!==h.w||request.h&&h.h&&request.h!==h.h)return false
  return true
}
function intervals(frames){
  const r=new ReadyRanges()
  for(const [f,e] of frames)if(isUsable(e))r.add(f)
  return r
}
function counting(ranges,f,start,end,loop,max){
  if(!ranges||f<start||f>=end||max<=0)return 0
  const n=ranges.count(f,Math.min(end-f,max))
  if(!loop||n<end-f||n>=max)return n
  return n+ranges.count(start,Math.min(f-start,max-n))
}
function option(key){
  try{return localStorage.getItem('paxallax.preview.'+key)!=='off'}catch{return true}
}
export class FrameCache{
  constructor(){
    this.comp=null;this.w=0;this.h=0;this.checker=false;this.gl=null
    this.frames=new Map();this.ranges=new ReadyRanges()
    this.scope='';this.parks=new Map();this.edits=new WeakMap()
    this.usageA=0;this.bytes=0;this.limitMB=storedLimit()
    this.ahead=aheadLimit();this.continuous=option('continuous');this.smooth=option('smooth')
    this.inherit=option('inherit');this.compare=option('compare');this.intermediate=option('intermediate')
    this.plates=new PreviewPlates(this);this.pools=new Set()
    this.previous=null;this.change=null;this.horizon=null
    this.stats=new PreviewStats()
    this.store=new PreviewStore(this)
    this.generation=0;this.session=0;this.revision=0
    this.limit=this.limitMB*1024*1024
    this.version=0;this.removals=0;this.listeners=new Set();this.queued=false
    this.inFlight=new Set();this.live=new Map()
  }
  subscribe(fn){
    this.listeners.add(fn)
    return()=>this.listeners.delete(fn)
  }
  // Text meters change the layout of the whole transport. Their refresh
  // rate need not match a 240 Hz monitor. Frame comparisons and invalidated
  // runs still update on the next paint, independently of this meter.
  subscribeMeter(fn,interval=65){
    let last=performance.now(),generation=this.generation,removals=this.removals,timer=0
    const update=()=>{
      clearTimeout(timer);timer=0
      generation=this.generation;removals=this.removals;last=performance.now()
      fn(this.version)
    }
    const remove=this.subscribe(()=>{
      const remaining=interval-(performance.now()-last)
      if(remaining<=0||generation!==this.generation||this.removals!==removals||this.horizon?.blocked!=null)update()
      else if(!timer)timer=setTimeout(update,Math.ceil(remaining))
    })
    return ()=>{remove();clearTimeout(timer)}
  }
  // It is safe for new blue coverage to appear at meter speed. A removed
  // frame, however, must leave the ruler before the very next paint. A
  // single microtask covers a batch of evictions without refreshing the
  // rest of the transport or publishing a partially trimmed run.
  subscribeRuler(fn){
    const observers=this.rulerObservers??=new Set()
    const stop=this.subscribeMeter(fn,32)
    observers.add(fn)
    return ()=>{observers.delete(fn);stop()}
  }
  shrinkRuler(){
    if(!this.rulerObservers?.size||this.shrinkQueued)return
    this.shrinkQueued=true
    queueMicrotask(()=>{
      this.shrinkQueued=false
      for(const refresh of this.rulerObservers)refresh()
    })
  }
  // The ruler only draws the cached spans; coalesce so caching during playback
  // never re-renders React once per frame.
  notify(){
    if(this.queued)return
    this.queued=true
    const flush=()=>{this.queued=false;this.version++;this.listeners.forEach(fn=>fn(this.version))}
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(flush)
    else queueMicrotask(flush)
  }
  changeSetting(name,on){
    if(!['inherit','compare','continuous','smooth','intermediate'].includes(name))return
    this[name]=!!on
    try{localStorage.setItem('paxallax.preview.'+name,on?'on':'off')}catch{}
    if(name==='compare'&&!on)this.forgetPrevious()
    if((name==='inherit'||name==='intermediate')&&this.comp)this.plates.ensure(this.comp)
    this.notify()
  }
  setContinuous(on){this.changeSetting('continuous',on)}
  setSmooth(on){this.changeSetting('smooth',on)}
  setAhead(seconds){
    if(!Object.hasOwn(AHEAD_OPTIONS,seconds))return
    this.ahead=+seconds;this.generation++
    try{localStorage.setItem('paxallax.preview.ahead',String(seconds))}catch{}
    this.notify()
  }
  reserveFreeze(bytes){
    this.limit=this.limitMB*1024*1024-(this.bank?.bytes||0)-bytes
    if(bytes>0)this.trim()
  }
  setLimit(mb){
    if(!Number.isFinite(mb))return
    this.limitMB=boundedMB(mb)
    this.bank?.trim(freezeLimit(this.limitMB))
    this.limit=this.limitMB*1024*1024-(this.bank?.bytes||0)
    try{localStorage.setItem(STORE_KEY,String(this.limitMB))}catch{}
    this.trim()
    this.notify()
  }
  capacity(motion=false){
    if(!this.w||!this.h)return 0
    const slots=this.limit/(this.w*this.h*4),normal=Math.floor(.85*slots)
    // A sustained interpolation deficit can borrow unused plate and pool
    // space. trim() already reclaims these before evicting visible frames.
    // Leave room for six fences, the foreground and the next submission.
    return motion?Math.max(normal,Math.floor(Math.min(.96*slots,slots-8))):normal
  }
  performance(){return {...decodeCounts}}
  usage(){
    return {frames:this.frames.size,bytes:this.bytes,limitMB:this.limitMB,width:this.w,height:this.h}
  }
  pendingBytes(){
    let result=0
    for(const item of this.inFlight)result+=item.handle.bytes+((item.ticket||item.t)?.plate?.saved?.bytes||0)
    return result
  }
  pooled(){
    let n=0
    for(const owner of this.pools)for(const slot of owner.framePool)n+=slot.w*slot.h*4
    return n
  }
  recycle(owner,slot,session){
    // The worker can discard pending fences after the viewport has
    // switched projects or format. Never refill the new pool with them.
    if(session!==this.session||slot.w!==this.w||slot.h!==this.h)return false
    if(owner.disposed||owner.gl!==this.gl||owner.gl.isContextLost()||owner.framePool.length>=24)return false
    const remaining=this.limit-this.bytes-this.pendingBytes()-this.plates.bytes-this.store.slots.bytes
    if(this.pooled()+slot.w*slot.h*4>Math.min(remaining,this.limit*.045))return false
    this.pools.add(owner)
    owner.framePool.push(slot)
    return true
  }
  drainPools(){
    for(const owner of this.pools){
      for(const s of owner.framePool){owner.gl.deleteFramebuffer(s.fb);owner.gl.deleteTexture(s.texture)}
      owner.framePool.length=0
    }
    this.pools.clear()
  }
  details(){
    const pendingBytes=this.pendingBytes(),pooled=this.pooled(),plates=this.plates.bytes
    const store=this.store.details()
    return {...this.usage(),store,pendingBytes,pooled,plates,frozen:this.bank?.bytes||0,total:this.bytes+plates+pendingBytes+pooled+store.pbo+(this.bank?.bytes||0),capacity:this.capacity(),previous:this.previous?.frames.size||0,
      exclusive:this.usageA,parked:this.parks.size,stats:this.stats.snapshot()}
  }
  note(next,previous){
    if(next&&previous&&next!==previous)this.edits.set(next,new WeakRef(previous))
  }
  ticket(branch='current'){
    const doc=branch==='before'?this.previous?.doc:this.comp
    return {doc,branch,w:this.w,h:this.h,checker:this.checker,session:this.session,revision:this.revision,
      generation:this.generation,gl:this.gl,started:performance.now()}
  }
  valid(t){
    return t&&t.doc&&t.session===this.session&&t.generation===this.generation&&t.revision===this.revision&&
      t.gl===this.gl&&t.w===this.w&&t.h===this.h&&t.checker===this.checker&&
      t.doc===(t.branch==='before'?this.previous?.doc:this.comp)
  }
  publish(t,f,handle){
    if(!this.valid(t)||!isUsable({handle},t)){
      this.plates.discard(t?.plate)
      handle.dispose();this.stats.count('late');return false
    }
    const now=performance.now()
    this.stats.latency.complete=now
    this.stats.record('complete',now-t.started)
    if(t.submitted!=null)this.stats.record('gpu',now-t.submitted)
    if(this.store.enabled)this.store.observe(t,f,now)
    this.plates.accept(t.plate,now-t.started)
    if(t.restored){
      this.stats.count('restore')
      this.stats.count(t.restored)
      this.stats.record(t.restored,now-t.started)
    }else this.stats.count('render')
    if(t.branch==='before')return this.setBefore(f,handle)
    if(this.full(t.doc,f,handle.samples||1)){handle.dispose();return false}
    const inserted=this.set(t.doc,t.w,t.h,t.checker,f,handle)
    if(inserted&&this.store.enabled){
      const entry=this.frames.get(f)
      entry.cost=t.originalCost??(now-t.started)
      if(t.restored)this.store.staged.add(entry)
      else this.store.wake()
    }
    return inserted
  }
  // Reference counts belong to physical GPU surfaces. A held surface may
  // have hundreds of timestamps and be owned by both branches at once.
  retain(entry,prior=false){
    if(entry.refs===0)this.bytes+=entry.bytes
    else if(entry.prior===entry.refs)this.usageA-=entry.bytes
    entry.refs++;if(prior)entry.prior++
    if(entry.prior===entry.refs)this.usageA+=entry.bytes
  }
  unref(entry,prior=false){
    if(entry.prior===entry.refs)this.usageA-=entry.bytes
    entry.refs--;if(prior)entry.prior--
    if(entry.refs===0){this.bytes-=entry.bytes;entry.handle.dispose()}
    else if(entry.prior===entry.refs)this.usageA+=entry.bytes
  }
  forgetPrevious(){
    if(this.previous)for(const entry of this.previous.frames.values())this.unref(entry,true)
    this.previous=null
  }
  anchor(locked=false){
    if(!this.comp)return
    this.forgetPrevious()
    const frames=new Map(this.frames)
    for(const entry of frames.values())this.retain(entry,true)
    this.previous={doc:this.comp,locked,frames,ranges:intervals(frames),diff:impact(this.comp,this.comp)}
  }
  lockBefore(on,current=false){
    if(!this.compare)return
    if(current||!this.previous)this.anchor(on)
    else this.previous.locked=on
    this.notify()
  }
  park(){
    if(!this.comp)return
    this.store.reset()
    this.parks.set(this.scope,{doc:this.comp,w:this.w,h:this.h,checker:this.checker,frames:this.frames})
    this.frames=new Map();this.ranges=new ReadyRanges()
    this.forgetPrevious();this.change=null;this.comp=null;this.revision++;this.generation++;this.horizon=null
    this.cancelLive()
    while(this.parks.size>5)this.dropPark()
  }
  dropPark(){
    const key=this.parks.keys().next().value,bank=this.parks.get(key)
    if(!bank)return
    this.parks.delete(key)
    for(const entry of bank.frames.values())this.unref(entry)
  }
  // Atomic version change. Snapshot the set that remains usable and retain
  // those handles before disposing any of the old index or A's references.
  fork(previous,next,delta=impact(previous,next)){
    if(previous!==this.comp||!previous)return false
    const n=this.frames.size,prior=this.previous
    this.revision++;this.generation++;this.horizon=null;this.cancelLive()
    const changes=delta.ranges.length>0
    const base=this.edits.get(next)?.deref()||previous
    this.edits.delete(next)
    const change=base===previous?delta:impact(base,next)
    const kept=new Map()
    const copy=(f,entry)=>{
      if(f>=0&&f<next.frames&&!kept.has(f)&&isUsable(entry,this)){
        this.retain(entry);kept.set(f,entry)
      }
    }
    if(this.inherit&&!delta.format){
      for(const [f,entry] of this.frames)if(!affected(delta.ranges,f))copy(f,entry)
      // Undo and redo are also revisions. Recover evicted B frames only
      // where equivalence to the retained version can be proved.
      if(prior&&!prior.diff.unavailable&&!prior.diff.timeScale){
        const old=impact(prior.doc,next)
        if(!old.format&&!old.unavailable)for(const [f,entry] of prior.frames)if(!affected(old.ranges,f))copy(f,entry)
      }
    }
    if(delta.format){
      this.forgetPrevious()
      this.change=null
    }else if(changes&&this.compare&&!prior?.locked&&prior?.doc!==base){
      if(base===previous)this.anchor()
      else{
        this.forgetPrevious()
        this.previous={doc:base,locked:false,frames:new Map(),ranges:new ReadyRanges()}
      }
    }
    for(const entry of this.frames.values())this.unref(entry)
    this.frames=kept;this.ranges=intervals(kept);this.comp=next
    this.plates.ensure(next)
    this.store.fork(delta,next)
    if(changes)this.change=change.ranges.length?change:null
    if(this.previous){
      const a=this.previous
      a.diff=a.doc===base?change:impact(a.doc,next)
      if(a.diff.format||a.diff.unavailable||previous.fps!==next.fps){
        for(const entry of a.frames.values())this.unref(entry,true)
        a.frames.clear();a.ranges=new ReadyRanges()
      }else{
        for(const [f,e] of kept)if(f<a.doc.frames&&!affected(a.diff.ranges,f))this.linkBefore(f,e)
      }
    }
    this.stats.edit(this.inherit?delta.reason:'已关闭局部继承',kept.size,n,delta.ranges)
    this.trim();this.notify()
    return true
  }
  ensure(comp,w,h,checker,gl=this.gl,scope=this.scope){
    if(w===this.w&&h===this.h&&this.checker===checker&&comp===this.comp&&gl===this.gl&&scope===this.scope&&this.plates.doc===comp)return true
    if(this.gl!==gl||this.recovering){
      const device=previewDevice(gl)
      // A context loss destroys all GPU objects. On device restoration
      // React also replaces the canvas. Keep only verified CPU copies.
      const resume=this.recovering&&device&&device===this.device&&this.comp===comp&&
        this.checker===checker&&this.w===w&&this.h===h&&this.scope===scope
      if(!resume)this.drop()
      this.gl=gl;this.device=device;this.recovering=false
    }
    if(scope!==this.scope){
      this.park();this.scope=scope
      const bank=this.parks.get(scope)
      if(bank){
        this.parks.delete(scope)
        if(bank.w===w&&bank.h===h&&bank.checker===checker){
          this.comp=bank.doc;this.frames=bank.frames;this.ranges=intervals(this.frames)
          this.w=w;this.h=h;this.checker=checker
        }else for(const entry of bank.frames.values())this.unref(entry)
      }
    }
    if(this.w!==w||this.h!==h||this.checker!==checker){
      this.resetSurfaces()
      this.w=w;this.h=h;this.checker=checker
      this.stats.edit('预览尺寸或透明显示改变',0,0,[[0,comp.frames]])
    }
    if(!this.comp)this.comp=comp
    else if(this.comp!==comp)this.fork(this.comp,comp)
    if(this.plates.doc!==comp)this.plates.ensure(comp)
    return false
  }
  contiguous(p,f,max=Infinity){
    if(this.comp!==p)return 0
    return this.ranges.count(f+1,Math.min(max,p.frames-f-1))
  }
  ready(p,f,start,end,loop,max=Infinity){
    return this.comp===p?counting(this.ranges,f,start,end,loop,max):0
  }
  beforeReady(f,start,end,loop,max=Infinity){
    return counting(this.previous?.ranges,f,start,end,loop,max)
  }
  beforeAt(f,samples=1){
    const e=this.previous?.frames.get(f)
    return e&&isUsable(e,{samples})?e.handle:null
  }
  get(comp,w,h,checker,frame,samples=1){
    if(this.comp!==comp||this.w!==w||this.h!==h||this.checker!==checker)return null
    const hit=this.frames.get(frame)
    if(!isUsable(hit,{samples})){this.stats.count('miss');return null}
    this.frames.delete(frame)
    this.frames.set(frame,hit)
    this.stats.count('hit')
    return hit.handle
  }

  linkBefore(f,entry){
    const a=this.previous,old=a?.frames.get(f)
    if(!a||old===entry)return
    if(old&&(old.handle.samples||1)>(entry.handle.samples||1))return
    this.retain(entry,true)
    a.frames.set(f,entry);a.ranges.add(f)
    if(old)this.unref(old,true)
  }
  share(f,entry){
    const a=this.previous
    if(!a||a.diff.unavailable||a.diff.format||f>=a.doc.frames||affected(a.diff.ranges,f))return
    this.linkBefore(f,entry)
  }
  setBefore(f,handle){
    const a=this.previous,bytes=handle.bytes||0
    if(!previousContains(a,f)||f>=this.comp.frames||bytes>this.limit*.2||!isUsable({handle},this)||
       this.beforeAt(f,handle.samples||1)){
      handle.dispose();return false
    }
    const entry={handle,bytes,refs:0,prior:0}
    this.linkBefore(f,entry)
    this.trim()
    this.notify()
    return a.frames.get(f)===entry
  }
  removeBefore(f){
    const a=this.previous,entry=a?.frames.get(f)
    if(entry){a.frames.delete(f);a.ranges.remove(f);this.unref(entry,true)}
  }
  outside(f,h=this.horizon){
    if(!h||h.doc!==this.comp||h.b<=h.a)return true
    return f<h.a||f>=h.b||((f-h.head+h.b-h.a)%(h.b-h.a))>h.n
  }
  oldest(){
    for(const f of this.frames.keys()){
      if(!this.outside(f))continue
      const run=this.ranges.at(f)
      if(!run)return f
      const [a,b]=run
      if(!this.horizon){
        if(f===a||f===b-1)return f
        continue
      }
      if(this.outside(a))return a
      if(this.outside(b-1))return b-1
      // The two protected ends can belong to the same run around a loop.
      const last=this.horizon.head-1
      if(a<=last&&last<b&&this.outside(last))return last
    }
    return this.frames.keys().next().value
  }
  trim(){
    let free=this.limit-this.bytes-this.pendingBytes()
    if(this.store.slots.bytes>free&&this.store.slots.bytes)this.store.slots.clear()
    free-=this.store.slots.bytes
    if(this.pooled()+this.plates.bytes>free)this.drainPools()
    this.plates.trim(Math.min(free,this.limit*.15))
    // Reclaim unprotected A-only resources first. Shared holds count once.
    const max=this.limit*.2
    const usable=Math.max(0,this.limit-this.pendingBytes()-this.store.slots.bytes)
    if(this.usageA>max||this.bytes>usable){
      for(const outsideOnly of [true,false]){
        if(this.usageA<=max&&this.bytes<=usable)break
        if(!this.previous||!this.usageA||!outsideOnly&&this.horizon?.comparing&&this.usageA<=max)break
        for(const [f,e] of this.previous.frames){
          if(e.prior!==e.refs||outsideOnly&&!this.outside(f))continue
          this.removeBefore(f)
          if(this.usageA<=max&&this.bytes<=usable)break
        }
      }
    }
    while(this.bytes>usable&&this.parks.size)this.dropPark()
    while(this.bytes>usable&&this.frames.size){
      const f=this.oldest()
      this.removeBefore(f)
      this.remove(f)
      this.stats.count('evict')
    }
  }
  set(comp,w,h,checker,frame,handle){
    this.ensure(comp,w,h,checker)
    const bytes=handle.bytes||0
    if(frame<0||frame>=comp.frames||bytes>this.limit*.85||!isUsable({handle},this)||
      (this.frames.get(frame)?.handle.samples||1)>(handle.samples||1)){
      handle.dispose();return false
    }
    this.remove(frame)
    const entry={handle,bytes,refs:0,prior:0}
    this.retain(entry);this.frames.set(frame,entry);this.ranges.add(frame)
    this.share(frame,entry)
    this.trim();this.notify()
    return this.frames.get(frame)===entry
  }
  remove(frame){
    const entry=this.frames.get(frame)
    if(!entry)return
    this.frames.delete(frame);this.ranges.remove(frame);this.removals++
    this.shrinkRuler()
    this.unref(entry)
  }
  reuseBefore(h,start,end,from){
    const a=this.previous
    if(!a||a.diff.unavailable)return false
    let ref
    for(const [f,e] of a.frames)if(f>=start&&f<end&&isUsable(e)){ref=e;break}
    if(!ref)return false
    const last=Math.min(end,h.b,from+1024,h.head+h.n+(from<h.head?h.a-h.b:0)+1)
    let count=0
    for(let f=from;f<last;f++)if(!this.beforeAt(f)){this.linkBefore(f,ref);count++}
    if(count){this.stats.count('share',count);this.trim();this.notify()}
    return count>0
  }
  reuse(h,start,end,from){
    if(this.comp!==h.doc)return false
    let entry
    for(const [f,ref] of this.frames)if(f>=start&&f<end&&isUsable(ref)){entry=ref;break}
    if(!entry)return false
    const limit=Math.min(end,h.b,from+1024,h.head+h.n+(from<h.head?h.a-h.b:0)+1)
    let added=0
    for(let f=from;f<limit;f++)if(!this.full(h.doc,f)){
      this.remove(f)
      this.retain(entry);this.frames.set(f,entry);this.ranges.add(f)
      this.share(f,entry);added++
    }
    while(this.frames.size>Math.max(4096,h.n+128)){
      const f=this.oldest()
      if(this.previous?.frames.get(f)===this.frames.get(f))this.removeBefore(f)
      this.remove(f)
    }
    if(added){this.stats.count('share',added);this.notify()}
    return added>0
  }
  // Foreground submissions are shown immediately, but the blue strip and
  // replay clock may only consume them once GPU completion is observed.
  submit(f,handle,t=this.ticket()){
    const gl=t.gl
    if(!gl?.fenceSync)return this.publish(t,f,handle)
    const existing=this.live.get(f)
    if(existing){
      if((existing.handle.samples||1)>=(handle.samples||1)&&this.valid(existing.t)){this.plates.discard(t.plate);handle.dispose();return false}
      this.cancelOne(existing)
    }
    // A broken device must not leave an unbounded list of active fences.
    if(this.live.size>=4)this.cancelOne(this.live.values().next().value)
    const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
    if(!fence){this.plates.discard(t.plate);handle.dispose();return false}
    t.submitted=performance.now()
    this.stats.latency.submit=t.submitted
    gl.flush()
    const item={f,handle,t,fence}
    this.inFlight.add(item);this.live.set(f,item)
    this.trim()
    this.pollLive()
    return true
  }
  retireLive(){
    for(const item of this.live.values()){
      const {t,f,fence,handle}=item,gl=t.gl
      if(!this.valid(t)||gl.isContextLost()||performance.now()-t.submitted>5500){this.cancelOne(item);continue}
      const status=gl.clientWaitSync(fence,0,0)
      if(status===gl.TIMEOUT_EXPIRED)continue
      if(status===gl.WAIT_FAILED){this.cancelOne(item);continue}
      gl.deleteSync(fence)
      this.inFlight.delete(item);this.live.delete(f)
      if(this.publish(t,f,handle)){
        item.onReady?.()
        item.onHold?.()
      }
    }
  }
  pollLive(){
    if(this.liveTimer||!this.live.size)return
    this.liveTimer=setTimeout(()=>{
      this.liveTimer=0
      this.retireLive()
      this.pollLive()
    },this.live.size>1?4:2)
  }
  cancelOne(item){
    this.plates.discard(item.t.plate)
    item.t.gl.deleteSync(item.fence)
    item.handle.dispose()
    this.live.delete(item.f)
    this.inFlight.delete(item)
    this.stats.count('late')
  }
  cancelLive(){
    clearTimeout(this.liveTimer);this.liveTimer=0
    for(const item of this.live.values())this.cancelOne(item)
  }
  release(owner){
    this.plates.release(owner);this.pools.delete(owner)
    let dropped=false
    for(const item of this.live.values())if(item.handle.owner===owner)this.cancelOne(item)
    if(this.previous)for(const [frame,entry] of this.previous.frames)if(entry.handle.owner===owner){this.removeBefore(frame);dropped=true}
    for(const [frame,entry] of this.frames)if(entry.handle.owner===owner){this.remove(frame);dropped=true}
    for(const park of this.parks.values())for(const [frame,entry] of park.frames)if(entry.handle.owner===owner){
      park.frames.delete(frame);this.unref(entry);dropped=true
    }
    if(dropped)this.notify()
  }
  deviceLost(gl){
    if(gl&&this.gl!==gl)return
    this.session++;this.recovering=true
    this.resetSurfaces(true)
    while(this.parks.size)this.dropPark()
    this.drainPools()
    this.stats.wait('图形设备中断，等待重建')
  }
  resetSurfaces(preserveMemory=false){
    this.revision++;this.generation++;this.horizon=null;this.cancelLive()
    if(this.previous){
      for(const entry of this.previous.frames.values())this.unref(entry,true)
      this.previous.frames.clear();this.previous.ranges=new ReadyRanges()
    }
    for(const entry of this.frames.values())this.unref(entry)
    this.frames.clear();this.ranges=new ReadyRanges()
    this.plates.clear();this.drainPools()
    if(preserveMemory)this.store.suspend()
    else this.store.reset()
    this.notify()
  }
  drop(newProject=false){
    if(newProject)this.bank?.clear()
    this.recovering=false
    this.resetSurfaces()
    while(this.parks.size)this.dropPark()
    this.drainPools()
    this.previous=null;this.change=null;this.comp=null
    this.edits=new WeakMap()
    this.store.archive.invalidate(newProject)
    this.session++
  }
  clear(newProject=false){this.drop(newProject);this.stats.reset()}
  acceptLive(comp,f){
    const h=this.horizon
    return !this.ahead||h?.doc!==comp||h.blocked!=null||h.head===f||
      this.has(comp,f-1)||f===h.a&&this.has(comp,h.b-1)
  }
  full(comp,frame,samples=1){
    return this.comp===comp&&isUsable(this.frames.get(frame),{samples})
  }
  has(comp,frame){return this.full(comp,frame)}
  spans(comp){return this.comp===comp?this.ranges.runs.map(([a,b])=>[a,b]):[]}
  rulerSpans(comp,start,end,loop,minLength=3){
    return this.comp===comp?this.ranges.visible(start,end,loop,minLength):[]
  }
}

export const frameCache=new FrameCache()
frameCache.bank=frozen
frozen.onChange=bytes=>{
  frameCache.limit=frameCache.limitMB*1024*1024-bytes
  frameCache.trim();frameCache.notify()
}
