import {readRepeat,repeatInstances} from './repeater.mjs'

// The first repeater on a plane works before projection and canvas clipping.
// All instances share the original layer's texture, board, mask and lights.
export const instanceVertex=`
layout(location=4) in vec4 instanceX;
layout(location=5) in vec4 instanceY;
layout(location=6) in vec2 corner;
flat out float copyOpacity;
vec2 transformCopy(vec2 point){
  copyOpacity=instanceX.w;
  return vec2(dot(instanceX.xyz,vec3(point,1.)),dot(instanceY.xyz,vec3(point,1.)));
}`

// Repeating an effect result, a model or an adjustment operates on the last
// composited plate, so stack order is meaningful and repeaters can be nested.
const vertex=`#version 300 es
precision highp float;
${instanceVertex}
uniform vec2 resolution;
out vec2 uv;
void main(){
  uv=corner;
  vec2 p=transformCopy((corner-.5)*resolution);
  gl_Position=vec4(2.*p/resolution,0.,1.);
}`
const fragment=`#version 300 es
precision highp float;
in vec2 uv;
flat in float copyOpacity;
uniform sampler2D image;
out vec4 outColor;
void main(){outColor=texture(image,uv)*copyOpacity;}`

export class RepeaterDraw{
  constructor(gl,program){
    this.gl=gl
    this.program=program
    this.vao=gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    this.quad=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,this.quad)
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW)
    gl.enableVertexAttribArray(6);gl.vertexAttribPointer(6,2,gl.FLOAT,false,0,0)
    this.buffer=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer)
    for(const i of [4,5]){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,(i-4)*16)
      gl.vertexAttribDivisor(i,1)
    }
    gl.bindVertexArray(null)
    gl.bindBuffer(gl.ARRAY_BUFFER,null)
  }
  draw(l,item,x,y,plane,vertices=0){
    const gl=this.gl,data=repeatInstances(readRepeat(l,item),x,y)
    if(!data.length)return
    if(plane)gl.uniform1i(plane.hasRepeater,1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer)
    try{
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STREAM_DRAW)
      gl.drawArraysInstanced(vertices?gl.TRIANGLES:gl.TRIANGLE_STRIP,0,vertices||4,data.length/8)
    }finally{
      gl.bindVertexArray(null)
      gl.bindBuffer(gl.ARRAY_BUFFER,null)
      gl.disable(gl.BLEND)
      if(plane)gl.uniform1i(plane.hasRepeater,0)
    }
  }
  plate(engine,from,to,l,item,scene){
    const gl=this.gl,p=engine.p
    this.plateShader??=this.program(gl,vertex,fragment)
    const u=this.plateShader.use()
    engine.target(to,true);engine.sample(from)
    gl.uniform2f(u.resolution,p.width,p.height)
    gl.uniform1i(u.image,0)
    let x=0,y=0
    if(l.type!=='adjust'&&scene){
      const point=scene.info(l).project(l.ax||0,l.ay||0)
      x=point[0]-p.width/2;y=point[1]-p.height/2
    }
    this.draw(l,item,x,y)
    return to
  }
  dispose(){
    const gl=this.gl
    this.plateShader?.free()
    gl.deleteBuffer(this.quad);gl.deleteBuffer(this.buffer);gl.deleteVertexArray(this.vao)
  }
}

export {vertex,fragment}
