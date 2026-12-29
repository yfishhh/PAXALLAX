// Low-frame-rate footage often alternates between a newly decoded, uploaded
// picture and a cheap repeat. Measure only completed jobs. Present fast frames
// at a consistent phase of the current interval, never after it or in a queue.
export class DisplayPhase{
  constructor(){
    this.reset()
  }
  reset(){
    this.samples=[]
    this.micros=0
  }
  record(ms,fps){
    if(!Number.isFinite(ms)||ms<0)return
    this.samples.push(ms)
    if(this.samples.length<16)return
    const ordered=this.samples.slice().sort((a,b)=>a-b)
    this.samples.splice(0,8)
    const target=ordered[12]-ordered[2]>1.8&&ordered[8]<900/fps?
      Math.round(Math.min(10,575/fps,ordered[12])*1000):0
    this.micros=this.micros&&target?Math.round(.75*this.micros+.25*target):target
  }
  remaining(elapsed){
    return Math.max(0,this.micros-Math.max(0,Math.round(elapsed*1000)))
  }
}
