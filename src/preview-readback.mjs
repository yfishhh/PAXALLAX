// Two optional transfer slots. The normal GPU display path never uses a PBO.
// No fence wait may block the renderer, even when a slot is cancelled.
function packState(gl,buffer,run){
  const prior=gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING)
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER,buffer)
  try{return run()}
  finally{gl.bindBuffer(gl.PIXEL_PACK_BUFFER,prior)}
}
export class ReadbackSlots{
  constructor(){
    this.slots=[null,null]
    this.generation=0
  }
  get bytes(){return this.slots.reduce((sum,item)=>sum+(item?.capacity||0),0)}
  get busy(){return this.slots.filter(s=>s?.work).length}
  get free(){return this.slots.some(s=>!s?.work)}
  clear(){
    this.generation++
    for(const [i,s] of this.slots.entries())if(s){
      clearTimeout(s.work?.timer)
      if(s.work?.fence)s.gl.deleteSync(s.work.fence)
      s.gl.deleteBuffer(s.buffer)
      s.work?.resolve(null)
      this.slots[i]=null
    }
  }
  read(handle,valid=()=>true,transient=false){
    const gl=handle?.owner?.gl
    const size=handle?.w*handle?.h*4
    const index=this.slots.findIndex(s=>!s?.work)
    if(index<0||!gl||!gl.getBufferSubData||gl.isContextLost()||!valid()||
       !Number.isSafeInteger(size)||size<=0||size>32*1048576)return null
    let s=this.slots[index]
    if(s&&s.gl!==gl){s.gl.deleteBuffer(s.buffer);s=null}
    if(!s){
      const buffer=gl.createBuffer()
      if(!buffer)throw Error('显卡无法创建画面传输缓冲')
      this.slots[index]=s={gl,buffer,capacity:0,work:null}
    }
    const release=()=>{
      if(this.slots[index]!==s)return
      gl.deleteBuffer(s.buffer)
      this.slots[index]=null
    }
    const start=performance.now()
    const fb=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)
    const params=[gl.PACK_ALIGNMENT,gl.PACK_ROW_LENGTH,gl.PACK_SKIP_ROWS,gl.PACK_SKIP_PIXELS]
    const values=params.map(k=>gl.getParameter(k))
    let fence
    try{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,handle.fb)
      if(gl.checkFramebufferStatus(gl.READ_FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('预览画面已失效')
      packState(gl,s.buffer,()=>{
        if(s.capacity!==size){
          gl.bufferData(gl.PIXEL_PACK_BUFFER,size,gl.STREAM_READ)
          if(gl.getBufferParameter(gl.PIXEL_PACK_BUFFER,gl.BUFFER_SIZE)!==size)throw Error('画面传输缓冲空间不足')
          s.capacity=size
        }
        params.forEach((p,i)=>gl.pixelStorei(p,i?0:1))
        gl.readPixels(0,0,handle.w,handle.h,gl.RGBA,gl.UNSIGNED_BYTE,0)
        if(gl.getError()!==gl.NO_ERROR)throw Error('显卡读回失败')
        fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
        if(!fence)throw Error('无法确认画面传输完成')
        gl.flush()
      })
    }catch(e){
      if(fence)gl.deleteSync(fence)
      release()
      throw e
    }finally{
      params.forEach((p,i)=>gl.pixelStorei(p,values[i]))
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb)
    }
    const issue=performance.now()-start
    const generation=this.generation
    return new Promise((resolve,reject)=>{
      const work=s.work={fence,resolve}
      const finish=(value,error)=>{
        gl.deleteSync(fence)
        s.work=null
        if(transient)release()
        if(error)reject(error)
        else resolve(value)
      }
      const tick=()=>{
        if(generation!==this.generation)return
        if(!valid()||gl.isContextLost()||performance.now()-start>1500)return finish(null)
        try{
          const status=gl.clientWaitSync(fence,0,0)
          if(status===gl.TIMEOUT_EXPIRED){work.timer=setTimeout(tick,5);return}
          if(status===gl.WAIT_FAILED)throw Error('画面传输未完成')
          const read=performance.now()
          const pixels=new Uint8Array(size)
          packState(gl,s.buffer,()=>gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,pixels))
          if(gl.getError()!==gl.NO_ERROR)throw Error('读取画面数据失败')
          finish({pixels,issue,copy:performance.now()-read,elapsed:performance.now()-start})
        }catch(e){finish(null,e)}
      }
      work.timer=setTimeout(tick,3)
    })
  }
}
