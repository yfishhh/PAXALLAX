// A paused, explicitly requested histogram samples one complete branch.
// Never read pixels from the presentation canvas: it may contain a split.
export function lumaBins(pixels){
  const bins=new Uint32Array(256)
  let total=0,sum=0
  for(let i=0;i<pixels.length;i+=4){
    const alpha=pixels[i+3]
    if(alpha<4)continue
    const y=Math.min(255,Math.round((.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])*255/alpha))
    bins[y]++;total++;sum+=y
  }
  return {bins,total,mean:total?Math.round(sum/total):null}
}

export async function sampleLuma(frame,cache,valid){
  if(!frame||frame.owner.disposed||!valid())return null
  const {owner}=frame,gl=owner.gl
  const scale=Math.min(1,256/Math.max(frame.w,frame.h))
  const w=Math.max(1,Math.round(frame.w*scale)),h=Math.max(1,Math.round(frame.h*scale))
  const slots=cache.store.slots
  if(gl!==cache.gl||gl.isContextLost()||!slots.free||cache.details().total+w*h*8>cache.limit)return null
  const read=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),draw=gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
  const prior=gl.getParameter(gl.RENDERBUFFER_BINDING),scissor=gl.isEnabled(gl.SCISSOR_TEST)
  const fb=gl.createFramebuffer(),attachment=gl.createRenderbuffer()
  let job
  try{
    if(!fb||!attachment)return null
    gl.bindRenderbuffer(gl.RENDERBUFFER,attachment)
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,w,h)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,fb)
    gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,attachment)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,frame.fb)
    if(gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE||
       gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return null
    if(scissor)gl.disable(gl.SCISSOR_TEST)
    gl.blitFramebuffer(0,0,frame.w,frame.h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    job=slots.read({owner,w,h,fb},valid,true)
  }finally{
    if(scissor)gl.enable(gl.SCISSOR_TEST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,draw)
    gl.bindRenderbuffer(gl.RENDERBUFFER,prior)
    gl.deleteFramebuffer(fb);gl.deleteRenderbuffer(attachment)
  }
  const result=await job
  return result&&valid()?lumaBins(result.pixels):null
}
