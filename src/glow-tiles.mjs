import {program} from './gpu-program.mjs'
import {screenVertex} from './shaders.mjs'

// Every 8x8 tile carries two proofs. Red is set only if all channels of
// every texel are one. Green means all zero. Propagate each minimum over
// the full footprint of both blur kernels, including bilinear taps. The
// unknown tiles use the original 13 taps at the exact same coordinates.
const head=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D source;
out vec4 outColor;
`
const classify=head+`
void main(){
  ivec2 origin=ivec2(gl_FragCoord.xy)*8, edge=textureSize(source,0)-1;
  vec4 lo=vec4(1),hi=vec4(0);
  for(int i=0;i<8;i++)for(int j=0;j<8;j++){
    vec4 s=texelFetch(source,min(origin+ivec2(i,j),edge),0);
    lo=min(lo,s);hi=max(hi,s);
  }
  outColor=vec4(float(all(equal(lo,vec4(1)))),float(all(equal(hi,vec4(0)))),0,1);
}`
const expand=head+`
uniform int stepSize;
void main(){
  ivec2 point=ivec2(gl_FragCoord.xy), edge=textureSize(source,0)-1;
  vec2 bits=vec2(1);
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    ivec2 xy=clamp(point+ivec2(i,j)*stepSize,ivec2(0),edge);
    bits=min(bits,texelFetch(source,xy,0).rg);
  }
  outColor=vec4(bits,0,1);
}`
const blur=head+`
uniform sampler2D base;
uniform vec2 dir,res;
in vec2 uv;
vec4 at(vec2 loc){return texture(source,clamp(loc,vec2(.0002),vec2(.9998)));}
void main(){
  vec2 flags=texelFetch(base,ivec2(gl_FragCoord.xy)/8,0).rg;
  if(flags.r+flags.g>.5){outColor=vec4(flags.r);return;}
  vec2 delta=dir/res;
  vec4 b=at(uv)*.199676;
  for(int i=1;i<7;i++){
    float f=float(i);
    vec2 d=delta*f/3.;
    b+=(at(uv+d)+at(uv-d))*exp(-f*f*.125)*.199676;
  }
  outColor=b;
}`

// A 3x3 dilation step may advance at most twice the radius already proven
// plus one block. When radii grow faster, cover the gap with extra passes.
export function growSteps(reach,more){
  const result=[]
  while(more>0){
    const step=Math.min(more,reach*2+1)
    result.push(step)
    reach+=step;more-=step
  }
  return result
}

export class GlowTiles{
  constructor(renderer){
    this.r=renderer
    const gl=renderer.gl
    this.classify=program(gl,screenVertex,classify)
    this.expand=program(gl,screenVertex,expand)
    this.blur=program(gl,screenVertex,blur)
    this.buffers=[]
  }
  begin(){
    const r=this.r,{gl}=r,w=Math.ceil(r.w/8),h=Math.ceil(r.h/8)
    if(this.w!==w||this.h!==h){
      for(const entry of this.buffers)r.freeSurface(entry)
      this.buffers=[]
      this.buffers.push(r.surface(w,h,false,true))
      this.buffers.push(r.surface(w,h,false,true))
      this.w=w;this.h=h
    }
    this.reach=0
    this.idx=0
    gl.viewport(0,0,w,h)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.buffers[0].fb)
    r.sample(6);this.classify.use()
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  level(d){
    const r=this.r,{gl,p,w,h}=r
    const radius=Math.ceil((2*d*Math.max(w/p.width,h/p.height)+1.5)/8)
    gl.viewport(0,0,this.w,this.h)
    const u=this.expand.use()
    gl.activeTexture(gl.TEXTURE0)
    for(const step of growSteps(this.reach,radius)){
      gl.bindTexture(gl.TEXTURE_2D,this.buffers[this.idx].texture)
      this.idx=1-this.idx
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.buffers[this.idx].fb)
      gl.uniform1i(u.stepSize,step)
      gl.drawArrays(gl.TRIANGLES,0,3)
      this.reach+=step
    }
    gl.viewport(0,0,w,h)
    const v=this.blur.use()
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D,this.buffers[this.idx].texture)
    gl.uniform2f(v.res,p.width,p.height)
    r.target(7);r.sample(6)
    gl.uniform2f(v.dir,d,0)
    gl.drawArrays(gl.TRIANGLES,0,3)
    r.target(6);r.sample(7)
    gl.uniform2f(v.dir,0,d)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  dispose(){
    for(const entry of this.buffers)this.r.freeSurface(entry)
    this.buffers=[]
    this.blur.free();this.expand.free();this.classify.free()
  }
}

export {classify,expand,blur}
