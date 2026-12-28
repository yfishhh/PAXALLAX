import {stamp,matteAt} from './data.mjs'
import {renderInk,surface,fromAlpha} from './ink.mjs'
import {finishMatte} from './mask.mjs'

export function cacheSheets(){
  // Limit the number of live full-resolution backing stores in a long undo session.
  const m=new Map()
  return {get:k=>m.get(k),set:(k,v)=>{
    const bytes=4*v.cv.width*v.cv.height
    const n=Math.max(1,Math.min(20,Math.floor(90*1024*1024/bytes)))
    m.set(k,v)
    while(m.size>n)m.delete(m.keys().next().value)
  }}
}
function highQuality(w,h,exporting=false){
  const r=Math.min(1,(exporting?8192:2304)/Math.max(w,h),Math.sqrt((exporting?16777216:3456000)/(w*h)))
  return [Math.max(1,Math.round(w*r)),Math.max(1,Math.round(h*r))]
}
export function paintView(output,image,p,l,f,board,settings={},cache={}){
  const {scene='result',draft,solo,onion,raw=false,showPoints=false,exporting=false}=settings
  const [W,H]=highQuality(board.w,board.h,exporting)
  if(output.width!==W||output.height!==H){output.width=W;output.height=H}
  const g=output.getContext('2d',{willReadFrequently:true})
  const {w,h,cut}=board,t=stamp(p,l,f),key=stamp(p,l,f,true)
  const record=settings.preview||matteAt(cut,key)
  g.resetTransform();g.globalCompositeOperation='source-over';g.globalAlpha=1;g.clearRect(0,0,W,H)
  if(image&&!board.blank)g.drawImage(image,0,0,W,H)
  if(raw)return
  let alpha=null
  if(record&&cut.enabled){
    if(cache.cut!==cut||cache.record!==record){
      const pixels=finishMatte(cut,record,cut.w/w)
      cache.alpha=fromAlpha(pixels,cut.w,cut.h)
      cache.cut=cut;cache.record=record
    }
    alpha=cache.alpha
    if(scene==='matte'){
      g.fillStyle='#000';g.fillRect(0,0,W,H)
      g.drawImage(alpha,0,0,W,H)
      return
    }
    if(scene==='overlay'){
      const tint=cache.tint??=surface(cut.w,cut.h)
      const overlay=tint.getContext('2d')
      overlay.fillStyle='#fb5647';overlay.fillRect(0,0,cut.w,cut.h)
      overlay.globalCompositeOperation='destination-out';overlay.drawImage(alpha,0,0)
      overlay.globalCompositeOperation='source-over'
      g.globalAlpha=.5;g.drawImage(tint,0,0,W,H);g.globalAlpha=1
    }else{
      if(cut.spill>0){
        const vals=cache.alpha.getContext('2d').getImageData(0,0,cut.w,cut.h).data
        const pic=g.getImageData(0,0,W,H),a=pic.data,d=cut.w*4
        for(let y=0;y<H;y++)for(let x=0;x<W;x++){
          const i=(Math.floor((y+.5)*cut.h/H)*cut.w+Math.floor((x+.5)*cut.w/W))*4+3
          if(!vals[i]||vals[i]>252)continue
          const dx=(vals[i+4]||0)-(vals[i-4]||0),dy=(vals[i+d]||0)-(vals[i-d]||0),mag=Math.hypot(dx,dy)
          if(!mag)continue
          const X=Math.round(x+2*dx*W/(mag*cut.w)),Y=Math.round(y+2*dy*H/(mag*cut.h))
          if(X<0||Y<0||X>=W||Y>=H)continue
          const k=4*(y*W+x),j=4*(Y*W+X),gain=cut.spill*.01*(1-vals[i]/255)
          for(let c=0;c<3;c++)a[k+c]+=(a[j+c]-a[k+c])*gain
        }
        g.putImageData(pic,0,0)
      }
      g.globalCompositeOperation='destination-in';g.drawImage(alpha,0,0,W,H);g.globalCompositeOperation='source-over'
    }
  }
  if(scene==='paint')g.clearRect(0,0,W,H)
  if(board.inkOn&&scene!=='matte'){
    cache.layers??=cacheSheets()
    const book=solo?{...board,paper:board.paper.filter(q=>q.id===solo)}:board
    if(onion&&f>l.start){
      const past=stamp(p,l,f-1),sheets=book.paper.map(s=>({...s,lines:s.lines.filter(v=>v.at!=null)}))
      g.globalAlpha=.24;g.drawImage(renderInk({...book,paper:sheets},past,W,H),0,0);g.globalAlpha=1
    }
    if(draft||cache.paper!==book.paper||cache.inkCut!==cut||cache.key!==t||!cache.ink||cache.ink.width!==W){
      const ink=renderInk(book,t,W,H,cache.layers,draft)
      if(!draft){cache.ink=ink;cache.paper=book.paper;cache.inkCut=cut;cache.key=t}
      g.drawImage(ink,0,0)
    }else g.drawImage(cache.ink,0,0)
  }
  if(scene==='overlay'&&showPoints&&record?.cues?.length){
    g.lineWidth=Math.max(1,W/800)
    for(const [x,y,label] of record.cues){
      if(label>1)continue
      const X=x*W/cut.w,Y=y*H/cut.h,r=Math.max(3,W/155)
      g.fillStyle=label?'#ffffff':'#ff6d63';g.strokeStyle='#101114'
      g.beginPath();g.arc(X,Y,r,0,Math.PI*2);g.fill();g.stroke()
      g.beginPath();g.moveTo(X-r*.5,Y);g.lineTo(X+r*.5,Y)
      if(label){g.moveTo(X,Y-r*.5);g.lineTo(X,Y+r*.5)}
      g.stroke()
    }
  }
}

