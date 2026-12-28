import {drawCanvas} from './draw-canvas.mjs'
import {pos,mul,unit,sub,cross,dot,clamp,rad} from './math.mjs'
import {targetPoint} from './pivot.mjs'
import {transpose} from './vision.mjs'
import {shadowVertex,shadowFragment,fogFragment} from './lighting-shader.mjs'
import {screenVertex} from './shaders.mjs'

const patternIds={blinds:1,panes:2,blades:3,stripe:4,image:5}
const kinds={point:0,spot:1,parallel:2,ambient:3,area:4}
const hex=h=>{const x=parseInt((h||'#ffffff').slice(1),16);return [(x>>16&255)/255,(x>>8&255)/255,(x&255)/255]}
const scaled=(a,k)=>a.map(v=>v*k)
export function whiteBalance(kelvin){
  // Correlated colour temperature of the emitter, 1000 .. 12000 K.
  const t=clamp(kelvin,1000,12000)/100
  const r=t<=66?255:329.698727446*(t-60)**(-.1332047592)
  const g=t<=66?99.4708025861*Math.log(t)-161.1195681661:288.1221695283*(t-60)**(-.0755148492)
  const b=t>=66?255:t<=19?0:138.5177312231*Math.log(t-10)-305.0447927307
  return [r,g,b].map(x=>clamp(x/255,0,1))
}
export function lightList(scene){
  const {p,view}=scene,span=Math.max(p.width,p.height),origin=pos(view,p.width/2,p.height/2,0)
  let layers=0
  const lights=(scene.candidates||scene.layers).filter(l=>l.type==='light'&&l.lightOn!==false&&l.start<=scene.f&&scene.f<l.end&&!l.hidden).slice(0,8).map(l=>{
    const m=mul(view,scene.world(l.id)),kind=kinds[l.lightType]??0
    let P=pos(m),Z=unit(pos(m,0,0,1,0))
    if([1,2,4].includes(kind)&&l.lightTarget&&(scene.lookup?scene.lookup(l.lightTarget):scene.map.has(l.lightTarget))){
      const v=sub(pos(mul(view,scene.world(l.lightTarget)),...targetPoint(l,l.lightTarget)),P)
      if(Math.hypot(...v)>.0001)Z=unit(v)
    }
    let up=unit(pos(m,0,1,0,0))
    if(Math.abs(dot(up,Z))>.992)up=Math.abs(Z[1])>.98?[1,0,0]:[0,1,0]
    const U=unit(cross(up,Z)),V=unit(cross(Z,U))
    const half=clamp(l.coneAngle??60,1,178)*rad*.5,feather=clamp((l.coneFeather??50)*.01,0,1)
    const radius=Math.max(1,l.lightRadius??span)
    const farZ=kind===2?span*3.5:radius
    const extent=kind===2?span*1.05:kind===1?Math.min(8,Math.tan(half)*1.025):kind===4?2:1
    if(kind===2)P=sub(origin,scaled(Z,span*1.75))
    const balance=l.useTemperature?whiteBalance(l.temperature||6500):[1,1,1]
    const color=hex(l.lightColor).map((v,i)=>v*balance[i])
    const info=[-1,farZ,extent,clamp(l.shadowDensity??78,0,100)*.01]
    const settings=[clamp(l.shadowSoftness??2.2,0,20),clamp(l.shadowBias??.45,0,100),[0,1,4].includes(kind)?clamp(l.scattering??0,0,300)*.01:0,0]
    if(l.shadows&&kind!==3&&l.intensity>0&&info[3]>0){info[0]=layers;layers+=kind===0?6:1}
    const area=[Math.max(1,l.areaWidth||420),Math.max(1,l.areaHeight||240)]
    if(kind===4)settings[0]+=Math.min(8,(area[0]+area[1])/radius*4)
    const pattern=[1,2,4].includes(kind)?patternIds[l.lightPattern]||0:0
    const projection=[pattern,(l.patternAngle||0)*rad,clamp((l.patternScale??100)*.01,.05,8),clamp((l.patternMix??100)*.01,0,1)]
    const offset=[(l.patternX||0)*.01,(l.patternY||0)*.01,clamp((l.patternSoftness??7)*.01,0,1),0]
    return {id:l.id,kind,P,U,V,Z,color,info,settings,area,radius,projection,offset,goboAsset:l.goboAsset,intensity:Math.max(0,l.intensity??100)*.01,falloff:l.lightFalloff??2,
      cone:[Math.cos(half),Math.cos(half*(1-feather))],highlight:(l.highlight??50)*.01,shininess:l.shininess??24,ambient:(l.ambientFill||0)*.01}
  })
  return {lights,layers}
}

