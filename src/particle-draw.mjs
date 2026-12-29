import {spreadOf} from './particles.mjs'
import {maxParticles} from './particle-spec.mjs'
import {measure} from './particle-field.mjs'
import {clamp} from './math.mjs'

// Each instance covers the swept sprite with an oriented quad. The fill
// cost of a long, thin, diagonal streak stays proportional to its area.
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec4 geometry;
layout(location=1) in vec4 appearance;
layout(location=2) in vec4 localXY;
layout(location=3) in vec2 trail;
uniform vec2 resolution;
uniform float pixel,glow;
out vec2 offset;
flat out vec4 data;
flat out vec4 style;
flat out vec2 local,tail;
void main(){
  float r=geometry.z, blur=geometry.w, shape=appearance.y;
  float radius=r*(localXY.w+2.7*glow)+blur+pixel;
  vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  float span=length(trail);
  vec2 along=span>.001?trail/span:vec2(1.,0.);
  offset=along*(corner.x*(radius+span*.5))+vec2(-along.y,along.x)*corner.y*radius+trail*.5;
  gl_Position=vec4((geometry.xy+offset)*2./resolution-1.,0.,1.);
  data=vec4(r,blur,appearance.x,shape);
  vec2 rot=shape==6.&&span>.001?along:vec2(cos(appearance.z),sin(appearance.z));
  style=vec4(rot,appearance.w,localXY.z);
  local=localXY.xy;
  tail=trail;
}`
const fragment=`#version 300 es
precision highp float;
uniform sampler2D matte,sprite;
uniform vec2 bounds,spriteSize;
uniform vec3 tint,endTint;
uniform float pixel,glow;
in vec2 offset;
flat in vec4 data;
flat in vec4 style;
flat in vec2 local,tail;
out vec4 outColor;
void main(){
  float r=max(data.x,.00001),blur=data.y,kind=data.w;
  float phase=clamp(dot(offset,tail)/max(dot(tail,tail),.0001),0.,1.);
  vec2 p=mat2(style.x,-style.y,style.y,style.x)*(offset-tail*phase);
  vec2 q=abs(p);
  float d=length(q)-.75*r;
  float width=max(pixel*.6,blur);
  vec3 color=mix(tint,endTint,style.w);
  float texAlpha=1.;
  if(kind==1.){
    float h=2.2*r;
    d=(sqrt(q.x)+sqrt(q.y)-sqrt(h))*sqrt(h)*.65;
  }else if(kind==2.)d=length(q*vec2(.74/1.7,1.))-.74*r;
  else if(kind==3.){d=length(q)-r*.61;width=max(1.39*r,width);}
  else if(kind==4.)d=abs(length(q)-r*.76)-.14*r;
  else if(kind==5.)d=(q.x*1.8+q.y-r*1.32)*.49;
  else if(kind==6.)d=length(vec2(max(0.,q.x-1.65*r),q.y))-.43*r;
  else if(kind==7.)d=max(q.x-1.1*r,q.y-.55*r);
  else if(kind==8.){
    vec2 arm=vec2(max(q.x,.5*q.x+.8660254*q.y),min(q.y,abs(.8660254*q.x-.5*q.y)));
    d=max(arm.x-r*1.4,min(arm.y,abs(arm.x-.69*r-arm.y)*.68)-.105*r);
    d=max(d,arm.y-.4*r);
  }else if(kind==9.){
    float a=mod(atan(q.x,-p.y)+.6283185,1.256637)-.6283185;
    d=length(q)*(.38*cos(a)+.924*abs(sin(a)))-.5*r;
  }else if(kind==10.){
    vec2 uv=.5+p/(2.*r*spriteSize);
    vec4 tex=texture(sprite,clamp(uv,.001,.999));
    color*=tex.rgb;texAlpha=tex.a;
    d=max(q.x-r*spriteSize.x,q.y-r*spriteSize.y);
  }
  float coverage=1.-smoothstep(-width,width,d);
  if(glow>.0)coverage+=.48*glow*(1.-coverage)*exp(-max(d,0.)*3./max(pixel,r*glow));
  float energy=min(1.,(r*r)/(max(pixel*.6,blur)*max(pixel*.6,blur)+.000001));
  vec2 uv=.5+(local+offset*style.z)/bounds;
  float a=data.z*coverage*energy*texAlpha*texture(matte,uv).a*(1.-phase*.88);
  outColor=vec4(color*a,a);
}`

export class ParticleDraw{
  constructor(gl,program){
    this.gl=gl
    this.shader=program(gl,vertex,fragment)
    this.vao=gl.createVertexArray()
    this.buffer=gl.createBuffer()
    this.data=new Float32Array(maxParticles*14)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER,this.data.byteLength,gl.DYNAMIC_DRAW)
    for(let i=0;i<4;i++){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,i===3?2:4,gl.FLOAT,false,56,i*16)
      gl.vertexAttribDivisor(i,1)
    }
    gl.bindVertexArray(null)
    gl.bindBuffer(gl.ARRAY_BUFFER,null)
  }
  draw(l,p,width,color,mattes,endTint,texture,sprite){
    if(!l.dots.length)return
    const {gl,data}=this,u=this.shader.use()
    let k=0
    for(const a of l.dots){
      data[k++]=a.cx;data[k++]=a.cy;data[k++]=a.radius;data[k++]=a.blur
      data[k++]=a.alpha;data[k++]=a.shape===10&&!sprite?0:a.shape;data[k++]=a.angle;data[k++]=a.r/a.radius
      data[k++]=a.x;data[k++]=a.y;data[k++]=a.mix;data[k++]=measure[a.shape]
      data[k++]=a.tailX;data[k++]=a.tailY
    }
    const [x,y]=spreadOf(l),w=Math.max(1,x),h=Math.max(1,y)
    mattes.bind(l,{width:w,height:h},Math.min(2,Math.max(.5,width/p.width)))
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.uniform1i(u.sprite,0)
    const a=sprite?.naturalWidth||sprite?.width||1,b=sprite?.naturalHeight||sprite?.height||1
    gl.uniform2f(u.spriteSize,a/Math.max(a,b),b/Math.max(a,b))
    gl.uniform2f(u.bounds,w,h)
    gl.uniform3fv(u.tint,color)
    gl.uniform3fv(u.endTint,endTint)
    gl.uniform1f(u.glow,clamp(l.pGlow||0,0,100)*.01)
    gl.uniform2f(u.resolution,p.width,p.height)
    gl.uniform1f(u.pixel,p.width/width)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer)
    gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,k)
    gl.enable(gl.BLEND)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,l.dots.length)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
    gl.bindBuffer(gl.ARRAY_BUFFER,null)
  }
  dispose(){
    this.gl.deleteBuffer(this.buffer)
    this.gl.deleteVertexArray(this.vao)
    this.shader.free()
  }
}

export {vertex,fragment}
