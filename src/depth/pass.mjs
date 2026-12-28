import {program} from '../gpu-program.mjs'
import {screenVertex} from '../shaders.mjs'
import {refineFragment,resultFragment} from './shaders.mjs'
import {DepthPaint} from './paint.mjs'
import {LensSamples} from './lens.mjs'
import {MAX_SAMPLES} from './codec.mjs'
import {depthAt,depthStamp,depthPair,levelTable} from './data.mjs'
import {clamp} from '../math.mjs'

const modes=['map','focus','fog','matte','parallax','heat','contours']

export function depthSurfaceSize(width,height){
  const ratio=Math.min(1,4096/Math.max(width,height),Math.sqrt(MAX_SAMPLES/(width*height)))
  const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio))
  // Independent rounding can overflow PNG capacity, e.g. 6000 × 4000 →
  // 3547 × 2365. Keep the closer aspect ratio of the two legal sizes.
  if(w*h<=MAX_SAMPLES)return [w,h]
  const a=Math.floor(MAX_SAMPLES/h),b=Math.floor(MAX_SAMPLES/w)
  return Math.abs(a*height-h*width)<Math.abs(w*height-b*width)?[a,h]:[w,b]
}
function bind(gl,slot,texture){
  gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,texture)
}
function texture(gl,slot){
  const t=gl.createTexture()
  if(!t)throw Error('无法分配显存，请降低分辨率')
  bind(gl,slot,t)
  for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR)
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE)
  return t
}
function surface(gl,w,h){
  const tex=texture(gl,0),fb=gl.createFramebuffer()
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h)
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
  if(!fb||gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE){
    gl.deleteFramebuffer(fb);gl.deleteTexture(tex)
    throw Error('无法分配显存，请降低分辨率')
  }
  return {tex,fb,w,h}
}
function free(gl,s){
  if(!s)return
  gl.deleteFramebuffer(s.fb);gl.deleteTexture(s.tex)
}
function rgUpload(gl,state,bytes,w,h){
  if(state.w===w&&state.h===h)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RG,gl.UNSIGNED_BYTE,bytes)
  else{
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,w,h,0,gl.RG,gl.UNSIGNED_BYTE,bytes)
    state.w=w;state.h=h
  }
}
function uploadValues(gl,state,field){
  const {w,h,values,patch}=field
  if(state.values===values){
    if(!patch)return
    let i=0
    for(let y=patch.y;y<patch.y+patch.h;y++){
      const end=y*w+patch.x+patch.w
      for(let x=end-patch.w;x<end;x++){
        state.bytes[i++]=values[x]>>>8
        state.bytes[i++]=values[x]&255
      }
    }
    gl.texSubImage2D(gl.TEXTURE_2D,0,patch.x,patch.y,patch.w,patch.h,gl.RG,gl.UNSIGNED_BYTE,state.bytes.subarray(0,i))
    return
  }
  if(state.bytes?.length!==values.length*2)state.bytes=new Uint8Array(values.length*2)
  for(let i=0;i<values.length;i++){
    state.bytes[i*2]=values[i]>>>8;state.bytes[i*2+1]=values[i]&255
  }
  rgUpload(gl,state,state.bytes,w,h)
  state.values=values
}
function mapKey(d){
  return [d.low,d.high,d.gamma,+d.invert,d.curve].join('/')
}
const processed=new WeakMap()
function hasKeys(d){
  if(!processed.has(d))processed.set(d,Object.values(d.keys).some(list=>list.length))
  return processed.get(d)
}

