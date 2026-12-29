import {detailTrack,detailSize} from './detail-tracks.mjs'
import {rememberMesh} from './fracture-spec.mjs'
import {clamp,mix,easePresets} from './math.mjs'
import {boneMatch,identityPose} from './rig.mjs'
import {runExpression} from './expressions.mjs'

// Position and point of interest each own a single time-ordered vector track.
export const vectors={position:['x','y','z'],poi:['poiX','poiY','poiZ'],spread:['spreadX','spreadY','spreadZ'],breakCenter:['breakX','breakY','breakZ']}
const lookup=Object.fromEntries(Object.entries(vectors).flatMap(([name,list])=>list.map((axis,i)=>[axis,[name,i]])))
export function axesFor(prop){
  if(Object.hasOwn(vectors,prop))return vectors[prop]
  if(detailTrack(prop))return Array.from('xyz'.slice(0,detailSize(prop)),a=>prop+a)
  const match=boneMatch(prop)
  if(match&&!match[3])return ['x','y','z'].map(a=>prop+a)
}
// A position stays one vector in the project. Only the axes in use may
// contribute to 2D speed, handles or the property list.
const flatChannels=[0,1],spatialChannels=[0,1,2]
const spatialOnly=new Set(['z','rx','ry','spreadZ','flowZ','shadowMix','roughness','metallic','specular','clearcoat','reflection','rim','emission'])
export const activeTrack=(l,k)=>l?.three!==false||!spatialOnly.has(k)
export const channelsFor=(l,k)=>(l?.three===false&&(k==='position'||k==='spread'))||detailSize(k)===2?flatChannels:spatialChannels
export const visibleValue=(l,k,v)=>Array.isArray(v)&&channelsFor(l,k)===flatChannels?v.slice(0,2):v
const jointAxis=prop=>prop?.[0]==='j'?boneMatch(prop)?.[3]:detailTrack(prop)?.[3]
export const channelOf=prop=>lookup[prop]?.[1]??Math.max(0,'xyz'.indexOf(jointAxis(prop)||'x'))
export const trackOf=prop=>lookup[prop]?.[0]||(jointAxis(prop)?prop.slice(0,-1):prop)
export function baseValue(l,prop){
  if(Object.hasOwn(vectors,prop))return vectors[prop].map(a=>l[a])
  const component=detailTrack(prop)
  if(component?.[3])return l[component[1]]?.[channelOf(prop)]
  const m=boneMatch(prop)
  if(!m)return l[prop]
  const v=l[trackOf(prop)]||identityPose(m[2])
  return m[3]?v[channelOf(prop)]:v
}
export const part=(v,i=0)=>Array.isArray(v)?v[i]:v
export const dimensionsOf=k=>Array.isArray(k.v)?k.v.length:1
export const sameKey=(a,b)=>!!a&&!!b&&a.id===b.id&&a.prop===b.prop&&a.f===b.f
export const keyId=a=>JSON.stringify([a.id,a.prop,a.f])
export const refFor=(l,prop,f)=>({id:l.id,prop:trackOf(prop),f})
export const sorted=keys=>keys.sort((a,b)=>a.f-b.f)
export const LINEAR=easePresets['线性'],SMOOTH=easePresets['缓入缓出']
export const isLinear=e=>Array.isArray(e)&&e[0]===e[1]&&e[2]===e[3]
export const modeOf=k=>k.mode||(k.e==='hold'?'hold':k.h||!isLinear(k.e)?'ease':'linear')
export const modes={linear:'普通',hold:'定格',ease:'缓动'}
export const isPath=prop=>prop.endsWith('_path')
export function setBase(l,prop,v){
  if(jointAxis(prop)){
    const name=trackOf(prop),vec=baseValue(l,name).slice()
    vec[channelOf(prop)]=v;l[name]=vec
  }else if(vectors[prop])vectors[prop].forEach((a,i)=>{l[a]=v[i]})
  else l[prop]=v
}
export function setPart(k,i,v){
  if(Array.isArray(k.v))k.v[i]=v
  else k.v=v
}
const bez=(a,b,c,d,t)=>{const s=1-t;return a*s*s*s+3*b*s*s*t+3*c*s*t*t+d*t*t*t}
const der=(a,b,c,d,t)=>3*((b-a)*(1-t)**2+2*(c-b)*t*(1-t)+(d-c)*t*t)
function atTime(x1,x2,t){
  if(t<=0||t>=1)return clamp(t,0,1)
  if(x1===1/3&&x2===2/3)return t
  let lo=0,hi=1,u=t
  for(let i=0;i<22;i++){
    const v=bez(0,x1,x2,1,u)-t
    if(Math.abs(v)<1e-10)break
    if(v<0)lo=u;else hi=u
    const next=u-v/der(0,x1,x2,1,u)
    u=next>lo&&next<hi?next:(lo+hi)/2
  }
  return u
}
// h stores per-component control arms in units of the property, relative to
// the two endpoints. Equal-valued keys can still have nonzero speed.
export function handles(a,b,i=0){
  const h=a.h?.[i]
  if(h)return h
  const e=a.e||SMOOTH
  if(e==='hold')return 'hold'
  const d=part(b.v,i)-part(a.v,i)
  if(isLinear(e))return [1/3,d/3,2/3,-d/3]
  return [e[0],e[1]*d,e[2],(e[3]-1)*d]
}
export function sample(a,b,i,t,velocity=false,fps=1){
  const from=part(a.v,i),to=part(b.v,i)
  const h=handles(a,b,i)
  if(h==='hold')return velocity?0:(a.reverseHold?t>0:t>=1)?to:from
  const [x1,d1,x2,d2]=h
  const u=atTime(x1,x2,t)
  if(!velocity)return bez(from,from+d1,to+d2,to,u)
  const timeRate=der(0,x1,x2,1,u)
  if(timeRate<1e-9){
    const u2=u<.5?1e-5:1-1e-5
    return der(from,from+d1,to+d2,to,u2)*fps/(Math.max(1,b.f-a.f)*Math.max(1e-9,der(0,x1,x2,1,u2)))
  }
  return der(from,from+d1,to+d2,to,u)*fps/((b.f-a.f)*timeRate)
}
export function speedAt(a,b,channel,t,fps,axes=spatialChannels){
  if(channel>=0)return sample(a,b,channel,t,true,fps)
  return Math.hypot(...axes.map(i=>sample(a,b,i,t,true,fps)))
}
export function indexAt(keys,f){
  let lo=0,hi=keys.length
  while(lo<hi){const mid=(lo+hi)>>1;if(keys[mid].f<=f)lo=mid+1;else hi=mid}
  return lo-1
}
export function evaluateTrack(keys,f,frame=f){
  if(f<=keys[0].f)return keys[0].v
  const i=indexAt(keys,f),a=keys[i],b=keys[i+1]
  if(!b||a.f===f)return a.v
  const t=(f-a.f)/(b.f-a.f)
  // A hold is a hard cut even when the shutter straddles its endpoint.
  const at=j=>frame===b.f&&(a.h?.[j]||a.e)==='hold'?part(b.v,j):sample(a,b,j,t)
  return Array.isArray(a.v)?a.v.map((_,j)=>at(j)):at(0)
}
export function value(l,prop,f){
  const name=trackOf(prop),keys=l.k[name]
  if(!keys?.length)return baseValue(l,prop)
  const result=evaluateTrack(keys,f)
  return name===prop?result:result[channelOf(prop)]
}
export function evaluate(l,f,frame=f,p=null,index=1){
  const hasKeys=Object.keys(l.k).length>0
  const exprKeys=l.expr?Object.keys(l.expr).filter(k=>l.expr[k]&&!l.exprDisabled?.[k]):[]
  if(!hasKeys&&!exprKeys.length)return l
  const out={...l}
  if(l.breakOn&&l.type==='model')rememberMesh(l,out)
  if(hasKeys)for(const [prop,keys] of Object.entries(l.k))if(keys.length)setBase(out,prop,evaluateTrack(keys,f,frame))
  for(const prop of exprKeys){
    try{
      setBase(out,prop,runExpression(l.expr[prop],prop,baseValue(out,prop),l.k[prop],l,f,p,index))
    }catch{}
  }
  return out
}
export function setEase(k,e){
  k.e=e;delete k.h;delete k.mode;delete k.reverseHold
}
export function setHandle(a,b,i,end,time,delta){
  let h=handles(a,b,i)
  if(h==='hold'){
    h=[1/3,0,2/3,0]
    if(a.e==='hold')a.e=SMOOTH
  }else h=h.slice()
  if(end){h[2]=clamp(time,.001,.999);h[3]=delta}
  else{h[0]=clamp(time,.001,.999);h[1]=delta}
  a.h??={};a.h[i]=h;a.mode='ease'
}
export function setSpeed(a,b,axis,end,influence,velocity,fps,axes=spatialChannels){
  const ratio=clamp(influence,.001,.999)
  const span=(b.f-a.f)/fps
  let dirs
  if(axis<0){
    const d=axes.map(i=>sample(a,b,i,end?1:0,true,fps))
    const path=axes.map(i=>b.v[i]-a.v[i])
    const tangent=Math.hypot(...d)>1e-6?d:Math.hypot(...path)>1e-7?path:[1,0,0]
    dirs=tangent.map(n=>n/Math.hypot(...tangent))
  }
  for(const i of axis<0?axes:[axis]){
    const dt=ratio
    const dv=(axis<0?Math.max(0,velocity)*dirs[i]:velocity)*dt*span
    setHandle(a,b,i,end,end?1-dt:dt,end?-dv:dv)
  }
}
// Exact subdivision permits merging old XYZ timelines without changing
// their original motion, even where one channel holds and another eases.
function piece(a,b,j,start,end){
  const h=handles(a,b,j)
  if(h==='hold')return h
  const [x1,d1,x2,d2]=h,y0=part(a.v,j),y3=part(b.v,j)
  const u=atTime(x1,x2,(start-a.f)/(b.f-a.f)),v=atTime(x1,x2,(end-a.f)/(b.f-a.f)),k=(v-u)/3
  const span=(end-start)/(b.f-a.f)
  return [clamp(k*der(0,x1,x2,1,u)/span,0,1),k*der(y0,y0+d1,y3+d2,y3,u),
    clamp(1-k*der(0,x1,x2,1,v)/span,0,1),-k*der(y0,y0+d1,y3+d2,y3,v)]
}
function mergeTrack(l,name,lanes){
  const times=[...new Set(lanes.flatMap(keys=>keys.map(k=>k.f)))].sort((a,b)=>a-b)
  if(!times.length){delete l.k[name];return}
  l.k[name]=times.map((f,n)=>{
    const end=times[n+1],h={},v=[]
    let e=null
    for(const [j,keys] of lanes.entries()){
      const i=indexAt(keys,f),a=keys[i],b=keys[i+1]
      v.push(keys.length?evaluateTrack(keys,f):l[vectors[name][j]])
      if(!a||!b||end==null)continue
      const source=a.e||SMOOTH
      if(!e)e=source
      if(a.f!==f||b.f!==end||a.h||JSON.stringify(source)!==JSON.stringify(e))h[j]=piece(a,b,0,f,end)
    }
    const k={f,v,e:e||SMOOTH}
    if(Object.keys(h).length){k.h=h;k.mode='ease'}
    return k
  })
}
export function unifyVectors(l){
  for(const [name,axes] of Object.entries(vectors)){
    if(!axes.some(a=>l.k[a]))continue
    mergeTrack(l,name,axes.map(a=>l.k[a]||[]))
    for(const a of axes)delete l.k[a]
  }
}
export function splitVectors(l){
  for(const [name,axes] of Object.entries(vectors)){
    if(!l.k[name])continue
    axes.forEach((a,i)=>{
      l.k[a]=l.k[name].map(k=>{
        const next={f:k.f,v:k.v[i],e:k.e}
        if(k.h?.[i])next.h={0:k.h[i]}
        return next
      })
    })
    delete l.k[name]
  }
}
export function putKey(l,prop,f,v,e){
  const keys=l.k[prop]??=[]
  const i=indexAt(keys,f),found=keys[i]
  if(found?.f===f){found.v=Array.isArray(v)?v.slice():v;if(e)setEase(found,e);return found}
  const k={f,v:Array.isArray(v)?v.slice():v,e:e||SMOOTH}
  keys.splice(i+1,0,k)
  return k
}
export function key(l,prop,f,v,e){
  const name=trackOf(prop)
  if(name!==prop){
    const keys=l.k[name]
    const at=indexAt(keys||[],f)
    if(!e&&at>=0&&keys[at]?.f!==f&&keys[at+1])toggleKey(l,name,f)
    const xyz=value(l,name,f).slice();xyz[channelOf(prop)]=v
    return putKey(l,name,f,xyz,e)
  }
  return putKey(l,prop,f,v,e)
}
export function setValue(l,prop,f,v,auto=false){
  const name=trackOf(prop)
  if(l.k[name]?.length||auto)key(l,prop,f,v)
  else setBase(l,prop,v)
}
export function toggleKey(l,prop,f){
  const name=trackOf(prop),keys=l.k[name],i=keys?.findIndex(k=>k.f===f)??-1
  if(i===-1){
    if(keys?.length&&f>keys[0].f&&f<keys.at(-1).f){
      const left=indexAt(keys,f),a=keys[left],b=keys[left+1]
      const middle=key(l,name,f,value(l,name,f),a.e)
      if(a.e!=='hold'||a.h){
        const leftH={},rightH={}
        for(let j=0;j<dimensionsOf(a);j++){
          leftH[j]=piece(a,b,j,a.f,f);rightH[j]=piece(a,b,j,f,b.f)
        }
        const mode=modeOf(a)
        a.h=leftH;middle.h=rightH;a.mode=middle.mode=mode
      }
    }else key(l,name,f,value(l,name,f))
  }else{
    const [k]=keys.splice(i,1)
    if(!keys.length){setBase(l,name,k.v);delete l.k[name]}
  }
}
export function setMode(keys,index,mode){
  if(!keys?.[index])return
  const k=keys[index],prev=keys[index-1],next=keys[index+1]
  const e={linear:LINEAR,hold:'hold',ease:SMOOTH}[mode]
  if(!e)return
  setEase(k,e);k.mode=mode
  if(prev&&mode!=='hold'&&prev.e!=='hold'&&!isPathValue(k.v)){
    // The incoming handle belongs to the left segment. Keep its other end.
    if(!prev.h&&modeOf(prev)===mode)return
    const previousMode=modeOf(prev)
    for(let j=0;j<dimensionsOf(k);j++){
      const slope=mode==='linear'?(part(prev.v,j)-part(k.v,j))/3:0
      setHandle(prev,k,j,true,mode==='linear'?2/3:.58,slope)
    }
    prev.mode=previousMode
  }
}
const isPathValue=v=>Array.isArray(v)&&v.length>3
export function formatValue(v){
  if(Array.isArray(v))return v.length>3?v.length/6+' 个顶点':v.map(n=>+n.toFixed(2)).join('  /  ')
  return String(+v.toFixed(2))
}

