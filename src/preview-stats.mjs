// Bounded session-only telemetry. Never store names, paths or picture data.
const round=v=>Math.round(v*100)/100
export class PreviewStats{
  constructor(){this.reset()}
  reset(){
    this.totals={render:0,hit:0,miss:0,share:0,restore:0,evict:0,late:0,skipped:0,wait:0,intermediate:0}
    this.samples=new Map()
    this.displayEpoch=(this.displayEpoch||0)+1
    this.change=null
    this.lastWait=''
    this.firstDisplay=null
    this.latency={submit:0,complete:0,display:0}
  }
  count(key,n=1){this.totals[key]=(this.totals[key]||0)+n}
  record(kind,ms){
    if(!Number.isFinite(ms)||ms<0)return
    const times=this.samples.get(kind)||[]
    times.push(ms)
    if(times.length>96)times.shift()
    this.samples.set(kind,times)
  }
  wait(reason){
    if(!reason)return
    this.lastWait=reason
    this.count('wait')
  }
  edit(reason,kept,prior,ranges){
    this.change={reason,kept,prior,ranges:ranges.map(q=>[...q])}
    this.firstDisplay=performance.now()
    this.displayEpoch++
  }
  shown(pending){
    if(this.firstDisplay==null)return
    const start=this.firstDisplay,epoch=this.displayEpoch
    this.record('firstDisplay',performance.now()-start)
    this.firstDisplay=null
    // The first paint opportunity after completion is observable. The time
    // at which the monitor physically scans a pixel is not a WebGL metric.
    const presented=()=>{
      if(epoch!==this.displayEpoch)return
      const now=performance.now()
      this.latency.display=now
      this.record('display',now-start)
    }
    const confirm=()=>typeof requestAnimationFrame==='function'?requestAnimationFrame(presented):presented()
    if(pending)pending.onReady=confirm
    else confirm()
  }
  estimate(name,p=.5){
    const list=this.samples.get(name)
    if(!list?.length)return null
    return [...list].sort((a,b)=>a-b)[Math.ceil(p*list.length)-1]
  }
  snapshot(){
    const times={}
    for(const [k,items] of this.samples)times[k]={n:items.length,median:round(this.estimate(k)),p95:round(this.estimate(k,.95))}
    return {counts:{...this.totals},change:this.change,lastWait:this.lastWait,times,latency:{...this.latency}}
  }
}
