import {TypeSources} from './type-sources.mjs'
import {beatFx,beatPhase} from './fx3/beat.mjs'
import {keepTitle,recallTitle,forgetTitles} from './title-raster.mjs'
import {stillImage} from './still-images.mjs'
import {fadeKey,paintFade,freeFade,linkFade} from './title-fade.mjs'
import {drawCanvas} from './draw-canvas.mjs'
import {warpAt} from './warp-field.mjs'
import {transpose} from './vision.mjs'
import {colorRegion,pointColor,colorEnd,colorOrder,maxColors} from './color-run.mjs'
import {stillPlan,sameStill} from './held-effects.mjs'
import {exposurePlan} from './output.mjs'
import {GlowTiles} from './glow-tiles.mjs'
import {drawGlowGroup,glowCandidate} from './glow-shutter.mjs'
import {canClipExposure,exposureBounds} from './exposure-clip.mjs'
import {Exposure,exposureTimes,sampleCount} from './motion-blur.mjs'
import {projectParticles,renderStack} from './particles.mjs'
import {RepeaterDraw} from './repeater-draw.mjs'
import {GradePass} from './grade-pass.mjs'
import {hasGrade} from './grade.mjs'
import {ParticleDraw} from './particle-draw.mjs'
import {DepthPass} from './depth/pass.mjs'
import {BoardTextures} from './board/texture.mjs'
import {MaskTextures} from './mask-texture.mjs'
import * as sh from './shaders.mjs'
import {clamp,mul} from './math.mjs'
import {tileGrid} from './tile-grid.mjs'
import {sceneAt,blends,visual} from './project.mjs'
import {fxKey,specs} from './catalog.mjs'
import {frozen,uploadFrozen} from './frozen-frames.mjs'
import {puppetVertex,bindPuppet} from './puppet-draw.mjs'
import {puppetActive} from './puppet.mjs'
import {drawSource,sourceSignature} from './sources.mjs'
import {childFrame,compView} from './comps.mjs'
import {CompSurfaces} from './comp-surfaces.mjs'
import {frameCache} from './frame-cache.mjs'
import {resources} from './media.mjs'
import {matchPlate} from './plate-clock.mjs'
import {modelGeometry} from './model-geometry.mjs'
import {cutMaterial} from './fracture-spec.mjs'
import {paintBuffers,paintSource} from './mesh-paint.mjs'
import {FlowPass} from './flow-gl.mjs'
import {clockFx,flowActive} from './retime.mjs'
import {SceneLights} from './lighting.mjs'

export function rgb(hex='#ffffff'){
  const n=parseInt(hex.slice(1),16)
  return [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255]
}
import {program,colorProgram} from './gpu-program.mjs'
import {emptyMatte,resolveTrack} from './matte-pass.mjs'
import {screenMasks} from './mask-path.mjs'

export function displayContext(canvas){
  return canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,preserveDrawingBuffer:true,antialias:false,depth:false})
}
// The same shader source and equations, without the shadow atlas and
// scene-light loop when no light can affect this particular draw.
const defaultSource=shader=>shader.replace('#version 300 es','#version 300 es\n#define NO_SCENE_LIGHTS 1')
const plainCard=defaultSource(sh.planeFragment),studioMesh=defaultSource(sh.meshFragment)
export function basicPrograms(gl){
  const plane=program(gl,sh.planeVertex,plainCard)
  const blend=program(gl,sh.screenVertex,sh.blendFragment)
  const mesh=program(gl,sh.meshVertex,studioMesh)
  return {plane,blend,mesh}
}

