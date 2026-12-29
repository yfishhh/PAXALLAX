import {program} from './gpu-program.mjs'
import {screenVertex} from './shaders.mjs'
import {drawCanvas} from './draw-canvas.mjs'
import {sourceSignature} from './sources.mjs'

import {locate,save,apply,coverage} from './title-fade-shaders.mjs'

function layout(l,canvas,box,native){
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
  if(l.text.includes('\n')&&(l.leading*l.size-above-below)*sy<2.5)return
  if(native)return {}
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
export function fadeKey(l,t,left,q,native=false){
  if(l.type!=='text'||l.pathFollow||l.letterIds||l.anim!=='none'||l.out!=='fade'||!(left<l.outDur)||!(l.outDur>0)||
    l.vertical||l.stroke||l.reveal!==100||l.physics==='glyph'||l.tracking<0||
    !native&&(!/^#ffffff$/i.test(l.fill)||l.text.length<180)||l.text.length>3000)return
  const supported=native?/^[\u0020-\u007e\u3000-\u30ff\u3400-\u9fff\uff01-\uff60\n]+$/:/^[\u0020-\u007e\n]+$/
  if(!supported.test(l.text))return
  return sourceSignature(l,t,l.outDur,q)
}

export function linkFade(r){
  if(!r.gl.nativeProgram)r.fadeMap??=program(r.gl,locate,save)
  r.fadeProgram??=program(r.gl,screenVertex,r.gl.nativeProgram?coverage:apply)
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
    entry.fade=layout(l,entry.canvas,entry.box,!!gl.nativeProgram)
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
      // The native path reuses premultiplied color and coverage for
      // each disjoint glyph across all original shutter samples.
      if(gl.nativeProgram)data.dst??=r.surface(w,h,false,true)
      else{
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
      }
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,entry.texture)
      gl.viewport(0,0,w,h)
      gl.bindFramebuffer(gl.FRAMEBUFFER,data.dst.fb)
      const u=r.fadeProgram.use()
      gl.uniform1f(u.amount,gl.nativeProgram&&amount<.002?0:amount)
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
