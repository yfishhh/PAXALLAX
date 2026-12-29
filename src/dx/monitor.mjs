import {call,closeDirectArea,native} from '../bridge.mjs'
import {frozen} from '../frozen-frames.mjs'
import {CommandDevice} from './command-device.mjs'
import {SurfaceReader} from './surface-reader.mjs'
import {FramePort,isolatedPlan} from './frame-port.mjs'
import {DisplayPhase} from './frame-pace.mjs'

const testing=typeof TESTING!=='undefined'&&TESTING
// HWND presentation is deliberately limited to unobstructed, opaque
// camera playback. Canvas editing overlays and reference/comparison views
// keep their original compositor and exact hit targets.
export class DesktopOutput{
  constructor(engine,source){
    this.canvas=engine.canvas
    this.Renderer=engine.constructor
    this.source=source
    this.serial=0
    this.phase=new DisplayPhase()
    this.reason=''
    this.metrics=null
    this.showing=false
  }
  prepare(state){
    if(this.area&&(this.plan!==state.p||this.freezeVersion!==frozen.version)&&!this.busy){
      this.freezeVersion=frozen.version
      const isolated=typeof Worker!=='undefined'&&isolatedPlan(state.p)
      if(this.isolated!==isolated)this.shutdown()
      this.plan=state.p
    }
    if(!native||!state.directX||this.area||this.opening||this.closed||this.reason||!this.canvas)return
    if(testing&&globalThis.forceFrameWorker!=null)return
    this.opening=call('dxOpen').then(area=>{
      if(this.closed)return closeDirectArea(area)
      this.area=area
      this.adapter=area.adapter
      this.freezeVersion=frozen.version
      this.plan=state.p
      this.isolated=typeof Worker!=='undefined'&&isolatedPlan(state.p)
      if(this.isolated){
        try{
          this.port=new FramePort(area,()=>{this.engine=this.port},e=>this.fail(e))
          return
        }catch(e){if(!area.view.byteLength)throw e}
      }
      this.device=new CommandDevice(area.layout)
      try{this.device.surfaceReader=new SurfaceReader()}catch{}
      this.engine=new this.Renderer(null,this.source,this.device)
    }).catch(e=>this.fail(e)).finally(()=>{this.opening=null})
  }
  supported(s){
    return !!((!this.port||this.freezeVersion===frozen.version)&&this.engine&&this.plan===s.p&&s.directX&&s.playing&&!s.checker&&!s.guide&&!s.modal&&!s.loading&&!s.reviewPopup&&
      !s.working&&!s.menu&&!s.layerMenu&&!s.keyMenu&&!s.review&&!s.ramBuilding&&!s.modeling&&
      !s.home&&s.tool!=='placeShape'&&s.view==='camera'&&s.viewLayout==='1'&&!s.pathView&&
      !this.closed&&!this.reason)
  }
  bounds(){
    const el=this.canvas,panel=el?.closest?.('.viewport')
    if(!el?.isConnected||!panel)return
    const r=el.getBoundingClientRect(),box=panel.getBoundingClientRect()
    if(r.width<2||r.height<2||r.left<box.left-.2||r.top<box.top-.2||r.right>box.right+.2||r.bottom>box.bottom+.2)return
    const d=window.devicePixelRatio||1
    const left=Math.round(r.left*d),top=Math.round(r.top*d)
    return {left,top,width:Math.round(r.right*d)-left,height:Math.round(r.bottom*d)-top}
  }
  hide(){
    if(!this.showing&&!this.presenting)return
    this.showing=false
    this.presenting=false
    this.serial++
    this.phase.reset()
    if(this.area)call('dxHide',{ticket:this.area.ticket}).catch(()=>{})
  }
  fail(err){
    this.reason=String(err?.message||err).slice(0,220)
    this.shutdown()
  }
  shutdown(){
    this.hide()
    this.recoveries=0
    this.port?.close()
    this.port=null
    this.engine?.dispose?.()
    this.device?.surfaceReader?.close()
    this.engine=this.device=null
    if(this.area)closeDirectArea(this.area)
    this.area=null
  }
  dispose(){
    this.closed=true
    this.shutdown()
  }
  submit(request,s,options,media){
    if(!this.supported(s)||this.busy)return
    const bounds=this.bounds()
    if(!bounds)return
    if(this.port)for(const q of media.readers.values())if(q.el?._pair?.field)return
    const installing=this.port&&this.port.needsUpload(request,media)
    if(installing||this.port&&this.recoveries>0){
      // Building the first immutable input textures can cost several
      // refreshes. Keep showing the current canvas until the native device
      // has consumed them. No request is made for a future timestamp.
      if(installing)this.recoveries=3
      else this.recoveries--
      this.present(request,bounds,options,media,true)
      return
    }
    return this.present(request,bounds,options,media)
  }
  async present(request,bounds,options,media,quiet=false){
    const {engine,area,device,port}=this,{p,frame}=request
    const serial=this.serial,start=performance.now()
    this.busy=true
    this.presenting=!quiet
    try{
      let scene,bytes,still,encodeMs,video
      if(port){
        const packet=await port.encode(request,media)
        bytes=packet.bytes;still=packet.still;encodeMs=packet.encodeMs
        video=packet.video
      }else{
        device.begin(area.view)
        scene=engine.render(p,frame,options)
        bytes=device.end(engine.stages[engine.output].texture)
        still=engine.stillHit
      }
      const encoded=performance.now()
      if(this.closed||this.area!==area)return null
      // A cancelled frame can carry the first allocation for a later one.
      // Consume its commands without ever publishing the stale picture.
      const align=!!(port&&media.readers.size&&!quiet)
      const mode=!quiet&&serial===this.serial?1:0
      const origin=request.clockAt??request.startAt
      const phase=align?this.phase.remaining(encoded-origin):0
      const info=await call('dxFrame',{ticket:area.ticket,bytes,mode,phase,...bounds})
      if(quiet){
        // An expensive first decode can overlap a whole cut. Wait for a
        // submission that fits the clock before switching back. Bound
        // this hand-off even when both renderers are under heavy load.
        if(this.area===area&&performance.now()-start<800/p.fps)this.recoveries=0
        return null
      }
      if(this.closed||serial!==this.serial||this.area!==area||!info.shown)return null
      const workMs=performance.now()-request.startAt-info.stats.presentMs
      if(align)this.phase.record(workMs+request.startAt-origin,p.fps)
      else if(this.phase.micros)this.phase.reset()
      this.showing=true
      this.metrics={...info.stats,isolated:!!port,encodeMs,workMs,packet:bytes,video,encoderMs:encoded-start,elapsed:performance.now()-start}
      return {scene:engine.plateTime?null:scene,still,stats:this.metrics}
    }catch(e){
      if(!this.closed)this.fail(e)
      return null
    }finally{this.busy=this.presenting=false}
  }
}