const effectMode=new Map(sh.fxTypes.map((type,index)=>[type,index]))
export class Renderer{
  constructor(canvas,source,shared=null){
    this.canvas=canvas
    this.source=source
    const gl=this.gl=shared||displayContext(canvas)
    if(!gl)throw Error('WebGL 2 初始化失败。请更新显卡驱动并启用硬件加速。')
    this.lighting=new SceneLights(gl,program)
    Object.assign(this,basicPrograms(gl))
    this.fx=new Map()
    this.cache=new Map()
    this.meshTextures=new Map()
    this.meshGeoms=new Map()
    this.primitives=new Map()
    this.stages=[]
    this.framePool=[]
    this.depthRB=null
    this.mattes=new MaskTextures(gl)
    this.boards=new BoardTextures()
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    this.white=this.texture()
    gl.bindTexture(gl.TEXTURE_2D,this.white)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]))
  }
  usesLights(l){
    return l.three&&(l.shadowOnly||l.receiveLight!==false&&this.lighting.lights.length>0)
  }
  litProgram(mesh){
    if(mesh)return this.litMesh??=program(this.gl,sh.meshVertex,sh.meshFragment)
    return this.litPlane??=program(this.gl,sh.planeVertex,sh.planeFragment)
  }
  planeUniforms(l){
    if(puppetActive(l)){
      if(!this.usesLights(l))return (this.pinPlane??=program(this.gl,puppetVertex,plainCard)).use()
      const u=(this.litPinPlane??=program(this.gl,puppetVertex,sh.planeFragment)).use()
      this.applyLights(l,u)
      return u
    }
    if(!this.usesLights(l))return this.plane.use()
    const u=this.litProgram(false).use()
    this.applyLights(l,u)
    return u
  }
  prepareFlow(){return this.flow??=new FlowPass(this,program,sh.screenVertex)}
  texture(){
    const gl=this.gl,t=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,t)
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR)
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
    return t
  }
  // Stages always live at the render size (w,h); the canvas backing store can
  // stay at the display size (dw,dh) so a half-size draft never reallocates the
  // visible buffer or makes the preview jump between resolutions.
  resizeDisplay(dw,dh){
    if(this.dw===dw&&this.dh===dh)return
    if(this.canvas){
      if(this.canvas.width!==dw)this.canvas.width=dw
      if(this.canvas.height!==dh)this.canvas.height=dh
    }
    this.dw=dw;this.dh=dh
  }
  freeSurface(stage){
    if(!stage)return
    const gl=this.gl
    gl.deleteFramebuffer(stage.fb);gl.deleteTexture(stage.texture)
  }
  resize(w,h,dw=w,dh=h){
    this.resizeDisplay(dw,dh)
    if(this.w===w&&this.h===h)return
    const gl=this.gl
    // A plain composition uses just one color surface. Allocate effect, matte and
    // glow passes only if used, including inside nested scenes and observer views.
    this.releaseStill()
    this.stages.forEach(s=>this.freeSurface(s))
    this.stages=[]
    gl.viewport(0,0,w,h)
    this.depthRB??=gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER,this.depthRB)
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT32F,w,h)
    gl.bindRenderbuffer(gl.RENDERBUFFER,null)
    this.w=w;this.h=h
  }
  surface(w,h,withDepth,defer=withDepth){
    const gl=this.gl,prev=gl.getParameter(gl.TEXTURE_BINDING_2D)
    const s={texture:this.texture(),fb:gl.createFramebuffer(),w,h}
    try{
      if(!s.texture||!s.fb)throw Error('无法分配显存，请降低分辨率')
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h)
      gl.bindFramebuffer(gl.FRAMEBUFFER,s.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,s.texture,0)
      if(withDepth)gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depthRB)
      // A running direct view may create dozens of attachments at a cut.
      // Validate the entire submitted batch after its GPU fence, instead
      // of synchronously draining the queue once per target. Incomplete
      // attachments raise INVALID_FRAMEBUFFER_OPERATION on clear/draw.
      if(this.options?.allocations&&defer)this.options.allocations.touched=true
      else if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('合成尺寸超过显卡可用显存')
      return s
    }catch(e){this.freeSurface(s);throw e}
    finally{gl.bindTexture(gl.TEXTURE_2D,prev)}
  }
  prepareType(p,current,scale=1){
    this.typeSources?.clear()
    this.typeSources=new TypeSources(this,p,current,scale)
    if(p.comps&&typeof requestIdleCallback==='function'){
      const pool=this.compSurfaces??=new CompSurfaces(()=>new Renderer(null,this.source,this.gl))
      this.typeSources.reserve(p,pool,current,scale)
    }
  }
  upload(l,t,left,q){
    const box=this.uploadSource(l,t,left,q)
    const cache=this.cache.get(l.id)
    if(box&&l.depthMap?.enabled){
      cache.depthPass??=new DepthPass(this.gl)
      cache.depthTexture=cache.depthPass.apply(this,l,cache,box)
      this.gl.bindTexture(this.gl.TEXTURE_2D,cache.depthTexture||cache.texture)
    }else if(cache?.depthPass){
      cache.depthPass.dispose()
      cache.depthPass=cache.depthTexture=null
    }
    return box
  }
  uploadSource(l,t,left,q){
    const gl=this.gl,sample=l._pictureFrame??this.frame
    if(l._pictureFrame!=null){t=(sample-l.origin)/this.p.fps;left=(l.end-sample)/this.p.fps}
    let cache=this.cache.get(l.id)
    if(!cache){
      cache=l.type==='text'&&this.options.typeSources?.take(this.titleOwner,l.id,sourceSignature(l,t,left,q))
      if(!cache)cache={texture:this.texture(),canvas:drawCanvas()}
      this.cache.set(l.id,cache)
    }
    cache.used=true
    if(l.type!=='comp')cache.frozenToken=cache.frozenIds=null
    if(l.type!=='video'){
      cache.uploaded=null;cache.videoAsset=null
    }else if(cache.videoAsset!==l.asset){
      // A seek can hold the previous decoded frame only for this source.
      cache.videoAsset=l.asset
      cache.box=null;cache.frame=null;cache.uploaded=null;cache.flowSize=''
    }

    gl.activeTexture(gl.TEXTURE0)
    if(l.type==='comp'&&cache.frame===this.frameToken){
      gl.bindTexture(gl.TEXTURE_2D,cache.child||cache.texture)
      return cache.box
    }
    gl.bindTexture(gl.TEXTURE_2D,cache.texture)
    if(l.type==='comp'){
      cache.child=null
      const c=compView(this.p,l.compId),f=childFrame(this.p,l,sample,this.options.continuous)
      if(f<0||f>=c.frames)return null
      const trace=this.options.trace
      if(frozen.entries.size&&(this.options.preview||this.options.onDemand)&&!this.options.originals&&
          uploadFrozen(gl,cache,frozen.get(this.p,l.compId),f)){
        cache.frame=this.frameToken
        trace?.hit()
        const width=l.keepSourceBox?l.w:c.width,height=l.keepSourceBox?l.h:c.height
        return cache.box={width,height,w:width,h:height}
      }
      cache.frozenToken=cache.frozenIds=null
      const k=Math.min(1,this.w/this.p.width),w=Math.max(2,Math.round(c.width*k)),h=Math.max(2,Math.round(c.height*k))
      const {amplitudeFor,playing,outputFps,continuous,smooth}=this.options
      const leased=!this.prefix&&!l.depthMap?.enabled&&!this.options.uncachedChildren&&
        (this.compSurfaces??=new CompSurfaces(()=>new Renderer(null,this.source,gl))).acquire(l.compId,c,l,f,w,h,this.options,this.frameToken)
      const sub=leased?leased.entry.engine:(this.nested??=new Renderer(null,this.source,gl))
      if(!leased||leased.render){
        try{
          sub.render(c,f,{trace,originals:this.options.originals,typeSources:this.typeSources,allocations:this.options.allocations,preview:this.options.preview,referencePath:this.options.referencePath,inputFor:this.options.inputFor,onDemand:this.options.onDemand,outputFps,continuous,smooth,width:w,height:h,noDisplay:true,transparent:true,playing,prefix:this.prefix+l.id+'/',amplitudeFor,amplitude:amplitudeFor?.(c,f)})
        }catch(error){
          if(leased)leased.entry.range=null
          throw error
        }
      }
      if(sub.previewBlur)this.previewBlur=true
      gl.activeTexture(gl.TEXTURE0)
      const source=sub.stages[sub.output]
      if(leased){
        gl.bindTexture(gl.TEXTURE_2D,cache.child=source.texture)
      }else{
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,source.fb)
        gl.bindTexture(gl.TEXTURE_2D,cache.texture)
        gl.copyTexImage2D(gl.TEXTURE_2D,0,gl.RGBA8,0,0,w,h,0)
      }
      gl.viewport(0,0,this.w,this.h)
      gl.disable(gl.BLEND)
      cache.frame=this.frameToken
      const width=l.keepSourceBox?l.w:c.width,height=l.keepSourceBox?l.h:c.height
      return cache.box={width,height,w:width,h:height}
    }
    if(l.type==='video'){
      if(cache.frame===this.frameToken)return cache.box
      // Switching back to a still via undo must re-upload that image even
      // if the layer kept its ID and its original dimensions.
      cache.sig=null
      const source=(this.options.inputFor||this.source)(this.prefix?{...l,id:this.prefix+l.id}:l)
      // An offline layer cannot inherit the previous asset's last texture.
      if(!source&&this.options.inputFor){cache.used=false;return null}
      // Seeking clears the element's picture until the target frame is decoded.
      // Keep the last uploaded frame on the texture meanwhile, so dragging the
      // playhead updates the picture in place instead of flashing black.
      if(source&&source.readyState>=2&&!source.seeking){
        cache.box=drawSource(cache.canvas,l,t,left,q,this.p,sample,l.particleAsset&&resources.get(l.particleAsset)?.el)
        const flow=flowActive(l)
        if(flow&&this.options.trace)this.options.trace.effect(l.fx.filter(e=>e.enabled&&['flowSlow','flowBlur'].includes(e.type)),specs)
        const motion=flow&&this.prepareFlow().process(source,l,cache,sample)
        if(flow&&this.options.trace)this.options.trace.pop()
        // An immutable VideoFrame can cover several output timestamps
        // (hold, cadence or lower-rate footage). Never reuse a mutable media
        // element or a texture rewritten by optical interpolation.
        if(motion)cache.uploaded=null
        else if(!source._frame||source._frame!==cache.uploaded){
          if(gl.sourceImage)gl.sourceImage(source._frame||source,source._frame||source)
          else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source._frame||source)
          cache.uploaded=source._frame||null
          cache.flowSize=''
        }
        cache.frame=this.frameToken
      }
      return cache.box||null
    }
    const sig=sourceSignature(l,t,left,q)
    if(l.type==='text'&&this.options.glyphs){
      const glyph=this.options.glyphs.get(l.id)
      // Never use an obsolete glyph texture on a cut, expression change,
      // per-character animation or a differently sampled shutter pose.
      if(!sig||glyph?.sig!==sig){this.options.needGlyph=true;return null}
      if(sig!==cache.sig){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,glyph.bitmap)
        cache.sig=sig
        cache.box=glyph.box
      }
      return cache.box
    }
    if(!sig&&l.type==='text'&&this.prefix&&(this.options.onDemand||this.options.preview)&&!this.options.referencePath&&
      !l.depthMap?.enabled&&!l.board&&!this.p.layers.some(a=>a.type==='light')){
      const key=fadeKey(l,t,left,q,!!gl.nativeProgram)
      if(key&&cache.rejectedFade!==key){
        // A seek can land in the middle of a fade, with no prior static
        // frame. Build just this title's coverage once at the same layout.
        // Do not seek, render an earlier frame, or recurse on a held pose.
        if(cache.sig!==key)this.uploadSource(l._pictureFrame==null?l:{...l,_pictureFrame:null},t,l.outDur,q)
        if(cache.sig===key&&cache.box&&paintFade(this,cache,l,left,key))return cache.box
        cache.rejectedFade=key
      }
    }
    if(sig==null||sig!==cache.sig||l.type==='image'&&(cache.box?.width!==l.w||cache.box?.height!==l.h)){
      freeFade(this,cache)
      if(cache.stable)keepTitle(this.titleOwner,cache)
      const prior=l.type==='text'&&recallTitle(this.titleOwner,sig)
      // Never resize or paint over an atlas still in use by another view.
      if(prior)cache.canvas=prior.canvas
      else if(cache.shared)cache.canvas=drawCanvas()
      cache.shared=!!prior
      cache.stable=false
      const source=l.type==='image'?(this.options.inputFor||this.source)(this.prefix?{...l,id:this.prefix+l.id}:l):cache.canvas
      if(!source||source.readyState<2)return null
      cache.box=prior?prior.box:drawSource(cache.canvas,l,t,left,q,this.p,sample,l.particleAsset&&resources.get(l.particleAsset)?.el,
        !this.options.referencePath&&l.type==='text'&&sig==null?cache:null)
      const prepared=l.type==='image'&&!this.options.referencePath&&(this.options.onDemand||this.options.preview)&&stillImage(source)
      if(gl.sourceImage)gl.sourceImage(prepared||source,l.type==='image'?source:sig)
      else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,prepared||source)
      cache.sig=sig
      cache.geometrySig=!sig&&l.type==='text'&&l.out==='fade'&&l.anim==='none'?sourceSignature(l,t,l.outDur,q):null
      if(this.prefix&&l.type==='text'&&sig){
        keepTitle(this.titleOwner,cache)
        if(!this.options.referencePath&&(this.options.onDemand||this.options.preview)&&
          l.text.length>=180&&l.out==='fade'&&l.anim==='none')linkFade(this)
      }
    }else if(l.type==='text'&&!cache.stable){cache.stable=true;keepTitle(this.titleOwner,cache)}
    return cache.box
  }
  target(i,clear=false){
    const gl=this.gl
    const stage=this.stages[i]??=this.surface(this.w,this.h,true)
    gl.bindFramebuffer(gl.FRAMEBUFFER,stage.fb)
    if(clear){gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT)}
  }
  sample(i,slot=0){
    const gl=this.gl
    gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,this.stages[i].texture)
    gl.activeTexture(gl.TEXTURE0)
  }
  meshTexture(key,el){
    const gl=this.gl
    if(!el)return null
    if(typeof HTMLImageElement!=='undefined'&&el instanceof HTMLImageElement&&(!el.complete||!el.naturalWidth))return null
    let t=this.meshTextures.get(key)
    if(t&&t.el===el&&el.paintVersion&&t.version!==el.paintVersion){
      gl.bindTexture(gl.TEXTURE_2D,t.texture)
      const premul=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
      try{gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,el)}finally{gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul)}
      t.version=el.paintVersion
    }
    if(t&&t.el!==el){gl.deleteTexture(t.texture);this.meshTextures.delete(key);t=null}
    if(!t){
      const tex=this.texture()
      gl.bindTexture(gl.TEXTURE_2D,tex)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT)
      const prev=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
      try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,el)}finally{gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,prev)}
      if(!el.paintVersion)gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,el.paintVersion?gl.LINEAR:gl.LINEAR_MIPMAP_LINEAR)
      t={texture:tex,el,version:el.paintVersion,used:true}
      this.meshTextures.set(key,t)
    }
    t.used=true
    return t.texture
  }
  disposeGeometry(e){
    const gl=this.gl
    if(e.vao)gl.deleteVertexArray(e.vao)
    for(const b of e.buffers||[])gl.deleteBuffer(b)
  }
  meshGeometry(key,part){
    const gl=this.gl,wire=this.options?.meshView==='wire'&&part.indices.length/3<=180000
    let e=this.meshGeoms.get(key)
    // A posed mesh keeps its topology, UVs and colors. Stream just the two
    // changed channels, reusing the VAO and index buffer across frames.
    if(e&&e.source!==part&&(part.bindP||part.fragmentStream)&&!part.painted&&!e.source.painted&&!wire&&!e.wire
      &&part.indices===e.source.indices&&part.uvs===e.source.uvs&&part.colors===e.source.colors&&part.paintUV===e.source.paintUV){
      gl.bindBuffer(gl.ARRAY_BUFFER,e.buffers[0]);gl.bufferSubData(gl.ARRAY_BUFFER,0,part.positions)
      gl.bindBuffer(gl.ARRAY_BUFFER,e.buffers[1]);gl.bufferSubData(gl.ARRAY_BUFFER,0,part.normals)
      e.source=part
    }
    if(e&&(e.source!==part||e.wire!==wire)){this.disposeGeometry(e);this.meshGeoms.delete(key);e=null}
    if(!e){
      const original=part
      if(part.painted||wire)part=paintBuffers(part,wire)||part
      const count=part.indices.length
      if(!count)return null
      const vertCount=part.positions.length/3
      const normals=part.normals&&part.normals.length===part.positions.length?part.normals:new Float32Array(part.positions.length)
      const uvs=part.uvs&&part.uvs.length===vertCount*2?part.uvs:new Float32Array(vertCount*2)
      const vao=gl.createVertexArray(),buffers=[]
      gl.bindVertexArray(vao)
      const attr=(loc,data,size)=>{
        const buf=gl.createBuffer()
        gl.bindBuffer(gl.ARRAY_BUFFER,buf)
        gl.bufferData(gl.ARRAY_BUFFER,data,(part.bindP||part.fragmentStream)&&loc<2?gl.DYNAMIC_DRAW:gl.STATIC_DRAW)
        gl.enableVertexAttribArray(loc)
        gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0)
        buffers.push(buf)
      }
      attr(0,part.positions,3);attr(1,normals,3);attr(2,uvs,2)
      if(part.colors)attr(3,part.colors,4)
      if(part.paintUV)attr(4,part.paintUV,2)
      const ebo=gl.createBuffer()
      buffers.push(ebo)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ebo)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,part.indices,gl.STATIC_DRAW)
      gl.bindVertexArray(null)
      e={vao,buffers,count,wire,source:original,used:true}
      this.meshGeoms.set(key,e)
    }
    e.used=true
    return e
  }
  partsFor(l){
    return modelGeometry(l,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,this.primitives)
  }
  partKey(l,index){return 'model:'+l.id+':'+index}
  partMaterial(l,part,index){
    const override=part.fractureInterior?cutMaterial(l):l.materials?.[index]||{}
    const m={...l,...override},material=part.material||{}
    const mc=material.color||[1,1,1,1],base=rgb(m.fill)
    const embedded=m.textureAsset==='auto'&&material.texture
    const source=embedded||resources.get(m.textureAsset)?.el
    const texture=source?this.meshTexture(embedded?'auto:'+l.asset+':'+material.textureKey:'img:'+m.textureAsset,source):null
    const color=base.map((c,i)=>c*(override.fill||m.ignoreBaseColor?1:Math.max(0,mc[i])**(material.linearFactor?1/2.2:1)))
    color.push(mc[3]??1)
    return {m,material,color,texture}
  }
  applySurface(u,l,model=false,part=null,brush=null,pi=0){
    const gl=this.gl
    gl.uniform1i(u.receiveShadow,l.receiveShadow===false?0:1)
    const catcher=l.three&&l.shadowOnly&&!this.options?.meshView
    gl.uniform4f(u.shadowPlate,...rgb(l.shadowTint||'#080810'),catcher?clamp(l.shadowMix??85,0,200)*.01:-1)
    const rough=(l.roughness??(model?42:69))*.01,metal=(l.metallic??0)*.01
    gl.uniform4f(u.surfaceParams,rough,metal,(l.specular??(model?60:36))*.01,(l.emission??0)*.01)
    gl.uniform4f(u.finishParams,(l.clearcoat??0)*.01,(l.rim??0)*.01,(l.normalStrength??100)*.01,(l.reflection??(model?50:0))*.01)
    gl.uniform3fv(u.emissionColor,rgb(l.emissionColor||'#ffffff'))
    const m=this.lighting.scene?.eye
    if(m&&u.viewToWorld)gl.uniformMatrix3fv(u.viewToWorld,false,[...m.slice(0,3),...m.slice(4,7),...m.slice(8,11)])
    const bind=(name,slot,alt=null,key='')=>{
      const id=l[name]
      const el=id==='off'?null:resources.get(id)?.el||alt
      gl.activeTexture(gl.TEXTURE0+slot)
      const texture=el&&this.meshTexture(alt&&(!id||id==='auto')?'part:'+l.asset+':'+name+':'+key:'img:'+id,el)
      gl.bindTexture(gl.TEXTURE_2D,texture||this.white)
      return texture?1:0
    }
    gl.uniform1i(u.useEnvironment,bind('environmentAsset',9))
    if(model){
      const key=pi+'-'+(part?.textureKey||'')
      const nm=bind('normalAsset',6,part?.normalImage,key)
      const rm=bind('roughnessAsset',10,part?.ormImage,key)
      const mm=bind('metallicAsset',7,part?.ormImage,key)
      const ao=bind('occlusionAsset',11,part?.aoImage,key)
      const em=bind('emissiveAsset',8,part?.emissiveImage,key)
      gl.uniform4i(u.mapFlags,nm,rm,mm&&part?.ormImage&&!l.metallicAsset?2:mm,ao)
      gl.activeTexture(gl.TEXTURE12)
      const painted=brush&&this.meshTexture('paint:'+l.id+':'+pi,brush)
      gl.bindTexture(gl.TEXTURE_2D,painted||this.white)
      gl.uniform2i(u.extraMaps,em,painted?1:0)
    }
    gl.activeTexture(gl.TEXTURE0)
  }
  meshDraw(scene,l,slot,sharedDepth=false){
    const gl=this.gl,{p}=scene,lens=l.motionBlur!==true&&scene.reference||scene
    const data=this.partsFor(l)
    if(!data)return false
    const {model:{parts},scale}=data
    const {mat,zoom}=lens.info(l)
    const lit=this.usesLights(l),u=(lit?this.litProgram(true):this.mesh).use()
    this.target(slot,!sharedDepth)
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.GEQUAL);gl.depthMask(true)
    if(sharedDepth)gl.enable(gl.BLEND)
    else{gl.disable(gl.BLEND);gl.clearDepth(0);gl.clear(gl.DEPTH_BUFFER_BIT)}
    gl.uniformMatrix4fv(u.viewModel,false,mat)
    gl.uniform2f(u.resolution,p.width,p.height)
    gl.uniform1f(u.focal,zoom);gl.uniform1f(u.orthoDepth,lens.ortho||0)
    gl.uniform3fv(u.modelScale,scale)
    gl.uniform1f(u.layerOpacity,sharedDepth?clamp(l.opacity/100,0,1):1)
    if(lit)this.lighting.bind(u,l.three&&(l.shadowOnly||l.receiveLight!==false))
    for(let pi=0;pi<parts.length;pi++){
      const part=parts[pi]
      const {m,material,texture,color}=this.partMaterial(l,part,pi)
      this.applySurface(u,m,true,material,paintSource(part.paintBase||part,l.paint?.[pi]),pi)
      gl.uniform4fv(u.baseColor,color)
      gl.uniform4f(u.texParams,m.texRepeatU??1,m.texRepeatV??1,m.texOffsetU??0,m.texOffsetV??0)
      gl.uniform1f(u.texRotate,(m.texRotate||0)*Math.PI/180)
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture||this.white)
      gl.uniform1i(u.useTexture,texture?1:0)
      const entry=this.meshGeometry(this.partKey(l,pi),part)
      if(!entry)continue
      gl.uniform1i(u.viewMode,entry.wire?1:this.options?.meshView==='base'||l.receiveLight===false?2:this.options?.meshView==='clay'?3:0)
      gl.bindVertexArray(entry.vao)
      if(!part.colors)gl.vertexAttrib4f(3,1,1,1,1)
      gl.drawElements(gl.TRIANGLES,entry.count,gl.UNSIGNED_INT,0)
    }
    gl.bindVertexArray(null);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND)
    return true
  }
  // Find the programs the requested frame needs. Both render threads must
  // group the same consecutive color operators in the same order.
  effectPrograms(p,frame){
    let start=-Infinity,end=Infinity
    const modes=new Map(),colors=new Set()
    const add=type=>{
      const mode=effectMode.get(type)
      if(mode!==undefined)modes.set(sh.fxChunkOf[mode],mode)
    }
    for(const l of p.layers){
      if(l.hidden||!l.fx?.length)continue
      if(frame<l.start){end=Math.min(end,l.start);continue}
      if(frame>=l.end){start=Math.max(start,l.end);continue}
      start=Math.max(start,l.start);end=Math.min(end,l.end)
      const items=l.fx.filter(item=>item.enabled&&!clockFx(item.type))
      for(let i=0;i<items.length;i++){
        if(p.floatColors){
          const end=colorEnd(items,i)
          if(end>i+1){colors.add(colorOrder(items,i,end));i=end-1;continue}
        }
        const item=items[i]
        if(item.type==='deepGlow'){add('glowSource');add('blur');add('glowAdd')}
        else add(item.type)
      }
    }
    const links=[]
    for(const mode of modes.values())links.push(this.fxProgram(mode))
    for(const order of colors)links.push(this.fxProgram(order))
    return {start,end,links}
  }
  // Adjacent timestamps with the same visible stack reuse the plan. Ask
  // about completion without querying uniforms or reading back pixels.
  pendingEffects(p,frame){
    const prior=this.effectWindow
    if(prior?.doc===p&&frame>=prior.start&&frame<prior.end)return prior.pending
    const {start,end,links}=this.effectPrograms(p,frame)
    const group=this.effectWindow={doc:p,start,end,pending:null}
    if(!links.length)return null
    // A driver can report links ready while work is queued on the GPU
    // process. Put a fence *after* completion on first use. Polling it avoids
    // a long synchronous wait in the first framebuffer status check.
    const gl=this.gl
    let settle=!this.w&&this.canvas?.width===p.width&&this.canvas.height===p.height
    if(settle)this.resize(p.width,p.height)
    const incomplete=()=>{
      if(this.disposed||this.effectWindow!==group||gl.isContextLost())return false
      if(links.some(x=>!x.ready()))return true
      if(settle){
        settle=false
        this.bringup=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
        gl.flush()
        if(this.bringup)return true
      }
      if(this.bringup){
        if(gl.clientWaitSync(this.bringup,0,0)===gl.TIMEOUT_EXPIRED)return true
        gl.deleteSync(this.bringup);this.bringup=null
      }
      group.pending=null
      return false
    }
    if(!incomplete())return null
    this.gl.flush()
    group.pending=incomplete
    return incomplete
  }
  fxProgram(mode){
    const combined=typeof mode==='string',idx=combined?mode:sh.fxChunkOf[Math.max(0,mode)]??0
    let p=this.fx.get(idx)
    if(p)this.fx.delete(idx)
    else p=combined?colorProgram(this.gl,sh.screenVertex,mode,sh.colorFragment):program(this.gl,sh.screenVertex,sh.fxChunkSources[idx])
    p.used=this.frameToken
    this.fx.set(idx,p)
    return p
  }
  trimFxPrograms(){
    // Retire inactive variants only after the whole frame (including shutter
    // samples and mattes). Evicting at the start of the next frame cycles
    // through the entire working set when it is larger than the idle budget.
    while(this.fx.size>18){
      const [old,prog]=this.fx.entries().next().value
      if(prog.used===this.frameToken)break
      this.fx.delete(old)
      this.effectWindow=null
      prog.free()
    }
  }
  colorPass(l,fx,start,end,from,to){
    const gl=this.gl,u=this.fxProgram(colorOrder(fx,start,end)).use()
    const data=this.colorData??=new Float32Array(maxColors*16)
    for(let i=start,j=0;i<end;i++,j+=16){
      const item=fx[i],params=specs[item.type][2]
      for(let k=0;k<params.length;k++){
        const [,v,min,max]=params[k]
        data[j+k]=clamp(l[fxKey(item,k)]??v,min,max)
      }
      for(let k=params.length;k<8;k++)data[j+k]=0
      data.set(rgb(item.colors?.[0]),j+8);data.set(rgb(item.colors?.[1]),j+12)
    }
    this.target(to);this.sample(from)
    if(u.res)gl.uniform2f(u.res,this.p.width,this.p.height)
    gl.uniform4fv(u.ops,data,0,(end-start)*16)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  effect(from,to,type,args,colors,field){
    const gl=this.gl,mode=effectMode.get(type)??-1,u=this.fxProgram(mode).use()
    this.target(to);this.sample(from)
    gl.uniform1i(u.mode,mode)
    gl.uniform4f(u.p,args[0]||0,args[1]||0,args[2]||0,args[3]||0)
    gl.uniform4f(u.p2,args[4]||0,args[5]||0,args[6]||0,args[7]||0)
    if(u.p3)gl.uniform2f(u.p3,args[8]||0,args[9]||0)
    if(type==='stabilizer'){
      const map=warpAt(field,this.time*this.p.fps-(field?.offset||0))
      gl.uniform1i(u.useMotionField,map?1:0)
      if(map){
        gl.uniformMatrix3fv(u.stabH,false,transpose(map))
        gl.uniform2fv(u.stabFlow,map.slice(9))
      }
    }
    gl.uniform1f(u.time,this.time)
    gl.uniform2f(u.res,this.p.width,this.p.height)
    gl.uniform3fv(u.colorA,rgb(colors?.[0]));gl.uniform3fv(u.colorB,rgb(colors?.[1]))
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  // Deep glow: threshold the source, then blur it at doubling radii. Every level
  // reads the previous one, so wide octaves never undersample, and each level is
  // added with a falling weight before the source is added back. Consecutive
  // glows alternate stage 8 and the caller's free slot. Clearing the input
  // would lose the original and sampling it during accumulation is illegal.
  deepGlow(input,args,colors,dest,lanes=false){
    const gl=this.gl,[intensity,radius,threshold,falloff,tint,glowOnly,chroma]=args
    const levels=clamp(Math.round(Math.log2(Math.max(1,radius/3)))+1,1,6)
    const base=Math.max(1.5,radius/2/2**(levels-1))
    const weights=[]
    let sum=0
    for(let i=0;i<levels;i++){const w=(1-falloff/100)**i;weights.push(w);sum+=w}
    // Only the accumulation pass blends. The blur chain must overwrite its target,
    // otherwise stages 6 and 7 would keep growing from one frame to the next.
    gl.disable(gl.BLEND)
    if(lanes)this.effect(input,6,'glowAdd',[1,0])
    else this.effect(input,6,'glowSource',[threshold,0,tint],colors)
    this.target(dest,true)
    const tiles=lanes&&levels>=4&&Math.max(this.w,this.h)<=3000&&(this.glowTiles??=new GlowTiles(this))
    if(tiles)tiles.begin()
    for(let i=0;i<levels;i++){
      const d=base*2**i
      if(tiles)tiles.level(d)
      else{
        this.effect(6,7,'blur',[d,0])
        this.effect(7,6,'blur',[0,d])
      }
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE)
      this.effect(6,dest,'glowAdd',[weights[i]/sum*intensity/100,chroma?chroma/100*.012*(i+1):0])
      gl.disable(gl.BLEND)
    }
    if(glowOnly<.5){
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE)
      this.effect(input,dest,'glowAdd',[1,0])
    }
    gl.disable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    return dest
  }
  repeaterPass(){return this.repeaterDraw??=new RepeaterDraw(this.gl,program)}
  gradePass(){return this.gradeDraw??=new GradePass(this.gl,program)}
  applyEffects(l,fx,input,slotA,slotB,scene,partial=false){
    const grade=hasGrade(l)
    if(!fx.length&&!grade)return input
    const saved=this.time
    if(l._poseFrame!=null)this.time=l._poseFrame/this.p.fps
    try{
      // A legacy document still rounds to the target format after each
      // operation. Revisit a cache-sized band before processing the next
      // one. No pass in this path samples the neighboring band.
      const bands=!partial&&!this.p.floatColors&&this.options.onDemand&&this.w*this.h>=3500000&&
        fx.length>=12&&fx.every(e=>pointColor.has(e.type))?Math.min(6,Math.ceil(this.w*this.h/2800000)):1
      let from=input
      if(bands>1){
        const gl=this.gl
        gl.enable(gl.SCISSOR_TEST)
        try{
          for(let k=0;k<bands;k++){
            const y=Math.floor(k*this.h/bands),bottom=Math.floor((k+1)*this.h/bands)
            gl.scissor(0,y,this.w,bottom-y)
            from=this.effectStack(l,fx,input,slotA,slotB,scene)
          }
        }finally{gl.disable(gl.SCISSOR_TEST)}
      }else if(fx.length)from=this.effectStack(l,fx,input,slotA,slotB,scene)
      if(!grade)return from
      this.options.trace?.push('effect','fx/grade','调色')
      const graded=this.gradePass().apply(this,l,from,from===slotA?slotB:slotA)
      this.options.trace?.pop()
      return graded
    }
    finally{this.time=saved}
  }
  effectStack(l,fx,input,slotA,slotB,scene){
    const pass=(type,args,colors,field)=>{
      const to=input===slotA?slotB:slotA
      this.effect(input,to,type,args,colors,field);input=to
    }
    const trace=this.options.trace
    for(let i=0;i<fx.length;i++){
      if(this.p.floatColors){
        const end=colorEnd(fx,i)
        if(end>i+1){
          const to=input===slotA?slotB:slotA
          trace?.effect(fx.slice(i,end),specs)
          this.colorPass(l,fx,i,end,input,to)
          trace?.pop()
          input=to;i=end-1
          continue
        }
      }
      const item=fx[i]
      const spec=specs[item.type]
      if(!spec||clockFx(item.type))continue
      trace?.effect([item],specs)
      if(item.type==='repeater'){
        input=this.repeaterPass().plate(this,input,input===slotA?slotB:slotA,l,item,scene)
        trace?.pop()
        continue
      }
      const args=spec[2].map(([,v,min,max],i)=>clamp(l[fxKey(item,i)]??v,min,max))
      if(beatFx(item.type))args[9]=beatPhase(this.p,this.time*this.p.fps,args[1],args[2],args[8])
      if(item.type==='deepGlow')input=this.deepGlow(input,args,item.colors,input===8?slotA:8)
      else if(item.type==='blur'){pass('blur',[args[0],0]);pass('blur',[0,args[0]])}
      else if(item.type==='stabilizer'&&l._pictureFrame!=null){
        const live=this.time
        this.time=l._pictureFrame/this.p.fps
        pass(item.type,args,item.colors,item.field&&{...item.field,offset:l.origin})
        this.time=live
      }else pass(item.type,args,item.colors,item.field&&{...item.field,offset:l.origin})
      trace?.pop()
    }
    return input
  }
  planeDepth(u,iz){
    // Evaluate 1/Z at the fragment centre. Remove XY translation and
    // surface-size dependencies before rounding the coefficients to FP32.
    this.gl.uniform3f(u.depthPlane,iz[0]/this.w,iz[1]/this.h,iz[2]-(iz[0]+iz[1])*.5)
  }
  applyLights(l,u){
    this.lighting.bind(u,l.three&&(l.shadowOnly||l.receiveLight!==false))
    this.applySurface(u,l)
  }
  restorePlate(plate,dest){
    const {gl}=this,src=plate.handle
    if(src.w!==this.w||src.h!==this.h||src.owner.disposed||src.owner.gl!==gl)throw Error('预览背景规格已变化')
    this.target(dest)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,src.fb)
    gl.blitFramebuffer(0,0,this.w,this.h,0,0,this.w,this.h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.stages[dest].fb)
    plate.used=true
  }
  renderLayerToStage(scene,l,slotA,slotB,cleared=false){
    const {gl,w:width}=this,{p}=scene
    let fx=l.fx.filter(a=>a.enabled&&!clockFx(a.type)),input=slotA
    const plate=this.options.plate
    const beforeFX=plate?.input&&plate.layer===l.id&&l.type==='video'&&!l.three&&!scene.reference&&
      fx.length&&fx.every(item=>['glow','deepGlow','blur'].includes(item.type))
    if(beforeFX&&plate.handle){
      this.restorePlate(plate,slotA)
      return this.applyEffects(l,fx,slotA,slotA,slotB,scene)
    }
    const dots=l.dots||(l.type==='particles'&&l.three?projectParticles(l.motionBlur!==true&&scene.reference||scene,l):null)
    if(l.type==='model'){
      const lens=l.motionBlur!==true&&scene.reference||scene
      const {f,focus}=lens,{inverseDepth:iz}=lens.info(l)
      const r=l.three?lens.aperture*.5:0
      const coc=[-r*focus*iz[0],-r*focus*iz[1],r*(1-focus*iz[2])]
      const blurred=Math.abs(coc[2])+.5*(Math.abs(coc[0])+Math.abs(coc[1]))>=.42
      if(!this.meshDraw(scene,l,slotA))return -1
      if(blurred){this.effect(slotA,slotB,'defocus',coc);input=slotB}
      return this.applyEffects(l,fx,input,slotA,slotB,scene)
    }
    if(dots){
      this.particleDraw??=new ParticleDraw(gl,program)
      this.target(slotA,true)
      const sprite=l.particle==='image'&&resources.get(l.particleAsset)?.el
      gl.activeTexture(gl.TEXTURE0)
      const tex=sprite&&this.meshTexture('img:'+l.particleAsset,sprite)
      this.particleDraw.draw(l.dots?l:{...l,dots},p,width,rgb(l.fill),this.mattes,rgb(l.particleEnd),tex||this.white,tex?sprite:null)
    }else{
      const repeats=fx[0]?.type==='repeater'?fx[0]:null
      const planeTile=fx[0]?.type==='tile'?fx[0]:null
      if(planeTile||repeats)fx=fx.slice(1)
      const tileArgs=planeTile?specs.tile[2].map(([,v,min,max],i)=>clamp(l[fxKey(planeTile,i)]??v,min,max)):null
      const lens=l.motionBlur!==true&&scene.reference||scene
      const {f,focus}=lens,{mat,inverseDepth:iz,zoom}=lens.info(l)
      const r=l.three?lens.aperture*.5:0
      const coc=[-r*focus*iz[0],-r*focus*iz[1],r*(1-focus*iz[2])]
      const blurred=Math.abs(coc[2])+.5*(Math.abs(coc[0])+Math.abs(coc[1]))>=.42
      const box=this.upload(l,(f-l.origin)/p.fps,(l.end-f)/p.fps,Math.min(2,Math.max(.55,width/p.width*(l.type==='text'?1.6:1.05))))
      if(!box)return -1
      const trace=(repeats||planeTile)&&this.options.trace
      trace?.effect([repeats||planeTile],specs)
      this.target(slotA,!cleared)
      const u=this.planeUniforms(l)
      this.planeDepth(u,iz);this.boards.bind(this,u,l);gl.uniform2f(u.mirrorAxes,l.mirrorX?1:0,l.mirrorY?1:0)
      const maxScale=Math.max(Math.abs(l.scale*(l.scaleX??100)*.01),Math.abs(l.scale*(l.scaleY??100)*.01))
      this.mattes.bind(l,box,Math.min(3,Math.max(1,width/p.width*maxScale*.01)))
      gl.uniformMatrix4fv(u.viewModel,false,mat)
      gl.uniform2f(u.resolution,p.width,p.height)
      gl.uniform2f(u.size,box.width,box.height)
      if(u.outExpand)gl.uniform2f(u.outExpand,tileArgs?tileArgs[4]/100:1,tileArgs?tileArgs[5]/100:1)
      const grid=tileArgs&&!planeTile.rotateGroup&&tileGrid(lens,l,box,tileArgs,mat)
      if(u.tileActive)gl.uniform1i(u.tileActive,grid?2:tileArgs?1:0)
      if(grid){
        gl.uniformMatrix4fv(u.gridModel,false,grid.mat)
        gl.uniform4fv(u.tileTurn,grid.turn)
        gl.uniform3i(u.tileRange,grid.left,grid.top,grid.cols)
      }
      if(tileArgs){
        gl.uniform4f(u.tileA,tileArgs[0]/100,tileArgs[1]/100,tileArgs[2]/100,tileArgs[3]/100)
        gl.uniform4f(u.tileB,tileArgs[6],tileArgs[7]/360,tileArgs[8],0)
      }
      gl.uniform1f(u.focal,zoom);gl.uniform1f(u.orthoDepth,lens.ortho||0)
      gl.uniform1f(u.alpha,1)
      gl.uniform4f(u.mask,l.maskX,l.maskY,l.maskW*box.w/200,l.maskH*box.h/200)
      gl.uniform3f(u.maskStyle,l.mask==='rect'?1:l.mask==='ellipse'?2:0,l.feather,l.maskInvert?1:0)
      const vertices=puppetActive(l)?bindPuppet(gl,u,l,((l._poseFrame??f)-l.origin)/p.fps):0
      if(repeats)this.repeaterPass().draw(l,repeats,l.ax||0,l.ay||0,u,vertices)
      else if(grid)gl.drawArraysInstanced(vertices?gl.TRIANGLES:gl.TRIANGLE_STRIP,0,vertices||4,grid.count)
      else gl.drawArrays(vertices?gl.TRIANGLES:gl.TRIANGLE_STRIP,0,vertices||4)
      trace?.pop()
      if(this.options.onDemand&&!blurred&&!repeats&&!planeTile&&!l.puppet&&!l.three&&!l.planePin?.enabled&&!hasGrade(l)&&
        fx.length>=3&&this.w===p.width&&this.h===p.height){
        const area=colorRegion(fx,lens.info(l),box,this.w,this.h)
        if(area){
          // Both ping-pong surfaces now contain zero outside the protected
          // rectangle. A later full-frame pass may sample either one safely.
          this.target(slotB,true)
          gl.enable(gl.SCISSOR_TEST);gl.scissor(...area)
          try{return this.applyEffects(l,fx,slotA,slotA,slotB,scene,true)}
          finally{gl.disable(gl.SCISSOR_TEST)}
        }
      }
      if(blurred){this.effect(slotA,slotB,'defocus',coc);input=slotB}
    }
    if(beforeFX&&!plate.saved){
      plate.saved=this.captureFrame(this.w,this.h,input)
      this.target(input)
    }
    return this.applyEffects(l,fx,input,slotA,slotB,scene)
  }
  composite(main,src,l,amount,tmMode=0,tmSlot=4,tmAlpha=1,scene){
    const gl=this.gl
    if(!this.options.referencePath&&scene?.reference&&l.blend==='normal'&&l.type!=='adjust'&&
      amount===1&&!screenMasks(l)&&tmAlpha===1&&(tmMode===0||tmMode===1)){
      const u=(this.normalBlend??=program(gl,sh.screenVertex,sh.normalFragment)).use()
      const dest=1-main
      this.target(dest);this.sample(src);this.sample(main,1)
      this.sample(tmMode?tmSlot:src,3)
      gl.uniform1i(u.tracked,tmMode)
      gl.uniform1i(u.lane,src>=24?this.glowLane:-1)
      gl.drawArrays(gl.TRIANGLES,0,3)
      return dest
    }
    const prog=src>=24?(this.laneBlend??=program(gl,sh.screenVertex,sh.blendFragment.replace('#version 300 es','#version 300 es\n#define SHUTTER_LANE 1'))):this.blend
    const u=prog.use()
    if(src>=24)gl.uniform1i(u.glowLane,this.glowLane)
    const dest=1-main
    this.target(dest);this.sample(src);this.sample(main,1)
    if(tmMode>0)this.sample(tmSlot,3)
    gl.uniform1i(u.mode,Math.max(0,Object.keys(blends).indexOf(l.blend)))
    gl.uniform1f(u.amount,amount)
    gl.uniform1i(u.trackMatteMode,tmMode)
    gl.uniform1f(u.trackMatteAlpha,tmAlpha)
    this.mattes.bind(l,this.p,Math.max(.5,this.w/this.p.width),scene)
    gl.uniform1i(u.adjust,l.type==='adjust'?1:0)
    gl.drawArrays(gl.TRIANGLES,0,3)
    return dest
  }
  render(p,f,opts={}){
    if(this.gl.isContextLost())throw Error('显卡上下文已丢失，请保存工程并重新打开')
    const {width=p.width,height=p.height,transparent=false,amplitude}=opts
    this.frame=f;this.options=opts;this.prefix=opts.prefix||''
    this.stillHit=0
    this.resize(width,height,opts.displayWidth||width,opts.displayHeight||height)
    this.gl.viewport(0,0,width,height)
    this.p=p;this.time=f/p.fps
    // compView creates a new wrapper per sample. Its layer array belongs
    // to the actual composition and survives re-evaluation.
    this.titleOwner=this.prefix?p.layers:p
    const exposure=exposurePlan(p,opts),gl=this.gl
    const timing=opts.observerScene?null:matchPlate(p,f,l=>(this.options.inputFor||this.source)(this.prefix?{...l,id:this.prefix+l.id}:l),this.plateTime)
    this.plateTime=timing
    const evaluated=!timing&&opts.displayScene?.p===exposure.scene&&opts.displayScene.f===f&&opts.displayScene
    const scene=opts.observerScene||evaluated||sceneAt(exposure.scene,f,amplitude,null,null,timing,opts.onDemand)
    const samples=opts.fastDraft?1:sampleCount(exposure.scene,scene,opts.playing)
    this.previewBlur=!!opts.playing&&samples>1&&(exposure.scene.blurSamples||16)>samples
    this.frameToken={}
    this.shutterLayer=null
    this.staticMatte=null
    this.cache.forEach(v=>v.used=false)
    this.meshTextures.forEach(v=>v.used=false)
    this.meshGeoms.forEach(v=>v.used=false)
    if(samples>1){
      this.exposure??=new Exposure(gl,program,sh.screenVertex)
      const times=exposureTimes(f,exposure.angle,samples)
      const pose=at=>sceneAt(p,at,amplitude,scene,null,timing,opts.onDemand)
      const poses=canClipExposure(p,opts)?times.map(pose):null
      const lane=!opts.trace&&glowCandidate(p,scene,opts,width,height,samples)
      // The top-level screen owns the three rotating attachments. Do
      // not multiply that allocation by the number of nested scenes.
      const four=!this.prefix&&!opts.plate&&!opts.referencePath&&!poses&&!transparent&&
        samples>=8&&samples%4===0&&width*height<=4194304&&(globalThis.navigator?.deviceMemory??8)>=8
      let rect,group
      try{
        for(let i=0;i<samples;i++){
          if(lane&&i%4===0){
            group=times.slice(i,i+4).map(pose)
            this.glowGroup=new Map(lane.map((id,j)=>[id,drawGlowGroup(this,group,id,24+j)]))
          }
          if(this.glowGroup)this.glowLane=i%4
          this.drawScene(group?group[i%4]:poses?poses[i]:pose(times[i]),transparent)
          if(i===0&&poses){
            // The first pose supplies the exact raster dimensions, even on
            // the first frame or following a text or font change.
            rect=exposureBounds(poses,this.cache,width,height)
            if(rect){this.exposureClip=true;gl.enable(gl.SCISSOR_TEST);gl.scissor(...rect)}
          }
          if(!i)this.exposure.resize(width,height,opts.allocations,rect)
          if(four)this.exposure.collectFour(this,i)
          else this.exposure.collect(this,i)
        }
        if(rect){
          // The sum is intentionally undefined outside this box. Clear
          // the complete destination before resolving just the live area.
          gl.disable(gl.SCISSOR_TEST)
          this.target(0,true)
          gl.enable(gl.SCISSOR_TEST)
        }
        this.exposure.finish(this,samples,four)
      }finally{
        this.glowGroup=null
        if(rect){this.exposureClip=false;gl.disable(gl.SCISSOR_TEST)}
      }
    }else{
      if(this.exposure&&!exposure.scene.layers.some(l=>l.motionBlur===true)){this.exposure.dispose();this.exposure=null}
      this.drawScene(scene,transparent)
    }
    for(const [id,v] of this.cache)if(!v.used){
      freeFade(this,v);v.depthPass?.dispose();gl.deleteTexture(v.texture);this.cache.delete(id)
    }
    for(const [key,t] of this.meshTextures)if(!t.used){
      gl.deleteTexture(t.texture);this.meshTextures.delete(key)
    }
    for(const [key,e] of this.meshGeoms)if(!e.used){
      this.disposeGeometry(e);this.meshGeoms.delete(key)
    }
    if(this.primitives.size){
      for(const id of [...this.primitives.keys()])if(!p.layers.some(l=>l.id===id))this.primitives.delete(id)
    }
    this.compSurfaces?.finish(this.frameToken)
    if(this.nested&&!p.layers.some(l=>l.type==='comp')){
      this.nested.dispose();this.nested=null
    }
    this.trimFxPrograms()
    this.mattes.finish();this.boards.finish(gl)
    if(!opts.noDisplay){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this.stages[this.output].fb)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
      this.blitOutput(this.dw,this.dh,true)
    }
    return scene
  }
  releaseStill(){
    if(this.still?.surface)this.freeSurface(this.still.surface)
    this.still=null
  }
  planStill(scene,stack,transparent){
    const opts=this.options,p=scene.p,revision=opts.onDemandRevision
    const can=opts.onDemand&&revision!=null&&!opts.noDisplay&&!opts.observerScene&&!opts.plate&&
      !scene.reference&&!this.plateTime&&!scene.camera&&p===this.p&&this.w*this.h<=8388608&&
      !stack.some(l=>l.three)&&stack.some(l=>l.fx?.length)&&globalThis.document?.fonts?.status!=='loading'
    const next=can&&stillPlan(stack,l=>{
      const file=p.assets?.find(a=>a.id===l.asset)
      if(!file||!/[.](?:jpe?g|bmp|png)$/i.test(file.name))return
      const el=(opts.inputFor||this.source)(l)
      return el&&el.complete!==false&&el.naturalWidth!==0?el:null
    })
    if(!next){this.releaseStill();return null}
    const prior=this.still
    const hit=prior?.ready&&prior.p===p&&prior.revision===revision&&prior.transparent===transparent&&sameStill(prior,next)
    let surface=prior?.surface
    if(!surface){
      // If this optional allocation would exceed the device budget, the
      // unmodified rendering route still has priority.
      try{surface=this.surface(this.w,this.h,false)}
      catch{return null}
    }
    this.stillHit=hit?next.items.length:0
    this.still={...next,p,revision,transparent,surface,ready:hit}
    return this.still
  }
  saveStill(still,source){
    const {gl,w,h}=this
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this.stages[source].fb)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,still.surface.fb)
    gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.stages[source].fb)
    still.ready=true
  }
  useStill(still,dest){
    this.restorePlate({handle:{owner:this,...still.surface}},dest)
  }
  drawScene(scene,transparent){
    const {gl,w:width}=this,{p}=scene,cutFrame=scene.reference?.f??scene.f
    const stack=renderStack(scene)
    const still=this.planStill(scene,stack,transparent)
    const firstSpatial=stack.findIndex(l=>l.three)
    const plate=this.options.plate
    const boundary=plate&&!plate.input&&!scene.reference&&stack.at(-1)?.id===plate.layer&&
      (plate.resolved?stack.length>1&&firstSpatial===stack.length-1&&stack.at(-1).type==='model':firstSpatial===-1)
    if(boundary&&plate.resolved&&plate.handle)this.lighting.overlays(scene)
    else this.lighting.plan(this,scene,id=>resources.get(id)?.el)
    let main=0,shared=false
    this.target(main)
    gl.disable(gl.BLEND)
    if(transparent)gl.clearColor(0,0,0,0)
    else gl.clearColor(...rgb(p.bg),1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    const beginDepth=()=>{
      if(!shared){
        this.target(main);gl.depthMask(true);gl.clearDepth(0);gl.clear(gl.DEPTH_BUFFER_BIT)
        shared=true
      }
      gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.GEQUAL)
    }
    let from=stack.length-1
    if(still?.ready&&!still.one){
      this.useStill(still,main)
      from=still.from-1
    }
    if(boundary&&plate.handle){
      this.restorePlate(plate,main)
      from--
    }
    const trace=this.options.trace
    let measuring=false
    for(let i=from;i>=0;i--){
      if(measuring){trace.pop();measuring=false}
      if(still&&!still.one&&!still.ready&&i===still.from-1)this.saveStill(still,main)
      if(i===firstSpatial-1&&!plate?.used)this.lighting.scatter(this,main,shared)
      if(boundary&&!plate.handle&&i===stack.length-2&&!plate.saved){
        plate.saved=this.captureFrame(this.w,this.h,main)
        this.target(main)
      }
      const l=stack[i],adj=l.type==='adjust',fx=l.fx.filter(a=>a.enabled&&!clockFx(a.type))
      const alpha=clamp(l.opacity/100,0,1)
      if(!alpha)continue
      if(!this.options.referencePath&&l.matteSource&&l.blend==='normal'&&!plate&&!still&&emptyMatte(scene,l)){
        shared=false
        continue
      }
      if(trace){trace.layer(l);measuring=true}
      const tmSlot=resolveTrack(this,scene,l,program),tmMode=tmSlot<0?0:1,tmAlpha=1
      const clipped=screenMasks(l)
      const direct=l.blend==='normal'&&!fx.length&&!hasGrade(l)&&!tmMode&&!clipped&&!l.dots&&l.type!=='particles'
      if(!l.three||!direct)shared=false
      if(l.type==='model'&&direct&&!scene.aperture){
        beginDepth()
        this.meshDraw(scene,l,main,true)
        gl.disable(gl.DEPTH_TEST)
        continue
      }
      if(adj){
        if(!fx.length&&!hasGrade(l))continue
        const input=this.applyEffects(l,fx,main,2,3,scene)
        main=this.composite(main,input,l,alpha,tmMode,tmSlot,tmAlpha,scene)
        continue
      }
      if(l.type!=='model'&&!l.dots&&l.blend==='normal'&&!fx.length&&!hasGrade(l)&&!tmMode&&!clipped){
        const lens=l.motionBlur!==true&&scene.reference||scene
        const {f,focus}=lens,{mat,inverseDepth:iz,zoom}=lens.info(l)
        const r=l.three?lens.aperture*.5:0
        const coc=[-r*focus*iz[0],-r*focus*iz[1],r*(1-focus*iz[2])]
        const blurred=Math.abs(coc[2])+.5*(Math.abs(coc[0])+Math.abs(coc[1]))>=.42
        if(!blurred){
          const box=this.upload(l,(f-l.origin)/p.fps,(l.end-f)/p.fps,Math.min(2,Math.max(.55,width/p.width*(l.type==='text'?1.6:1.05))))
          if(!box)continue
          if(l.three&&direct)beginDepth()
          this.target(main);gl.enable(gl.BLEND)
          const u=this.planeUniforms(l)
          this.planeDepth(u,iz);this.boards.bind(this,u,l);gl.uniform2f(u.mirrorAxes,l.mirrorX?1:0,l.mirrorY?1:0)
          const maxScale=Math.max(Math.abs(l.scale*(l.scaleX??100)*.01),Math.abs(l.scale*(l.scaleY??100)*.01))
      this.mattes.bind(l,box,Math.min(3,Math.max(1,width/p.width*maxScale*.01)))
          gl.uniformMatrix4fv(u.viewModel,false,mat)
          gl.uniform2f(u.resolution,p.width,p.height)
          gl.uniform2f(u.size,box.width,box.height)
          if(u.outExpand)gl.uniform2f(u.outExpand,1,1)
          if(u.tileActive)gl.uniform1i(u.tileActive,0)
          gl.uniform1f(u.focal,zoom);gl.uniform1f(u.orthoDepth,lens.ortho||0)
          gl.uniform1f(u.alpha,alpha)
          gl.uniform4f(u.mask,l.maskX,l.maskY,l.maskW*box.w/200,l.maskH*box.h/200)
          gl.uniform3f(u.maskStyle,l.mask==='rect'?1:l.mask==='ellipse'?2:0,l.feather,l.maskInvert?1:0)
          if(puppetActive(l))gl.drawArrays(gl.TRIANGLES,0,bindPuppet(gl,u,l,((l._poseFrame??f)-l.origin)/p.fps))
          else gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
          gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST)
          continue
        }
      }
      shared=false
      let input
      if(this.glowGroup?.get(l.id)){
        input=this.glowGroup.get(l.id)
      }else if(still?.one===l&&still.ready){
        this.useStill(still,2)
        input=2
      }else if(this.shutterLayer===l){
        input=23
      }else{
        input=this.renderLayerToStage(scene,l,2,3)
        if(input<0)continue
        if(still?.one===l)this.saveStill(still,input)
        // Retain one unchanging 2D effect result across shutter poses.
        // Scene evaluation returns a new object for animated parameters,
        // so the identity check above also rejects any change in a tap.
        if(scene.reference&&!this.shutterLayer&&!this.options.referencePath&&!plate&&
          this.w*this.h<=8388608&&l.type==='shape'&&fx.length&&!l.three&&!l.parent&&
          !l.surfaceTrack&&!l.planePin?.enabled&&!l.board&&!l.depthMap?.enabled&&!l.masks?.length&&
          !Object.keys(l.k).length&&!Object.values(l.expr||{}).some(Boolean)&&
          !l.musicDrive&&!l.puppet&&l.reactive==='none'&&l.physics==='off'&&!fx.some(a=>a.type==='repeater')){
          // Slots 9..22 belong to nested mattes. Move the completed surface
          // by reference, no GPU copy or framebuffer allocation.
          const saved=this.stages[23]
          this.stages[23]=this.stages[input]
          this.stages[input]=saved
          this.shutterLayer=l
          input=23
        }
      }
      // On a transparent single-layer composition the normal blend is
      // exactly the input. Retain the RGBA8 stage, even for a tiled plane.
      if(transparent&&stack.length===1&&!this.options.referencePath&&!plate&&!still&&!tmMode&&
        !clipped&&alpha===1&&l.blend==='normal'&&!this.lighting.lights.length)main=input
      else main=this.composite(main,input,l,alpha,tmMode,tmSlot,tmAlpha,scene)
    }
    if(measuring)trace.pop()
    if(still&&!still.one&&!still.ready)this.saveStill(still,main)
    if(firstSpatial<=0)this.lighting.scatter(this,main,shared)
    this.output=main
  }
  // Keep the finished frame on the GPU: copy the output stage into its own
  // framebuffer. No readback, no upload — the cache entry is ready to blit.
  captureFrame(w=this.w,h=this.h,output=this.output){
    const gl=this.gl,owner=this,session=frameCache.session
    const slot=this.framePool.pop()||{fb:gl.createFramebuffer(),texture:this.texture()}
    gl.bindTexture(gl.TEXTURE_2D,slot.texture)
    if(slot.w!==w||slot.h!==h){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      slot.w=w;slot.h=h
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,slot.fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,slot.texture,0)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this.stages[output].fb)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,slot.fb)
    gl.blitFramebuffer(0,0,this.w,this.h,0,0,w,h,gl.COLOR_BUFFER_BIT,w===this.w&&h===this.h?gl.NEAREST:gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    let released=false
    return {
      owner,fb:slot.fb,w,h,bytes:w*h*4,previewBlur:this.previewBlur,samples:Math.min(this.w/w,this.h/h),
      dispose(){
        if(released)return
        released=true
        if(!frameCache.recycle(owner,slot,session)){gl.deleteFramebuffer(slot.fb);gl.deleteTexture(slot.texture)}
      }
    }
  }
  uploadPreview(pixels,w,h,samples=1){
    if(!(pixels instanceof Uint8Array)||pixels.byteLength!==w*h*4||pixels.byteLength>32*1048576)throw Error('预览副本尺寸错误')
    const gl=this.gl,owner=this,session=frameCache.session
    const params=[gl.UNPACK_ALIGNMENT,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,
      gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_COLORSPACE_CONVERSION_WEBGL]
    const values=params.map(p=>gl.getParameter(p))
    const prev=gl.getParameter(gl.TEXTURE_BINDING_2D),read=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),
      draw=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),buffer=gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)
    let slot,released=false
    try{
      slot=this.framePool.pop()||{fb:gl.createFramebuffer(),texture:this.texture()}
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null)
      gl.bindTexture(gl.TEXTURE_2D,slot.texture)
      params.forEach((p,i)=>gl.pixelStorei(p,i?0:1))
      if(slot.w===w&&slot.h===h)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      slot.w=w;slot.h=h
      gl.bindFramebuffer(gl.FRAMEBUFFER,slot.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,slot.texture,0)
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE||gl.getError()!==gl.NO_ERROR)throw Error('无法还原预览副本')
      return {owner,w,h,samples,fb:slot.fb,bytes:w*h*4,dispose(){
        if(released)return
        released=true
        if(!frameCache.recycle(owner,slot,session)){gl.deleteFramebuffer(slot.fb);gl.deleteTexture(slot.texture)}
      }}
    }catch(error){
      if(slot){gl.deleteFramebuffer(slot.fb);gl.deleteTexture(slot.texture)}
      throw error
    }finally{
      params.forEach((p,i)=>gl.pixelStorei(p,values[i]))
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,buffer)
      gl.bindTexture(gl.TEXTURE_2D,prev)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,draw)
    }
  }
  drawBitmap(bitmap){
    const {gl}=this,{width:w,height:h}=bitmap
    this.resize(w,h)
    const stage=this.stages[0]??=this.surface(w,h,true)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,stage.texture)
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,bitmap)
    this.output=0
    this.plateTime=null
    this.drawFrame(stage)
  }
  drawFrame(frame){
    const gl=this.gl,w=frame.w,h=frame.h
    this.resizeDisplay(w,h)
    gl.viewport(0,0,w,h)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,frame.fb)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
    gl.blitFramebuffer(0,0,w,h,0,h,w,0,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  drawComparison(before,current,split){
    const gl=this.gl,{w,h}=current
    if(w!==before.w||h!==before.h||before.owner.gl!==gl||current.owner.gl!==gl)throw Error('比较画面规格不匹配')
    const middle=Math.max(0,Math.min(w,Math.round(split*w)))
    this.resizeDisplay(w,h)
    gl.viewport(0,0,w,h)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
    const side=(frame,x1,x2)=>{
      if(x2<=x1)return
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,frame.fb)
      gl.blitFramebuffer(x1,0,x2,h,x1,h,x2,0,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    }
    side(before,0,middle);side(current,middle,w)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  blitOutput(w,h,flip){
    const gl=this.gl,box=this.options?.outputRect
    const {x,y,w:targetW,h:targetH}=box||{x:0,y:0,w,h}
    if(box&&(targetW<w||targetH<h)){
      if(this.options.transparent)gl.clearColor(0,0,0,0)
      else gl.clearColor(...rgb(this.p.bg),1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    const y0=flip?h-y:y,y1=flip?h-y-targetH:y+targetH
    gl.blitFramebuffer(0,0,this.w,this.h,x,y0,x+targetW,y1,gl.COLOR_BUFFER_BIT,this.w===targetW&&this.h===targetH?gl.NEAREST:gl.LINEAR)
  }
  read(buffer,w=this.w,h=this.h){
    this.readSurface(this.outputSurface(w,h),buffer)
  }
  outputSurface(w,h){
    const gl=this.gl
    if(gl.isContextLost())throw Error('显卡连接中断，导出已停止')
    if(w<1||h<1||(!this.options?.outputRect&&(w>this.w||h>this.h)))throw Error('导出帧缓冲尺寸不符')
    const src=this.stages[this.output]
    if(w===this.w&&h===this.h&&!this.options?.outputRect)return src
    // Resolve 2x supersampling and letterboxing before either output format.
    if(this.resolved?.w!==w||this.resolved?.h!==h){
      this.freeSurface(this.resolved)
      this.resolved=null
      this.resolved=this.surface(w,h,false)
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,src.fb)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.resolved.fb)
    this.blitOutput(w,h,false)
    return this.resolved
  }
  readSurface({w,h,fb},buffer){
    const gl=this.gl
    if(!buffer||buffer.byteLength<w*h*4)throw Error('导出帧缓冲尺寸不符')
    // A preview may have just blitted this texture upside down to the
    // window. Use a unified binding for readback so ANGLE cannot use the
    // default swap surface as the first read after a resize.
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,buffer)
    const error=gl.getError()
    if(error||gl.isContextLost())throw Error(error===gl.OUT_OF_MEMORY?'显存不足，导出已停止':'渲染失败，显卡错误 '+error)
  }
  invalidate(){this.typeSources?.clear();forgetTitles(this.titleOwner);this.releaseStill();this.effectWindow=null;this.nested?.invalidate();this.compSurfaces?.invalidate();this.cache.forEach(v=>{v.sig=null;v.layout=v.layoutKey=v.rejectedFade=null;freeFade(this,v);v.depthPass?.dispose();v.depthPass=v.depthTexture=null})}
  dispose(){
    const gl=this.gl
    this.typeSources?.clear()
    forgetTitles(this.titleOwner)
    this.disposed=true
    if(this.bringup){gl.deleteSync(this.bringup);this.bringup=null}
    this.releaseStill()
    frameCache.release(this)
    for(const s of this.framePool){gl.deleteFramebuffer(s.fb);gl.deleteTexture(s.texture)}
    this.framePool.length=0
    this.effectWindow=null
    this.stages.forEach(s=>this.freeSurface(s))
    this.freeSurface(this.resolved)
    this.cache.forEach(v=>{freeFade(this,v);v.depthPass?.dispose();gl.deleteTexture(v.texture)})
    for(const t of this.meshTextures.values())gl.deleteTexture(t.texture)
    for(const e of this.meshGeoms.values())this.disposeGeometry(e)
    this.meshTextures.clear();this.meshGeoms.clear();this.primitives.clear()
    if(this.depthRB){gl.deleteRenderbuffer(this.depthRB);this.depthRB=null}
    this.flow?.dispose();this.nested?.dispose();this.compSurfaces?.dispose();this.lighting.dispose()
    this.mattes.dispose();this.boards.finish(gl,true);this.particleDraw?.dispose();this.gradeDraw?.dispose();this.repeaterDraw?.dispose();this.exposure?.dispose()
    if(this.white)gl.deleteTexture(this.white)
    this.pinPlane?.free();this.litPinPlane?.free();this.litMesh?.free();this.litPlane?.free();this.normalBlend?.free();this.laneBlend?.free();this.glowTiles?.dispose();this.fadeProgram?.free();this.fadeMap?.free()
    this.maskPass?.free();this.cache.clear();this.fx.forEach(p=>p.free());this.fx.clear();this.plane.free();this.mesh.free();this.blend.free()
  }
}
