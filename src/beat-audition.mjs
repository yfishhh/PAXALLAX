// Feed a short queue from the local analysis reader. The play cursor follows
// the audio device clock, not UI timers. Never start without a user's click.
export class BeatAudition{
  constructor(scan,plan,show,finish){
    this.scan=scan;this.plan=plan;this.show=show;this.finish=finish
    this.control=new AbortController()
  }
  stop(){
    this.control.abort()
    cancelAnimationFrame(this.next)
    if(this.ctx){this.ctx.close().catch(()=>{});this.ctx=null}
  }
  async play(from){
    try{
      const ctx=this.ctx=new AudioContext({latencyHint:'interactive'})
      const signal=this.control.signal
      this.from=from;this.until=from
      await ctx.resume()
      if(signal.aborted)return
      await this.fill()
      if(signal.aborted)return
      this.run()
    }catch(e){this.fail(e)}
  }
  async fill(){
    const {ctx,plan}=this
    this.loading=true
    const at=this.until,to=Math.min(at+4,plan.end)
    const data=await this.scan.audition(plan,at,to,this.control.signal)
    if(this.control.signal.aborted)return
    const buf=ctx.createBuffer(1,data.length,16000)
    buf.copyToChannel(data,0)
    const node=ctx.createBufferSource()
    node.buffer=buf;node.connect(ctx.destination)
    if(this.zero==null||this.zero+at<ctx.currentTime)this.zero=ctx.currentTime+.016-at
    node.start(this.zero+at)
    this.until=to
    this.loading=false
  }
  run(){
    if(!this.ctx)return
    const t=Math.min(this.until,Math.max(this.from,this.ctx.currentTime-this.zero))
    if(t>=this.plan.end){
      this.stop();this.finish();return
    }
    if(!this.loading&&this.until<this.plan.end&&this.until-t<1.35)this.fill().catch(e=>this.fail(e))
    if(this.shown==null||t-this.shown>.021){this.show(t);this.shown=t}
    this.next=requestAnimationFrame(()=>this.run())
  }
  fail(e){
    if(this.control.signal.aborted)return
    this.stop();this.finish(e?.message||'无法试听，请检查音频设备后重试。')
  }
}

