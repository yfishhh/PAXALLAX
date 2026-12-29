// Chromium owns the decoded frames and Canvas text. Use its native-format
// texture upload for exact color conversion and premultiplied coverage.
// The staging context is never the on-screen compositor. In the dedicated
// encoder the transfer lands directly in WebView's host mapping.
export class SurfaceReader{
  constructor(){
    const surface=new OffscreenCanvas(2,2)
    const gl=this.gl=surface.getContext('webgl2',{antialias:false,depth:false,stencil:false,alpha:true})
    if(!gl)throw Error('Source transfer unavailable')
    this.texture=gl.createTexture()
    this.fb=gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D,this.texture)
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.texture,0)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  }
  read(source,w,h,dst,premul,flip){
    const gl=this.gl
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,flip)
    if(this.width===w&&this.height===h){
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source)
    }else{
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source)
      this.width=w;this.height=h
    }
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,dst)
    if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('Source transfer failed')
  }
  close(){
    this.gl.deleteFramebuffer(this.fb)
    this.gl.deleteTexture(this.texture)
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
