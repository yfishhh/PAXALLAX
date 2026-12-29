import polygon from 'polygon-clipping'
import {flatten} from './path-flow.mjs'
import {contourBox,transformPath,fitPath} from './contour.mjs'
import {segments} from './mask-path.mjs'
import {bakedCopies} from './shape-style.mjs'
import {layer} from './project.mjs'
import {round} from './math.mjs'
import {key,SMOOTH,LINEAR} from './keyframes.mjs'

export const booleanNames={union:'联合',difference:'减去上层',intersection:'相交',xor:'排除重叠'}
function area(seq){return seq.slice(1).reduce((a,[x,y],i)=>a+x*seq[i][1]-y*seq[i][0],0)*.5}
function groupPolygons(rings,parity){
  if(!rings.length)return []
  if(rings.length===1)return [[rings[0]]]
  if(parity)return polygon.xor(...rings.map(r=>[r]))
  // Preserve nonzero winding even when several contours are nested, or
  // input text consists of several islands and a hole. Merge equal winds.
  const shells=rings.map(r=>({r,a:area(r)})).sort((a,b)=>Math.abs(b.a)-Math.abs(a.a))
  const groups=[]
  for(const it of shells){
    const [u,v]=it.r[0]
    let level=0
    for(const g of groups){
      let inside=false
      for(let i=1;i<g.r.length;i++){
        const [x,y]=g.r[i-1],[a,b]=g.r[i]
        if((y>v)!==(b>v)&&u<(a-x)*(v-y)/(b-y)+x)inside=!inside
      }
      if(inside)level+=Math.sign(g.a)
    }
    it.hole=level!==0&&level+Math.sign(it.a)===0
    groups.push(it)
  }
  let shape=[]
  for(const g of groups)shape=!shape.length?[[g.r]]:g.hole?polygon.difference(shape,[g.r]):polygon.union(shape,[g.r])
  return shape
}
// Results are editable contours at the current camera projection. The
// original layers stay in the timeline, hidden as one undoable operation.
export function combineShapes(scene,layers,op){
  if(!Object.hasOwn(booleanNames,op)||layers.length<2||layers.length>64)throw Error('请选中 2 至 64 个形状图层')
  let budget=70000
  const input=layers.map(layer=>{
    const l=scene.map.get(layer.id)
    if(!l||l.type!=='shape'||l.board?.blank||l.openPath||l.locked)throw Error('布尔运算需要未锁定的闭合形状')
    const info=scene.info(l),rings=[]
    const paths=bakedCopies(l)
    if(paths.length>512)throw Error('轮廓过多，请减少重复数量')
    for(const path of paths){
      const ring=flatten(path,true,.09).map(p=>{
        if(--budget<0)throw Error('节点过多，请分批运算')
        const [x,y,z]=info.project(...p)
        if(z<1||!Number.isFinite(x+y)||Math.max(Math.abs(x),Math.abs(y))>1e6)throw Error('部分轮廓超出可投影范围')
        return [round(x,5),round(y,5)]
      })
      if(ring.length>=4)rings.push(ring)
    }
    return groupPolygons(rings,l.shape==='ring'||l.winding==='evenodd')
  })
  const result=polygon[op](...input.reverse())
  const contours=result.flatMap(group=>group.map(seq=>seq.slice(0,-1).flatMap(([x,y])=>[x,y,0,0,0,0]))).filter(a=>a.length>=18)
  if(!contours.length)throw Error('结果为空，原图层已保留')
  if(contours.length>2000)throw Error('结果超过 2000 个轮廓')
  const {x,y,w,h}=contourBox(contours.flat())
  const p=scene.p,style=scene.map.get(layers.at(-1).id),path=contours.map(a=>transformPath(a,{x:-x,y:-y}))
  const from=Math.min(...layers.map(l=>l.start)),end=Math.max(...layers.map(l=>l.end))
  return layer(p,'shape',from,{name:booleanNames[op],shape:'path',path,x,y,w,h,winding:'evenodd',fill:style.fill,fillB:style.fillB,
    fillMode:style.fillMode,fillAngle:style.fillAngle,fillAlpha:style.fillAlpha,stroke:style.stroke,outline:style.outline,end,
    sv0_path:[...path[0]]})
}
export function reverseContour(a){
  const b=[]
  for(let i=a.length-6;i>=0;i-=6)b.push(a[i],a[i+1],a[i+4],a[i+5],a[i+2],a[i+3])
  return b
}
function extend(a,n,open){
  // Exact cubic splits preserve sharp corners and Bezier tangents at both
  // endpoints. Allocate subdivisions by control polygon length.
  if(a.length===n)return a.slice()
  const weight=segments(a,!open).map(s=>s.slice(1).reduce((len,[x,y],i)=>len+Math.hypot(x-s[i][0],y-s[i][1]),0))
  const counts=weight.map(()=>1)
  for(let left=(n-a.length)/6;left>0;left--){
    let best=-1,slot=0
    weight.forEach((v,i)=>{if(v/counts[i]>best){best=v/counts[i];slot=i}})
    counts[slot]++
  }
  const out=segments(a,!open).flatMap(([p,q,r,s],i)=>{
    const k=counts[i],dt=1/k
    const at=(t,j)=>p[j]*(1-t)**3+3*q[j]*t*(1-t)**2+3*r[j]*t*t*(1-t)+s[j]*t**3
    const d=(t,j)=>((q[j]-p[j])*(1-t)**2+2*(r[j]-q[j])*t*(1-t)+(s[j]-r[j])*t*t)*dt
    return Array.from({length:k},(_,j)=>[at(j*dt,0),at(j*dt,1),-d(j*dt,0),-d(j*dt,1),d(j*dt,0),d(j*dt,1)])
  })
  if(open)out.push(a.slice(-6))
  const src=segments(a,!open)
  let offset=0
  for(const [i,seg] of src.entries()){
    const first=out[offset],prev=(i+src.length-1)%src.length
    for(let j=0;j<2;j++)first[2+j]=a[i*6+2+j]/(open&&i===0?1:counts[prev])
    offset+=counts[i]
  }
  if(open)for(let j=0;j<2;j++)out.at(-1)[2+j]/=counts.at(-1)
  return out.flat()
}
const rotateStart=(a,n)=>a.slice(n).concat(a.slice(0,n))
function matchSeam(a,b,open){
  let best=Infinity,out=b,offset=0
  const step=6*Math.max(1,Math.floor(a.length/6/160))
  for(const candidate of [b,reverseContour(b)])for(let j=0;j<(open?1:b.length);j+=6){
    let distance=0
    for(let i=0;i<a.length;i+=step){
      const k=(i+j)%b.length
      distance+=(a[i]-candidate[k])**2+(a[i+1]-candidate[k+1])**2
      if(distance>=best)break
    }
    if(distance<best){best=distance;out=candidate;offset=j}
  }
  return rotateStart(out,offset)
}
function tiny(a){
  const b=contourBox(a)
  return Array.from({length:a.length/6},()=>[b.x,b.y,0,0,0,0]).flat()
}
export function matchMorph(from,to,{open=false,fit=true,reverse=false,phase=0}={}){
  const n=Math.max(from.length,to.length)
  if(!from.length||!to.length||n>128||[...from,...to].some(a=>a.length>24576)||from.flat().length+to.flat().length>96000)throw Error('变形支持最多 128 条轮廓，请先简化路径')
  const a=[],b=[]
  const sorted=list=>list.map(path=>({path,box:contourBox(path)})).sort((a,b)=>b.box.w*b.box.h-a.box.w*a.box.h).map(x=>x.path)
  const first=sorted(from),last=sorted(to),left=contourBox(first.flat()),right=contourBox(last.flat())
  const target=fit?last.map(arr=>transformPath(arr,{cx:right.x,cy:right.y,x:left.x-right.x,y:left.y-right.y,
    sx:right.w<.001?1:left.w/right.w,sy:right.h<.001?1:left.h/right.h})):last
  for(let i=0;i<n;i++){
    const x=first[i]||tiny(target[i]),y=target[i]||tiny(first[i]),size=Math.max(x.length,y.length)
    const initial=extend(x,size,open)
    let dest=matchSeam(initial,extend(y,size,open),open)
    if(reverse)dest=reverseContour(dest)
    if(phase&&!open)dest=rotateStart(dest,6*((phase%(size/6)+size/6)%(size/6)))
    a.push(initial);b.push(dest)
  }
  return {a,b}
}
export function animateVector(l,kind,start,end){
  if(end<=start)throw Error('请在图层结束前留出动画时间')
  if(kind==='trimB'){
    if(!l.stroke){l.stroke=5;l.outline=l.fill}
    l.hollow=true;l.trimA=0
  }
  if(kind==='dashOffset'){
    if(!l.stroke){l.stroke=4;l.outline=l.fill}
    if(!(l.dash>0)){l.dash=16;l.gap=10}
    l.hollow=true
  }
  const a=kind==='dashOffset'?l.dashOffset:0,b=kind==='dashOffset'?a-(l.dash+l.gap)*6:100
  const e=kind==='dashOffset'?LINEAR:SMOOTH
  key(l,kind,start,a,e);key(l,kind,end,b,e)
}
