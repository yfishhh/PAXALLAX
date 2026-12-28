// On some Windows devices the normal media clock advances a few ms,
// stops until the driver queue fills, then jumps. Use the interactive
// device queue for local preview tracks. The original element continues
// to demux, seek and apply volume, mute and playback rate.
export class AudioMonitor{
  constructor(){
    this.routes=new WeakMap()
    this.active=new Set()
  }
  failed(el){
    return this.routes.has(el)&&(this.blocked||this.ctx?.state==='closed')
  }
  // Packet audio for synchronous copies and the continuous music bed
  // must feed the same device clock. Keep this shared context running for
  // the lifetime of the packet route, including a change of music layer.
  hold(){
    if(this.blocked)return
    const ctx=this.ctx??=new AudioContext({latencyHint:'interactive'})
    clearTimeout(this.idle)
    this.held=true
    this.suspended=false
    return ctx
  }
  release(ctx){
    if(this.ctx!==ctx)return
    this.held=false
    if(!this.active.size)this.pause()
  }
  start(el){
    if(this.blocked||typeof AudioContext!=='function'||el.crossOrigin!=='anonymous'||
      !/^(blob:|https:\/\/media\.tideframe\.local\/)/.test(el.src))return
    clearTimeout(this.idle)
    let ctx
    try{
      ctx=this.ctx??=new AudioContext({latencyHint:'interactive'})
      let route=this.routes.get(el)
      if(!route){
        route=ctx.createMediaElementSource(el)
        this.routes.set(el,route)
      }
      if(!this.active.has(route)){
        route.connect(ctx.destination)
        this.active.add(route)
      }
      if(this.suspended||ctx.state!=='running'){
        this.suspended=false
        ctx.resume().catch(()=>this.fail(ctx))
        if(!this.deadline)this.deadline=setTimeout(()=>{
          this.deadline=0
          if(this.active.size&&ctx.state!=='running')this.fail(ctx)
        },260)
      }
    }catch{
      // An element that already belongs to a failed node cannot be
      // reconnected to the default output. Replace only those elements.
      if(this.routes.has(el))this.fail(ctx)
    }
  }
  detach(el){
    const route=this.routes.get(el)
    if(route&&this.active.delete(route))route.disconnect()
    if(!this.active.size)this.pause()
  }
  pause(){
    if(!this.ctx||this.suspended||this.blocked||this.held)return
    clearTimeout(this.deadline);this.deadline=0
    clearTimeout(this.idle)
    this.idle=setTimeout(()=>{
      this.suspended=true
      this.ctx.suspend().catch(()=>{})
    },300)
  }
  fail(ctx){
    if(ctx!==this.ctx||this.blocked)return
    this.blocked=true
    for(const route of this.active){
      route.mediaElement.pause()
      route.disconnect()
    }
    this.active.clear()
    clearTimeout(this.deadline);clearTimeout(this.idle)
    this.ctx?.close().catch(()=>{})
  }
  clear(){
    clearTimeout(this.deadline);clearTimeout(this.idle)
    this.deadline=0
    for(const route of this.active)route.disconnect()
    this.active.clear()
    if(this.ctx&&this.ctx.state!=='closed')this.ctx.close().catch(()=>{})
    this.routes=new WeakMap()
    this.ctx=null
    this.held=this.blocked=this.suspended=false
  }
}

// Interactive audio devices report time in blocks. Advance between two
// reports with the transport clock, locking back to the audio measurement.
// A stale time, seek or discontinuity immediately cancels the estimate.
export function monitorFrame(c,now,measured,fps){
  const dt=now-c.tick
  c.tick=now
  if(!Number.isFinite(dt)||dt<0||dt>36||c.el.seeking||measured<=c.frame||now-c.progress>16){
    c.phase=measured
    return measured
  }
  const predicted=c.phase+dt*fps*.001
  const error=predicted-measured
  if(Math.abs(error)>fps*.024)return c.phase=measured
  const limit=Math.min(.45,fps*.007)
  return c.phase=measured+Math.max(-limit,Math.min(limit,error*Math.exp(-dt/64)))
}
