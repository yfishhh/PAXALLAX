import {program} from './gpu-program.mjs'
import {screenVertex} from './shaders.mjs'

// One RGBA8 read contains four neighbouring output bytes. Y takes the
// first H rows, followed by H/2 rows of interleaved U,V pairs. Use the
// post-fit, post-supersample surface, never a preview or a cached plate.
const fragment=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D source;
uniform int height;
out vec4 outColor;
uvec3 rgb(ivec2 p){return uvec3(texelFetch(source,p,0).rgb*255.+.5);}
uint weighted(uvec3 s){return 2126u*s.r+7152u*s.g+722u*s.b;}
uint luma(ivec2 p){return 16u+(219u*weighted(rgb(p))+1275000u)/2550000u;}
uvec2 chroma(ivec2 p){
  // Four source samples per chroma pair. All intermediate values fit uint.
  // Add the positive centre before subtracting luma to avoid signed rounding.
  uvec3 sum=rgb(p)+rgb(p+ivec2(1,0))+rgb(p+ivec2(0,1))+rgb(p+ivec2(1,1));
  const uvec2 denom=uvec2(9278u,7874u)*1020u;
  return (128u*denom+1120000u*sum.br-112u*weighted(sum)+denom/2u)/denom;
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  p.x*=4;
  uvec4 code;
  if(p.y<height){
    code=uvec4(luma(p),luma(p+ivec2(1,0)),luma(p+ivec2(2,0)),luma(p+ivec2(3,0)));
  }else{
    p.y=(p.y-height)*2;
    code=uvec4(chroma(p),chroma(p+ivec2(2,0)));
  }
  outColor=vec4(code)/255.;
}`

export function prepareNV12(renderer,width,height){
  const gl=renderer.gl
  // Narrow custom sizes can still use the encoder's RGBA input path.
  if(width%4||height%2||width<=0||height<=0)return null
  const w=width/4,h=height*1.5
  if(Math.max(w,h)>gl.getParameter(gl.MAX_TEXTURE_SIZE))return null
  let target,shader
  try{
    shader=program(gl,screenVertex,fragment)
    shader.use()
    target=renderer.surface(w,h,false)
    if(gl.getError()||gl.isContextLost())throw Error('NV12')
  }catch{
    shader?.free();renderer.freeSurface(target)
    if(!gl.isContextLost())gl.getError()
    return null
  }
  return {
    bytes:w*h*4,
    draw(){
      const src=renderer.outputSurface(width,height)
      gl.bindFramebuffer(gl.FRAMEBUFFER,target.fb)
      gl.viewport(0,0,w,h)
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,src.texture)
      const u=shader.use()
      gl.uniform1i(u.source,0);gl.uniform1i(u.height,height)
      gl.drawArrays(gl.TRIANGLES,0,3)
      gl.viewport(0,0,renderer.w,renderer.h)
    },
    read(buffer){renderer.readSurface(target,buffer)},
    dispose(){shader.free();renderer.freeSurface(target)}
  }
}

