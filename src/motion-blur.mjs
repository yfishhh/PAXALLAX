import {activeMattes} from './track-matte.mjs'
import {sceneItem} from './presentation-layers.mjs'
// Exposure is measured in fractions of a frame. Sample midpoints so the
// centre of the exposure stays on the time indicator at every quality.
export const shutterAngles=[45,90,180,270,360]
export const sampleCounts=[4,8,16,32]
export const defaults={shutterAngle:180,blurSamples:16}
export function exposureTimes(frame,angle,n){
  return Array.from({length:n},(_,i)=>frame+((i+.5)/n-.5)*angle/360)
}

export function sampleCount(p,scene,playing){
  const active=scene.order.filter(l=>l.type!=='adjust'&&l.motionBlur===true)
  if(!active.length)return 1
  const f=scene.f,ids=new Set(active.map(l=>l.id))
  for(const l of scene.candidates||scene.layers)if(l.matteSource&&(ids.has(l.id)||l.type==='adjust'&&l.start<=f&&f<l.end&&!l.hidden))for(const m of activeMattes(l))ids.add(m.id)
  if(scene.camera&&active.some(l=>l.three)){
    ids.add(scene.camera.id)
    if(scene.camera.nodeMode==='two'&&scene.camera.target)ids.add(scene.camera.target)
  }
  const n=playing?4:p.blurSamples||defaults.blurSamples
  for(const id of ids){
    const l=sceneItem(scene,id)
    if(!l)continue
    if(l.parent)ids.add(l.parent)
    if(l.matteSource)for(const m of activeMattes(l))ids.add(m.id)
    if(l._poseFrame!=null)continue
    if(l.expr&&Object.values(l.expr).some(Boolean))return n
    if(l.links?.length||l.pathFollow||l.type==='camera'&&(l.breathing||l.handheld||l.shakeAmount||l.focusTarget||l.railEase)||l.musicDrive||l.puppet?.enabled||l.physics==='layer'||Object.values(l.k).some(keys=>keys.length>1&&keys[0].f<=f&&keys.at(-1).f>=f))return n
    if(l.type==='particles')return n
    if(l.type==='text'&&(l.physics==='glyph'||['wave','swing','float','tremor','heartbeat'].includes(l.anim)||
      l.anim!=='none'&&f-.5-l.origin<l.animDur*p.fps||l.out!=='none'&&l.end-f-.5<l.outDur*p.fps))return n
  }
  return 1
}

