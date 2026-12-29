// A child composition is a texture before parent transforms, opacity,
// mattes and lighting. Keep the original RGBA8 surface live for every
// consumer of that picture, including all taps of a parent shutter.
const selfContained=new Set(['text','shape','null','camera','adjust'])
const maxCount=8,maxArea=28*1024*1024
const external=l=>!selfContained.has(l.type)||l.board||l.depthMap?.enabled||l.particleAsset||
  l.musicDrive||l.reactive&&l.reactive!=='none'||l.surfaceTrack||l.planePin?.enabled||l.physics&&l.physics!=='off'||
  Object.values(l.expr||{}).some(Boolean)

// Prove that nothing between frames changes. A cut, a shutter that might
// touch a key, glyph animation, a grade with grain, or unknown time inputs
// must be rendered. The result is the entire interval, never just the
// current evaluated value (two endpoints of an excursion can be equal).
export function heldChild(c,f){
  let a=0,b=c.frames
  for(const l of c.layers){
    if(external(l)||l.masks?.length||l.grade?.grain>0||l.fx?.some(fx=>fx.enabled!==false))return null
    if(l.start>f)b=Math.min(b,l.start)
    else a=Math.max(a,l.start)
    if(l.end>f)b=Math.min(b,l.end)
    else a=Math.max(a,l.end)
    if(l.type==='text'){
      if(l.lyricTime?.length||l.anim&&l.anim!=='none')return null
      if(l.out&&l.out!=='none'&&f<l.end)b=Math.min(b,l.end-l.outDur*c.fps-1)
    }
    for(const keys of Object.values(l.k||{}))if(keys?.length>1){
      const stop=keys.at(-1).f+1,start=keys[0].f-1
      if(f>=stop)a=Math.max(a,stop)
      else if(f<start)b=Math.min(b,start)
      else return null
    }
  }
  return f>=a&&f<b?[a,b]:null
}

// Each live consumer owns a lease for the whole top-level render. A
// variable-time instance cannot overwrite a sibling still needed by the
// next shutter tap. Overflow falls back to the ordinary scratch renderer.
export class CompSurfaces{
  constructor(create){
    this.create=create
    this.slots=new Map()
    this.area=0
  }
  vacant(id,key,w,h){
    if(this.slots.size>=maxCount||this.area+w*h>maxArea)this.trimBlank()
    if(this.slots.size>=maxCount||this.area+w*h>maxArea)return
    const entry={key,w,h,engine:this.create(),range:null}
    this.slots.set(id,entry)
    this.area+=w*h
    return entry
  }
  reserve(key,c,width=c.width,height=c.height){
    const id='comp:'+key
    if(this.slots.has(id)||c.layers.some(external))return
    const blank=this.vacant(id,key,width,height)
    if(!blank)return
    blank.spare=true
    return blank
  }
  trimBlank(){
    for(const [id,e] of this.slots)if(e.spare)this.remove(id,e)
  }
  acquire(key,c,layer,f,w,h,opts,token){
    const area=w*h
    if(area>maxArea)return
    const local=!c.layers.some(external)
    let id=local?'comp:'+key:'layer:'+layer.id
    let entry=this.slots.get(id)
    if(entry?.token===token){
      if(entry.key===key&&entry.frame===f&&entry.w===w&&entry.h===h)return {entry,render:false}
      id='layer:'+layer.id
      entry=this.slots.get(id)
      if(entry?.token===token)return
    }
    if(entry&&(entry.key!==key||entry.w!==w||entry.h!==h)){
      this.remove(id,entry)
      entry=null
    }
    if(!entry){
      entry=this.vacant(id,key,w,h)
      if(!entry)return
    }
    entry.spare=false
    const stable=local&&(opts.onDemand||opts.preview)&&opts.onDemandRevision!=null&&globalThis.document?.fonts?.status!=='loading'
    const {range}=entry
    const hit=stable&&range&&entry.layers===c.layers&&entry.revision===opts.onDemandRevision&&
      entry.fps===c.fps&&entry.outputFps===opts.outputFps&&entry.smooth===opts.smooth&&
      entry.playing===opts.playing&&entry.continuous===opts.continuous&&
      entry.direct===opts.onDemand&&entry.preview===opts.preview&&f>=range[0]&&f<range[1]
    entry.token=token
    entry.frame=f
    if(!hit)Object.assign(entry,{layers:c.layers,fps:c.fps,revision:opts.onDemandRevision,outputFps:opts.outputFps,
      smooth:opts.smooth,playing:opts.playing,continuous:opts.continuous,direct:opts.onDemand,
      preview:opts.preview,range:stable?heldChild(c,f):null})
    return {entry,render:!hit}
  }
  remove(id,e){
    e.spare=false
    e.engine.dispose()
    this.area-=e.w*e.h
    this.slots.delete(id)
  }
  finish(token){
    for(const [id,e] of this.slots)if(e.token!==token&&!e.spare)this.remove(id,e)
  }
  invalidate(){
    for(const e of this.slots.values()){e.engine.invalidate();e.range=null}
  }
  dispose(){
    for(const [id,e] of this.slots)this.remove(id,e)
  }
}
