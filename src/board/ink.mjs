import {clamp} from '../math.mjs'
import {lineAt,unpack,matteAt} from './data.mjs'
import {finishMatte} from './mask.mjs'
import {followed} from './follow.mjs'

export const brushes=[
  ['ink','勾线笔',7,100,100],['pencil','石墨铅笔',5,83,78],['wash','水彩',46,48,42],['air','喷笔',94,28,0],
  ['gouache','厚涂笔',32,95,88],['flat','扁头马克笔',35,75,86],['chalk','粉彩',25,87,61],['glow','发光笔',15,100,59],
  ['spray','颗粒飞溅',72,72,100],['blur','柔化',40,68,55],['mix','推色',52,60,62],['erase','橡皮',42,100,94]
]
export const blends={'source-over':'正常',multiply:'正片叠底',screen:'滤色',overlay:'叠加','soft-light':'柔光','hard-light':'强光',lighter:'相加',difference:'差值',color:'颜色',luminosity:'明度'}
export const choices=['#fcfcfc','#171820','#a6a6b0','#f0bf95','#fa644f','#ce4c75','#ffc763','#b694ff','#76a6f8','#90dcf1']
export function surface(w,h){const cv=document.createElement('canvas');cv.width=w;cv.height=h;return cv}
export function fromAlpha(mask,w,h,color='#ffffff'){
  const cv=surface(w,h),g=cv.getContext('2d'),p=g.createImageData(w,h)
  const col=parseInt(color.slice(1),16)
  for(let i=0,k=0;i<mask.length;i++,k+=4){
    p.data[k]=col>>16;p.data[k+1]=(col>>8)&255;p.data[k+2]=col&255;p.data[k+3]=mask[i]
  }
  g.putImageData(p,0,0)
  return cv
}
export function spacing(points,stabilize=0){
  if(points.length<3||!stabilize)return points
  // A symmetric window smooths input without a trailing gap at pen-up.
  const r=Math.max(1,Math.round(stabilize*.09))
  return points.map((point,i)=>{
    if(i===0||i===points.length-1)return point
    let x=0,y=0,v=0,n=0
    const a=Math.min(r,i,points.length-i-1)
    for(let j=-a;j<=a;j++){
      const p=points[i+j],w=a+1-Math.abs(j)
      x+=p[0]*w;y+=p[1]*w;v+=(p[2]??1)*w;n+=w
    }
    const k=Math.min(1,stabilize*.0375)
    return [(1-k)*point[0]+k*x/n,(1-k)*point[1]+k*y/n,(1-k)*(point[2]??1)+k*v/n]
  })
}
function smoothPath(g,pts,close=false){
  g.beginPath()
  g.moveTo(pts[0][0],pts[0][1])
  for(let i=1;i<pts.length-1;i++){
    const p=pts[i],n=pts[i+1];g.quadraticCurveTo(p[0],p[1],(p[0]+n[0])*.5,(p[1]+n[1])*.5)
  }
  g.lineTo(pts.at(-1)[0],pts.at(-1)[1])
  if(close)g.closePath()
}
function colorStamp(stroke,n){
  const {color,mode,hard=100}=stroke
  const s=surface(n*2,n*2),g=s.getContext('2d')
  g.fillStyle=color
  if(hard<100||mode==='glow'){
    const f=g.createRadialGradient(n,n,0,n,n,n),m=Math.min(.97,hard*.01)
    f.addColorStop(0,mode==='glow'?'#fff':color);f.addColorStop(m,color);f.addColorStop(1,color+'00')
    g.fillStyle=f
  }
  g.beginPath();g.arc(n,n,n,0,Math.PI*2);g.fill()
  return s
}
function sample(points,step,fn){
  const start=points[0]
  fn(start[0],start[1],start[2]??1,0,0)
  let offset=step,j=1
  for(let i=1;i<points.length;i++){
    const p=points[i-1],q=points[i],dx=q[0]-p[0],dy=q[1]-p[1],d=Math.hypot(dx,dy)
    if(!d)continue
    const a=Math.atan2(dy,dx)
    for(;offset<=d;offset+=step){
      const t=offset/d
      fn(p[0]+dx*t,p[1]+dy*t,(p[2]??1)+((q[2]??1)-(p[2]??1))*t,a,j++)
    }
    offset-=d
  }
}
function stampStroke(g,points,o){
  const {size,mode,color}=o
  let seed=o.seed||1
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/4294967296
  const grain=['pencil','chalk','spray'].includes(mode)
  const flat=mode==='flat'||mode==='gouache'
  const stamp=grain||flat?null:colorStamp(o,Math.min(180,Math.max(16,Math.round(size))))
  const hop=Math.max(.45,size*(grain?.125:mode==='air'||mode==='wash'?.16:.0625))
  sample(points,hop,(x,y,p,angle,i)=>{
    const r=Math.max(.14,size*.5*(o.pressure?(.06+.94*p):1)),flow=o.pressure?.3+.7*p:1
    g.fillStyle=color
    if(grain){
      const spray=mode==='spray',count=spray?11:mode==='chalk'?32:18
      for(let k=0;k<count;k++){
        const a=random()*6.283,d=r*Math.pow(random(),spray?.72:1.01),n=Math.max(.36,r*(spray?.052:.14)*(.5+random()))
        g.globalAlpha=(.2+.75*random())*flow
        g.fillRect(x+d*Math.cos(a)-n*.5,y+d*Math.sin(a)-n*.5,n,n)
      }
    }else if(flat){
      g.save();g.translate(x,y);g.rotate(mode==='flat'?-.64:angle)
      g.globalAlpha=flow;g.fillRect(-.38*r,-r,.76*r,2*r)
      if(mode==='gouache'){
        g.globalAlpha=.61*flow
        for(let j=0;j<6;j++)g.fillRect(-.44*r,(j%2?-1:1)*r*(.91+.22*random()),.88*r,Math.max(.4,r*.05))
      }
      g.restore()
    }else{
      g.globalAlpha=(mode==='wash'?.22:mode==='air'?.12:mode==='glow'?.31:.75)*flow
      g.drawImage(stamp,x-r,y-r,r*2,r*2)
    }
  })
}
function mixPigment(g,points,o,scale){
  const size=Math.max(2,Math.round(o.size*scale)),cv=g.canvas,dab=surface(size,size),d=dab.getContext('2d')
  const stencil=colorStamp({...o,color:'#ffffff'},size*.5)
  g.save();g.resetTransform()
  let last=null
  sample(points,Math.max(.8,o.size*.17),(x,y,p)=>{
    const x0=Math.round(x*scale-size/2),y0=Math.round(y*scale-size/2)
    const [u,v]=o.mode==='mix'&&last?last:[x0,y0]
    d.clearRect(0,0,size,size);d.save()
    if(o.mode==='blur')d.filter='blur('+Math.max(.6,size*.074)+'px)'
    d.drawImage(cv,-u,-v);d.restore()
    d.globalCompositeOperation='destination-in';d.drawImage(stencil,0,0);d.globalCompositeOperation='source-over'
    g.globalAlpha=clamp(o.opacity*.01*(o.pressure?p:1),0,1);g.drawImage(dab,x0,y0)
    last=[x0,y0]
  })
  g.restore()
}
function mark(g,o,points){
  const {size,mode,color}=o
  const p=points[0],q=points.at(-1)
  g.strokeStyle=g.fillStyle=color;g.lineWidth=size;g.lineJoin=g.lineCap='round'
  if(mode==='box'||mode==='ellipse'){
    g.beginPath()
    if(mode==='ellipse')g.ellipse((p[0]+q[0])/2,(p[1]+q[1])/2,Math.abs(q[0]-p[0])/2,Math.abs(q[1]-p[1])/2,0,0,Math.PI*2)
    else g.rect(p[0],p[1],q[0]-p[0],q[1]-p[1])
    if(o.solid)g.fill();else g.stroke()
  }else if(mode==='lasso'){smoothPath(g,points,true);g.fill('evenodd')}
  else if(mode==='line'||((mode==='ink'||mode==='erase')&&o.hard>=96&&(!o.pressure||points.every(t=>t[2]===1)))){
    if(points.length===1){g.beginPath();g.arc(p[0],p[1],size/2,0,Math.PI*2);g.fill()}
    else{smoothPath(g,mode==='line'?[p,q]:points);g.stroke()}
  }else stampStroke(g,points,o)
}
export function strokeOn(target,o,w,h){
  const g=target.getContext('2d'),sx=target.width/w,sy=target.height/h,pts=spacing(o.pts,o.smooth)
  if(o.mode==='mix'||o.mode==='blur'){mixPigment(g,pts,o,sx);return}
  g.save()
  g.globalAlpha=clamp((o.opacity??100)*.01,0,1)
  g.globalCompositeOperation=o.mode==='erase'?'destination-out':o.lockAlpha?'source-atop':'source-over'
  if(o.area){
    const cv=fromAlpha(unpack(o.area,o.mw,o.mh),o.mw,o.mh,o.color)
    g.drawImage(cv,(o.dx||0)*sx,(o.dy||0)*sy,target.width,target.height)
  }else{
    const radius=o.size*(o.mode==='glow'?2:1.4)+3
    let l=w,r=0,t=h,b=0
    for(const [x,y] of pts){if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>b)b=y}
    const x0=Math.max(0,Math.floor((l-radius)*sx)),y0=Math.max(0,Math.floor((t-radius)*sy))
    const W=Math.min(target.width,Math.ceil((r+radius)*sx))-x0,H=Math.min(target.height,Math.ceil((b+radius)*sy))-y0
    if(W>0&&H>0){
      const patch=surface(W,H),ctx=patch.getContext('2d')
      ctx.setTransform(sx,0,0,sy,-x0,-y0)
      mark(ctx,o,pts)
      if(o.mode==='glow'){g.shadowColor=o.color;g.shadowBlur=Math.max(2,o.size*sx)}
      g.drawImage(patch,x0,y0)
      patch.width=patch.height=1
    }
  }
  g.restore()
}
export function renderPage(sheet,key,w,h,W,H,cut){
  const part=surface(W,H)
  for(const v of sheet.lines)if(lineAt(v,key)){
    const item=sheet.follow?followed(v,key,w,h,cut):v
    if(item)strokeOn(part,item,w,h)
  }
  return part
}
export function renderInk(board,key,W,H,cache=null,draft=null){
  const final=surface(W,H),g=final.getContext('2d')
  if(!board.inkOn)return final
  let previous=null,matte
  for(const layer of board.paper){
    if(!layer.visible||layer.opacity===0)continue
    const dynamic=!!layer.follow||layer.lines.some(l=>l.at!=null),time=dynamic?key:null
    let part=cache?.get(layer.lines)
    if(!part||part.follow!==layer.follow||layer.follow&&part.cut!==board.cut||part.time!==time||part.cv.width!==W||part.cv.height!==H){
      part={time,follow:layer.follow,cut:layer.follow?board.cut:null,cv:renderPage(layer,key,board.w,board.h,W,H,board.cut)}
      cache?.set(layer.lines,part)
    }
    let cv=part.cv
    if(layer.subject&&matte===undefined){
      const cut=board.cut,entry=matteAt(cut,key)
      matte=entry?fromAlpha(finishMatte(cut,entry,cut.w/board.w),cut.w,cut.h):null
    }
    if(layer.clip||draft?.id===layer.id||layer.subject&&matte){
      cv=surface(W,H)
      const ctx=cv.getContext('2d');ctx.drawImage(part.cv,0,0)
      if(draft?.id===layer.id)strokeOn(cv,draft.line,board.w,board.h)
      if(layer.subject&&matte){ctx.globalCompositeOperation='destination-in';ctx.drawImage(matte,0,0,W,H)}
      if(layer.clip&&previous){ctx.globalCompositeOperation='destination-in';ctx.drawImage(previous,0,0)}
    }
    previous=cv
    g.globalAlpha=clamp(layer.opacity*.01,0,1)
    g.globalCompositeOperation=Object.hasOwn(blends,layer.blend)?layer.blend:'source-over'
    g.drawImage(cv,0,0)
  }
  return final
}

