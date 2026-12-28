import {clamp,round,mul} from './math.mjs'
import {I3,warp,inv3,mm,normH} from './vision.mjs'

// Quad coordinates are normalized top-left, top-right, bottom-right, bottom-left.
// No camera focal length is baked into a pin, so preview and export share a map.
export const unitQuad=[[0,0],[1,0],[1,1],[0,1]]
export const rectangle=(x,y,u,v)=>[[x,y],[u,y],[u,v],[x,v]]
export const applyH=(matrix,points)=>points.map(([x,y])=>warp(matrix,x,y))
export function areaOf(path){
  let area=0
  for(let i=0,j=path.length-1;i<path.length;j=i++)area+=path[j][0]*path[i][1]-path[i][0]*path[j][1]
  return area*.5
}
export function inside(path,x,y){
  let odd=false
  for(let i=0,j=path.length-1;i<path.length;j=i++){
    const a=path[i],b=path[j]
    if(a[1]>y!==b[1]>y&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])odd=!odd
  }
  return odd
}
export function bounds(points){
  let x=Infinity,y=x,u=-x,v=u
  for(const [a,b] of points){x=Math.min(x,a);y=Math.min(y,b);u=Math.max(u,a);v=Math.max(v,b)}
  return {x,y,u,v,width:u-x,height:v-y}
}
export function surfaceFor(path){
  if(path.length===4){
    // Clicking clockwise or counter-clockwise from any corner should place a
    // decal upright. The user can still rotate it via its own transform.
    const q=areaOf(path)<0?[...path].reverse():path
    if(convex(q)){
      const first=q.reduce((a,[x,y],i)=>x+y<q[a][0]+q[a][1]?i:a,0)
      return q.map((_,i)=>q[(i+first)%4].slice())
    }
  }
  const {x,y,u,v}=bounds(path)
  return rectangle(x,y,u,v)
}
export function convex(quad){
  return quad?.length===4&&quad.every(([x,y],i)=>{
    const [u,v]=quad[(i+1)%4],[a,b]=quad[(i+2)%4]
    return Number.isFinite(x+y)&&(u-x)*(b-y)-(v-y)*(a-x)>1e-9
  })
}
export function quadMap(q){
  if(!convex(q))return null
  const [[x,y],[u,v],[a,b],[c,d]]=q
  const du=u-a,dv=v-b,dc=c-a,dd=d-b,px=x-u+a-c,py=y-v+b-d
  const det=du*dd-dc*dv
  if(Math.abs(det)<1e-12)return null
  const g=(px*dd-py*dc)/det,h=(du*py-dv*px)/det
  return [u-x+g*u,c-x+h*c,x,v-y+g*v,d-y+h*d,y,g,h,1]
}
export function between(from,to){
  const a=quadMap(from),b=quadMap(to),inverse=a&&inv3(a)
  return inverse&&b?normH(mm(b,inverse)):null
}
export function mixPath(a,b,t){
  return a.map(([x,y],i)=>[x+(b[i][0]-x)*t,y+(b[i][1]-y)*t])
}
export function scaleSpace(h,w,k){
  return [h[0],h[1]*w/k,h[2]*w,h[3]*k/w,h[4],h[5]*k,h[6]/w,h[7]/k,h[8]]
}
export function matrixOfFrame(info,w,h,p){
  const corners=unitQuad.map(([x,y])=>{
    const [u,v]=info.project((x-.5)*w,(y-.5)*h)
    return [u/p.width,v/p.height]
  })
  return quadMap(corners)
}

