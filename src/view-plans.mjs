import {isCustom,observerFor,observerProjection,viewCount,defaultObserver,inspectionModes,nextLayout} from './views.mjs'
import {clamp,pos} from './math.mjs'

export const arrangements=[
  {name:'主镜头',layout:'1',views:['camera']},
  {name:'场景对照',layout:'2h',views:['custom1','camera'],split:[.43,.5]},
  {name:'俯视对照',layout:'2v',views:['camera','top'],split:[.5,.62]},
  {name:'多角度',layout:'4',views:['custom1','camera','custom2','custom3'],split:[.5,.5]}
]
const finite=(x,fallback,a=-1e8,b=1e8)=>Number.isFinite(x)?clamp(x,a,b):fallback
function cleanObserver(mode,c){
  const o=defaultObserver(mode)
  for(const k of ['yaw','panX','panY','panZ'])o[k]=finite(c?.[k],o[k])
  o.lens=finite(c?.lens,35,8,180)
  o.pitch=finite(c?.pitch,o.pitch,-90,90)
  o.dist=finite(c?.dist,o.dist,.025,64)
  o.ortho=!isCustom(mode)||!!c?.ortho
  if(c?.wire!=null)o.wire=!!c.wire&&!isCustom(mode)&&['front','top','left','right'].includes(mode)
  return o
}
export function plansOf(p){
  if(!Array.isArray(p.viewPlans))return []
  return p.viewPlans.filter(plan=>plan&&typeof plan.name==='string'&&['1','2h','2v','4'].includes(plan.layout)&&Array.isArray(plan.views)&&plan.views.length===viewCount(plan.layout)&&
    plan.views.every(mode=>mode==='camera'||inspectionModes.includes(mode))&&new Set(plan.views).size===plan.views.length).slice(0,24)
}
export function snapshotPlan(s,name){
  const layout=s.viewLayout,count=viewCount(layout),views=count===1?[s.view]:s.views.slice(0,count)
  return {name:name.trim().slice(0,32)||'视图 '+(plansOf(s.p).length+1),layout,views,active:count===1?0:s.activeSlot,
    split:s.splitRatios[layout]||[.5,.5],zoom:s.zoom,pan:[...s.pan],
    poses:Object.fromEntries(views.filter(m=>m!=='camera').map(m=>[m,{...observerFor(s,m)}]))}
}
export function openPlan(s,plan){
  const slot=clamp(Math.round(finite(plan.active,0)),0,plan.views.length-1)
  const result=nextLayout(s,plan.layout)
  plan.views.forEach((v,i)=>{result.views[i]=v})
  result.activeSlot=slot;result.view=result.views[slot]
  result.splitRatios={...s.splitRatios,[plan.layout]:[0,1].map(i=>finite(plan.split?.[i],.5,.14,.86))}
  if(plan.poses){
    result.observers={...s.observers}
    for(const mode of plan.views)if(mode!=='camera'){
      const cc=cleanObserver(mode,plan.poses?.[mode])
      if(mode==='custom1')result.customCam=cc
      else result.observers[mode]=cc
    }
    result.zoom=finite(plan.zoom,1,.15,8);result.pan=[0,1].map(i=>finite(plan.pan?.[i],0,-1e5,1e5))
  }
  return result
}
export function observerLens(s){
  const {p,view}=s
  const c=observerFor(s,view)
  if(!isCustom(view)||c.ortho)return null
  const projection=observerProjection(p,c,[p.width,p.height])
  const [x,y,z]=pos(projection.eye)
  const focal=projection.focal*36/p.width
  if(focal>500||focal<1)return null
  return {x,y,z,rx:-c.pitch,ry:-c.yaw,rz:0,nodeMode:'one',focal,focus:Math.max(1,Math.max(p.width,p.height)*c.dist)}
}
