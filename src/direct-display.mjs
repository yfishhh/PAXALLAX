import {holdCuts,holdAt} from './ahead-plan.mjs'
import {startingMix} from './direct-audio.mjs'
import {FramePresenter} from './frame-presenter.mjs'
import {DesktopOutput} from './dx/monitor.mjs'
import {LiveRate} from './live-rate.mjs'
import {frameCache} from './frame-cache.mjs'
import {AheadMedia,amplitudeFor,hasPreparingImage,importMovieDirectories,sync,followsAudio} from './media.mjs'
import {bindDisplay,directSurface,directMonitor} from './direct-clock.mjs'

const same=(a,b)=>a&&a.p===b.p&&a.frame===b.frame&&a.checker===b.checker&&a.revision===b.revision
function finishPrograms(pending,signal){
  return new Promise((resolve,reject)=>{
    let token
    const finish=()=>{
      signal.removeEventListener('abort',finish)
      cancelAnimationFrame(token)
      resolve()
    }
    const poll=()=>{
      try{
        if(!pending()){finish();return}
        token=requestAnimationFrame(poll)
      }catch(e){signal.removeEventListener('abort',finish);reject(e)}
    }
    signal.addEventListener('abort',finish,{once:true})
    token=requestAnimationFrame(poll)
  })
}
const counters=()=>({stillLayers:0,links:0,requests:0,renders:0,held:0,hits:0,completed:0,presented:0,decodes:0,overwritten:0,failed:0,
  wait:0,decodeMs:0,submitMs:0,offloaded:0,remoteMs:0,remoteDrawMs:0,remoteFailures:0,maxPending:0,firstMs:null,
  nativeFrames:0,nativeDelays:0,videoFrames:0,videoBytes:0,videoFallbacks:0,nativeMs:0,nativeDrawMs:0,nativeBytes:0,nativeCalls:0})
