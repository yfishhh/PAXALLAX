import {tr} from './locale/i18n.mjs'
import {rectPath,ellipsePath,contourBox,mapContour,quickContour,presetNames} from './contour.mjs'
import {clamp,round,rad} from './math.mjs'
import {id,visual} from './project.mjs'
import {value,setValue} from './keyframes.mjs'

export const canMask=l=>!!l&&(visual(l)||l.type==='adjust')
export const maskModes={add:'相加',subtract:'相减',intersect:'相交',difference:'排除'}
export const tools={maskBox:'变换',maskPen:'钢笔',maskRect:'矩形',maskOval:'椭圆',maskEdit:'编辑'}
export const maskProps=['path','feather','opacity','expand','x','y','mx','my','angle']
export const shortPath=path=>path.map(v=>round(v,4))
export function makePath(a,b,ellipse=false){
  let x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),w=Math.abs(a[0]-b[0]),h=Math.abs(a[1]-b[1])
  return shortPath(ellipse?ellipsePath(x+w/2,y+h/2,w/2,h/2):rectPath(x,y,w,h))
}
export function newMask(l,path,mode='add'){
  const key='ms'+id()
  let n=l.masks.length+1
  const base=tr('蒙版')+' '
  while(l.masks.some(m=>m.name===base+n))n++
  l.masks.push({id:key,name:base+n,mode,enabled:true,invert:false})
  for(const [suffix,v] of Object.entries({path:shortPath(path),feather:0,expand:0,x:0,y:0,opacity:100,mx:100,my:100,angle:0}))l[key+'_'+suffix]=v
  return key
}
export function removeMask(l,id){
  l.masks=l.masks.filter(m=>m.id!==id)
  for(const suffix of maskProps){
    const k=id+'_'+suffix
    delete l[k];delete l.k[k]
    if(l.expr)delete l.expr[k]
    if(l.exprDisabled)delete l.exprDisabled[k]
  }
}
export function segments(path,closed=true){
  const out=[]
  for(let i=0;i<path.length-(closed?0:6);i+=6){
    const next=(i+6)%path.length
    const x=path[i],y=path[i+1],u=path[next],v=path[next+1]
    out.push([[x,y],[x+path[i+4],y+path[i+5]],[u+path[next+2],v+path[next+3]],[u,v]])
  }
  return out
}
export function cubicPoint([a,b,c,d],t){
  const v=1-t
  return a.map((x,i)=>x*v**3+3*b[i]*t*v*v+3*c[i]*t*t*v+d[i]*t**3)
}
function lerp(a,b,t){return a.map((v,i)=>v+(b[i]-v)*t)}
function diff(a,b){return a.map((v,i)=>v-b[i])}
export function subdivide(path,index,t=.5){
  const [a,b,c,d]=segments(path)[index],ab=lerp(a,b,t),bc=lerp(b,c,t),cd=lerp(c,d,t)
  const e=lerp(ab,bc,t),f=lerp(bc,cd,t),g=lerp(e,f,t),p=path.slice()
  const i=index*6,j=(i+6)%path.length
  p.splice(i+4,2,...diff(ab,a))
  p.splice(j+2,2,...diff(cd,d))
  p.splice(i+6,0,...g,...diff(e,g),...diff(f,g))
  return p
}
export function nearestParameter(segment,project,xy){
  let best=.5,dist=Infinity
  const inspect=t=>{
    const [u,v]=project(...cubicPoint(segment,t)),d=(u-xy[0])**2+(v-xy[1])**2
    if(d<dist){best=t;dist=d}
  }
  for(let i=0;i<=40;i++)inspect(i/40)
  for(let step=.0125;step>.00001;step/=2){
    inspect(clamp(best-step,0,1));inspect(clamp(best+step,0,1))
  }
  return clamp(best,.005,.995)
}
export function changeTopology(l,id,index,remove,t){
  const prop=id+'_path',path=l[prop]
  if(!path||index<0||index>=path.length/6||remove&&path.length<=(l.openPath&&id.startsWith('sv')?12:18))return false
  const transform=p=>remove?p.slice(0,index*6).concat(p.slice(index*6+6)):subdivide(p,index,t)
  l[prop]=transform(path)
  for(const key of l.k[prop]||[]){
    key.v=transform(key.v)
    if(key.h){
      // Subdivision is linear. Apply the same topology to relative control
      // offsets, so inserting a vertex preserves interpolated mask frames.
      const first=Object.values(key.h)[0]
      if(first==='hold'||!first){delete key.h;continue}
      const x=transform(Object.values(key.h).map(h=>h[1])),y=transform(Object.values(key.h).map(h=>h[3]))
      key.h=Object.fromEntries(x.map((v,i)=>[i,[first[0],v,first[2],y[i]]]))
    }
  }
  return true
}
export function setVertex(path,index,which,[x,y],free=false){
  const p=path.slice(),i=6*index
  if(!which){p[i]=x;p[i+1]=y}
  else{
    const dx=x-p[i],dy=y-p[i+1]
    p[i+which]=dx;p[i+which+1]=dy
    if(!free){p[i+6-which]=-dx;p[i+7-which]=-dy}
  }
  return shortPath(p)
}
export function smoothVertex(path,index,flat){
  const p=path.slice(),i=6*index
  const prev=(i+p.length-6)%p.length,next=(i+6)%p.length
  const x=flat?0:(p[next]-p[prev])/6,y=flat?0:(p[next+1]-p[prev+1])/6
  p.splice(i+2,4,-x,-y,x,y)
  return shortPath(p)
}
export const frameMask=(l,m)=>l.type==='adjust'||m.space==='frame'
export const screenMasks=l=>!!l?.masks?.some(m=>m.enabled&&(frameMask(l,m)||l.type==='model'))
export function maskTransform(l,m){
  const get=k=>l[m.id+'_'+k],path=get('path'),b=contourBox(path)
  const x=get('x')||0,y=get('y')||0,angle=get('angle')||0,c=Math.cos(angle*rad),s=Math.sin(angle*rad)
  const sx=clamp(get('mx')??100,.01,100000)*.01,sy=clamp(get('my')??100,.01,100000)*.01
  const cx=b.x+x,cy=b.y+y
  return {path,b,cx,cy,sx,sy,x,y,c,s,angle,
    forward:(u,v)=>[cx+(u-b.x)*sx*c-(v-b.y)*sy*s,cy+(u-b.x)*sx*s+(v-b.y)*sy*c],
    inverse:(u,v)=>[b.x+((u-cx)*c+(v-cy)*s)/sx,b.y+((v-cy)*c-(u-cx)*s)/sy]}
}
// An edited contour has a new centre. Compensate for the pivot change so
// unchanged vertices stay fixed even under nonuniform scale and rotation.
export function compensatePath(t,path){
  if(t.sx===1&&t.sy===1&&!t.angle)return path
  const b=contourBox(path),dx=b.x-t.b.x,dy=b.y-t.b.y
  const x=dx*(t.sx*t.c-1)-dy*t.sy*t.s,y=dx*t.sx*t.s+dy*(t.sy*t.c-1)
  return shortPath(mapContour(path,(u,v)=>[u+x,v+y]))
}
export function maskData(l,m,scene=null){
  const get=k=>l[m.id+'_'+k],t=maskTransform(l,m)
  let path=mapContour(t.path,t.forward),unit=1
  if(scene&&!frameMask(l,m)){
    const {project}=scene.info(l),{width,height}=scene.p
    const [a,b]=project(t.cx,t.cy),[c,d]=project(t.cx+1,t.cy),[e,f]=project(t.cx,t.cy+1)
    unit=clamp(Math.sqrt(Math.abs((c-a)*(f-b)-(d-b)*(e-a))),.001,1e3)
    path=mapContour(path,(x,y)=>{
      const [u,v]=project(x,y)
      return [clamp(u-width/2,-1e6,1e6),clamp(v-height/2,-1e6,1e6)]
    })
  }
  return [m.mode,m.invert,path,get('feather')*unit,get('opacity'),get('expand')*unit,0,0]
}
export function copyMask(l,original){
  const id=newMask(l,l[original.id+'_path'],original.mode),next=l.masks.at(-1)
  Object.assign(next,original,{id,name:next.name})
  for(const prop of maskProps){
    const a=original.id+'_'+prop,b=id+'_'+prop
    if(l[a]!=null)l[b]=structuredClone(l[a])
    if(l.k[a])l.k[b]=structuredClone(l.k[a])
    if(l.expr?.[a])l.expr[b]=l.expr[a]
    if(l.exprDisabled?.[a])l.exprDisabled[b]=true
  }
  return next
}
const geometryKeys=['path','mx','my','angle','x','y']
export function fitPreset(l,previous,kind,size,space='frame'){
  if(!Object.hasOwn(presetNames,kind))throw Error('请选择蒙版形状')
  const side=clamp(size,1,65536),wide=['rect','round','ellipse','capsule'].includes(kind)
  const path=quickContour(kind,side*(wide?1.45:1),side*(wide?.82:1))
  let m=previous,preserved=false
  if(!m){
    const id=newMask(l,path)
    m=l.masks.find(q=>q.id===id)
  }else if(geometryKeys.some(k=>l.k[m.id+'_'+k]?.length||l.expr?.[m.id+'_'+k])){
    // A different vertex count must not destroy a hand-animated outline.
    const i=l.masks.indexOf(m),old=m
    m=copyMask(l,old)
    l.masks.splice(i+1,0,l.masks.pop())
    old.enabled=false
    preserved=true
  }
  Object.assign(m,{kind,space,enabled:true,linked:kind==='circle'||kind==='square',name:tr(presetNames[kind])+' '+(l.masks.indexOf(m)+1)})
  for(const [k,v] of Object.entries({path,mx:100,my:100,angle:0,x:0,y:0})){
    const prop=m.id+'_'+k
    l[prop]=v
    delete l.k[prop]
    if(l.expr)delete l.expr[prop]
    if(l.exprDisabled)delete l.exprDisabled[prop]
  }
  return {id:m.id,preserved}
}

