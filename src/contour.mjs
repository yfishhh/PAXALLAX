// One representation for procedural silhouettes, pen shapes and closed masks.
// Knot coordinates are absolute. The incoming and outgoing handles are relative.
import {clamp,round,rad} from './math.mjs'
const k=.5522847498307936
const flat=(x,y)=>[x,y,0,0,0,0]
export const contourNames={rect:'矩形',ellipse:'椭圆',polygon:'多边形',star:'星形',triangle:'三角形',diamond:'菱形',capsule:'胶囊',heart:'心形',cross:'十字',arrow:'箭头',spark:'四角星',petal:'花瓣',gear:'齿轮',ring:'圆环'}
export const presetNames={circle:'正圆',square:'正方形',rect:'矩形',round:'圆角矩形',ellipse:'椭圆',star:'星形',polygon:'多边形',heart:'心形',triangle:'三角形',diamond:'菱形',capsule:'胶囊',spark:'四角星'}
export function rectPath(x,y,w,h,r=0){
  const a=clamp(r,0,Math.min(w,h)/2),b=k*a
  if(a<=.0001)return [...flat(x,y),...flat(x+w,y),...flat(x+w,y+h),...flat(x,y+h)]
  return [x+a,y,-b,0,0,0,x+w-a,y,0,0,b,0,x+w,y+a,0,-b,0,0,x+w,y+h-a,0,0,0,b,
    x+w-a,y+h,b,0,0,0,x+a,y+h,0,0,-b,0,x,y+h-a,0,b,0,0,x,y+a,0,0,0,-b]
}
export function ellipsePath(x,y,u,v){
  return [x,y-v,-u*k,0,u*k,0,x+u,y,0,-v*k,0,v*k,x,y+v,u*k,0,-u*k,0,x-u,y,0,v*k,0,-v*k]
}
export function mapContour(a,fn){
  const out=[]
  for(let i=0;i<a.length;i+=6){
    const x=a[i],y=a[i+1],[u,v]=fn(x,y)
    const [p,q]=fn(x+a[i+2],y+a[i+3]),[r,s]=fn(x+a[i+4],y+a[i+5])
    out.push(u,v,p-u,q-v,r-u,s-v)
  }
  return out
}
export function contourBox(path){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  function point(x,y){
    x0=Math.min(x0,x);x1=Math.max(x1,x)
    y0=Math.min(y0,y);y1=Math.max(y1,y)
  }
  for(let i=0;i<path.length;i+=6){
    const j=(i+6)%path.length
    point(path[i],path[i+1])
    for(let d=0;d<2;d++){
      if(!path[i+4+d]&&!path[j+2+d])continue
      const p=path[i+d],q=p+path[i+4+d],s=path[j+d],r=s+path[j+2+d]
      const a=s-3*r+3*q-p,b=2*(r-2*q+p),c=q-p,disc=b*b-4*a*c
      if(disc<0)continue
      const roots=Math.abs(a)<1e-9?[-c/b]:[(-b-Math.sqrt(disc))/(2*a),(-b+Math.sqrt(disc))/(2*a)]
      for(const t of roots)if(t>0&&t<1){
        const v=1-t,at=p*v*v*v+3*q*t*v*v+3*r*v*t*t+s*t*t*t
        if(d)point(path[i],at);else point(at,path[i+1])
      }
    }
  }
  return {x0,y0,x1,y1,x:(x0+x1)*.5,y:(y0+y1)*.5,w:Math.max(.0001,x1-x0),h:Math.max(.0001,y1-y0)}
}
export function fitPath(path,w,h,x=0,y=0){
  const b=contourBox(path)
  return mapContour(path,(u,v)=>[x+(u-b.x)*w/b.w,y+(v-b.y)*h/b.h])
}
function rounded(points,r){
  if(!r)return points.flatMap(q=>flat(...q))
  const a=[]
  for(const [i,[x,y]] of points.entries()){
    const side=j=>{
      const [u,v]=points[(i+j+points.length)%points.length],t=Math.min(.495,r/Math.max(.0001,Math.hypot(u-x,v-y)))
      return [(u-x)*t,(v-y)*t]
    }
    const [u,v]=side(-1),[s,t]=side(1)
    a.push(x+u,y+v,0,0,-u*2/3,-v*2/3,x+s,y+t,-s*2/3,-t*2/3,0,0)
  }
  return a
}
export function silhouette(kind,w,h,o={}){
  const U=w/2,V=h/2,r=clamp(o.radius||0,0,Math.min(U,V)),n=clamp(Math.round(o.sides??(kind==='polygon'?6:5)),3,60)
  const a=clamp((o.innerRadius??43)/100,.01,.99)
  const by=(x,y)=>[x*U,y*V]
  if(['ellipse','circle','ring'].includes(kind))return ellipsePath(0,0,U,V)
  if(['rect','square','round','capsule'].includes(kind))return rectPath(-U,-V,w,h,kind==='capsule'?Math.min(U,V):kind==='round'?Math.min(U,V)*.27:r)
  if(kind==='heart')return fitPath([0,1,-.13,-.18,.13,-.18,1,-.32,0,.58,0,-.81,0,-.66,.36,-.67,-.36,-.67,-1,-.32,0,-.81,0,.58],w,h)
  if(kind==='cross')return rounded([[-a,-1],[a,-1],[a,-a],[1,-a],[1,a],[a,a],[a,1],[-a,1],[-a,a],[-1,a],[-1,-a],[-a,-a]].map(q=>by(...q)),r)
  if(kind==='arrow')return rounded([[-1,-a],[.12,-a],[.12,-1],[1,0],[.12,1],[.12,a],[-1,a]].map(q=>by(...q)),r)
  if(kind==='spark')return [0,-V,-U*a*.4,V*a,U*a*.4,V*a,U,0,-U*a,-V*a*.4,-U*a,V*a*.4,0,V,U*a*.4,-V*a,-U*a*.4,-V*a,-U,0,U*a,V*a*.4,U*a,-V*a*.4]
  const count=kind==='triangle'?3:kind==='diamond'?4:kind==='star'||kind==='petal'?n*2:kind==='gear'?n*4:n
  const pts=Array.from({length:count},(_,i)=>{
    const v=kind==='gear'?(i%4<2?1:a):['star','petal'].includes(kind)&&i%2?a:1
    const t=(i-(kind==='gear'?.5:0))*2*Math.PI/count
    return by(Math.sin(t)*v,-Math.cos(t)*v)
  })
  if(kind==='petal')return pts.flatMap(([x,y],i)=>{
    const prev=pts[(i+count-1)%count],next=pts[(i+1)%count],z=i%2?.16:.41
    const dx=(next[0]-prev[0])*z,dy=(next[1]-prev[1])*z
    return [x,y,-dx,-dy,dx,dy]
  })
  return rounded(pts,r)
}
export function transformPath(path,{x=0,y=0,sx=1,sy=1,angle=0,cx=0,cy=0}){
  const c=Math.cos(angle*rad),s=Math.sin(angle*rad)
  return mapContour(path,(a,b)=>[cx+x+c*(a-cx)*sx-s*(b-cy)*sy,cy+y+s*(a-cx)*sx+c*(b-cy)*sy])
}
export function quickContour(kind,w,h){
  return fitPath(silhouette(kind,w,h),w,h).map(v=>round(v,5))
}
