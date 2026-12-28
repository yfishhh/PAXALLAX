import {program} from './gpu-program.mjs'
import {screenVertex} from './shaders.mjs'
import {drawCanvas} from './draw-canvas.mjs'
import {sourceSignature} from './sources.mjs'

// White type with separated glyphs has one paint operation per covered
// pixel. Ask the native font rasterizer how it paints each coverage level
// at the current opacity. Multiplying the final bitmap by alpha instead
// would alter antialiased edges. Keep both the map and samples on the GPU.
const locate=`#version 300 es
precision highp int;
precision highp float;
uniform highp sampler2D source;
flat out vec4 coord;
void main(){
  int w=textureSize(source,0).x;
  ivec2 p=ivec2(gl_VertexID%w,gl_VertexID/w);
  float a=floor(texelFetch(source,p,0).a*255.+.5);
  gl_PointSize=1.;
  gl_Position=vec4(a==0.?-2.:(a+.5)/128.-1.,0.,0.,1.);
  coord=vec4(p.x&255,p.x>>8,p.y&255,p.y>>8)/255.;
}`
const save=`#version 300 es
precision highp float;
flat in vec4 coord;
out vec4 result;
void main(){result=coord;}`
const apply=`#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D source,base,matte;
uniform float amount;
out vec4 pixel;
void main(){
  float a=texelFetch(source,ivec2(gl_FragCoord.xy),0).a;
  if(a==0.){pixel=vec4(0.);return;}
  ivec4 v=ivec4(texelFetch(base,ivec2(int(a*255.+.5),0),0)*255.+.5);
  ivec2 xy=v.xz+(v.yw<<8);
  pixel=all(equal(xy,ivec2(0)))?vec4(a*amount):texelFetch(matte,xy,0);
}`

function layout(l,canvas,box){
  const ctx=canvas.getContext('2d'),sx=canvas.width/box.width,sy=canvas.height/box.height
  const metrics=new Map()
  let above=0,below=0
  for(const row of l.text.split('\n')){
    let x=0,last=-Infinity
    for(const ch of row){
      let m=metrics.get(ch)
      if(!m){m=ctx.measureText(ch);metrics.set(ch,m)}
      const centre=x+m.width/2
      if(ch!==' '){
        if((centre-m.actualBoundingBoxLeft-last)*sx<2.5)return
        above=Math.max(above,m.actualBoundingBoxAscent)
        below=Math.max(below,m.actualBoundingBoxDescent)
        last=centre+m.actualBoundingBoxRight
      }
      x+=m.width+l.tracking
    }
  }
  if((l.leading*l.size-above-below)*sy<2.5)return
  const glyphs=[]
  let x=0
  for(const [ch,m] of metrics)if(ch!==' '){
    const half=Math.ceil(Math.max(1,m.actualBoundingBoxLeft,m.actualBoundingBoxRight)*sx)+4
    glyphs.push([ch,(x+half)/sx])
    x+=half*2
  }
  const row=Math.ceil((above+below)*sy)+12
  if(!glyphs.length||!Number.isFinite(x+row)||x>4096||row*4>2048||x*row*4>2097152)return
  const strip=drawCanvas()
  strip.width=x;strip.height=row*4
  const c=strip.getContext('2d')
  c.font=ctx.font;c.textBaseline='middle';c.textAlign='center';c.fillStyle='#fff'
  function paint(alpha){
    c.resetTransform();c.clearRect(0,0,x,row*4);c.globalAlpha=alpha
    // Include every horizontal subpixel variant of the current face.
    for(let j=0;j<4;j++){
      c.setTransform(sx,0,0,sy,j/4,Math.ceil(above*sy)+6+j*row)
      for(const [ch,position] of glyphs)c.fillText(ch,position,0)
    }
  }
  return {strip,paint}
}
export function fadeKey(l,t,left,q){
  if(l.type!=='text'||l.anim!=='none'||l.out!=='fade'||!(left<l.outDur)||!(l.outDur>0)||
    l.vertical||l.stroke||l.reveal!==100||l.physics==='glyph'||l.tracking<0||
    !/^#ffffff$/i.test(l.fill)||l.text.length<180||l.text.length>3000||
    !/^[\u0020-\u007e\n]+$/.test(l.text))return
  return sourceSignature(l,t,l.outDur,q)
}

export function linkFade(r){
  r.fadeMap??=program(r.gl,locate,save)
  r.fadeProgram??=program(r.gl,screenVertex,apply)
}
export function freeFade(r,entry){
  const data=entry.fade
  if(data){
    r.freeSurface(data.dst);r.freeSurface(data.map)
    if(data.samples)r.gl.deleteTexture(data.samples)
    entry.fade=null
  }
  entry.checkedFade=null
}
export function paintFade(r,entry,l,left,key){
  const {gl}=r,w=entry.canvas.width,h=entry.canvas.height
  if(entry.checkedFade!==key){
    freeFade(r,entry)
    entry.checkedFade=key
    entry.fade=layout(l,entry.canvas,entry.box)
  }
  const data=entry.fade
  if(!data)return false
  const exit=1-Math.max(0,left/l.outDur),amount=1-exit*exit
  if(amount>=1)return true
  if(data.amount!==amount){
    gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST)
    if(r.exposureClip)gl.disable(gl.SCISSOR_TEST)
    linkFade(r)
    try{
      if(!data.dst){
        data.dst=r.surface(w,h,false,true)
        data.map=r.surface(256,1,false,true)
        data.samples=r.texture()
        data.paint(1)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,data.strip)
        gl.viewport(0,0,256,1)
        gl.bindFramebuffer(gl.FRAMEBUFFER,data.map.fb)
        gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT)
        r.fadeMap.use()
        gl.drawArrays(gl.POINTS,0,data.strip.width*data.strip.height)
      }
      data.paint(amount<.002?0:amount)
      gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,data.samples)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,data.strip)
      gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,data.map.texture)
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,entry.texture)
      gl.viewport(0,0,w,h)
      gl.bindFramebuffer(gl.FRAMEBUFFER,data.dst.fb)
      const u=r.fadeProgram.use()
      gl.uniform1f(u.amount,amount)
      gl.drawArrays(gl.TRIANGLES,0,3)
      data.amount=amount
    }finally{
      gl.activeTexture(gl.TEXTURE0)
      gl.viewport(0,0,r.w,r.h)
      if(r.exposureClip)gl.enable(gl.SCISSOR_TEST)
    }
  }
  gl.bindTexture(gl.TEXTURE_2D,data.dst.texture)
  return true
}