// One incoming clock request and, for a running soundtrack, a replaceable
// latest request. No background producer. Video references belong only to the
// requested timestamp. There is no copy to a per-frame output texture.
export class DirectDisplay{
  constructor(engine,read,success,failed,wake,presentationTime){
    this.engine=engine
    this.gl=engine.gl
    this.read=read
    this.success=success
    this.failed=failed
    this.wake=wake
    this.presentationTime=presentationTime
    this.media=new AheadMedia(true)
    this.presenter=new FramePresenter()
    this.source=l=>this.media.source(l)
    this.dx=new DesktopOutput(engine,this.source)
    this.pending=[]
    this.stats=counters()
    this.times=[]
    this.unbind=bindDisplay(this)
  }
  cancel(){
    if(this.active){
      this.active.controller.abort()
      this.active=null
    }
    this.next=this.ready=null
  }
  presentDue(s,update){
    if(this.disposed||!this.started||s.p!==this.doc||!s.playing||s.loading||s.working||s.home||s.modal)return false
    this.publish={request:s,update}
    try{
      this.show(s)
      this.notify(same(this.last,s)?this.last:null)
    }catch(e){this.stats.failed++;this.failed(e)}
    return true
  }
  notify(request){
    const next=this.publish
    if(!request||!next||request.p!==next.request.p)return
    // A running soundtrack may already be ahead of this frame. Update
    // controls from the current clock even if a late picture was superseded.
    this.publish=null
    this.published=performance.now()
    next.update()
  }
  stopFrame(s,now){
    // Pause should remain usable during a long GPU call. Keep the complete
    // picture that is actually visible. An explicit seek still wins.
    if(this.doc===s.p&&this.last&&this.active&&now-this.active.at>250)return this.last.frame
    return s.frame
  }
  release(){
    this.cancel()
    this.dx.dispose()
    this.presenter.dispose()
    this.engine.releaseStill?.()
    this.engine.typeSources?.clear()
    this.typeComps=null
    this.engine.effectWindow=null
    this.media.clear()
    for(const task of this.pending)this.gl.deleteSync(task.fence)
    this.pending.length=0
    this.publish=this.synced=this.last=this.prepared=this.doc=this.cuts=null
    this.times.length=0
    this.started=0
    this.pace=null
  }
  dispose(){
    this.disposed=true
    this.unbind()
    this.release()
  }
  complete(now,frame){
    if(this.stats.firstMs==null)this.stats.firstMs=now-this.started
    this.stats.completed++
    this.finished=frame
  }
  retire(now){
    const gl=this.gl
    while(this.pending.length){
      const task=this.pending[0],status=gl.clientWaitSync(task.fence,0,0)
      if(status===gl.TIMEOUT_EXPIRED)break
      this.pending.shift()
      gl.deleteSync(task.fence)
      if(task.check&&status!==gl.WAIT_FAILED&&gl.getError()!==gl.NO_ERROR){
        this.stats.failed++
        if(!gl.isContextLost())this.failed(Error('预览缓冲区创建失败，请清空预览缓存后重试'))
        return
      }
      if(status!==gl.WAIT_FAILED)this.complete(now,task.frame)
      else{
        this.stats.failed++
        if(!gl.isContextLost())this.failed(Error('无法确认预览帧完成'))
      }
    }
  }
  progress(s,now,due,refresh=true){
    this.retire(now)
    if(this.publish&&now-this.published>150)this.notify(s)
    // A driver or worker can take far longer than its normal frame time.
    // The encoder retains its own inputs and packet area. Keep that slot
    // reserved until it replies, but release the clock and draw the same
    // due frame on the canvas. The old response may no longer present.
    const live=this.active
    if(live?.dx&&this.dx.port&&this.pending.length<2&&now-live.at>Math.max(120,Math.min(250,3000/s.p.fps))&&
        this.current(live.request)){
      this.active=null
      live.controller.abort()
      this.dx.hide()
      this.dx.recoveries=1
      this.stats.nativeDelays++
      try{this.draw(live.request)}
      catch(e){this.stats.failed++;this.failed(e);return false}
    }
    // A decoder may return several pictures between two refreshes. Submit
    // at most one new video picture here. A queued audio timestamp can
    // start decoding next, but cannot overwrite this refresh's picture.
    if(this.ready&&this.pending.length<2&&!(this.ready.showAt>now)){
      const request=this.ready;this.ready=null
      if(this.current(request)){
        try{this.draw(request)}
        catch(e){this.stats.failed++;this.failed(e);return false}
      }
    }
    // Count at most one distinct GPU-complete picture per refresh.
    if(refresh&&this.finished!=null&&this.observed!==this.finished){
      this.observed=this.finished
      this.stats.presented++
      this.times.push(now)
    }
    while(this.times.length&&now-this.times[0]>1200)this.times.shift()
    if(this.next&&!this.active&&!this.ready&&(this.pending.length<2||this.needsMedia)){
      const wanted=this.next;this.next=null
      this.submit(wanted)
    }
    // Two in-flight submissions cover asynchronous GPU work without
    // admitting a backlog. Both were already due on the playback clock.
    const available=same(this.last,s)&&this.pending.length<2
    if(due&&!available){
      this.stats.wait++
      if(this.active?.dx)this.active.late=true
    }
    return !!available
  }
  snapshot(){
    const ticks=this.times,n=ticks.length
    const now=performance.now(),duration=n>1?Math.max(now-ticks[0],1):0
    const since=this.active?.at??this.pending[0]?.at??now
    return {...this.stats,waitingMs:now-since,frame:this.last?.frame??-1,rate:n>=2&&duration<2100?Math.min(this.doc?.fps||240,(n-1)*1000/duration):0,
      width:this.engine.dw,height:this.engine.dh,pending:this.pending.length,busy:!!(this.active||this.ready),
      stride:this.pace?.stride||1,paceChanges:this.pace?.windows||0,
      isolated:this.presenter.ready===true,lastRemote:!!this.last?.remote,workerError:this.presenter.reason,
      backend:this.last?.dx?'Direct3D 11':'WebGL 2',adapter:this.dx.adapter,nativeReady:!!this.dx.engine,
      nativeError:this.dx.reason,nativeStats:this.dx.metrics,videoDecoder:this.dx.port?.lastVideo,
      source:[...this.media.readers.values()].map(q=>q.reader?'WebCodecs':'HTML')}
  }
  sceneFor(s){
    if(same(this.last,s)&&this.last.scene?.f===s.frame)return this.last.scene
  }
  // Titles and empty attachments have no timeline position. Let them
  // use idle slots during media restoration. Any later edit to the child
  // library invalidates the request; a root transform keeps it valid.
  prepareStatic(p){
    if(this.disposed||this.typeComps===p.comps)return
    this.typeComps=p.comps
    this.engine.typeSources?.clear()
    if(!p.comps||!p.layers.some(l=>l.type==='comp'&&!l.hidden))return
    const current=()=>!this.disposed&&!this.started&&this.read().p.comps===p.comps&&
      !globalThis.document?.body?.classList.contains('dragging')
    if(current())this.engine.prepareType?.(p,current)
  }
  show(s,scene){
    if(this.disposed)return
    this.dx.prepare(s)
    this.media.directVideo=!!(s.directX&&!this.dx.reason&&(this.dx.opening||this.dx.port))
    // Keep audio on the transport clock even when a late picture has not
    // notified the controls yet. The Stage layout pass is idempotent.
    const old=this.synced
    if(!same(old,s)||old.playing!==s.playing||old.mute!==s.mute||old.directBoot!==s.directBoot){
      sync(s.p,s.frame,s.playing&&!s.directBoot,s.mute,false,false,true)
      this.synced=s
    }
    if(!s.playing)this.publish=null
    if(s.p!==this.doc){
      const libraryChanged=s.p.comps!==this.doc?.comps
      this.cancel()
      this.last=this.prepared=null
      this.doc=s.p
      if(libraryChanged&&!s.playing){
        this.prepareStatic(s.p)
        const doc=s.p
        const current=()=>this.doc?.comps===doc.comps&&!this.started&&!this.disposed&&
          !globalThis.document?.body?.classList.contains('dragging')
        queueMicrotask(()=>importMovieDirectories(doc,current))
      }
      this.cuts=holdCuts(s.p)
      this.needsMedia=s.p.layers.some(l=>!l.hidden&&(l.type==='video'||l.type==='comp'))
      if(!this.needsMedia)this.media.clear()
    }
    if(!this.dx.supported(s)){
      if(this.last?.dx)this.last=null
      if(this.active?.dx)this.cancel()
      if(s.playing||s.modal||s.working)this.dx.hide()
      this.presenter.prepare(s.p,s.frame,s.playing)
    }
    if(!!s.playing!==!!this.started){
      this.times.length=0
      for(const t of this.pending)this.gl.deleteSync(t.fence)
      this.pending.length=0
      this.published=this.started=s.playing?performance.now():0
      this.observed=this.finished=null
      this.pace=null
      if(s.playing)this.stats=counters()
    }
    if(s.playing&&s.nativeRealtime&&(s.mute||!followsAudio(s.p)))this.pace??=new LiveRate(s.p.fps)
    else this.pace=null
    const wanted={p:s.p,frame:s.frame,revision:s.revision,checker:s.checker,scene}
    if(this.pace)wanted.scheduled=performance.now()
    if(same(this.last,wanted)){
      this.cancel()
      return
    }
    if(same(this.ready,wanted)){
      this.next=null
      if(!s.playing){this.ready=null;this.draw(wanted)}
      return
    }
    if(same(this.active?.request,wanted)){
      this.next=null
      return
    }
    if(!s.playing)this.cancel()
    if(this.active||this.ready||this.pending.length>=2&&!this.needsMedia){
      if(this.next&&!same(this.next,wanted))this.stats.overwritten++
      this.next=wanted
      return
    }
    this.next=null
    this.submit(wanted)
  }
  current(request){
    const s=this.read()
    return !this.disposed&&this.doc===request.p&&s.p===request.p&&s.revision===request.revision&&!s.loading&&!s.working&&
      !s.home&&s.modal?.type!=='grade'&&s.modal?.type!=='depth'&&s.checker===request.checker&&directMonitor(s)&&(s.playing||same(request,s))
  }
  submit(request){
    if(!this.current(request))return
    request.startAt=performance.now()
    if(this.started&&this.presentationTime){
      const due=this.presentationTime(request.frame)
      request.clockAt=Math.min(request.startAt,Math.max(request.startAt-1000/request.p.fps,due))
    }
    if(this.pace)request.dueAt=request.startAt
    const {p,frame,checker}=request
    // A static interval has one identical picture on the preserved canvas.
    // Only use this proof for the same revision, including toggles and media.
    const prev=this.last
    if(this.cuts&&prev&&prev.p===p&&prev.checker===checker&&prev.revision===request.revision&&
      holdAt(this.cuts,prev.frame)[0]===holdAt(this.cuts,frame)[0]&&!this.pending.length){
      request.dx=prev.dx
      this.last=request
      this.stats.requests++
      this.stats.held++
      this.pace?.record(0)
      if(this.started)this.complete(performance.now(),frame)
      this.notify(request)
      return
    }
    // Explicit RAM previews may already hold this exact frame.
    const cached=frameCache.get(p,p.width,p.height,checker,frame,1)
    const media=(this.needsMedia||hasPreparingImage(p,frame))&&!(this.prepared?.p===p&&this.prepared.frame===frame&&this.media.matches(p,frame))
    // Two GPU submissions may coexist with a read for the current
    // timestamp. Its result waits in ready, never in a third GPU slot.
    // Cached pictures and jobs without a decoder must still wait.
    if(this.pending.length>=2&&(cached||!media)){
      this.next=request
      return
    }
    this.stats.requests++
    const links=!cached&&!this.dx.supported(this.read())&&this.engine.pendingEffects?.(p,frame)
    if(cached||!media&&!links){
      if(cached||!this.offload(request))this.draw(request,cached)
      return
    }
    if(media)this.prepared=null
    const controller=new AbortController()
    const start=performance.now()
    const task=this.active={controller,request,at:start,linking:!!links}
    const reading=media?this.media.prepare(p,frame,controller.signal):null
    const mix=startingMix()
    const prepared=links||mix?Promise.all([reading,mix,links&&finishPrograms(links,controller.signal)]):reading
    if(links)this.stats.links++
    prepared.then(()=>{
      if(task!==this.active||controller.signal.aborted)return
      if(media){
        this.prepared=request
        this.stats.decodes++
        this.stats.decodeMs+=performance.now()-start
      }
      if(this.current(request)){
        if(this.read().playing){
          if(this.pending.length>=2||!this.offload(request)){
            if(this.pace&&request.scheduled!=null){
              request.readyAt=performance.now()
              if(this.pace.displayDelay)request.showAt=request.scheduled+this.pace.displayDelay
            }
            this.ready=request
          }
        }else this.draw(request)
      }
    }).catch(e=>{
      if(task!==this.active||controller.signal.aborted||!this.current(request))return
      this.stats.failed++
      this.failed(e)
    }).finally(()=>{
      if(task!==this.active)return
      this.active=null
      if(this.next&&!this.ready&&(this.pending.length<2||this.needsMedia)){
        const wanted=this.next;this.next=null
        this.submit(wanted)
      }
    })
  }
  offload(request){
    if(!this.started)return false
    const at=performance.now()
    const direct=this.dx.submit(request,this.read(),this.dx.port?null:this.options(request,{touched:false}),this.media)
    if(direct){
      const task=this.active={dx:true,request,at,controller:new AbortController()}
      // The worker now owns this exact pose. Publish clock-only UI while
      // it encodes, so a heavy inspector update cannot starve the decoder
      // at the start of the next interval. A seek always supersedes it.
      if(this.dx.port&&same(this.publish?.request,request))this.notify(request)
      direct.then(result=>{
        if(this.active!==task||task.controller.signal.aborted||!this.current(request))return
        if(!result){this.draw(request);return}
        const now=performance.now(),{stats}=result
        this.stats.renders++
        this.stats.nativeFrames++
        if(stats.video){
          if(stats.video.used)this.stats.videoFrames++
          else this.stats.videoFallbacks++
          this.stats.videoBytes+=stats.video.bytes
        }
        this.stats.nativeMs+=stats.elapsed
        this.stats.nativeDrawMs+=stats.submitMs
        this.stats.nativeBytes+=stats.bytes
        this.stats.nativeCalls+=stats.draws
        this.stats.submitMs+=stats.encoderMs
        this.stats.stillLayers+=result.still||0
        request.dx=true
        if(result.scene)request.scene=result.scene
        this.last=request
        this.complete(now,request.frame)
        if(request.dueAt!=null)this.pace?.record(stats.workMs)
        this.success()
        this.notify(request)
      }).catch(e=>{
        if(this.active===task){this.stats.failed++;this.failed(e)}
      }).finally(()=>{
        if(this.active!==task)return
        this.active=null
        // A full-size submission may finish just after its deadline. Avoid
        // idling until the next vertical refresh when work is already due.
        if(task.late&&this.last===request&&request.dx&&same(this.read(),request))this.wake?.()
      })
      return true
    }
    const job=this.presenter.submit(request,this.media,this.engine.cache)
    if(!job)return false
    const task=this.active={request,at:performance.now(),controller:new AbortController()}
    job.then(result=>{
      try{
        if(this.active!==task||task.controller.signal.aborted||!this.current(request))return
        if(result?.bitmap){
          this.stats.remoteMs+=performance.now()-task.at
          this.stats.remoteDrawMs+=result.renderMs
          this.stats.offloaded++
          try{this.draw(request,null,result.bitmap);return}
          catch(e){this.presenter.fail(e.message)}
        }
        // Worker startup failures, device loss and rejected transfers use
        // the identical timestamp and inputs in the original renderer.
        if(!result?.local)this.stats.remoteFailures++
        this.draw(request)
      }finally{result?.bitmap?.close()}
    }).catch(e=>{
      if(this.active!==task||task.controller.signal.aborted)return
      this.stats.failed++;this.failed(e)
    }).finally(()=>{
      if(this.active===task)this.active=null
    })
    return true
  }
  options(request,allocations){
    const {p,frame,checker}=request
    return {...directSurface(p),transparent:checker,playing:false,fastDraft:false,allocations,onDemand:true,
      onDemandRevision:request.revision??0,inputFor:this.source,amplitudeFor,amplitude:amplitudeFor(p,frame),displayScene:request.scene}
  }
  draw(request,cached,bitmap){
    const {engine,gl}=this,{p,frame,checker}=request,now=performance.now()
    const allocations=this.started?{touched:false}:null
    if(bitmap){
      engine.drawBitmap(bitmap)
      request.remote=true
      this.stats.renders++
    }else if(cached){
      engine.drawFrame(cached)
      this.stats.hits++
    }else{
      const scene=engine.render(p,frame,this.options(request,allocations))
      // Tracked plates can shift the camera to a source timestamp. That
      // timing belongs only to the picture, never to editing handles.
      this.stats.stillLayers+=engine.stillHit||0
      if(!engine.plateTime)request.scene=scene
      this.stats.renders++
    }
    if(gl.drawingBufferWidth!==p.width||gl.drawingBufferHeight!==p.height)throw Error('显卡无法使用当前合成的完整尺寸。')
    this.dx.hide()
    this.last=request
    if(this.started){
      const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
      if(fence){
        gl.flush()
        this.pending.push({fence,frame,at:now,check:allocations?.touched})
        this.stats.maxPending=Math.max(this.pending.length,this.stats.maxPending)
      }else throw Error('无法确认预览帧完成')
    }
    const submitted=performance.now()
    this.stats.submitMs+=submitted-now
    if(request.dueAt!=null)this.pace?.record((request.readyAt??now)-request.dueAt+(submitted-now))
    this.success()
    this.notify(request)
  }
}
