import {clamp} from './math.mjs'
import {gradeCurveTable,curveWidth,hueDegrees,windowModes} from './grade.mjs'
import {unpackCube,cubeText} from './grade-lut.mjs'
import {gradeFragment} from './grade-shader.mjs'
import {screenVertex} from './shaders.mjs'

function table(gl,target){
  const texture=gl.createTexture()
  gl.bindTexture(target,texture)
  for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(target,p,target===gl.TEXTURE_3D?gl.NEAREST:gl.LINEAR)
  for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(target,p,gl.CLAMP_TO_EDGE)
  return texture
}
function upload3D(gl,n,values){
  const premul=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
  try{gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA32F,n,n,n,0,gl.RGBA,gl.FLOAT,values)}
  finally{gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul)}
}
function wheel([x,y,l]){
  const a=x*.0036,b=y*.0036
  const r=a,g=-.5*a+.8660254*b,blue=-.5*a-.8660254*b
  const offset=.2126*r+.7152*g+.0722*blue
  return [r-offset,g-offset,blue-offset,l*.01]
}

export class GradePass {
  constructor(gl,program){
    this.gl=gl
    this.shader=program(gl,screenVertex,gradeFragment)
    gl.activeTexture(gl.TEXTURE1)
    this.curve=table(gl,gl.TEXTURE_2D)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,1,1,0,gl.RGBA,gl.FLOAT,new Float32Array([0,0,0,1]))
    gl.activeTexture(gl.TEXTURE2)
    this.cube=table(gl,gl.TEXTURE_3D)
    upload3D(gl,1,new Float32Array([0,0,0,1]))
    gl.activeTexture(gl.TEXTURE0)
  }
  draw(g,amount,width,height,time,showKey=false,order=0,byte=0){
    const {gl}=this,u=this.shader.use()
    const curve=g.curves.some(c=>c.length!==2||c[0][1]!==0||c[1][1]!==1)
    const bands=g.bands.some(row=>row.some(v=>v!==0))
    const relations=g.relations.some(row=>row.some(pair=>pair[1]!==.5))
    const mixer=g.channels.some((row,i)=>row.some((v,j)=>v!==(i===j?100:0)))
    const window=order?0:windowModes.indexOf(g.windowMode)
    const tone=[g.exposure,g.warmth,g.tint,g.contrast,g.highlights,g.shadows,g.whites,g.blacks,g.vibrance,g.saturation,g.fade].some(Boolean)||g.wheels.some(w=>w.some(Boolean))
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.curve)
    if(curve||relations){
      const key=JSON.stringify([g.curves,g.relations])
      if(key!==this.curveKey){
        // All four channels are independent numeric curves. Image upload
        // premultiplication would scale RGB by the saturation curve in A.
        const premul=gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
        try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,curveWidth,2,0,gl.RGBA,gl.FLOAT,gradeCurveTable(g.curves,g.relations))}
        finally{gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul)}
        this.curveKey=key
      }
    }
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_3D,this.cube)
    if(g.lut){
      const {size,min,max}=g.lut
      if(g.lut.data!==this.lastLut?.data||g.lut.lo!==this.lastLut.lo||g.lut.hi!==this.lastLut.hi){
        upload3D(gl,size,unpackCube(g.lut))
        this.lastLut=g.lut
      }
      gl.uniform3fv(u.domainMin,min);gl.uniform3fv(u.domainMax,max)
      gl.uniform1f(u.lutSize,size)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(u.curveMap,1);gl.uniform1i(u.palette,2);gl.uniform1i(u.sourceFrame,0)
    gl.uniform1i(u.cubeOrder,order);gl.uniform1i(u.bakeByte,byte)
    gl.uniform1i(u.useCurve,curve);gl.uniform1i(u.useTone,tone);gl.uniform1i(u.useBands,bands)
    gl.uniform1i(u.useRelations,relations)
    gl.uniform1i(u.useMixer,mixer)
    if(mixer)gl.uniform4fv(u.mixer,g.channels.flat().map(x=>x*.01))
    gl.uniform4f(u.gradient,g.mapMix*.01,g.mapMid*.01,g.mapLuma*.01,g.keepLuma?1:0)
    if(g.mapMix)gl.uniform4fv(u.mapInk,g.mapColors.flatMap(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).concat(1)))
    gl.uniform1i(u.showKey,showKey&&(g.isolate||window>0))
    gl.uniform4f(u.winStyle,window,g.winTurn*Math.PI/180,g.winSoft*.01,g.invertWindow?1:0)
    if(window>0)gl.uniform4f(u.winRect,g.winX*.01,g.winY*.01,g.winW*.005,g.winH*.005)
    gl.uniform2f(u.halation,g.halation*.01,g.halationHue)
    gl.uniform1f(u.lutStrength,g.lut?g.lutMix*.01:0)
    gl.uniform1f(u.amount,clamp(amount,0,100)*.01)
    gl.uniform2f(u.resolution,width,height);gl.uniform1f(u.seconds,time)
    gl.uniform4f(u.primary,g.exposure/2.2,g.warmth*.01,g.tint*.01,g.contrast*.01)
    gl.uniform4f(u.range,g.pivot*.01,g.fade*.01,0,0)
    gl.uniform4f(u.tone,g.highlights*.01,g.shadows*.01,g.whites*.01,g.blacks*.01)
    gl.uniform4f(u.chroma,g.saturation*.01,g.vibrance*.01,0,0)
    gl.uniform4fv(u.wheel,g.wheels.flatMap(wheel))
    gl.uniform2f(u.wheelBlend,g.balance*.01,g.overlap*.01)
    gl.uniform4fv(u.bands,g.bands.flatMap(([h,s,l],i)=>[h,s*.01,l*.01,hueDegrees[i]]))
    gl.uniform4f(u.pick,g.keyHue,g.keyWidth,g.keySoft*.01,g.isolate?1:0)
    gl.uniform4f(u.pickRange,g.satMin*.01,g.lumMin*.01,g.lumMax*.01,g.invertKey?1:0)
    gl.uniform4f(u.textureStyle,g.detail*.01,g.diffusion*.01,g.bloom*.01,g.threshold*.01)
    gl.uniform4f(u.edge,g.radius,g.vignette*.01,g.reach*.01,g.feather*.01)
    gl.uniform4f(u.grit,g.grain*.01,g.grainSize,g.grainColor*.01,0)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  apply(engine,l,from,to){
    engine.target(to);engine.sample(from)
    this.draw(l.grade,l.gradeMix??100,engine.p.width,engine.p.height,engine.time,engine.options.gradeKey===l.id)
    return to
  }
  // Render thumbnails using the exact shader on a small downsample of the
  // current composition, without re-evaluating the entire scene per tile.
  thumb(engine,base,g,output,w,h){
    const {gl}=this
    gl.activeTexture(gl.TEXTURE0)
    if(!this.mini||this.mini.w!==w||this.mini.h!==h){
      if(this.mini)engine.freeSurface(this.mini)
      this.mini={...engine.surface(w,h,false),w,h}
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.mini.fb)
    gl.viewport(0,0,w,h)
    this.baseTex??=engine.texture()
    gl.bindTexture(gl.TEXTURE_2D,this.baseTex)
    if(base!==this.baseImage){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,base)
      this.baseImage=base
    }
    this.draw(g,100,engine.p.width,engine.p.height,engine.time)
    const bytes=new Uint8Array(w*h*4)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
    output.width=w;output.height=h
    output.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer),w,h),0,0)
  }
  bake(engine,g,mix,size=33){
    const {gl}=this,w=size*size,h=size,surface=engine.surface(w,h,false),dithering=gl.isEnabled(gl.DITHER)
    try{
      gl.disable(gl.DITHER)
      gl.bindFramebuffer(gl.FRAMEBUFFER,surface.fb)
      gl.viewport(0,0,w,h)
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,engine.white)
      const words=new Float32Array(w*h*4),bytes=new Uint8Array(words.length)
      for(const byte of [1,0]){
        this.draw(g,mix,w,h,0,false,size,byte)
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
        for(let i=0;i<words.length;i++)words[i]+=bytes[i]*(byte?256:1)/65535
      }
      if(gl.getError())throw Error('无法生成 LUT，请确认显卡可用')
      return cubeText(words,size,g.name)
    }finally{
      if(dithering)gl.enable(gl.DITHER)
      engine.freeSurface(surface)
      gl.viewport(0,0,engine.w,engine.h)
    }
  }
  dispose(){
    const {gl}=this
    this.shader.free()
    gl.deleteTexture(this.curve);gl.deleteTexture(this.cube)
    if(this.baseTex)gl.deleteTexture(this.baseTex)
    if(this.mini){gl.deleteTexture(this.mini.texture);gl.deleteFramebuffer(this.mini.fb)}
  }
}
