import {ReadbackSlots} from './preview-readback.mjs'
import {PreviewArchive} from './preview-archive.mjs'
import {affected} from './preview-impact.mjs'
import {LocalFrameIndex,localOnly} from './ready-ranges.mjs'

export const MEMORY_MB=[0,256,512,1024]
const MIB=1048576
export function storedNumber(name,options){
  try{
    const n=Number(localStorage.getItem('paxallax.preview.'+name))
    return options.includes(n)?n:0
  }catch{return 0}
}
export function storeNumber(name,n){
  try{localStorage.setItem('paxallax.preview.'+name,String(n))}catch{}
}

export class MemoryPool{
  constructor(limit=0){
    this.items=new LocalFrameIndex()
    this.bytes=0;this.limit=limit
  }
  get(f){
    return this.items.touch(f)
  }
  discard(f){
    const old=this.items.get(f)
    if(!old)return
    this.items.delete(f);this.bytes-=old.pixels.byteLength
  }
  trim(limit=this.limit){
    this.limit=Math.max(0,limit)
    while(this.bytes>this.limit&&this.items.size)this.discard(this.items.keys().next().value)
  }
  set(f,record){
    const n=record.pixels.byteLength
    if(!n||n>this.limit)return false
    this.discard(f)
    this.items.set(f,record);this.bytes+=n;this.trim()
    return true
  }
  clear(){this.items.clear();this.bytes=0}
}

