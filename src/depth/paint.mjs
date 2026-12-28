import {clamp} from '../math.mjs'
import {applyDepthRegion} from './fill.mjs'
import {decodeDepth,packDepth} from './codec.mjs'

export const brushNames={set:'指定深度',near:'拉近',far:'推远',blur:'抚平',erase:'还原',ramp:'渐变',fill:'连通填充'}
export function initialMap(width,height,gradient=false){
  const ratio=Math.min(1,1536/Math.max(width,height))
  const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio))
  const data=new Uint16Array(w*h)
  if(!gradient)data.fill(32768)
  else for(let y=0;y<h;y++)data.fill(Math.round(y/Math.max(1,h-1)*65535),y*w,(y+1)*w)
  return packDepth(data,w,h)
}
function resample(src,w,h,W,H){
  if(w===W&&h===H)return src
  const data=new Uint16Array(W*H)
  for(let y=0,k=0;y<H;y++){
    const t=clamp((y+.5)*h/H-.5,0,h-1)
    const top=Math.floor(t),bottom=Math.min(h-1,top+1),fy=t-top
    for(let x=0;x<W;x++,k++){
      const s=clamp((x+.5)*w/W-.5,0,w-1),left=Math.floor(s),right=Math.min(w-1,left+1),fx=s-left
      const a=src[top*w+left]*(1-fx)+src[top*w+right]*fx
      const b=src[bottom*w+left]*(1-fx)+src[bottom*w+right]*fx
      data[k]=Math.round(a*(1-fy)+b*fy)
    }
  }
  return data
}
function combine(first,second,t){
  const s=Math.max(0,Math.min(1,t)),out=new Uint16Array(first.length)
  for(let i=0;i<first.length;i++){
    const a=first[i],b=second[i],diff=Math.abs(a-b)
    // Similar depths interpolate. Crossing silhouettes prefer the nearer
    // time sample to avoid creating an extra mid-air layer.
    const gate=clamp((diff-5500)/8000,0,1),k=s+((s<.5?0:1)-s)*gate
    out[i]=Math.round(a+k*(b-a))
  }
  return out
}
const smooth=t=>t*t*(3-2*t)
function gradient(field,w,h,line){
  const head=line.points[0],tail=line.points.at(-1)
  const ax=head[0]*w,ay=head[1]*h,dx=tail[0]*w-ax,dy=tail[1]*h-ay
  const len=dx*dx+dy*dy
  if(len<1)return
  for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++){
    const t=clamp(((x+.5-ax)*dx+(y+.5-ay)*dy)/len,0,1)
    const v=65535*(line.value+t*(1-2*line.value))
    field[k]=Math.round(field[k]+line.amount*(v-field[k]))
  }
}
export function brushStroke(field,original,w,h,line,active=null){
  if(!line?.points?.length||line.amount<=0)return
  if(line.tool==='ramp'){gradient(field,w,h,line);return}
  const radius=Math.max(.5,line.size*Math.min(w,h)*.5)
  // A live stroke only grows at the tail. Keep its coverage mask between
  // pointer events, including the last sample to join the next segment.
  if(active&&active.count===line.points.length)return
  const pts=active?line.points.slice(Math.max(0,active.count-1)):line.points
  if(active)active.count=line.points.length
  let x0=w,y0=h,x1=0,y1=0
  for(const v of pts){
    x0=Math.min(x0,v[0]*w);x1=Math.max(x1,v[0]*w)
    y0=Math.min(y0,v[1]*h);y1=Math.max(y1,v[1]*h)
  }
  x0=Math.max(0,Math.floor(x0-radius-1));y0=Math.max(0,Math.floor(y0-radius-1))
  x1=Math.min(w,Math.ceil(x1+radius+1));y1=Math.min(h,Math.ceil(y1+radius+1))
  const wide=x1-x0
  if(wide<=0||y1<=y0)return
  // Union the path within this stroke, so a slower pointer does not paint
  // darker depth simply because the tablet sent more samples.
  const mask=active?active.mask:new Uint8Array(wide*(y1-y0))
  const stride=active?w:wide,offset=active?0:y0*wide+x0
  if(active)active.patch={x:x0,y:y0,w:wide,h:y1-y0}
  const mark=(X,Y,pressure)=>{
    const r=Math.max(.5,radius*pressure),soft=Math.max(.7,r*line.soft)
    const xMax=Math.min(x1,Math.ceil(X+r+.5)),yMax=Math.min(y1,Math.ceil(Y+r+.5))
    for(let y=Math.max(y0,Math.floor(Y-r-.5));y<yMax;y++){
      const dy=y+.5-Y
      for(let x=Math.max(x0,Math.floor(X-r-.5));x<xMax;x++){
        const dx=x+.5-X,d2=dx*dx+dy*dy
        if(d2>(r+.5)*(r+.5))continue
        const a=smooth(clamp((r+.5-Math.sqrt(d2))/soft,0,1))
        const i=y*stride+x-offset,next=Math.round(255*a)
        // Bit 8 tags coverage changes. Saved strokes use a compact byte mask.
        if(next>(mask[i]&255))mask[i]=active?next|256:next
      }
    }
  }
  let last=pts[0]
  mark(last[0]*w,last[1]*h,last[2])
  for(let j=1;j<pts.length;j++){
    const p=pts[j],dx=(p[0]-last[0])*w,dy=(p[1]-last[1])*h
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/Math.max(.5,radius*Math.min(p[2],last[2])*.21)))
    for(let k=1;k<=n;k++)mark(last[0]*w+dx*k/n,last[1]*h+dy*k/n,last[2]+(p[2]-last[2])*k/n)
    last=p
  }
  const before=line.tool==='blur'?(active?.source||field.slice()):null
  const blurStep=clamp(Math.round(radius/8),1,16)
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const index=y*stride+x-offset
    if(active){
      if(mask[index]<256)continue
      mask[index]&=255
    }
    const k=mask[index]*line.amount/255
    if(k===0)continue
    const i=y*w+x,v=active?active.source[i]:field[i]
    let target=line.value*65535
    if(line.tool==='erase')target=original[i]
    else if(line.tool==='near')target=65535
    else if(line.tool==='far')target=0
    else if(before){
      target=0
      for(let b=-2;b<=2;b++)for(let a=-2;a<=2;a++)
        target+=before[clamp(y+b*blurStep,0,h-1)*w+clamp(x+a*blurStep,0,w-1)]
      target/=25
    }
    field[i]=Math.round(v+(target-v)*k)
  }
}
export class DepthPaint{
  constructor(){this.maps=new Map()}
  unpack(record){
    const found=this.maps.get(record)
    if(found)return found
    const values=decodeDepth(record)
    this.maps.set(record,values)
    while(this.maps.size>2)this.maps.delete(this.maps.keys().next().value)
    return values
  }
  render(pair,lines,t,sourceWidth,sourceHeight,draft=null){
    const {one,two,mix}=pair
    const local=lines.filter(q=>q.at==null||q.at===t)
    const painting=local.length>0||!!draft
    const scale=painting?Math.max(1,Math.min(2048/Math.max(one.w,one.h),sourceWidth/one.w,sourceHeight/one.h)):1
    const full=local.some(line=>line.tool==='fill')&&sourceWidth*sourceHeight>=one.w*one.h
    const w=full?sourceWidth:Math.max(1,Math.round(one.w*scale)),h=full?sourceHeight:Math.max(1,Math.round(one.h*scale))
    let prev=this.base
    if(!prev||prev.one!==one||prev.two!==two||prev.mix!==mix||prev.w!==w||prev.h!==h){
      let data=resample(this.unpack(one),one.w,one.h,w,h)
      if(two)data=combine(data,resample(this.unpack(two),two.w,two.h,w,h),mix)
      prev=this.base={one,two,mix,w,h,data,paint:data,lines:[]}
    }
    let modified=prev.paint
    const samePrefix=prev.lines.length<=local.length&&prev.lines.every((item,i)=>item===local[i])
    if(!samePrefix||prev.lines.length!==local.length){
      const active=prev.active
      if(samePrefix&&active&&local.length===prev.lines.length+1&&local.at(-1).points===active.points){
        brushStroke(active.buffer,prev.data,w,h,local.at(-1),active)
        // Publish a fresh identity once. Undo and the compositor must not
        // share a mutable in-progress upload.
        modified=active.buffer.slice()
      }else{
        modified=local.length?(samePrefix?prev.paint:prev.data).slice():prev.data
        for(let i=samePrefix?prev.lines.length:0;i<local.length;i++){
          const line=local[i]
          if(line.tool==='fill')applyDepthRegion(modified,w,h,line,this.unpack(line.region.mask))
          else brushStroke(modified,prev.data,w,h,line)
        }
      }
      prev.paint=modified;prev.lines=local;prev.active=null
    }
    if(draft&&draft.tool!=='ramp'){
      if(prev.active?.points!==draft.points)prev.active={source:modified,buffer:modified.slice(),mask:new Uint16Array(w*h),points:draft.points,count:0}
      const active=prev.active
      active.patch=null
      brushStroke(active.buffer,prev.data,w,h,draft,active)
      return {values:active.buffer,w,h,patch:active.patch}
    }
    prev.active=null
    if(draft){
      modified=modified.slice()
      brushStroke(modified,prev.data,w,h,draft)
    }
    return {values:modified,w,h}
  }
}
