import {program} from '../gpu-program.mjs'
import {screenVertex} from '../shaders.mjs'

// A single bilinear sample per aperture tap aliases fine textures. Build
// half-resolution premultiplied colour and depth moments together. The
// moments prevent the filtered colour from crossing a depth discontinuity.
// The two short pyramids cost at most two bytes per full-resolution pixel.
const prefilter=`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
uniform sampler2D source,base;
layout(location=0) out vec4 color;
layout(location=1) out vec2 depthStats;
void main(){
  vec2 offset=.5/vec2(textureSize(base,0));
  vec4 sum=vec4(0.);
  vec2 stats=vec2(0.);
  for(int i=0;i<4;++i){
    vec2 point=uv+offset*vec2((i&1)==0?-1.:1.,(i&2)==0?-1.:1.);
    sum+=texture(source,point);
    float z=dot(texture(base,point).rg,vec2(65280.,255.))/65535.;
    stats+=vec2(z,z*z);
  }
  color=sum*.25;
  depthStats=stats*.25;
}`

export class LensSamples{
  constructor(gl,w,h){
    this.gl=gl
    this.w=Math.ceil(w/2);this.h=Math.ceil(h/2)
    const levels=Math.min(5,Math.floor(Math.log2(Math.max(this.w,this.h)))+1)
    this.textures=[]
    try{
      this.fb=gl.createFramebuffer()
      if(!this.fb)throw Error('无法分配显存，请降低分辨率')
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb)
      for(const [i,format] of [gl.RGBA8,gl.RG8].entries()){
        const tex=gl.createTexture()
        if(!tex)throw Error('无法分配显存，请降低分辨率')
        this.textures.push(tex)
        gl.activeTexture(gl.TEXTURE2+i)
        gl.bindTexture(gl.TEXTURE_2D,tex)
        gl.texStorage2D(gl.TEXTURE_2D,levels,format,this.w,this.h)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAX_LEVEL,levels-1)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
        for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0+i,gl.TEXTURE_2D,tex,0)
      }
      gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1])
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('无法分配显存，请降低分辨率')
      this.program=program(gl,screenVertex,prefilter)
    }catch(e){this.dispose();throw e}
  }
  prepare(field){
    const {gl}=this,update=this.field!==field
    if(update){
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb)
      gl.viewport(0,0,this.w,this.h)
      this.program.use()
      gl.drawArrays(gl.TRIANGLES,0,3)
      gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      this.field=field
    }
    for(let i=0;i<2;i++){
      gl.activeTexture(gl.TEXTURE2+i)
      gl.bindTexture(gl.TEXTURE_2D,this.textures[i])
      if(update)gl.generateMipmap(gl.TEXTURE_2D)
    }
  }
  dispose(){
    this.program?.free()
    if(this.fb)this.gl.deleteFramebuffer(this.fb)
    for(const tex of this.textures)this.gl.deleteTexture(tex)
    this.field=null
  }
}

export {prefilter}