export class PreviewStore{
  constructor(cache){
    this.cache=cache;this.slots=new ReadbackSlots()
    this.memory=new MemoryPool(storedNumber('memory',MEMORY_MB)*MIB)
    this.archive=new PreviewArchive(cache)
    this.queued=new Map();this.staged=new WeakSet()
    this.epoch=0;this.timer=0;this.message='';this.jobs=0;this.halted=false
    this.copies=0;this.costs=[];this.runCost=null;this.route=null
  }
  get enabled(){return !!(this.memory.limit||this.archive.quota)}
  get memoryMB(){return this.memory.limit/MIB}
  details(){
    return {count:this.memory.items.size,bytes:this.memory.bytes,limit:this.memory.limit,pbo:this.slots.bytes,
      writing:this.jobs,restoring:this.queued.size,archived:this.archive.index.size,archive:this.archive.info,
      paused:this.halted,message:this.message||this.archive.message}
  }
  bind(read,resources=null){this.read=read;this.archive.resources=resources}
  setMemory(mb){
    if(!MEMORY_MB.includes(mb))return
    this.cancel()
    this.memory.trim(mb*MIB)
    storeNumber('memory',mb)
    this.staged=new WeakSet();this.halted=false;this.message=''
    this.wake();this.cache.notify()
  }
  async setArchive(quota,keep){
    this.cancel()
    this.staged=new WeakSet()
    this.message='';this.halted=false
    await this.archive.configure(quota,keep)
    this.wake();this.cache.notify()
  }
  cancel(){
    clearTimeout(this.timer);this.timer=0
    this.epoch++
    this.force=false;this.route=null;this.runCost=null
    this.slots.clear()
    this.queued.clear()
    this.archive.cancel()
  }
  suspend(){
    this.cancel()
    this.staged=new WeakSet();this.costs=[]
    // Existing CPU records have already passed the fence and identity
    // checks. Disk entries are revalidated on the recovered device.
    this.archive.invalidate(false)
  }
  reset(session=false){
    this.cancel()
    this.memory.clear();this.staged=new WeakSet();this.costs=[]
    this.halted=false;this.copies=0;this.message=''
    this.archive.invalidate(session)
  }
  // A first save or Save As changes the native project group without
  // changing any pixels. Keep the GPU and RAM pools, retire disk tickets.
  relocate(){
    if(!this.archive.quota)return
    this.cancel()
    this.archive.invalidate()
    this.staged=new WeakSet()
    this.message=''
    this.cache.notify()
    this.wake()
  }
  fork(delta,p){
    if(!this.enabled)return
    this.cancel()
    this.costs=[]
    if(delta.format||!this.cache.inherit)this.memory.clear()
    else for(const f of this.memory.items.keys())if(f>=p.frames||affected(delta.ranges,f))this.memory.discard(f)
    this.archive.invalidate(false)
    this.wake()
  }
  coverage(){
    if(!this.enabled)return []
    return localOnly(this.memory.items,this.archive.index,this.cache.ranges)
  }
  idle(){
    const s=this.read?.()
    return this.enabled&&!this.halted&&s&&!s.home&&!s.loading&&!s.playing&&!s.working&&!s.modeling&&!s.ramBuilding&&
      (!s.modal||this.force&&s.modal.type==='cache')&&s.viewLayout==='1'&&s.p===this.cache.comp&&
      !document.hidden&&!document.body.classList.contains('dragging')&&!navigator.scheduling?.isInputPending?.()
  }
  wake(delay=160){
    if(!this.enabled||this.timer||this.halted||!this.read)return
    this.timer=setTimeout(()=>{this.timer=0;this.run().catch(e=>this.pause(e))},delay)
  }
  request(){
    this.halted=false;this.message=''
    this.force=true;this.staged=new WeakSet()
    clearTimeout(this.timer);this.timer=0
    this.wake(1)
  }
  pause(error){
    this.cancel();this.halted=true
    this.message=error?.message||'额外缓存已暂停，继续使用显卡预览'
    this.cache.notify()
  }
  async run(){
    if(this.jobs>=2)return
    if(!this.idle()){
      if(this.force){
        const s=this.read?.()
        if(!s||s.home||s.playing||s.loading||s.working||s.ramBuilding||s.modeling||s.viewLayout!=='1'||s.p!==this.cache.comp||s.modal&&s.modal.type!=='cache'){
          this.force=false;this.cache.notify()
        }else if(!document.hidden)this.wake(150)
      }
      return
    }
    const c=this.cache,s=this.read(),current=this.epoch
    if(c.inFlight.size||this.queued.size){this.wake();return}
    if(this.archive.quota&&!this.archive.initialized){
      await this.archive.open(s)
      if(current!==this.epoch)return
      if(!this.idle()){if(this.force)this.wake();return}
    }
    const canWrite=this.archive.writable
    if(!canWrite&&!this.memory.limit){this.force=false;c.notify();return}
    const a=s.review?.start??s.workStart??0,b=s.review?.end??s.workEnd??s.p.frames
    const size=c.w*c.h*4
    if(size<=0||size>32*MIB){this.message='本帧超过 32 MiB，继续使用显卡预览';this.force=false;c.notify();return}
    if(!this.slots.free){this.wake(60);return}
    if(c.bytes+c.plates.bytes+c.pooled()+2*size>c.limit){
      if(this.force)this.message='显存余量不足，已保留能直接播放的画面'
      this.force=false;c.notify();return
    }
    if(canWrite&&this.archive.pending>=2){this.wake(90);return}
    let choice=null,score=-Infinity
    // Walk the resident set, never a multi-hour source timeline. The user
    // can explicitly request a snapshot of resident work-area frames.
    for(const [f,e] of c.frames){
      if(f<a||f>=b||this.staged.has(e)||e.handle.previewBlur||e.handle.samples!==1||e.refs-e.prior>1)continue
      const memory=this.memory.items.has(f),disk=this.archive.index.has(f)
      if((memory||!this.memory.limit)&&(disk||!canWrite))continue
      const cost=e.cost||0
      if(!this.force&&cost<(this.memory.limit?7:18))continue
      const rank=1/(1+Math.abs(f-s.frame)/s.p.fps)*Math.min(150,cost||1)
      if(rank>score){score=rank;choice={f,e,memory,disk}}
    }
    if(!choice){
      if(this.force){
        this.message=this.archive.message||'已处理工作区内可保存的成品帧'
        this.force=false;c.notify()
      }
      return
    }
    const {f,e,disk}=choice
    const valid=()=>this.epoch===current&&this.idle()&&c.frames.get(f)===e
    const job=this.slots.read(e.handle,valid)
    if(!job){
      if(this.force){this.force=false;this.message='显卡暂时无法复制画面，请稍后重试';c.notify()}
      return
    }
    this.staged.add(e)
    this.jobs++
    try{
      const data=await job
      if(!data||!valid()){this.staged.delete(e);return}
      c.stats.record('readback',data.elapsed)
      c.stats.record('readbackMain',data.issue+data.copy)
      const record={pixels:data.pixels,cost:e.cost||1,samples:1,w:c.w,h:c.h}
      if(this.memory.limit)this.memory.set(f,record)
      if(canWrite&&!disk&&valid())await this.archive.save(f,record,valid)
      this.copies++
      if(data.issue+data.copy>8&&!this.force){
        this.halted=true
        this.message='本机读回耗时较长，自动复制已暂停'
        this.slots.clear()
      }
    }finally{
      this.jobs--;c.notify()
      if(this.enabled&&this.epoch===current)this.wake(this.force?4:55)
    }
  }
  worth(type,cost){
    const stats=this.cache.stats,observed=stats.samples.get(type)
    if(!observed||observed.length<4)return true
    return !cost||stats.estimate(type)<=cost*.8
  }
  observe(t,f,now){
    if(!t.scheduled||t.branch!=='current'||t.restored||t.plate?.used){
      this.runCost=null;return
    }
    // GPU fences often retire together. Charge the elapsed time for a
    // whole sequential run once instead of adding each in-flight latency.
    let run=this.runCost
    if(!run||run.end!==f||t.started-run.last>250||f-run.start>=24){
      run=this.runCost={start:f,end:f,begin:t.started}
    }
    run.last=now;run.end=f+1
    if(run.end-run.start<6)return
    run.step=(now-run.begin)/(run.end-run.start)
    if(run.step>0&&run!==this.costs.at(-1)){
      this.costs.push(run)
      if(this.costs.length>32)this.costs.shift()
    }
  }
  sourceFor(f){
    if(!this.enabled)return ''
    const memory=this.memory.items,disk=this.archive.index
    const method=memory.has(f)?'restoreMemory':disk.has(f)?'restoreDisk':''
    if(!method)return ''
    // Switching back and forth between restores and decoding can force a
    // fresh seek for a single cheap frame. Price a short contiguous run.
    const r=this.route
    if(r&&r.method===method&&r.last<=f&&f<=r.last+1&&f<r.end){
      r.last=f;return r.take?method:''
    }
    const source=method==='restoreMemory'?memory:disk
    const end=Math.min(source.ranges.at(f)[1],f+24)
    let cost=0
    for(let i=this.costs.length-1;i>=0;i--){
      const run=this.costs[i]
      if(run.start<=f&&f<run.end){cost=run.step;break}
    }
    if(!cost){
      const costs=[]
      for(let i=f;i<end;i++){
        const n=source.get(i)?.cost
        if(n>0)costs.push(n)
      }
      if(costs.length)cost=costs.sort((a,b)=>a-b)[Math.floor(costs.length/2)]
    }
    const take=this.worth(method,cost)
    this.route={method,last:f,end,take}
    return take?method:''
  }
  available(f){return !!this.sourceFor(f)}
  upload(renderer,f,ticket,record,source){
    const c=this.cache
    if(!record||!c.valid(ticket)||record.w!==c.w||record.h!==c.h||record.pixels.byteLength!==c.w*c.h*4)return
    try{
      const handle=renderer.uploadPreview(record.pixels,c.w,c.h,record.samples)
      ticket.restored=source;ticket.originalCost=record.cost
      return handle
    }catch{
      this.memory.discard(f);this.archive.index.delete(f)
      this.message='预览副本还原失败，已切换到重新渲染'
      this.cache.stats.count('restoreFail')
    }
  }
  immediate(renderer,f,ticket){
    const m=this.memory.get(f)
    if(m&&this.worth('restoreMemory',m.cost))return this.upload(renderer,f,ticket,m,'restoreMemory')
  }
  async restore(renderer,f,ticket,signal){
    const method=this.sourceFor(f)
    if(!method||signal.aborted)return
    if(method==='restoreMemory')return this.upload(renderer,f,ticket,this.memory.get(f),method)
    if(!this.archive.index.has(f))return
    const epoch=this.epoch
    let job=this.queued.get(f)
    if(!job){
      job=this.archive.read(f)
      this.queued.set(f,job)
    }
    try{
      const record=await job
      if(!record||signal.aborted||this.epoch!==epoch||!this.cache.valid(ticket))return
      if(this.memory.limit)this.memory.set(f,record)
      return this.upload(renderer,f,ticket,record,'restoreDisk')
    }finally{if(this.queued.get(f)===job)this.queued.delete(f)}
  }
  evict(f){this.memory.discard(f);this.archive.index.delete(f);this.cache.notify()}
  async clear(scope){
    this.cancel();this.memory.clear();this.staged=new WeakSet();this.message=''
    await this.archive.clear(scope,this.read?.())
    this.cache.notify()
  }
}
