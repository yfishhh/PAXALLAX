import {validateFigure,figureSkin,jointNames} from './figure.mjs'
import {clamp,rad} from './math.mjs'
import {checkDetail,removeDetail} from './detail-tracks.mjs'

export const maxPins=48
export const pinFields=['pos','size','turn','sway','speed','phase']
export const pinNames={pos:'位置',size:'半径',turn:'扭转',sway:'摆幅',speed:'频率',phase:'相位'}
export const pinTypes={move:'移动',hold:'固定',hair:'发丝',cloth:'衣摆',breath:'呼吸',joint:'关节'}
export const puppetActive=l=>!!(l?.puppet?.pins?.length&&l.puppet.enabled!==false)
export const canPuppet=l=>['image','video','comp'].includes(l?.type)
export function validatePuppet(l){
  const p=l.puppet
  if(!p)return
  const seen=new Set()
  if(!canPuppet(l)||!Array.isArray(p.pins)||p.pins.length>maxPins||![32,56,88,128].includes(p.mesh)||!Number.isFinite(p.stiff))throw Error('木偶网格数据有误')
  for(const a of p.pins){
    if(typeof a.id!=='string'||!/^pp[a-z0-9]{4,30}$/.test(a.id)||seen.has(a.id)||!Object.hasOwn(pinTypes,a.kind)||
      ![a.x,a.y].every(Number.isFinite)||typeof a.name!=='string'||!pinFields.every(k=>l[a.id+'_'+k]!=null))throw Error('木偶控制钉数据有误')
    checkDetail(l,a.id,pinFields)
    seen.add(a.id)
  }
  validateFigure(l)
}
export function addPin(l,x,y,kind,token){
  const p=l.puppet??={enabled:true,mesh:56,stiff:58,pins:[]}
  if(!canPuppet(l)||p.pins.length>=maxPins||!Number.isFinite(x+y))return
  const length=Math.min(l.w,l.h)
  const n=p.pins.reduce((n,a)=>Math.max(n,a.order||0),0)+1
  const pin={id:token,name:String(n),kind,x,y,order:n}
  p.enabled=true
  p.pins.push(pin)
  const opts={pos:[0,0],turn:0,size:Math.max(12,length*(kind==='joint'?.62:.4)),
    sway:Math.max(1,length*(kind==='breath'?.015:.047)),speed:kind==='breath'?.3:.55,phase:p.pins.length*29-29}
  for(const field of pinFields)l[token+'_'+field]=opts[field]
  return pin
}
export function removePin(l,id){
  if(!l.puppet||Object.values(l.puppet.actor?.ids||{}).includes(id))return
  l.puppet.pins=l.puppet.pins.filter(a=>a.id!==id)
  removeDetail(l,id,pinFields)
  if(!l.puppet.pins.length)delete l.puppet
}
export function pinName(l,prop){
  const [token,k]=prop.split('_'),a=l.puppet?.pins.find(a=>a.id===token)
  const role=Object.keys(l.puppet?.actor?.ids||{}).find(r=>l.puppet.actor.ids[r]===token)
  return role?jointNames[role]+' · '+(k==='bend'?'弯曲方向':k==='turn'?'旋转':pinNames[k]||k):a?'钉 '+a.name+' · '+pinNames[k]:prop
}
export function pinPose(l,pin,time){
  const {id,x,y,kind}=pin,hold=kind==='hold'
  const size=clamp(l[id+'_size'],2,32768)
  let [dx,dy]=hold?[0,0]:l[id+'_pos']
  let angle=hold?0:l[id+'_turn']*rad
  if(kind!=='move'&&!hold&&kind!=='joint'){
    const phase=time*2*Math.PI*l[id+'_speed']+l[id+'_phase']*rad
    const a=clamp(l[id+'_sway'],0,4096),wave=Math.sin(phase)
    if(kind==='breath')dy-=a*wave
    else if(kind==='hair'){
      dx+=a*(.8*wave+.2*Math.sin(phase*2))
      dy+=a*.16*(1-Math.cos(phase*2));angle-=a/size*wave*.32
    }else{
      dx+=a*wave;dy+=a*.36*Math.sin(phase*2);angle+=a/size*Math.sin(phase-.5)*.5
    }
  }
  return {x,y,dx:clamp(dx,-32768,32768),dy:clamp(dy,-32768,32768),size,weight:kind==='joint'?1.65:1,
    cos:Math.cos(angle),sin:Math.sin(angle),hold}
}
export function puppetPoses(l,time){
  const skin=l.puppet.actor?figureSkin(l):null
  const pose=l.puppet.pins.map(p=>skin?.byId.get(p.id)||pinPose(l,p,time))
  if(skin)pose.push(...skin.extra)
  return pose
}
// Same rigid moving least squares as the WebGL and Direct3D vertex programs.
// Express the reference point at the origin for numerical stability.
// A virtual fixed point at the sample fades the field to rest at the boundary.
export function warpPoint(pose,x,y,stiff){
  let sum=.13,px=0,py=0,qx=0,qy=0,dot=0,cross=0,tx=0,ty=0
  for(const a of pose){
    const u=a.x-x,v=a.y-y,d=(u*u+v*v)/(a.size*a.size)
    if(d>=1)continue
    if(d<1e-10)return [x+a.dx,y+a.dy]
    const weight=a.weight*(1-d)**3/(d+.0001),b=u+a.dx,c=v+a.dy
    sum+=weight
    px+=weight*u;py+=weight*v;qx+=weight*b;qy+=weight*c
    // A short pair of oriented handles regularizes a single control. With only
    // the pin and the fixed border, a translation otherwise rotates nearby
    // pixels through a half turn whenever the pin crosses a sample.
    const arm2=.012*a.size*a.size
    dot+=weight*(u*b+v*c+arm2*a.cos);cross+=weight*(u*c-v*b+arm2*a.sin)
    tx+=weight*(b-a.cos*u+a.sin*v);ty+=weight*(c-a.sin*u-a.cos*v)
  }
  px/=sum;py/=sum
  dot-=px*qx+py*qy;cross-=px*qy-py*qx
  const length=Math.hypot(dot,cross)
  if(length<.0001)return [x+tx/sum,y+ty/sum]
  const c=dot/length,s=cross/length,k=clamp(stiff/100,0,1)
  return [x+tx/sum+k*((qx-px*sum-tx)/sum+px-c*px+s*py),
    y+ty/sum+k*((qy-py*sum-ty)/sum+py-s*px-c*py)]
}
export function puppetGrid(l){
  const m=l.puppet.mesh,d=Math.max(l.w,l.h,1)
  return [Math.max(8,Math.ceil(l.w*m/d)),Math.max(8,Math.ceil(l.h*m/d))]
}
// Invert the projected deformation by damped Newton iterations. A user may
// place a new pin after moving the first one without changing the bind pose.
export function unwarp(pose,x,y,stiff){
  let a=x,b=y
  for(let i=0;i<9;i++){
    const [u,v]=warpPoint(pose,a,b,stiff),dx=x-u,dy=y-v
    if(Math.hypot(dx,dy)<.01)break
    const [x1,y1]=warpPoint(pose,a+1,b,stiff),[x2,y2]=warpPoint(pose,a,b+1,stiff)
    const det=(x1-u)*(y2-v)-(y1-v)*(x2-u)
    if(Math.abs(det)<.05){a+=dx*.5;b+=dy*.5}
    else{a+=clamp((dx*(y2-v)-dy*(x2-u))/det,-160,160);b+=clamp((dy*(x1-u)-dx*(y1-v))/det,-160,160)}
  }
  return [a,b]
}
