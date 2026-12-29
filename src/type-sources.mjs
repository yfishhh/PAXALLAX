import {drawCanvas} from './draw-canvas.mjs'
import {drawSource,sourceSignature} from './sources.mjs'
import {recallTitle} from './title-raster.mjs'

// Static lettering is an asset, independent of a timeline timestamp.
// At rest, use one idle slot per asset. No scene evaluation, decoding,
// composition targets, future frames or readback. A request never waits
// for this work, and takes ownership only on an exact signature match.
const limit=16*1024*1024
function* sources(p,r,scale){
  const seen=new Set()
  for(const layer of p.layers){
    if(layer.type!=='comp'||layer.hidden||seen.has(layer.compId))continue
    seen.add(layer.compId)
    const c=p.comps?.[layer.compId]
    if(!c||r.compSurfaces?.slots.get('comp:'+layer.compId)?.engine.cache.size)continue
    const q=Math.min(2,Math.max(.55,Math.max(2,Math.round(c.width*scale))/c.width*1.6))
    for(const l of c.layers)if(l.type==='text'&&!l.hidden&&!l.letterIds&&l.anim==='none'&&!l.lyricTime?.length&&
      l.physics!=='glyph'&&!l.board&&!Object.values(l.expr||{}).some(Boolean)&&
      !Object.keys(l.k||{}).some(k=>!['position','rz','rx','ry','scale','opacity'].includes(k)))yield [c.layers,l,q]
  }
}
export class TypeSources{
  constructor(r,p,current,scale=1){
    this.gl=r.gl
    this.entries=new Set()
    if(!p.comps||typeof requestIdleCallback!=='function')return
    const list=sources(p,r,scale)
    let area=0,slots=0
    const step=deadline=>{
      this.job=null
      if(!current()||r.disposed||this.gl.isContextLost()||globalThis.document?.fonts?.status==='loading')return
      if(deadline.didTimeout||deadline.timeRemaining()>2){
        const {done,value}=list.next()
        if(done)return
        const [owner,l,q]=value
        const sig=sourceSignature(l,0,l.outDur,q)
        if(!sig)return
        const prior=recallTitle(owner,sig)
        const canvas=prior?.canvas||drawCanvas()
        const box=prior?.box||drawSource(canvas,l,0,l.outDur,q)
        area+=canvas.width*canvas.height
        if(area>limit)return
        const gl=this.gl
        gl.activeTexture(gl.TEXTURE0)
        const texture=r.texture()
        try{
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas)
          this.entries.add({owner,id:l.id,texture,canvas,box,sig,shared:!!prior})
          gl.flush()
        }catch{gl.deleteTexture(texture);return}
        if(++slots>=8)return
      }
      this.job=requestIdleCallback(step,{timeout:26})
    }
    this.job=requestIdleCallback(step,{timeout:26})
  }
  // A large masked precomposition needs four blank color attachments
  // and depth. Initialize one at a time at rest, without evaluating any
  // animation. Use the regular pool and yield to every actual request.
  reserve(p,pool,current,scale=1){
    const gl=this.gl
    if((globalThis.navigator?.deviceMemory??8)<8)return
    const init=()=>{
      if(!current()||gl.isContextLost())return
      const counts=new Map()
      for(const l of p.layers)if(l.type==='comp'&&!l.hidden&&!l.depthMap?.enabled)counts.set(l.compId,(counts.get(l.compId)||0)+1)
      for(const [key,n] of counts){
        const c=p.comps[key]
        if(!c)continue
        const width=Math.max(2,Math.round(c.width*scale)),height=Math.max(2,Math.round(c.height*scale)),area=width*height
        if(n<2||area<4*1024*1024||area*20>256*1024*1024||!c?.layers.some(l=>l.type==='text'&&l.matteSource&&!l.hidden))continue
        const blank=pool.reserve(key,c,width,height)
        if(!blank)continue
        this.pool=pool
        const sub=blank.engine,stages=[0,4,2,1]
        const allocate=()=>{
          if(!blank.spare||!current()||gl.isContextLost())return
          try{
            if(!sub.w)sub.resize(width,height)
            sub.target(stages.shift(),true)
            gl.flush()
            if(stages.length)this.targetJob=requestIdleCallback(allocate,{timeout:28})
          }catch{pool.trimBlank()}
        }
        allocate()
        return
      }
    }
    this.targetJob=requestIdleCallback(init,{timeout:32})
  }
  take(owner,id,sig){
    if(!sig||!this.entries.size||globalThis.document?.fonts?.status==='loading')return
    for(const entry of this.entries)if(entry.owner===owner&&entry.id===id&&entry.sig===sig){
      this.entries.delete(entry)
      entry.owner=null
      return entry
    }
  }
  clear(){
    if(this.job!=null)cancelIdleCallback(this.job)
    if(this.targetJob!=null)cancelIdleCallback(this.targetJob)
    this.pool?.trimBlank()
    this.pool=null
    this.job=this.targetJob=null
    for(const entry of this.entries)this.gl.deleteTexture(entry.texture)
    this.entries.clear()
  }
}
