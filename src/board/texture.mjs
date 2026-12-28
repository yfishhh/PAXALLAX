import {matteAt,stamp} from './data.mjs'
import {renderInk} from './ink.mjs'
import {finishMatte} from './mask.mjs'
export class BoardTextures{
  constructor(){this.items=new Map()}
  bind(engine,u,l){
    const gl=engine.gl,b=l?.board
    if(!b||!b.enabled){
      gl.uniform4f(u.boardFlags,b?.blank?1:0,0,0,0)
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,engine.white)
      gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,engine.white)
      gl.activeTexture(gl.TEXTURE0)
      return
    }
    let e=this.items.get(l.id)
    if(!e){e={};this.items.set(l.id,e)}
    e.used=true
    const inkOn=b.inkOn&&b.paper.some(s=>s.visible&&s.lines.length)
    const frame=l._pictureFrame??engine.frame
    const key=stamp(engine.p,l,frame),cut=b.cut,record=matteAt(cut,stamp(engine.p,l,frame,true))
    gl.uniform4f(u.boardFlags,+!!b.blank,+!!inkOn,+!!record,(cut.spill||0)*.01)
    gl.activeTexture(gl.TEXTURE3)
    if(inkOn){
      if(!e.ink)e.ink=engine.texture()
      else gl.bindTexture(gl.TEXTURE_2D,e.ink)
      if(e.paper!==b.paper||e.animated&&(e.key!==key||e.inkCut!==cut)){
        e.animated=b.paper.some(s=>s.follow||s.subject||s.lines.some(o=>o.at!=null))
        const max=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),8192)
        const scale=Math.min(1,max/Math.max(b.w,b.h),Math.sqrt(16777216/(b.w*b.h)))
        const cv=renderInk(b,key,Math.max(1,Math.round(b.w*scale)),Math.max(1,Math.round(b.h*scale)))
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,cv)
        cv.width=cv.height=1
        e.paper=b.paper;e.key=key;e.inkCut=cut
      }
    }else gl.bindTexture(gl.TEXTURE_2D,engine.white)
    gl.activeTexture(gl.TEXTURE4)
    if(record){
      if(!e.alpha)e.alpha=engine.texture()
      else gl.bindTexture(gl.TEXTURE_2D,e.alpha)
      if(e.cut!==cut||e.record!==record){
        const pixels=finishMatte(cut,record,cut.w/b.w)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,cut.w,cut.h,0,gl.RED,gl.UNSIGNED_BYTE,pixels)
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,4)
        e.cut=cut;e.record=record
      }
    }else gl.bindTexture(gl.TEXTURE_2D,engine.white)
    gl.activeTexture(gl.TEXTURE0)
  }
  finish(gl,all=false){
    for(const [k,e] of this.items){
      if(!e.used||all){
        if(e.ink)gl.deleteTexture(e.ink)
        if(e.alpha)gl.deleteTexture(e.alpha)
        this.items.delete(k)
      }else e.used=false
    }
  }
}