// Interpolate offsets against measured motion, never absolute screen positions.
// A corrected frame and the original reference remain exact while the texture
// between them continues to move naturally.
export function solvePins(take){
  const {rows,surface,start,ref}=take
  if(!rows?.length)return []
  const coords=rows.map(row=>applyH(row.h,surface))
  const pins=[{f:ref,quad:surface},...(take.pins||[]).filter(a=>a.f!==ref&&a.f>=start&&a.f<start+rows.length)]
  pins.sort((a,b)=>a.f-b.f)
  const smooth=clamp((take.smooth||0)/100,0,1)
  const curve=smooth?coords.map((a,i)=>{
    const span=1+Math.round(5*smooth),sums=a.map(()=>[0,0])
    let sum=0
    for(let j=Math.max(0,i-span);j<=Math.min(rows.length-1,i+span);j++){
      const w=(span+1-Math.abs(i-j))*Math.max(.1,rows[j].score)
      sum+=w
      for(let k=0;k<4;k++){
        sums[k][0]+=coords[j][k][0]*w
        sums[k][1]+=coords[j][k][1]*w
      }
    }
    return mixPath(a,sums.map(([u,v])=>[u/sum,v/sum]),smooth)
  }):coords
  const anchors=pins.map(({f,quad})=>({f,delta:quad.map(([x,y],i)=>[x-curve[f-start][i][0],y-curve[f-start][i][1]])}))
  let j=0
  return rows.map((row,i)=>{
    const f=start+i
    if(f===ref)return I3()
    if(!smooth&&anchors.length===1)return row.h
    while(anchors[j+1]?.f<=f)j++
    const a=anchors[j],b=anchors[j+1]||a
    const d=mixPath(a.delta,b.delta,clamp((f-a.f)/Math.max(1,b.f-a.f),0,1))
    const quad=curve[i].map(([x,y],k)=>[x+d[k][0],y+d[k][1]])
    return between(surface,quad)||row.h
  })
}
// Re-tracking starts from the corrected pose. Store the measured movement in
// the original, uncorrected coordinate system so that solvePins applies the
// manual correction only once. If the solve crosses the original reference,
// distribute residual drift over the interval between the two observations.
export function correctedSegment(take,updated,from,to,pose,reference){
  const {surface,start,ref}=take,rows=take.rows.slice()
  const at=f=>applyH(mm(updated[f-from].h,pose),surface)
  const offset=f=>{
    const points=at(f)
    return applyH(take.rows[f-start].h,surface).map(([x,y],i)=>[x-points[i][0],y-points[i][1]])
  }
  const startDelta=offset(reference)
  const crosses=ref!==reference&&from<=ref&&ref<=to
  const endDelta=crosses?offset(ref):startDelta
  for(let f=from;f<=to;f++){
    if(f===reference||f===ref)continue
    const row=updated[f-from]
    const d=crosses?mixPath(startDelta,endDelta,clamp((f-reference)/(ref-reference),0,1)):startDelta
    const points=at(f).map(([x,y],k)=>[x+d[k][0],y+d[k][1]])
    const h=between(surface,points)
    if(!h)throw Error('重新跟踪时贴合面发生交叉，请更换校正帧或缩小贴合面。')
    rows[f-start]={...row,h}
  }
  return {...take,rows}
}
export function stabilizeMap(h,amount=100,zoom=100){
  const inv=inv3(h)
  if(!inv)return I3()
  const raw=applyH(inv,unitQuad)
  const k=clamp(zoom,25,400)/100
  const corners=mixPath(unitQuad,raw,clamp(amount,0,100)/100).map(([x,y])=>[(x-.5)*k+.5,(y-.5)*k+.5])
  return quadMap(corners)
}
export function viewPinMap(pin,h){
  return pin.mode==='stabilize'?stabilizeMap(h,pin.amount,pin.zoom):normH(mm(h,pin.base||I3()))
}
const resolved=new WeakMap()
export function motionAt(pin,origin,frame,fps){
  const t=pin.take
  const at=clamp((frame-origin)*pin.fps/fps-pin.offset,0,t.rows.length-1)
  let poses=resolved.get(t)
  if(!poses){poses=solvePins(t);resolved.set(t,poses)}
  const i=Math.floor(at),blend=at-i
  let h=poses[i]
  if(blend>1e-6&&poses[i+1]){
    const quad=mixPath(applyH(h,t.surface),applyH(poses[i+1],t.surface),blend)
    h=between(t.surface,quad)||h
  }
  return viewPinMap(pin,h)
}
// Lift H into view space before the perspective divide. This keeps perspective
// interpolation exact on both triangles, including motion-blur subsamples.
export function pinnedMatrix(l,p,f,zoom,mat){
  const pin=l.planePin
  if(!pin||pin.enabled===false)return mat
  const h=motionAt(pin,l.origin,f,p.fps)
  if(!h)return mat
  const x=zoom/p.width,y=zoom/p.height
  const projection=[x,0,.5,0,y,.5,0,0,1]
  const m=mm(mm([1/x,0,-.5/x,0,1/y,-.5/y,0,0,1],h),projection)
  const z=m[6]*mat[12]+m[7]*mat[13]+m[8]*mat[14]
  if(Math.abs(z)<1e-7)return mat
  const k=mat[14]/z
  return mul([m[0]*k,m[3]*k,m[6]*k,0,m[1]*k,m[4]*k,m[7]*k,0,m[2]*k,m[5]*k,m[8]*k,0,0,0,0,1],mat)
}
export function compactTake(t){
  return {...t,rows:t.rows.map(({h,score,inliers,rms,lost})=>({
    h:h.map(v=>round(v,10)),score:round(score,4),inliers,rms:round(rms||0,3),...(lost?{lost:true}:{})
  }))}
}
const finite=(v,limit=1e7)=>Number.isFinite(v)&&Math.abs(v)<=limit
const matrix=m=>Array.isArray(m)&&m.length===9&&m.every(v=>finite(v))&&!!inv3(m)
const path=p=>Array.isArray(p)&&p.length>=3&&p.length<=128&&p.every(a=>Array.isArray(a)&&a.length===2&&a.every(v=>finite(v,100)))
const quad=q=>path(q)&&convex(q)
export function validatePlanePin(l){
  if(l.planePin==null)return
  const {mode,base,take:t,fps,offset,source,amount,zoom}=l.planePin
  const fail=()=>{throw Error('图层「'+l.name+'」的平面跟踪数据不完整')}
  if(!['image','comp','text','video','shape'].includes(l.type)||!['fit','follow','stabilize'].includes(mode)||!matrix(base)||!t||typeof source!=='string'||!(fps>=1&&fps<=120)||!finite(offset)||!finite(amount,100)||!finite(zoom,400))fail()
  if(!Number.isInteger(t.start)||!Number.isInteger(t.end)||!Number.isInteger(t.ref)||t.ref<t.start||t.ref>t.end||
      !Array.isArray(t.rows)||t.rows.length<2||t.rows.length>1800||t.rows.length!==t.end-t.start+1||
      !path(t.area)||!quad(t.surface)||!Array.isArray(t.holes)||t.holes.length>24||!t.holes.every(path)||
      !Array.isArray(t.pins)||t.pins.length>t.rows.length||!finite(t.smooth,100))fail()
  for(const row of t.rows)if(!matrix(row?.h)||!finite(row.score,1)||!finite(row.inliers)||!finite(row.rms)||!convex(applyH(row.h,t.surface)))fail()
  for(const pin of t.pins)if(!Number.isInteger(pin?.f)||pin.f<t.start||pin.f>t.end||!quad(pin.quad))fail()
}