// One instance per mapped media layer. Reuse across static frames and across
// the shadow, main and track-matte draws of a video frame. The source texture
// is owned by the media uploader and never becomes a render target here.
export class DepthPass{
  constructor(gl){
    this.gl=gl
    this.paint=new DepthPaint()
    this.input={tex:texture(gl,1)}
    this.levels={tex:texture(gl,2)}
    this.refine=program(gl,screenVertex,refineFragment)
    this.output=program(gl,screenVertex,resultFragment)
    gl.activeTexture(gl.TEXTURE0)
  }
  source(image,token){
    const {gl}=this
    if(!this.media)this.media=texture(gl,0)
    if(token!==this.token||image!==this.image){
      bind(gl,0,this.media)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
      this.image=image;this.token=token
    }
    return this.media
  }
  resize(w,h){
    if(this.field?.w===w&&this.field?.h===h&&this.result)return
    const {gl}=this
    free(gl,this.field);free(gl,this.result)
    this.field=this.result=null
    this.lens?.dispose();this.lens=null
    this.refined=null
    this.field=surface(gl,w,h)
    this.result=surface(gl,w,h)
  }
  draw(source,token,w,h,d,pair,time,view='result',wipe=0,draft=null,overlay=0){
    const {gl}=this
    const field=pair&&this.paint.render(pair,d.strokes,time,w,h,draft)
    const params=field&&[mapKey(d),d.smooth,d.edge,d.expand,d.detail].join('/')
    const build=field&&(field.patch||!this.refined||this.refined.token!==token||this.refined.params!==params||this.refined.data!==field.values||this.field?.w!==w||this.field?.h!==h)
    const dither=gl.isEnabled(gl.DITHER)
    try{
      gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);gl.disable(gl.DITHER)
      this.resize(w,h)
      gl.viewport(0,0,w,h)
      bind(gl,0,source)
      if(build){
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
        bind(gl,1,this.input.tex)
        uploadValues(gl,this.input,field)
        const identity=d.low===0&&d.high===100&&d.gamma===1&&d.curve.every(q=>q[0]===q[1])
        bind(gl,2,identity?this.input.tex:this.levels.tex)
        const key=mapKey(d)
        if(!identity&&this.levels.key!==key){
          rgUpload(gl,this.levels,levelTable(d),256,256)
          this.levels.key=key
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,this.field.fb)
        const u=this.refine.use()
        gl.uniform2f(u.pixels,w,h)
        // Positive expansion always grows the perceived near side. Morphology
        // runs on raw samples, ahead of the range and inversion lookup.
        gl.uniform4f(u.refine,d.smooth,d.edge*.01,d.invert?-d.expand:d.expand,d.detail*.01)
        gl.uniform1i(u.mapping,identity?+d.invert:2)
        gl.drawArrays(gl.TRIANGLES,0,3)
        this.refined={params,token,data:field.values}
      }
      this.valid=!!field
      bind(gl,1,this.field.tex)
      const mode=!field?-1:modes.indexOf(view==='result'?d.mode:view)
      const soft=mode===1&&d.radius>4&&d.strength>0
      if(soft){
        this.lens??=new LensSamples(gl,w,h)
        this.lens.prepare(this.refined)
        gl.viewport(0,0,w,h)
      }else if(this.lens&&d.mode!=='focus'){
        this.lens.dispose();this.lens=null
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.result.fb)
      const u=this.output.use(),c=parseInt(d.fogColor.slice(1),16)
      gl.uniform1i(u.prefiltered,+soft)
      gl.uniform1i(u.softColors,soft?2:0);gl.uniform1i(u.softDepth,soft?3:0)
      gl.uniform2f(u.pixels,w,h)
      gl.uniform1i(u.mode,mode)
      gl.uniform4f(u.lens,d.focal*.01,d.band*.005,d.falloff*.01,d.radius)
      gl.uniform4f(u.tint,(c>>16&255)/255,(c>>8&255)/255,(c&255)/255,d.density*.01)
      gl.uniform4f(u.style,d.side==='far'?-1:d.side==='near'?1:0,+d.matteInvert,view==='result'?d.strength*.01:1-overlay,wipe)
      gl.uniform2f(u.displacement,d.shiftX,d.shiftY)
      gl.drawArrays(gl.TRIANGLES,0,3)
      return this.result.tex
    }finally{
      if(build){
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,4)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
      }
      gl.activeTexture(gl.TEXTURE0)
      if(dither)gl.enable(gl.DITHER)
    }
  }
  display(){
    const {gl,result:{fb,w,h}}=this
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
    gl.blitFramebuffer(0,0,w,h,0,h,w,0,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  }
  read(u,v,raw=false){
    if(!this.valid)return null
    const {gl,field:{w,h,fb}}=this,one=u!=null&&v!=null
    const pixels=new Uint8Array(4*(one?1:w*h))
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb)
    gl.readPixels(one?clamp(Math.floor(u*w),0,w-1):0,one?clamp(Math.floor(v*h),0,h-1):0,one?1:w,one?1:h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    if(gl.getError())throw Error('无法读取深度图，请重试。')
    if(one)return raw?(pixels[2]*256+pixels[3]):(pixels[0]*256+pixels[1])
    const values=new Uint16Array(w*h)
    for(let i=0,j=raw?2:0;i<values.length;i++,j+=4)values[i]=(pixels[j]<<8)|pixels[j+1]
    return {values,w,h}
  }
  apply(renderer,l,cache,box){
    const {gl}=this,d=l.depthMap,f=l._pictureFrame??renderer.frame
    const token=l.type==='video'?cache.frame:cache.sig
    const tick=hasKeys(d)?renderer.frame-l.origin:0
    if(this.last?.token===token&&this.last?.map===d&&this.last.tick===tick&&
      this.last.width===box.width&&this.last.height===box.height)return this.last.output
    const stamp=depthStamp(renderer.p,l,f),pair=depthPair(d,stamp)
    if(!pair)return null
    const [w,h]=depthSurfaceSize(box.width,box.height)
    try{
      const output=this.draw(cache.texture,token,w,h,depthAt(d,tick),pair,stamp)
      this.last={token,map:d,tick,output,width:box.width,height:box.height}
      return output
    }finally{
      gl.viewport(0,0,renderer.w,renderer.h)
    }
  }
  dispose(){
    const {gl}=this
    this.refine.free();this.output.free()
    this.lens?.dispose();this.lens=null
    free(gl,this.field);free(gl,this.result)
    gl.deleteTexture(this.input.tex);gl.deleteTexture(this.levels.tex)
    if(this.media)gl.deleteTexture(this.media)
    this.paint=null;this.image=null;this.last=this.refined=null
  }
}

