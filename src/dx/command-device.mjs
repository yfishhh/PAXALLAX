// A small command encoder for the compositor. It records resource lifetime,
// render passes and typed constants, never GLSL or executable instructions.
// All allocation, uploads, blending, depth tests and rasterization happen on
// the native D3D thread. A frame contains only the current timeline instant.
import {shaderLibrary,libraryKey,colorPass,protocolVersion} from './shader-library.mjs'
import {fxTypes} from '../shaders.mjs'
import {drawCanvas} from '../draw-canvas.mjs'

const alloc=1,upload=2,release=3,copy=4,clear=5,draw=6,mipmap=7,buffer=8,update=9,video=10
const constants={
  NONE:0,NO_ERROR:0,ONE:1,POINTS:0,TRIANGLES:1,TRIANGLE_STRIP:2,
  COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,RGBA8:1,RGBA:1,RGBA16UI:2,
  R8:3,RED:3,RG:4,RG8:4,RGBA16F:5,RGBA32F:6,DEPTH_COMPONENT32F:7,DEPTH_COMPONENT24:8,
  TEXTURE_2D:0,TEXTURE_2D_ARRAY:1,TEXTURE_3D:2,RGBA_INTEGER:9,
  TEXTURE_BINDING_2D:10,TEXTURE_MAG_FILTER:11,TEXTURE_MIN_FILTER:12,
  TEXTURE_WRAP_S:13,TEXTURE_WRAP_T:14,TEXTURE_WRAP_R:15,TEXTURE_MAX_LEVEL:16,
  TEXTURE_COMPARE_MODE:17,TEXTURE_COMPARE_FUNC:18,COMPARE_REF_TO_TEXTURE:19,
  UNPACK_ALIGNMENT:20,UNPACK_FLIP_Y_WEBGL:21,UNPACK_PREMULTIPLY_ALPHA_WEBGL:22,
  UNPACK_COLORSPACE_CONVERSION_WEBGL:23,UNPACK_ROW_LENGTH:24,UNPACK_SKIP_PIXELS:25,UNPACK_SKIP_ROWS:26,
  LINEAR:31,NEAREST:32,LINEAR_MIPMAP_LINEAR:33,CLAMP_TO_EDGE:34,REPEAT:35,MAX_TEXTURE_SIZE:36,
  FRAMEBUFFER:40,READ_FRAMEBUFFER:41,DRAW_FRAMEBUFFER:42,FRAMEBUFFER_COMPLETE:43,RENDERBUFFER:44,
  FRAMEBUFFER_BINDING:45,DRAW_FRAMEBUFFER_BINDING:45,READ_FRAMEBUFFER_BINDING:46,
  COLOR_ATTACHMENT0:47,COLOR_ATTACHMENT1:48,DEPTH_ATTACHMENT:49,
  BLEND:50,DEPTH_TEST:51,SCISSOR_TEST:52,DITHER:53,LESS:1,LEQUAL:2,GEQUAL:3,
  ONE_MINUS_SRC_ALPHA:54,ONE_MINUS_SRC_COLOR:55,
  ARRAY_BUFFER:60,ELEMENT_ARRAY_BUFFER:61,PIXEL_UNPACK_BUFFER:62,PIXEL_UNPACK_BUFFER_BINDING:63,
  STATIC_DRAW:64,STREAM_DRAW:65,DYNAMIC_DRAW:66,FLOAT:67,UNSIGNED_INT:68,UNSIGNED_SHORT:69,UNSIGNED_BYTE:70,HALF_FLOAT:71,
  OUT_OF_MEMORY:72,SYNC_GPU_COMMANDS_COMPLETE:73,TIMEOUT_EXPIRED:74
}
for(let i=0;i<32;i++)constants['TEXTURE'+i]=100+i
export {protocolVersion}
export class UnsupportedFrame extends Error{}
function check(ok,why){if(!ok)throw new UnsupportedFrame(why)}
const samplerFlags=t=>(t[12]===32?1:0)|(t[11]===32?2:0)|(t[12]===33?4:0)|
  (t[13]===35?8:0)|(t[14]===35?16:0)|(t[15]===35?32:0)|(t[17]===19?64:0)