export class SceneLights{
  constructor(gl,program){
    this.gl=gl;this.program=program
    this.fb=gl.createFramebuffer()
    this.allocate(1,1)
    this.filter=gl.createSampler()
    gl.samplerParameteri(this.filter,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
    gl.samplerParameteri(this.filter,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL)
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.samplerParameteri(this.filter,k,gl.LINEAR)
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.samplerParameteri(this.filter,k,gl.CLAMP_TO_EDGE)
    this.lights=[]
  }
  shadowProgram(){return this.write??=this.program(this.gl,shadowVertex,shadowFragment)}
  allocate(size,n){
    if(this.size===size&&this.layers===n)return
    const gl=this.gl
    if(this.atlas)gl.deleteTexture(this.atlas)
    this.atlas=gl.createTexture()
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.atlas)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY,1,gl.DEPTH_COMPONENT24,size,size,n)
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D_ARRAY,k,gl.NEAREST)
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D_ARRAY,k,gl.CLAMP_TO_EDGE)
    gl.activeTexture(gl.TEXTURE0)
    this.size=size;this.layers=n
  }
  patterns(lights,resolve){
    const sources=[]
    for(const light of lights){
      if(light.projection[0]!==5)continue
      const img=resolve?.(light.goboAsset)
      if(!(img?.naturalWidth||img?.width)){light.projection[0]=0;continue}
      if(!sources.includes(img))sources.push(img)
      light.offset[3]=sources.indexOf(img)
    }
    if(this.projectors&&sources.length===this.projectors.length&&sources.every((img,i)=>this.projectors[i]===img))return
    const gl=this.gl,n=sources.length,size=n?512:1
    gl.activeTexture(gl.TEXTURE14)
    if(this.gobo)gl.deleteTexture(this.gobo)
    this.gobo=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.gobo)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY,n?10:1,gl.RGBA8,size,size,Math.max(1,n))
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,n?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D_ARRAY,k,gl.CLAMP_TO_EDGE)
    if(n){
      const c=drawCanvas()
      c.width=c.height=size
      const ctx=c.getContext('2d',{willReadFrequently:true,alpha:false})
      // Array texture uploads from typed arrays cannot use the 2D compositor's unpack flags.
      const premul=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL),flip=gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL)
      try{
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false)
        for(let i=0;i<n;i++){
          const img=sources[i],w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,k=size/Math.max(w,h),width=k*w,height=k*h
          ctx.fillStyle='black';ctx.fillRect(0,0,size,size)
          ctx.drawImage(img,(size-width)/2,(size-height)/2,width,height)
          gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,i,size,size,1,gl.RGBA,gl.UNSIGNED_BYTE,ctx.getImageData(0,0,size,size).data)
        }
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY)
      }finally{
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip)
        gl.activeTexture(gl.TEXTURE0)
      }
    }
    gl.activeTexture(gl.TEXTURE0)
    this.projectors=sources
  }
  overlays(scene){
    // The lights, including their occlusion tests, are already in the
    // background. Keep neutral samplers bound for the remaining 2D passes.
    this.lights=[]
    this.scene=scene
    this.fogEnabled=false
    this.patterns(this.lights)
  }
  plan(renderer,scene,resolve){
    const {lights,layers}=lightList(scene)
    this.lights=lights
    this.scene=scene
    this.patterns(lights,resolve)
    const cheap=!!renderer.options.fastDraft
    this.fogEnabled=lights.some(l=>l.settings[2]>0)
    for(const light of lights)light.settings[3]=cheap?1:0
    const potential=scene.order.filter(l=>l.three&&l.type!=='particles'&&l.opacity>0&&!l.shadowOnly&&l.castShadow!==false)
    const casters=layers>0&&potential.length&&(potential.some(l=>l.type==='model')||scene.order.filter(l=>l.three).length>1||this.fogEnabled)
    if(!casters){
      for(const l of lights)l.info[0]=-1
      if(this.size>1)this.allocate(1,1)
      return
    }
    const gl=this.gl
    const res=cheap?256:Math.max(renderer.w,renderer.h)>960?1024:512
    const size=Math.min(res,layers>16?384:layers>6?512:1024)
    this.allocate(size,layers)
    const batches=[]
    // Upload any nested compositions before touching shadow framebuffers.
    for(const l of potential){
      const lens=l.motionBlur!==true&&scene.reference||scene
      const {mat}=lens.info(l)
      if(l.type==='model'){
        const parts=renderer.partsFor(l)
        if(!parts)continue
        const {model,scale}=parts
        for(let i=0;i<model.parts.length;i++){
          const part=model.parts[i],entry=renderer.meshGeometry(renderer.partKey(l,i),part)
          if(!entry)continue
          const surface=renderer.partMaterial(l,part,i)
          batches.push({l,mat,scale,entry,tex:surface.texture||renderer.white,alpha:surface.color[3],material:surface.m,vertexAlpha:!!part.colors})
        }
      }else{
        const box=renderer.upload(l,(lens.f-l.origin)/scene.p.fps,(l.end-lens.f)/scene.p.fps,Math.min(1.5,Math.max(.5,renderer.w/scene.p.width)))
        if(box)batches.push({l,mat,box,tex:renderer.cache.get(l.id).depthTexture||renderer.cache.get(l.id).texture,alpha:1})
      }
    }
    const u=this.shadowProgram().use()
    renderer.boards.bind(renderer,u,null)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE)
    gl.viewport(0,0,size,size)
    gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);gl.depthMask(true);gl.clearDepth(1)
    gl.activeTexture(gl.TEXTURE0)
    for(const light of lights){
      const [base,farZ,span]=light.info
      if(base<0)continue
      gl.uniform1f(u.farZ,farZ);gl.uniform1f(u.span,span)
      gl.uniform1i(u.lampKind,light.kind)
      gl.uniform3fv(u.lampOrigin,light.P)
      gl.uniformMatrix3fv(u.lampBasis,false,transpose([...light.U,...light.V,...light.Z]))
      for(let face=0;face<(light.kind===0?6:1);face++){
        gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,this.atlas,0,base+face)
        if(face===0&&gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('显卡无法分配阴影贴图，请降低预览精度或关闭灯光投影')
        gl.clear(gl.DEPTH_BUFFER_BIT)
        gl.uniform1i(u.face,face)
        for(const {mat,l,entry,scale,box,tex,alpha,material,vertexAlpha} of batches){
          gl.uniformMatrix4fv(u.viewModel,false,mat)
          gl.uniform1i(u.isMesh,entry?1:0)
          gl.uniform1f(u.opacity,l.opacity*.01*alpha)
          gl.bindTexture(gl.TEXTURE_2D,tex)
          if(entry){
            gl.uniform4f(u.texParams,material.texRepeatU??1,material.texRepeatV??1,material.texOffsetU??0,material.texOffsetV??0)
            gl.uniform1f(u.texRotate,(material.texRotate||0)*rad)
            if(!vertexAlpha)gl.vertexAttrib4f(3,1,1,1,1)
            gl.uniform3fv(u.modelScale,scale)
            gl.bindVertexArray(entry.vao)
            gl.drawElements(gl.TRIANGLES,entry.count,gl.UNSIGNED_INT,0)
            gl.bindVertexArray(null)
          }else{
            renderer.mattes.bind(l,box,.75)
            renderer.boards.bind(renderer,u,l)
            gl.uniform2f(u.size,box.width,box.height)
            gl.uniform4f(u.mask,l.maskX,l.maskY,l.maskW*box.w/200,l.maskH*box.h/200)
            gl.uniform3f(u.maskStyle,l.mask==='rect'?1:l.mask==='ellipse'?2:0,l.feather,l.maskInvert?1:0)
            gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
          }
        }
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.disable(gl.DEPTH_TEST)
    gl.viewport(0,0,renderer.w,renderer.h)
  }
  bind(u,enabled=true){
    const gl=this.gl,lights=this.lights,n=enabled?lights.length:0
    gl.activeTexture(gl.TEXTURE14);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.gobo)
    gl.activeTexture(gl.TEXTURE15);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.atlas);gl.bindSampler(15,this.filter)
    gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D_ARRAY,this.atlas);gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(u.lightCount,n)
    if(!n)return
    const packed=(k,width=1)=>{
      const a=new Float32Array(width*8)
      for(let i=0;i<n;i++)if(width===1)a[i]=lights[i][k];else a.set(lights[i][k],width*i)
      return a
    }
    gl.uniform1iv(u.lightType,Int32Array.from(packed('kind')))
    for(const [key,name] of [['P','lightPos'],['Z','lightDir'],['U','lightU'],['V','lightV'],['color','lightColor']])
      if(u[name])gl.uniform3fv(u[name],packed(key,3))
    for(const k of ['radius','falloff','intensity','highlight','shininess','ambient']){
      const loc=u['light'+k[0].toUpperCase()+k.slice(1)]
      if(loc)gl.uniform1fv(loc,packed(k))
    }
    gl.uniform2fv(u.lightCone,packed('cone',2))
    if(u.areaSize)gl.uniform2fv(u.areaSize,packed('area',2))
    gl.uniform4fv(u.shadowInfo,packed('info',4))
    gl.uniform4fv(u.shadowSettings,packed('settings',4))
    gl.uniform4fv(u.projector,packed('projection',4))
    gl.uniform4fv(u.goboOffset,packed('offset',4))
    if(u.shadowTexel)gl.uniform2f(u.shadowTexel,1/this.size,1/this.size)
  }
  scatter(renderer,main,depthAvailable){
    if(!this.fogEnabled)return
    const gl=this.gl,w=renderer.w,h=renderer.h
    this.fog??=this.program(gl,screenVertex,fogFragment)
    this.depthFB??=gl.createFramebuffer()
    gl.activeTexture(gl.TEXTURE13)
    if(!this.depth||this.w!==w||this.h!==h){
      if(this.depth)gl.deleteTexture(this.depth)
      this.depth=gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D,this.depth)
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT32F,w,h)
      for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST)
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.depthFB)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,this.depth,0)
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE)
      this.w=w;this.h=h
    }else gl.bindTexture(gl.TEXTURE_2D,this.depth)
    if(depthAvailable){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,renderer.stages[main].fb)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,this.depthFB)
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.DEPTH_BUFFER_BIT,gl.NEAREST)
    }
    renderer.target(main)
    gl.activeTexture(gl.TEXTURE0)
    const u=this.fog.use()
    this.bind(u)
    gl.uniform1i(u.useSceneZ,depthAvailable?1:0)
    gl.uniform1i(u.steps,renderer.options.fastDraft?12:36)
    gl.uniform2f(u.resolution,this.scene.p.width,this.scene.p.height)
    gl.uniform1f(u.focal,this.scene.focal)
    gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.BLEND)
  }
  dispose(){
    this.write?.free();this.fog?.free()
    this.gl.deleteFramebuffer(this.fb)
    if(this.depthFB)this.gl.deleteFramebuffer(this.depthFB)
    if(this.depth)this.gl.deleteTexture(this.depth)
    if(this.gobo)this.gl.deleteTexture(this.gobo)
    this.gl.deleteSampler(this.filter)
    this.gl.deleteTexture(this.atlas)
  }
}
