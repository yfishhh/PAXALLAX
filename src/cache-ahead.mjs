import {slowLookahead,playbackAhead,motionWarmup} from './motion-budget.mjs'
import {Renderer} from './renderer.mjs'
import {flowActive} from './retime.mjs'
import {frameCache as cache} from './frame-cache.mjs'
import {AheadMedia,amplitudeFor} from './media.mjs'
import {previousSample} from './preview-impact.mjs'
import {pipelineLimit,scheduledFrame} from './preview-scheduler.mjs'
import {hasPicture,compareActive,transportBounds,planReview} from './review-range.mjs'
import {horizon,orderedHorizon,holdCuts,holdAt} from './ahead-plan.mjs'

// The offscreen renderer shares only the context with the display. Its
// targets, source textures, previous optical pairs and plate clock are its own.
// Work is bounded by the GPU fence. Never read pixels back or wait synchronously.
export class LookAhead{
  constructor(owner,read){
    this.owner=owner;this.read=read;this.gl=owner.gl
    this.media=new AheadMedia();this.renderer=null
    this.priorMedia=new AheadMedia();this.priorRenderer=null
    this.pending=[];this.failures=new Map()
    this.run=this.run.bind(this)
    this.visibility=()=>this.wake(true)
    document.addEventListener('visibilitychange',this.visibility)
  }
  // Use the same child raster dimensions and text signatures as render().
  // This does not request a media timestamp or publish a cached frame.
  prepareStatic(p,width){
    if(!cache.ahead||this.disposed||!p.comps||!p.layers.some(l=>l.type==='comp'&&!l.hidden))return
    const current=()=>{
      const s=this.read()
      return !this.disposed&&!this.owner.disposed&&!s.nativeLive&&!s.playing&&
        s.p.comps===p.comps&&!s.working&&!this.gl.isContextLost()&&!document.body.classList.contains('dragging')
    }
    if(!current())return
    const renderer=this.renderer??=new Renderer(null,l=>this.media.source(l),this.gl)
    renderer.prepareType(p,current,Math.min(1,width/p.width))
  }
  get active(){
    const s=this.read()
    return !this.disposed&&!this.owner.disposed&&!this.gl.isContextLost()&&!document.hidden&&
      !s.modal&&!s.working&&!s.loading&&!s.home&&!s.modeling&&s.viewLayout==='1'&&(cache.ahead&&!s.nativeLive||s.ramBuilding||s.review)&&s.p===cache.comp&&cache.w&&cache.h&&
      !document.body.classList.contains('dragging')&&(hasPicture(s.p)||compareActive(s))
  }
  cancel(){
    clearTimeout(this.timer);this.timer=0
    clearTimeout(this.fenceTimer);this.fenceTimer=0
    this.pollSerial=(this.pollSerial||0)+1
    this.sweep=null;this.blocked=null;this.inputSince=null
    if(cache.horizon?.doc===this.doc)cache.horizon=null
    this.job?.abort();this.job=null
    for(const q of this.pending){cache.inFlight.delete(q);cache.plates.discard(q.ticket.plate);if(q.fence)this.gl.deleteSync(q.fence);q.handle.dispose();cache.stats.count('late')}
    this.pending=[];this.failures.clear()
  }
  schedule(delay=0,continueBatch=false){
    if(this.disposed||this.timer||this.job)return
    if(continueBatch&&this.preparing&&this.left>0&&performance.now()<this.deadline&&
       !navigator.scheduling?.isInputPending?.({includeContinuous:true})){
      // A fast shot can finish several submissions within a small part of
      // one browser frame. Yield on input, an exhausted slice or a full GPU
      // queue. The deadline also expires across asynchronous decoder waits.
      this.left--
      const serial=this.pollSerial
      this.timer=-2
      queueMicrotask(()=>{if(serial===this.pollSerial&&this.timer===-2)this.run()})
      return
    }
    if(!delay&&globalThis.scheduler?.postTask){
      const serial=this.pollSerial
      this.timer=-1
      scheduler.postTask(()=>{if(serial===this.pollSerial&&this.timer===-1)this.run()},{priority:this.playing||this.manual?'user-visible':'background'})
    }else this.timer=setTimeout(this.run,delay)
  }
  wake(force=false){
    const s=this.read()
    const [start,end]=transportBounds(s),review=s.review
    const mode=review?.mode,comparing=compareActive(s)
    const changed=force||this.doc!==s.p||this.version!==cache.generation||this.start!==start||this.end!==end||this.loop!==s.loop||this.manual!==s.ramBuilding||this.mode!==mode||comparing&&this.base!==cache.previous?.doc
    const jumped=this.cursor!=null&&s.frame!==this.cursor&&!s.playing
    if(jumped&&!changed){this.direction=Math.sign(s.frame-this.cursor);this.lastJump=performance.now()}
    if(changed){this.direction=0;this.lastJump=0}
    this.cursor=s.frame;this.start=start;this.end=end;this.loop=s.loop;this.manual=s.ramBuilding;this.mode=mode
    if(this.base!==cache.previous?.doc){
      this.priorMedia.clear()
      this.base=cache.previous?.doc
      this.oldCuts=this.base?holdCuts(this.base):null
    }
    if(!comparing)this.priorMedia.clear()
    if(this.doc!==s.p){
      this.cuts=holdCuts(s.p)
      this.recent=cache.change?.ranges.length&&!s.review&&!s.playing&&s.p===cache.comp?
        planReview({...s,ranges:cache.change.ranges,changed:cache.change.changed,track:s.reviewPrefs?.track}):null
    }
    if(jumped||s.playing)this.recent=null
    this.doc=s.p;this.version=cache.generation
    const retry=this.blocked!=null&&s.playing&&!this.playing
    if(changed||jumped||retry||!this.active){
      this.cancel()
      if(!this.active){
        cache.horizon=null;this.media.clear();this.priorMedia.clear()
        // Even without adaptive drafts, the drag may end without a redraw.
        if(document.body.classList.contains('dragging'))this.schedule(140)
        return
      }
    }
    if(this.sweep==null)this.plan()
    // Debounce edits and scrubs. Starting playback preempts this quiet period.
    if((s.playing||s.ramBuilding)&&!this.playing){clearTimeout(this.timer);this.timer=0}
    const starting=s.playing&&!this.playing
    this.playing=s.playing
    this.preparing=!!(s.priming||s.ramBuilding)
    if(changed){
      this.hasMedia=s.p.layers.some(l=>(l.type==='video'||l.type==='comp')&&!l.hidden)
      // Compile the optical passes while the intro is playing. No texture,
      // source sample or frame-cache entry is created by prepareFlow().
      if(this.hasMedia&&!this.owner.flow&&[s.p,...Object.values(s.p.comps||{})].some(
        doc=>doc.layers?.some(l=>!l.hidden&&flowActive(l)))){
        try{this.owner.prepareFlow()}catch{/* Render will retry with its normal recovery UI. */}
      }
    }
    // Update the anticipation window at most once per second on long intros.
    const bucket=Math.floor((s.frame-start)/s.p.fps)
    const predict=starting||s.playing&&this.lastBucket!==bucket
    this.lastBucket=bucket
    if(this.hasMedia&&(changed||predict)){
      const lead=slowLookahead(cache,s.p.fps)
      this.media.prime(s.p,s.frame,start,end,s.loop,lead,motionWarmup(cache,s.p.fps,s.playing))
    }
    this.schedule(s.playing||s.ramBuilding?0:changed?(this.hasMedia?110:280):jumped?90:22)
  }
  plan(){
    const s=this.read()
    const loop=!s.ramBuilding&&s.loop
    const [start,out]=transportBounds(s)
    const end=s.ramBuilding?s.ramEnd:out
    const seconds=s.ramBuilding||s.review?-1:playbackAhead(cache,s.p.fps,s.playing,s.primeTarget)
    const extended=s.playing&&s.primeMotion&&!s.review&&s.primeTarget>cache.capacity()
    const h=horizon(s.p,s.frame,start,end,loop,seconds,cache.limit,cache.w*cache.h*4,compareActive(s),cache.capacity(extended))
    if(h&&compareActive(s)){
      h.comparing=true
      if(s.review.still)h.n=0
    }
    const plan=orderedHorizon(h,this.sweep,loop,(f,n)=>cache.ready(s.p,f,h.a,h.b,loop,n))
    this.sweep=plan?.head
    if(plan&&this.blocked!=null){
      plan.blocked=this.blocked
      plan.branch=this.blockedBranch
      plan.asset=this.blockedAsset
    }
    return cache.horizon=plan
  }
  // A motion analysis may take much longer than the preceding GPU draw.
  // Publish the preceding frame as soon as its fence signals, independently
  // of whether the next decoder or motion job has completed.
  poll(){
    if(this.fenceTimer||!this.pending.length||this.disposed)return
    const serial=this.pollSerial
    const check=()=>{
      if(serial!==this.pollSerial)return
      this.fenceTimer=0
      if(!this.active||this.version!==cache.generation||this.read().p!==this.doc)return
      const count=this.pending.length
      this.retire()
      if(count!==this.pending.length&&!this.timer&&!this.job)this.schedule()
      this.poll()
    }
    // Timer nesting can turn a fast 3D scene into a chain of 4–16 ms
    // sleeps. During explicit preroll poll a bounded pipeline, without
    // blocking the GPU or competing with interactive work after it starts.
    if(this.preparing&&globalThis.scheduler?.postTask){
      this.fenceTimer=-1
      scheduler.postTask(check,{priority:'user-visible',delay:1})
    }else this.fenceTimer=setTimeout(check,this.preparing?1:4)
  }
  retire(){
    const gl=this.gl
    while(this.pending.length){
      const q=this.pending[0]
      const status=q.fence?gl.clientWaitSync(q.fence,0,0):gl.ALREADY_SIGNALED
      if(status===gl.TIMEOUT_EXPIRED)return
      this.pending.shift();cache.inFlight.delete(q)
      if(q.fence)gl.deleteSync(q.fence)
      if(status===gl.WAIT_FAILED||q.check&&gl.getError()!==gl.NO_ERROR){
        cache.plates.discard(q.ticket.plate)
        q.handle.dispose()
        this.cancel()
        this.schedule(100)
        return
      }
      cache.publish(q.ticket,q.f,q.handle)
    }
  }
  // A background scheduling callback can be starved while the playhead is
  // stationary. The transport only re-arms stale submissions and fence polls.
  // Never reset a running decode, assume a fence is ready or bypass a gap.
  recover(){
    if(!this.active||!this.preparing||this.blocked!=null)return
    const s=this.read()
    if(!s.priming&&!s.ramBuilding)return
    if(this.version!==cache.generation||this.doc!==s.p)return this.wake()
    if(performance.now()-this.lastRun<250)return
    if(this.job){
      if(this.pending.length)this.retire()
      return
    }
    clearTimeout(this.timer);this.timer=0
    clearTimeout(this.fenceTimer);this.fenceTimer=0
    this.pollSerial++
    this.run()
  }
  async run(){
    this.lastRun=performance.now()
    if(this.timer!==-2){
      this.deadline=this.lastRun+2.8
      this.left=4
    }
    this.timer=0
    if(!this.active||this.version!==cache.generation||this.read().p!==this.doc){
      this.cancel()
      if(!this.disposed&&document.body.classList.contains('dragging'))this.schedule(140)
      return
    }
    this.retire()
    const s=this.read()
    if(navigator.scheduling?.isInputPending?.()){
      this.inputSince??=this.lastRun
      // Yield to gestures. A permanently pending event must not starve
      // explicit preroll, even if the user keeps moving the pointer.
      if(!this.preparing||this.lastRun-this.inputSince<80)return this.schedule(7)
    }
    this.inputSince=null
    const limit=pipelineLimit(cache,s)
    if(this.pending.length>=limit)return this.poll()
    const plan=this.plan()
    const candidate=scheduledFrame({cache,s,h:plan,pending:this.pending,hints:this.hints(s,plan),limit})
    if(!candidate||this.blocked!=null){
      if(this.pending.length)this.poll()
      else if(cache.live.size)this.schedule(5)
      return
    }
    const {f,h,branch}=candidate,before=branch==='before'
    const p=before?cache.previous?.doc:s.p
    if(!p)return
    const media=before?this.priorMedia:this.media
    const sample=before?previousSample(cache.previous,f):f
    const hold=before&&cache.previous.diff.timeScale?null:holdAt(before?this.oldCuts:this.cuts,f)
    if(hold){
      if(before?cache.reuseBefore(h,hold[0],hold[1],f):cache.reuse(h,hold[0],hold[1],f))return this.schedule(1)
      if(this.pending.some(q=>q.ticket.branch===branch&&q.f>=hold[0]&&q.f<hold[1]))return this.poll()
      if(!before)for(const [i,item] of cache.live)if(i>=hold[0]&&i<hold[1]){
        // One confirmed image can complete the whole static range in the
        // same display tick. Keep the retry for cancellation or device loss.
        const serial=this.pollSerial
        item.onHold=()=>{
          if(serial===this.pollSerial&&this.active&&cache.comp===p&&this.version===cache.generation)
            cache.reuse(h,hold[0],hold[1],f)
        }
        return this.schedule(5)
      }
    }
    const controller=this.job=new AbortController()
    const {signal}=controller
    let delay=0,continueBatch=false
    const ticket=cache.ticket(branch)
    ticket.scheduled=true
    try{
      const plate=ticket.plate=!before?cache.plates.request(p,f,!!(s.review||!s.playing&&this.recent)):null
      const gl=this.gl,slot=before?'priorRenderer':'renderer'
      let handle
      if(!before&&cache.store.available(f)){
        const renderer=this[slot]??=new Renderer(null,l=>media.source(l),gl)
        handle=await cache.store.restore(renderer,f,ticket,signal)
      }
      if(!handle&&!plate?.handle&&!signal.aborted)await media.prepare(p,sample,signal)
      if(signal.aborted||!this.active||!cache.valid(ticket)||this.read().p!==s.p||(before?cache.beforeAt(f):cache.full(p,f))){
        handle?.dispose();return
      }
      if(!handle&&plate?.handle&&cache.plates.items.get(f)?.handle!==plate.handle)return
      const t=performance.now(),allocations={touched:false}
      if(!handle){
        const renderer=this[slot]??=new Renderer(null,l=>media.source(l),gl)
        renderer.render(p,sample,{preview:true,onDemandRevision:cache.generation,allocations,width:cache.w,height:cache.h,transparent:cache.checker,noDisplay:true,playing:false,plate,amplitudeFor,amplitude:amplitudeFor(p,sample)})
        handle=renderer.captureFrame()
      }
      const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
      gl.flush()
      ticket.submitted=performance.now()
      cache.stats.latency.submit=ticket.submitted
      cache.stats.record('decode',t-ticket.started)
      cache.stats.record('submit',ticket.submitted-t)
      if(!fence){handle.dispose();throw Error('无法确认预览帧完成')}
      const item={f,handle,fence,ticket,check:allocations.touched}
      cache.inFlight.add(item);this.pending.push(item);cache.trim()
      this.poll()
      this.failures.delete(f)
      continueBatch=this.pending.length<limit
      const dt=performance.now()-t
      delay=dt>11&&s.playing&&!s.priming?Math.min(32,Math.round(dt)):dt>6?4:0
    }catch(e){
      cache.plates.discard(ticket.plate)
      if(!signal.aborted){
        const attempts=(this.failures.get(f)||0)+1
        this.failures.set(f,attempts)
        if(attempts>=3){
          this.blocked=f;this.blockedBranch=branch
          this.blockedAsset=p.layers.find(l=>!l.hidden&&l.asset&&f>=l.start&&f<l.end&&['video','image'].includes(l.type))?.asset
          cache.stats.wait((before?'修改前的':'')+'第 '+f+' 帧读取失败')
          this.plan();cache.notify()
        }
        // Only the live preview reports render errors. Do not interrupt editing
        // for unavailable future media or retry a broken decoder in a tight loop.
        controller.abort();media.clear();delay=70*attempts
      }
    }finally{
      if(this.job===controller){
        this.job=null
        if(this.active||this.pending.length)this.schedule(delay,continueBatch&&!delay)
        else if(document.body.classList.contains('dragging'))this.schedule(140)
      }
    }
  }
  hints(s,h){
    if(!h||s.ramBuilding||!cache.ahead||!cache.inherit||h.n+1>=cache.capacity()||cache.bytes>=cache.limit*.84)return []
    const zones=[]
    const add=(a,b,priority=3)=>{
      if(b<=a)return
      zones.push({a,b,n:b-a-1,head:a,doc:s.p,include:true,priority})
    }
    if(s.review){
      if(compareActive(s)&&cache.beforeReady(s.frame,h.a,h.b,true)<h.b-h.a)return []
      if(cache.ready(s.p,s.frame,h.a,h.b,true)<h.b-h.a)return []
      const size=Math.min(Math.ceil(s.p.fps/2),Math.floor((cache.capacity()-h.n-1)/2))
      const a=s.workStart||0,b=s.workEnd??s.p.frames
      add(Math.max(a,h.a-size),h.a)
      add(h.b,Math.min(b,h.b+size))
    }else if(!s.playing){
      if(this.direction<0&&performance.now()-this.lastJump<900){
        add(Math.max(h.a,s.frame-4),s.frame,1)
      }
      if(this.recent&&cache.ready(s.p,s.frame,h.a,h.b,s.loop,5)>=5){
        add(this.recent.start,Math.min(this.recent.end,s.frame),1)
      }
    }
    return zones
  }
  dispose(){
    this.disposed=true
    document.removeEventListener('visibilitychange',this.visibility)
    this.cancel();this.media.clear();this.priorMedia.clear()
    if(this.priorRenderer&&!this.gl.isContextLost())this.priorRenderer.dispose()
    if(this.renderer&&!this.gl.isContextLost())this.renderer.dispose()
    if(cache.horizon?.doc===this.doc)cache.horizon=null
  }
}