const vao=()=>({attributes:[],index:null})
const zero4=[0,0,0,1]
const headerWords=8

function stage(layout,uniforms,units){
  const floats=new Float32Array(layout.bytes/4),ints=new Int32Array(floats.buffer)
  for(const [key,offset,type,count] of layout.constants){
    const dest=/^(?:i|u|bool)/.test(type)?ints:floats
    ;(uniforms[key]??=[]).push({dest,offset,count})
  }
  const textures=[]
  for(const [key,slot,type] of layout.samplers){
    const texture=textures[slot]={unit:units[key]||0,target:type.includes('Array')?1:type==='sampler3D'?2:0}
    ;(uniforms[key]??=[]).push(texture)
  }
  return {layout,floats,ints,textures}
}
export class CommandDevice{
  constructor(manifest){
    const lib=shaderLibrary()
    check(manifest.key===libraryKey(lib)&&manifest.version===protocolVersion,'Shader library mismatch')
    this.programs=new Map()
    manifest.list.forEach((record,i)=>this.programs.set(lib.get(record.name),{...record,id:i}))
    this.nextId=1
    this.textures=Array.from({length:32},()=>[null,null,null])
    this.samplers=[]
    this.unit=0
    this.defaultVAO=this.vao=vao()
    this.baseAttrib=[]
    this.state={[this.UNPACK_ALIGNMENT]:4,[this.UNPACK_PREMULTIPLY_ALPHA_WEBGL]:false,[this.DITHER]:true}
    this.view=[0,0,1,1];this.clip=[0,0,1,1]
    this.rgba=[0,0,0,0];this.mask=15
    this.zValue=1;this.zFunc=this.LESS;this.zWrite=true;this.mix=1
    this.draws=0
    this.pending=[]
    this.pendingBytes=0
    this.uploaded=new Map()
  }
  begin(area){
    this.uploaded.clear()
    this.dst=area
    this.words=new Uint32Array(area.buffer,area.byteOffset,area.byteLength>>>2)
    this.floats=new Float32Array(area.buffer,area.byteOffset,area.byteLength>>>2)
    this.pos=headerWords;this.draws=0;this.uploadBytes=0
    for(const packet of this.pending)this.raw(packet)
    this.pending.length=0;this.pendingBytes=0
  }
  space(n){
    const i=this.pos
    check(i+n<=this.words.length,'Native submission exceeds buffer')
    this.pos+=n
    return i
  }
  raw(bytes){
    if(!this.dst){this.pending.push(bytes.slice());this.pendingBytes+=bytes.byteLength;return}
    const i=this.space((bytes.byteLength+3)>>>2)
    this.dst.set(new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength),i*4)
  }
  record(...values){
    if(!this.dst){this.pending.push(new Uint32Array(values));return}
    this.words.set(values,this.space(values.length))
  }
  end(output){
    check(output?.id&&output.w>0&&output.h>0,'Invalid native output')
    this.words.set([0x58504150,protocolVersion,this.pos,output.id,output.w,output.h,this.draws,0],0)
    const length=this.pos*4
    this.dst=this.words=this.floats=null
    return length
  }
  isContextLost(){return false}
  getError(){return 0}
  flush(){}
  getExtension(){return null}
  nativeProgram(vertex,fragment,units){
    const v=this.programs.get(vertex),f=this.programs.get(fragment===colorPass?shaderLibrary().get(colorPass):fragment)
    check(v?.vertex&&f&&!f.vertex,'Unknown native shader')
    const uniforms=Object.create(null)
    const pair={vs:stage(v,uniforms,units),ps:stage(f,uniforms,units)}
    return {use:()=>{this.program=pair;return uniforms},ready:()=>true,free(){}}
  }
  orderedProgram(order,units,screen){
    const effect=this.nativeProgram(screen,colorPass,units)
    const values=order.split(',').map(name=>fxTypes.indexOf(name))
    return {...effect,use:()=>{
      const u=effect.use()
      this.uniform1iv(u.seq,values)
      this.uniform1i(u.count,values.length)
      return u
    }}
  }
  uniform1i(loc,x){if(loc)for(const t of loc){if(t.dest)t.dest[t.offset]=x;else t.unit=x}}
  uniform1f(loc,x){if(loc)for(const t of loc)t.dest[t.offset]=x}
  uniform2f(loc,x,y){if(loc)for(const {dest,offset} of loc){dest[offset]=x;dest[offset+1]=y}}
  uniform2i(loc,x,y){this.uniform2f(loc,x,y)}
  uniform3f(loc,x,y,z){if(loc)for(const {dest,offset} of loc){dest[offset]=x;dest[offset+1]=y;dest[offset+2]=z}}
  uniform3i(loc,x,y,z){this.uniform3f(loc,x,y,z)}
  uniform4f(loc,x,y,z,w){if(loc)for(const {dest,offset} of loc){dest[offset]=x;dest[offset+1]=y;dest[offset+2]=z;dest[offset+3]=w}}
  uniform4i(loc,x,y,z,w){this.uniform4f(loc,x,y,z,w)}
  vector(loc,data,dim,start=0,n=data.length-start){
    if(loc)for(const {dest,offset,count} of loc){
      if(count&&dim<4){
        for(let k=0,j=offset;k<n;k+=dim,j+=4)for(let m=0;m<dim;m++)dest[j+m]=data[start+k+m]
      }else dest.set(!start&&n===data.length?data:data.subarray(start,start+n),offset)
    }
  }
  uniform1iv(loc,x){this.vector(loc,x,1)}
  uniform1fv(loc,x){this.vector(loc,x,1)}
  uniform2fv(loc,x){this.vector(loc,x,2)}
  uniform3fv(loc,x){this.vector(loc,x,3)}
  uniform4fv(loc,x,at,n){this.vector(loc,x,4,at,n)}
  uniformMatrix3fv(loc,transpose,x){if(loc)for(const {offset,dest} of loc)for(let i=0;i<9;i++)dest[offset+i+Math.floor(i/3)]=x[i]}
  uniformMatrix4fv(loc,transpose,x){if(loc)for(const t of loc)t.dest.set(x,t.offset)}
  getParameter(key){
    switch(key){
      case this.MAX_TEXTURE_SIZE:return 16384
      case this.TEXTURE_BINDING_2D:return this.textures[this.unit][0]
      case this.DRAW_FRAMEBUFFER_BINDING:return this.fb
      case this.READ_FRAMEBUFFER_BINDING:return this.reader
      case this.PIXEL_UNPACK_BUFFER_BINDING:return null
      default:return this.state[key]??0
    }
  }
  pixelStorei(key,value){this.state[key]=value}
  enable(key){this.state[key]=true}
  disable(key){this.state[key]=false}
  isEnabled(key){return !!this.state[key]}
  blendFunc(src,dest){check(src===1,'Blend function');this.mix=dest===this.ONE?2:dest===this.ONE_MINUS_SRC_COLOR?3:1}
  blendFuncSeparate(src,dest){this.blendFunc(src,dest)}
  depthFunc(func){this.zFunc=func}
  depthMask(enabled){this.zWrite=enabled}
  viewport(x,y,w,h){this.view=[x,y,w,h]}
  scissor(x,y,w,h){this.clip=[x,y,w,h]}
  clearColor(...color){this.rgba=color}
  clearDepth(value){this.zValue=value}
  colorMask(a,b,c,d){this.mask=+a+2*b+4*c+8*d}
  createTexture(){return {id:this.nextId++}}
  deleteTexture(t){if(t&&!t.deleted){t.deleted=true;this.record(release,t.id)}}
  activeTexture(unit){this.unit=unit-100}
  bindTexture(target,t){this.textures[this.unit][target]=t}
  texParameteri(target,key,value){this.textures[this.unit][target][key]=value}
  createSampler(){return {}}
  deleteSampler(){}
  bindSampler(i,s){this.samplers[i]=s}
  samplerParameteri(s,key,v){s[key]=v}
  allocate(t,target,fmt,w,h,d=1,levels=1){
    check(t&&w>=1&&h>=1&&w<=16384&&h<=16384&&d>=1&&d<=2048&&fmt>0&&fmt<=8,'Texture size or format')
    if(t.w===w&&t.h===h&&t.d===d&&t.fmt===fmt&&t.levels===levels)return
    Object.assign(t,{w,h,d,fmt,levels})
    this.record(alloc,t.id,fmt,w,h,d,target,levels)
  }
  texStorage2D(target,n,fmt,w,h){this.allocate(this.textures[this.unit][target],target,fmt,w,h,1,n)}
  texStorage3D(target,n,fmt,w,h,d){this.allocate(this.textures[this.unit][target],target,fmt,w,h,d,n)}
  generateMipmap(target){this.record(mipmap,this.textures[this.unit][target].id)}
  texImage2D(target,level,fmt,w,h,border,layout,type,data){
    const t=this.textures[this.unit][target]
    if(arguments.length===6)return this.image(t,target,border,false)
    check(!level,'Nonzero upload mip')
    this.allocate(t,target,fmt,w,h)
    if(data)this.transfer(t,0,0,0,w,h,1,type===this.FLOAT&&fmt===5?2:0,data)
  }
  texSubImage2D(target,level,x,y,w,h,layout,type,data){
    const t=this.textures[this.unit][target]
    if(arguments.length===7)return this.image(t,target,layout,true,x,y)
    check(!level,'Nonzero update mip')
    this.transfer(t,x,y,0,w,h,1,type===this.FLOAT&&t.fmt===5?2:0,data)
  }
  texImage3D(target,level,fmt,w,h,d,border,layout,type,data){
    const t=this.textures[this.unit][target]
    this.allocate(t,target,fmt,w,h,d)
    if(data)this.transfer(t,0,0,0,w,h,d,0,data)
  }
  texSubImage3D(target,level,x,y,z,w,h,d,layout,type,data){
    this.transfer(this.textures[this.unit][target],x,y,z,w,h,d,0,data)
  }
  transfer(t,x,y,z,w,h,d,flags,data){
    if(this.state[this.UNPACK_FLIP_Y_WEBGL])flags|=4
    const bytes=data.byteLength
    check(bytes>0,'Empty upload')
    this.record(upload,t.id,x,y,z,w,h,d,flags,bytes)
    this.raw(data)
    this.uploadBytes+=bytes
  }
  // Layers can share a decoded video sample or an immutable raster while
  // retaining completely independent transforms, grade, opacity and masks.
  sourceImage(source,key){
    const t=this.textures[this.unit][0]
    const w=source.displayWidth||source.naturalWidth||source.videoWidth||source.width
    const h=source.displayHeight||source.naturalHeight||source.videoHeight||source.height
    const old=key&&this.uploaded.get(key)
    if(old&&!old.deleted&&old.w===w&&old.h===h&&old.content===key){
      this.allocate(t,0,this.RGBA8,w,h)
      if(old!==t)this.record(copy,old.id,t.id,0,0,w,h,0,0)
    }else this.image(t,0,source,false)
    t.content=key
    if(key)this.uploaded.set(key,t)
  }
  image(t,target,source,sub,x=0,y=0){
    t.content=null
    const w=source.displayWidth||source.naturalWidth||source.videoWidth||source.width
    const h=source.displayHeight||source.naturalHeight||source.videoHeight||source.height
    if(!sub)this.allocate(t,target,this.RGBA8,w,h)
    const premul=this.state[this.UNPACK_PREMULTIPLY_ALPHA_WEBGL]
    if(this.video?.source===source&&!sub&&!this.state[this.UNPACK_FLIP_Y_WEBGL]){
      this.record(video,t.id,this.video.id,this.video.rank)
      this.video.used=true
      return
    }
    const largeStill=w*h>=4*1024*1024&&typeof ImageBitmap!=='undefined'&&source instanceof ImageBitmap
    if(!largeStill&&this.surfaceReader&&w*h>=32768&&this.dst){
      const n=w*h*4
      this.record(upload,t.id,x,y,0,w,h,1,0,n)
      const offset=this.space(w*h)*4
      this.surfaceReader.read(source,w,h,this.dst.subarray(offset,offset+n),premul,!!this.state[this.UNPACK_FLIP_Y_WEBGL])
      this.uploadBytes+=n
      return
    }
    let pixels
    if(typeof ImageData!=='undefined'&&source instanceof ImageData)pixels=source.data
    else{
      // Reuse a CPU-backed conversion surface. Text, masks, board strokes
      // and immutable media already have lifetime/signature caches upstream.
      const cv=this.raster??=drawCanvas()
      if(cv.width!==w)cv.width=w
      if(cv.height!==h)cv.height=h
      const ctx=cv.getContext('2d',{willReadFrequently:true})
      ctx.globalCompositeOperation='copy'
      ctx.drawImage(source,0,0,w,h)
      pixels=ctx.getImageData(0,0,w,h).data
      if(largeStill){cv.width=cv.height=1}
    }
    this.transfer(t,x,y,0,w,h,1,premul?1:0,pixels)
  }
  createFramebuffer(){return {colors:[null,null],layer:0}}
  deleteFramebuffer(f){if(f===this.fb)this.fb=null;if(f===this.reader)this.reader=null}
  bindFramebuffer(target,fb){
    if(target!==this.READ_FRAMEBUFFER)this.fb=fb
    if(target!==this.DRAW_FRAMEBUFFER)this.reader=fb
  }
  framebufferTexture2D(target,attachment,type,t){
    const fb=target===this.READ_FRAMEBUFFER?this.reader:this.fb
    if(attachment===this.DEPTH_ATTACHMENT)fb.depth=t
    else fb.colors[attachment-this.COLOR_ATTACHMENT0]=t
  }
  framebufferTextureLayer(target,attachment,t,level,layer){
    this.framebufferTexture2D(target,attachment,null,t)
    this.fb.layer=layer
  }
  createRenderbuffer(){return this.createTexture()}
  deleteRenderbuffer(t){this.deleteTexture(t)}
  bindRenderbuffer(target,t){this.rb=t}
  renderbufferStorage(target,fmt,w,h){this.allocate(this.rb,0,fmt,w,h)}
  framebufferRenderbuffer(target,attachment,type,t){this.framebufferTexture2D(target,attachment,type,t)}
  checkFramebufferStatus(){return this.FRAMEBUFFER_COMPLETE}
  readBuffer(){}
  drawBuffers(array){
    check(array[0]===this.COLOR_ATTACHMENT0||array[0]===this.NONE,'Draw buffers')
    this.fb.multiple=array.length>1
  }
  copyTexImage2D(target,level,fmt,x,y,w,h){
    const dest=this.textures[this.unit][target]
    this.allocate(dest,target,fmt,w,h)
    this.record(copy,this.reader.colors[0].id,dest.id,x,y,w,h,0,0)
  }
  blitFramebuffer(x0,y0,x1,y1,u0,v0,u1,v1,bits){
    // The sole display flip is implemented by the swap chain. Nested
    // surfaces, copied plates and readbacks all keep row zero at the top.
    if(!this.fb)return
    check(x1-x0===u1-u0&&y1-y0===v1-v0,'Resampled blit')
    const depth=bits===this.DEPTH_BUFFER_BIT
    const src=depth?this.reader.depth:this.reader.colors[0],dst=depth?this.fb.depth:this.fb.colors[0]
    this.record(copy,src.id,dst.id,x0,y0,x1-x0,y1-y0,u0,v0)
  }
  clear(bits){
    const fb=this.fb,scissored=this.state[this.SCISSOR_TEST]
    check(fb&&(!(bits&1)||this.mask===15),'Masked clear')
    const i=this.space(14),a=this.words
    a[i]=clear;a[i+1]=bits|(scissored?4:0)
    a[i+2]=fb.colors[0]?.id||0;a[i+3]=fb.depth?.id||0;a[i+4]=fb.layer
    this.floats.set(this.rgba,i+5);this.floats[i+9]=this.zValue
    if(scissored)a.set(this.clip,i+10)
  }
  createVertexArray(){return vao()}
  bindVertexArray(v){this.vao=v||this.defaultVAO}
  deleteVertexArray(v){if(this.vao===v)this.vao=this.defaultVAO}
  createBuffer(){return {id:this.nextId++}}
  deleteBuffer(b){this.deleteTexture(b)}
  bindBuffer(type,b){
    if(type===this.ELEMENT_ARRAY_BUFFER)this.vao.index=b
    else if(type===this.ARRAY_BUFFER)this.vb=b
    else check(!b,'Pixel unpack buffer')
  }
  bufferData(target,data){
    const index=target===this.ELEMENT_ARRAY_BUFFER,b=index?this.vao.index:this.vb
    const bytes=typeof data==='number'?data:data.byteLength
    this.record(buffer,b.id,bytes,index?1:0,data.byteLength||0)
    if(data.byteLength)this.raw(data)
  }
  bufferSubData(target,offset,data,sourceOffset=0,length){
    const b=target===this.ELEMENT_ARRAY_BUFFER?this.vao.index:this.vb
    if(sourceOffset||length)data=data.subarray(sourceOffset,length?sourceOffset+length:undefined)
    this.record(update,b.id,offset,data.byteLength)
    this.raw(data)
  }
  enableVertexAttribArray(i){(this.vao.attributes[i]??={}).on=true}
  vertexAttribDivisor(i,d){(this.vao.attributes[i]??={}).divisor=d}
  vertexAttribPointer(i,size,type,norm,stride,offset){
    check(type===this.FLOAT&&!norm,'Vertex encoding')
    Object.assign(this.vao.attributes[i]??={},{size,stride:stride||size*4,offset,src:this.vb})
  }
  vertexAttrib4f(i,...values){this.baseAttrib[i]=values}
  drawArrays(kind,start,count){this.issue(kind,start,count,1)}
  drawArraysInstanced(kind,start,count,instances){this.issue(kind,start,count,instances)}
  drawElements(kind,count,type,offset){
    check(kind===this.TRIANGLES&&type===this.UNSIGNED_INT&&!offset,'Indexed drawing mode')
    this.issue(3,0,count,1)
  }
  emit(stage){
    const inputs=stage.textures
    for(let k=0;k<inputs.length;k++){
      const binding=inputs[k]
      const unit=binding?.unit,t=binding&&this.textures[unit]?.[binding.target]
      const i=this.space(2)
      this.words[i]=t?.w&&!t.deleted?t.id:0
      this.words[i+1]=t?samplerFlags(this.samplers[unit]||t):0
    }
    if(stage.ints.length)this.words.set(stage.ints,this.space(stage.ints.length))
  }
  issue(kind,start,count,instances){
    if(!count||!instances)return
    const {vs,ps}=this.program,fb=this.fb,w=this.words
    const z=this.state[this.DEPTH_TEST]&&fb.depth?(this.zFunc|(this.zWrite?4:0)):0
    const clip=this.state[this.SCISSOR_TEST]
    const flags=(this.state[this.BLEND]?this.mix:0)|(z<<2)|(this.mask<<5)|(clip?512:0)
    const i=this.space(20)
    w[i]=draw;w[i+1]=vs.layout.id;w[i+2]=ps.layout.id
    w[i+3]=kind;w[i+4]=count;w[i+5]=instances;w[i+6]=start;w[i+7]=flags
    w[i+8]=fb.colors[0]?.id||0;w[i+9]=fb.multiple&&fb.colors[1]?.id||0
    w[i+10]=z?fb.depth.id:0;w[i+11]=fb.layer
    w.set(this.view,i+12)
    if(clip)w.set(this.clip,i+16)
    if(kind===3)w[this.space(1)]=this.vao.index.id
    for(const [attr] of vs.layout.inputs){
      const a=this.vao.attributes[attr]
      if(a?.on){
        this.record(a.src.id,a.stride,a.offset,a.divisor||0,a.size)
      }else{
        const j=this.space(5)
        w[j]=0;this.floats.set(this.baseAttrib[attr]||zero4,j+1)
      }
    }
    this.emit(vs);this.emit(ps)
    this.draws++
  }
}
Object.assign(CommandDevice.prototype,constants)
