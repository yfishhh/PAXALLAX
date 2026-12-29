import {clamp,rad} from './math.mjs'
import {silhouette,contourBox,transformPath} from './contour.mjs'
export const shapeParams={sides:5,innerRadius:43,fillAngle:0,fillShift:0,fillAlpha:100,outlineAlpha:100,
  dash:0,gap:10,dashOffset:0,trimA:0,trimB:100,trimSpin:0,
  copies:6,copyX:48,copyY:0,copyAngle:0,copyRadius:220,copySpan:360,copyScale:100,copyOpacity:100}
export const shapeLabels={sides:'边数',innerRadius:'内径比例',fillAngle:'渐变角度',fillShift:'渐变偏移',fillAlpha:'填充不透明度',outlineAlpha:'描边不透明度',
  dash:'划线长度',gap:'间隔长度',dashOffset:'虚线偏移',trimA:'起点',trimB:'终点',trimSpin:'修剪偏移',
  copies:'数量',copyX:'副本间距 X',copyY:'副本间距 Y',copyAngle:'旋转增量',copyRadius:'排列半径',copySpan:'展开角度',copyScale:'末端缩放',copyOpacity:'末端不透明度'}
export const shapeStyle={...shapeParams,fillMode:'solid',fillB:'#6f7481',lineCap:'round',lineJoin:'round',repeater:'none',winding:'nonzero'}
export const shapeKeys=Object.keys(shapeStyle)
export const shapeTrack=k=>/^sv(\d{1,4})_path$/.exec(k)
export function restoreStyle(l){
  for(const [key,v] of Object.entries(shapeStyle)){
    l[key]??=v
    if(typeof v==='number'?!Number.isFinite(l[key]):typeof l[key]!=='string')throw Error('形状样式参数有误')
  }
  if(!/^#[0-9a-fA-F]{6}$/.test(l.fillB))throw Error('形状渐变颜色无效')
  for(const [k,v] of Object.entries(l)){
    const match=shapeTrack(k)
    if(match&&(!l.path?.[+match[1]]||!Array.isArray(v)||v.length<(l.openPath?12:18)||v.length%6||!v.every(Number.isFinite)))throw Error('形状路径数据无效')
  }
}
export function shapePaths(l){
  if(l._pathBlend)return l._pathBlend
  if(l.shape==='path'&&l.path?.length)return l.path.map((a,i)=>l['sv'+i+'_path']||a)
  const w=Math.max(1,l.w),h=Math.max(1,l.h)
  const main=silhouette(l.shape,w,h,l)
  if(l.shape!=='ring')return [main]
  const ratio=clamp(l.innerRadius/100,.01,.999)
  return [main,silhouette('ellipse',w*ratio,h*ratio)]
}
export function copiesOf(l){
  if(!l.repeater||l.repeater==='none')return [{x:0,y:0,a:0,scale:1,alpha:1}]
  const n=clamp(Math.round(l.copies),1,144)
  return Array.from({length:n},(_,i)=>{
    const t=i/Math.max(1,n-1),radial=l.repeater==='radial'
    const orbit=radial?l.copySpan*i/(Math.abs(l.copySpan)===360?n:Math.max(n-1,1)):0
    return {x:i*l.copyX*(radial?0:1)+Math.sin(orbit*rad)*l.copyRadius,y:radial?-Math.cos(orbit*rad)*l.copyRadius:i*l.copyY,
      a:i*l.copyAngle+orbit,scale:clamp(1+(l.copyScale*.01-1)*t,.0001,40),alpha:clamp(1+(l.copyOpacity*.01-1)*t,0,1)}
  })
}
export function shapeBounds(l,paths=shapePaths(l),copies=copiesOf(l)){
  let u=l.shape==='path'?0:Math.max(1,l.w)*.5,v=l.shape==='path'?0:Math.max(1,l.h)*.5
  if(l.shape==='path'||l._pathBlend)for(const path of paths){
    const b=contourBox(path)
    u=Math.max(u,Math.abs(b.x0),Math.abs(b.x1));v=Math.max(v,Math.abs(b.y0),Math.abs(b.y1))
  }
  const x=u,y=v
  let stroke=1
  for(const q of copies){
    const c=Math.abs(Math.cos(q.a*rad)),s=Math.abs(Math.sin(q.a*rad))
    u=Math.max(u,Math.abs(q.x)+(c*x+s*y)*q.scale)
    v=Math.max(v,Math.abs(q.y)+(c*y+s*x)*q.scale)
    stroke=Math.max(stroke,q.scale)
  }
  const margin=Math.max(0,l.stroke)*stroke*(l.lineJoin==='miter'?3:1)+1
  return {w:u*2,h:v*2,width:Math.max(1,2*(u+margin)),height:Math.max(1,2*(v+margin))}
}
export function bakedCopies(l){
  const paths=shapePaths(l),copies=copiesOf(l)
  if(paths.length*copies.length>2000)throw Error('轮廓过多，请先减少重复数量')
  return copies.flatMap(q=>paths.map(a=>transformPath(a,{sx:q.scale,sy:q.scale,angle:q.a,x:q.x,y:q.y})))
}