// Alternating RGBA16UI attachments hold exact sums of premultiplied RGBA8.
// No float-blend extension is required. A static pixel survives unchanged.
const addFragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D previous;
uniform sampler2D source;
uniform bool first;
uniform highp ivec2 origin;
layout(location=0) out uvec4 result;
void main(){
  ivec2 xy=ivec2(gl_FragCoord.xy);
  uvec4 prior=first?uvec4(0u):texelFetch(previous,xy,0);
  result=prior+uvec4(texelFetch(source,xy+origin,0)*255.+.5);
}`
// Keep all 8 bits of each color component through every shutter tap.
// Reading and writing the 16-bit running sum once per four poses avoids
// three full-screen read/modify/write passes per group. The original
// RGBA8 attachments are rotated, never copied or resampled.
const fourFragment=`#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D previous;
uniform sampler2D source,tap0,tap1,tap2;
uniform bool first;
layout(location=0) out uvec4 result;
void main(){
  ivec2 xy=ivec2(gl_FragCoord.xy);
  uvec4 prior=first?uvec4(0u):texelFetch(previous,xy,0);
  result=prior+uvec4(texelFetch(tap0,xy,0)*255.+.5)
    +uvec4(texelFetch(tap1,xy,0)*255.+.5)
    +uvec4(texelFetch(tap2,xy,0)*255.+.5)
    +uvec4(texelFetch(source,xy,0)*255.+.5);
}`
const resolveFragment=`#version 300 es
precision highp float;
uniform highp usampler2D previous;
uniform float denom;
uniform highp ivec2 origin;
out vec4 result;
void main(){
  result=vec4(texelFetch(previous,ivec2(gl_FragCoord.xy)-origin,0))/denom;
}`
export class Exposure{
  constructor(gl,program,vertex){
    this.gl=gl
    this.add=program(gl,vertex,addFragment)
    this.groupProgram=()=>this.four??=program(gl,vertex,fourFragment)
    this.resolve=program(gl,vertex,resolveFragment)
    this.sums=[]
  }
  resize(width,height,allocations,rect){
    // Allocate sums for the visible union only. Snap capacities up in
    // blocks and never shrink them while a shot moves across one canvas.
    // Coordinates are still integer texels at full resolution.
    this.rect=rect
    const reuse=this.fullWidth===width&&this.fullHeight===height
    this.fullWidth=width;this.fullHeight=height
    if(rect){
      const span=(size,live,old)=>reuse&&live<=old?old:
        Math.min(size,Math.ceil(Math.max(live*1.12,reuse?old*1.35:0)/128)*128)
      width=span(width,rect[2],this.width)
      height=span(height,rect[3],this.height)
    }
    if(this.width===width&&this.height===height)return
    const gl=this.gl
    gl.activeTexture(gl.TEXTURE0)
    for(let i=0;i<2;i++){
      const dst=this.sums[i]??={fb:gl.createFramebuffer(),texture:gl.createTexture()}
      gl.bindTexture(gl.TEXTURE_2D,dst.texture)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16UI,width,height,0,gl.RGBA_INTEGER,gl.UNSIGNED_SHORT,null)
      gl.bindFramebuffer(gl.FRAMEBUFFER,dst.fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,dst.texture,0)
      if(allocations)allocations.touched=true
      else if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('运动模糊缓冲区创建失败，请降低分辨率或关闭运动模糊')
    }
    this.width=width;this.height=height
  }
  collectFour(renderer,i){
    const lane=i%4
    if(lane<3){
      // Slots 23 and 24..26 may still hold static effects and glow.
      const slot=27+lane,{stages,output}=renderer
      const spare=stages[slot]
      stages[slot]=stages[output]
      stages[output]=spare
      return
    }
    const gl=this.gl,u=this.groupProgram().use(),dst=(i>>2)&1
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.sums[dst].fb)
    gl.uniform1i(u.first,i===3?1:0)
    gl.uniform1i(u.previous,1)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D,this.sums[1-dst].texture)
    renderer.sample(renderer.output)
    gl.uniform1i(u.tap0,2);renderer.sample(27,2)
    gl.uniform1i(u.tap1,3);renderer.sample(28,3)
    gl.uniform1i(u.tap2,4);renderer.sample(29,4)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  collect(renderer,i){
    const gl=this.gl,u=this.add.use()
    gl.disable(gl.BLEND)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.sums[i%2].fb)
    const rect=this.rect
    gl.uniform2i(u.origin,rect?.[0]||0,rect?.[1]||0)
    if(rect){
      gl.scissor(0,0,rect[2],rect[3])
      gl.viewport(0,0,rect[2],rect[3])
    }
    gl.uniform1i(u.first,i===0?1:0)
    gl.uniform1i(u.previous,1)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D,this.sums[1-i%2].texture)
    renderer.sample(renderer.output)
    gl.drawArrays(gl.TRIANGLES,0,3)
    if(rect){
      gl.viewport(0,0,renderer.w,renderer.h)
      gl.scissor(...rect)
    }
  }
  finish(renderer,n,four=false){
    const gl=this.gl,u=this.resolve.use()
    renderer.target(0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D,this.sums[((four?n/4:n)-1)%2].texture)
    gl.uniform2i(u.origin,this.rect?.[0]||0,this.rect?.[1]||0)
    gl.uniform1f(u.denom,255*n)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.bindTexture(gl.TEXTURE_2D,null)
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,null)
    gl.activeTexture(gl.TEXTURE0)
    renderer.output=0
  }
  dispose(){
    const gl=this.gl
    for(const dst of this.sums){gl.deleteFramebuffer(dst.fb);gl.deleteTexture(dst.texture)}
    this.sums=[]
    this.add.free();this.four?.free();this.resolve.free()
  }
}

export {addFragment,fourFragment,resolveFragment}
