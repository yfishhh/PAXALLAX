import {drawCanvas} from './draw-canvas.mjs'
import {clamp} from './math.mjs'
import {segments,maskData,screenMasks} from './mask-path.mjs'
function reset(canvas,w,h){
  if(canvas.width!==w)canvas.width=w
  if(canvas.height!==h)canvas.height=h
  const c=canvas.getContext('2d')
  c.resetTransform();c.filter='none';c.globalAlpha=1;c.globalCompositeOperation='source-over'
  c.clearRect(0,0,w,h)
  c.fillStyle=c.strokeStyle='#fff'
  return c
}
// Work in unprojected pixels. A UV mask is sampled on the same plane as the
// source. Adjustment layers instead use the output image's screen-space UVs.
export class MaskTextures{
  constructor(gl){
    this.gl=gl;this.textures=new Map()
    this.output=drawCanvas();this.shape=drawCanvas();this.filtered=drawCanvas()
    this.white=this.create()
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]))
  }
  create(){
    const gl=this.gl,t=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,t)
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR)
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
    return t
  }
  bind(l,box,quality=1,scene=null){
    const screen=screenMasks(l)
    const gl=this.gl,masks=screen===!!scene?l?.masks?.filter(m=>m.enabled)||[]:[]
    gl.activeTexture(gl.TEXTURE2)
    if(!masks.length){gl.bindTexture(gl.TEXTURE_2D,this.white);gl.activeTexture(gl.TEXTURE0);return}
    let entry=this.textures.get(l.id)
    if(!entry){entry={texture:this.create()};this.textures.set(l.id,entry)}
    entry.used=true
    gl.bindTexture(gl.TEXTURE_2D,entry.texture)
    const data=masks.map(m=>maskData(l,m,scene)),sig=JSON.stringify([box.width,box.height,quality,data])
    if(entry.sig!==sig){
      const q=Math.min(quality,4096/Math.max(1,box.width,box.height))
      const w=Math.max(1,Math.round(box.width*q)),h=Math.max(1,Math.round(box.height*q))
      this.paint(w,h,box,data)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,this.output)
      entry.sig=sig
    }
    gl.activeTexture(gl.TEXTURE0)
  }
  paint(w,h,box,data){
    const mix=reset(this.output,w,h)
    const qx=w/Math.max(.01,box.width),qy=h/Math.max(.01,box.height)
    for(const [i,[mode,invert,path,feather,opacity,expand,x,y]] of data.entries()){
      const blur=clamp(feather*Math.min(qx,qy)*.5,0,350)
      const margin=Math.min(Math.ceil(blur*3)+2,820)
      const c=reset(this.shape,w+2*margin,h+2*margin)
      c.setTransform(qx,0,0,qy,margin+w/2+x*qx,margin+h/2+y*qy)
      c.beginPath();c.moveTo(path[0],path[1])
      for(const [,a,b,d] of segments(path))c.bezierCurveTo(...a,...b,...d)
      c.closePath();c.fill('evenodd')
      if(expand){
        c.lineJoin='round';c.lineWidth=2*Math.abs(expand)
        if(expand<0)c.globalCompositeOperation='destination-out'
        c.stroke()
      }
      const out=reset(this.filtered,w,h)
      if(blur>.1)out.filter='blur('+blur+'px)'
      out.drawImage(this.shape,-margin,-margin)
      out.filter='none'
      if(invert){out.globalCompositeOperation='source-out';out.fillRect(0,0,w,h)}
      if(i===0&&mode==='subtract')mix.fillRect(0,0,w,h)
      mix.globalAlpha=clamp(opacity/100,0,1)
      mix.globalCompositeOperation=mode==='subtract'?'destination-out':mode==='difference'?'xor':i&&mode==='intersect'?'destination-in':'source-over'
      mix.drawImage(this.filtered,0,0)
    }
  }
  finish(){
    for(const [k,t] of this.textures){
      if(!t.used){this.gl.deleteTexture(t.texture);this.textures.delete(k)}
      else t.used=false
    }
  }
  dispose(){
    for(const t of this.textures.values())this.gl.deleteTexture(t.texture)
    this.gl.deleteTexture(this.white);this.textures.clear()
  }
}
