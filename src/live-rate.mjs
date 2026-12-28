// Work only from the presentation clock and costs of completed requests.
// No future timestamp is issued, even when the workload suddenly changes.
export class LiveRate{
  constructor(fps){
    this.scale=fps/1000
    this.max=Math.max(1,Math.floor(fps/24))
    this.stride=1
    this.displayDelay=0
    this.windows=0
    this.count=0
    this.costs=[]
  }
  record(ms){
    if(this.max===1||!Number.isFinite(ms)||ms<0)return
    // Model startup and the first shader link are not steady-state work.
    if(!this.count++)return
    this.costs.push(ms*this.scale)
    if(this.costs.length<12)return
    // One unusually late refresh must not lock subsequent frames to it.
    const a=this.costs.sort((a,b)=>a-b)
    const old=this.stride
    if(a[5]>old*1.14&&old<this.max)this.stride++
    else if(old>1&&a[8]<(old-1)*1.06)this.stride--
    if(this.stride!==old)this.windows++
    // An exact source frame can arrive much faster than a synthesized
    // frame. Small/consistent workloads need no additional alignment.
    // Align the early result inside the current display interval only.
    // Never add this wait to the cost of subsequent rate decisions.
    this.displayDelay=(this.stride===1
      ? a[5]>.34&&a[8]-a[1]>.18?Math.min(.62,a[8]):0
      : Math.min(this.stride*.77,Math.max(this.stride*.46,a[8])))/this.scale
    this.costs.length=0
  }
}
export function rateFrame(origin,current,due,end,stride){
  if(stride<=1||due>=end-1||due<=current)return due
  return Math.max(current,origin+Math.floor((due-origin)/stride)*stride)
}
const preference='paxallax.preview.realtime'
export function realtimePreference(){
  try{return localStorage.getItem(preference)==='on'}catch{return false}
}
export function saveRealtime(enabled){
  try{localStorage.setItem(preference,enabled?'on':'off')}catch{}
}

// One deadline supplements visual refreshes for the 1× mode. Its job is
// to ask the clock again, not to enqueue a timestamp. Event loop delays,
// slow monitors and a suspended compositor therefore cannot build a queue.
// Only animation callbacks count pictures as presented.
export function nextDeadline(origin,current,end,stride,start,fps,now){
  const elapsed=origin+Math.floor(Math.max(0,now-start)*fps/1000)
  const after=Math.max(elapsed,current)
  let next=origin+(Math.floor((after-origin)/stride)+1)*stride
  if(after<end-1)next=Math.min(next,end-1)
  else if(after===end-1)next=end
  return start+(next-origin)*1000/fps
}
export class LivePulse{
  constructor(callback){this.callback=callback}
  start(deadline){
    // Keep a timer that's already about to run. An early wakeup is
    // harmless: the transport floors against the current clock again.
    if(this.id!=null&&this.deadline<=deadline+.5)return
    this.cancel()
    this.deadline=deadline
    this.id=setTimeout(()=>{
      this.id=null
      this.callback()
    },Math.max(2,Math.ceil(deadline-performance.now())))
  }
  cancel(){
    if(this.id!=null)clearTimeout(this.id)
    this.id=null
  }
}
