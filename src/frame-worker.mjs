import {Renderer} from './renderer.mjs'
import {program} from './gpu-program.mjs'
import {ParticleDraw} from './particle-draw.mjs'
import {Exposure} from './motion-blur.mjs'
import {screenVertex} from './shaders.mjs'
import {hasGrade} from './grade.mjs'
import {flowActive} from './retime.mjs'

// This worker has no decoder, transport or file bridge. It is handed only
// the samples needed for one timestamp, never the next composition frame.
let engine,doc
const stills=new Map(),glyphs=new Map()
const canvas=new OffscreenCanvas(1,1)
function start(p,frame){
  for(const picture of stills.values())picture.close()
  stills.clear()
  for(const title of glyphs.values())title.bitmap.close()
  glyphs.clear()
  doc=p
  if(!engine){
    engine=new Renderer(canvas,()=>null)
    canvas.addEventListener('webglcontextlost',()=>self.postMessage({error:'context lost'}))
  }
  const {gl,plane,mesh,blend}=engine
  // Link the programs used by this pose before handing playback over.
  // Do not draw a second copy of the pose or ask the transport for media.
  const links=new Set([plane,mesh,blend])
  const layers=p.layers.filter(l=>!l.hidden&&l.start<=frame&&frame<l.end)
  if(layers.some(l=>l.type==='particles'&&l.three)){
    engine.particleDraw??=new ParticleDraw(gl,program)
    links.add(engine.particleDraw.shader)
  }
  if(layers.some(l=>l.motionBlur)){
    engine.exposure??=new Exposure(gl,program,screenVertex)
    links.add(engine.exposure.add)
    links.add(engine.exposure.resolve)
  }
  const lights=layers.filter(l=>l.type==='light'&&l.lightOn)
  if(lights.length){
    if(layers.some(l=>l.type==='model'))links.add(engine.litProgram(true))
    if(layers.some(l=>l.three&&!['model','particles','light','camera','null'].includes(l.type)))links.add(engine.litProgram(false))
    if(lights.some(l=>l.shadows))links.add(engine.lighting.shadowProgram())
  }
  if(layers.some(hasGrade))links.add(engine.gradePass().shader)
  if(layers.some(l=>l.type==='video'&&flowActive(l)))for(const pass of engine.prepareFlow().passes)links.add(pass)
  for(const link of engine.effectPrograms(p,frame).links)links.add(link)
  gl.flush()
  for(const link of links)link.use()
  self.postMessage({prepared:true})
}
function draw(frame,inputs){
  const views=new Map(inputs)
  const inputFor=l=>{
    if(l.type!=='image')return views.get(l.id)
    const source=stills.get(l.asset)
    if(!source)throw Error('still not ready')
    return source
  }
  const pose={width:doc.width,height:doc.height,playing:false,fastDraft:false,
    onDemand:true,onDemandRevision:0,inputFor,glyphs,amplitude:()=>0,amplitudeFor:()=>()=>0}
  engine.render(doc,frame,pose)
  // A changing title needs its owner. Never present a partial composition.
  if(pose.needGlyph){engine.releaseStill();return null}
  const gl=engine.gl
  if(gl.drawingBufferWidth!==doc.width||gl.drawingBufferHeight!==doc.height||gl.isContextLost())throw Error('invalid buffer')
  const page=canvas.transferToImageBitmap()
  if(page.width!==doc.width||page.height!==doc.height){page.close();throw Error('invalid frame dimensions')}
  return page
}
self.onmessage=({data:{project,current,id,frame,inputs,asset,glyph,box,sig,bitmap:picture}})=>{
  try{
    if(project){start(project,current);return}
    if(picture&&glyph!=null){
      glyphs.get(glyph)?.bitmap.close()
      glyphs.set(glyph,{bitmap:picture,box,sig})
      engine.releaseStill()
      const cached=engine.cache.get(glyph)
      if(cached)cached.sig=null
      return
    }
    if(picture){
      stills.get(asset)?.close()
      stills.set(asset,picture)
      engine.releaseStill()
      for(const l of doc.layers)if(l.type==='image'&&l.asset===asset){
        const cached=engine.cache.get(l.id)
        if(cached)cached.sig=null
      }
      return
    }
    const at=performance.now(),bitmap=draw(frame,inputs)
    if(!bitmap){self.postMessage({id,frame,local:true});return}
    try{self.postMessage({id,frame,bitmap,renderMs:performance.now()-at},[bitmap])}
    catch(e){bitmap.close();throw e}
  }catch(e){self.postMessage({id,error:e?.message||String(e)})}
  finally{
    if(inputs)for(const [,v] of inputs){
      // Structured clone preserves aliases inside one message.
      const pair=v._pair
      for(const f of new Set([v._frame,pair?.a,pair?.b,...(pair?.outer||[])]))f?.close()
    }
  }
}
