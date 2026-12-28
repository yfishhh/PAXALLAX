import {playbackAhead} from './motion-budget.mjs'
// The display clock consumes only a contiguous prefix of completed frames.
// Visual-only projects can simply take longer to show a frame. For a live
// soundtrack, build a reserve before starting it again at normal speed.
export class PreviewClock{
  constructor(cache,doc,now,review=null){
    this.review=review
    this.compare=!!review&&review.mode!=='current'
    this.started=now
    this.cache=cache
    this.doc=doc
    this.lastProgress=now
    this.best=0
    this.refills=0
    this.timedOut=false
  }
  get ordered(){
    const c=this.cache
    if(this.compare)return true
    // A failed decoder must not silently turn ordered playback into live
    // playback. Keep the last continuous frame on screen until user action.
    return !!(c.continuous&&(c.ahead||this.review)&&c.comp===this.doc&&c.capacity()>=2)
  }
  count(f,a,b,loop){
    const n=this.cache.ready(this.doc,f,a,b,loop)
    return this.compare?Math.min(n,this.cache.beforeReady(f,a,b,loop)):n
  }
  goal(f,a,b,loop,wanted){
    const c=this.cache
    if(this.compare)return b-a
    const seconds=playbackAhead(c,this.doc.fps,this.motion,wanted)
    return Math.max(1,Math.min(wanted,loop?b-a:b-f,c.capacity(this.motion&&c.smooth&&!!this.sustained),
      !this.review&&seconds>0?1+Math.ceil(seconds*this.doc.fps):Infinity))
  }
  // Optical interpolation costs a burst of work between each pair of source
  // frames. Starting after six frames leaves no margin at 60/120 fps. Keep
  // the requested quality, take a bounded lead, and reuse it on a hot seek.
  startup(f,a,b,loop,motion=false,lead=0){
    // A shortcut can follow an edit before the next layout effect binds
    // the new composition. Remember the request, never the old ready range.
    this.pendingBinding=!!(this.cache.continuous&&(this.review||this.cache.ahead)&&this.cache.comp!==this.doc)
    this.pendingMotion=!!(motion&&!this.review&&this.pendingBinding)
    this.motion=motion&&(this.ordered||this.pendingMotion)&&!this.review
    if(this.review)return this.goal(f,a,b,loop,b-a)
    if(!this.motion||!this.cache.smooth)return this.goal(f,a,b,loop,6)
    const fps=this.doc.fps
    const ready=this.count(f,a,b,loop)
    this.lead=lead
    this.initial=ready
    const hot=ready>=lead+Math.ceil(fps*.6)
    const seconds=hot?.6:fps<40?.7:1.35
    return this.goal(f,a,b,loop,Math.max(6,Math.ceil(seconds*fps),lead+Math.ceil(.6*fps)))
  }
  primeGoal(f,a,b,loop,wanted,ready,now){
    // While shaders link, a brand-new display reports capacity zero.
    // Recompute the request against this composition once. Keeping the
    // provisional one-frame target starts a cold Review too early.
    if(this.pendingBinding&&this.cache.comp===this.doc){
      this.lastProgress=now
      return this.startup(f,a,b,loop,this.pendingMotion,this.lead)
    }
    const target=this.goal(f,a,b,loop,wanted)
    if(!this.motion||ready>=target||!this.cache.smooth||this.startNow)return target
    // Measure the actual rate of finished pictures. Exclude the lead-in, the
    // first GPU compile and hits already present when Play was pressed.
    const fps=this.doc.fps
    if(!this.sample){
      if(ready>=Math.max(this.initial,this.lead)+4){
        this.sample={ready,now}
        this.measureStart=now
      }
      return target
    }
    const made=ready-this.sample.ready,ms=now-this.sample.now
    // Recheck a long wait. A brief stall can clear and a busy adapter can
    // slow down after the first burst. Only count contiguous, finished work.
    if(ready>=6&&now-this.measureStart>=30000)return Math.min(ready,target)
    const again=this.budgeted
    if(made<Math.max(8,Math.ceil(fps*(again?.55:.32)))||ms<1)return target
    this.sample={ready,now}
    this.budgeted=true
    const fill=1000*made/ms
    const prior=this.rate
    this.rate=fill
    const seconds=Math.min(10,(loop?b-a:b-f)/fps)
    if(again){
      const rate=prior==null?fill:.75*fill+.25*prior
      // Two separately observed slow windows justify borrowing idle
      // resources. Never grow the user's memory limit or 1 s setting.
      if(rate<fps*.85&&this.cache.ahead!==1)this.sustained=true
      const remaining=Math.max(0,30-(now-this.measureStart)/1000)
      const reserve=Math.ceil(Math.min((fps-rate*.9)*seconds+fps*.2,ready+rate*remaining,8*fps))
      const floor=Math.max(6,this.lead+Math.ceil(fps*(rate>=fps*1.25?.6:1.35)))
      const revised=this.goal(f,a,b,loop,Math.max(floor,reserve))
      // Hysteresis keeps the target readable while the rate fluctuates.
      if(Math.abs(revised-target)<Math.max(6,fps*.45,target*.14))return target
      this.reserve=revised
      return revised
    }
    // Fast devices do not need to wait for the entire cold reserve.
    // Keep the cut and a real 0.6 s run of the optical shot in the queue.
    if(!this.refills&&fill>=fps*1.25)
      return Math.min(target,Math.max(6,this.lead+Math.ceil(fps*.6)))
    if(fill>=fps*.85)return target
    // Playing also costs a blit, UI and audio work. Allow 10% headroom.
    // The reserve covers the measured shortfall, not the entire clip.
    // A single measurement can request only nine seconds of work.
    const reserve=Math.ceil(Math.min((fps-fill*.9)*seconds+fps*.2,fill*9,6*fps))
    this.reserve=reserve
    return this.goal(f,a,b,loop,Math.max(target,reserve))
  }
  // Do not trap the transport on a missing decoder, a suspended GPU context
  // or a corrupt asset. A fresh play request gets a new chance to prefetch.
  waiting(now,ready){
    if(ready>this.best){this.best=ready;this.lastProgress=now}
    const h=this.cache.horizon
    // A requested review promises to build the entire interval. A cold
    // optical decoder or a first shader compile can take longer than the
    // ordinary playback timeout. Only progress on this interval extends it.
    if(this.compare){
      const {start,end}=this.review
      const jobs=Number.isInteger(start)&&Number.isInteger(end)
        ?this.cache.ready(this.doc,start,start,end,false)+this.cache.beforeReady(start,start,end,false)
        :(this.cache.previous?.frames.size||0)+this.cache.frames.size
      if(jobs>this.jobs)this.lastProgress=now
      this.jobs=jobs
    }
    const blocked=h?.doc===this.doc&&h.blocked!=null
    this.timedOut=this.ordered&&(now-this.lastProgress>=(this.review?30000:this.motion?15000:5500)||blocked)
    return this.ordered
  }
  advanced(now){
    this.startNow=false
    this.best=0
    this.lastProgress=now
  }
  // Late cuts and hot seeks can start without a cold-start rate sample.
  // Learn from the first actual underflow instead of retrying one frame
  // at a time. Future refills reuse the measured target.
  enterMotion(){
    if(!this.ordered||this.review||this.budgeted)return
    this.motion=true
    this.initial=this.lead=0
    this.sample=null
  }
  refill(f,a,b,loop){
    this.initial=this.lead=0
    this.sample=null
    this.rate=null
    this.startNow=false
    const seconds=(this.motion?[1.5,2.25,3]:[.8,1.5,2.5])[Math.min(2,this.refills++)]
    return this.goal(f,a,b,loop,Math.max(this.reserve||0,1+Math.ceil(this.doc.fps*seconds)))
  }
  // A suspended display can return after hundreds of milliseconds, even
  // with plenty of finished frames. This is separate from a cache miss.
  // Leave ordinary display-rate conversion (e.g. 120 fps on 60 Hz) alone.
  interrupted(now,steps){
    return steps>1&&this.ordered&&now-this.lastProgress>Math.max(72,2000/this.doc.fps)
  }
  // Never advance past the first unresolved frame on the ordered path.
  advance(requested,ready,span,loop){
    if(!this.ordered||loop&&ready>=span)return requested
    return Math.min(requested,Math.max(0,ready-1))
  }
}
