import {clamp,chain,rotate,translate,inverse,pos} from './math.mjs'
import {trackedPointWorld,trackedPlaneTransform} from './tracking.mjs'
import {projectH} from './vision.mjs'

const ok=q=>Number.isFinite(q?.x)&&Number.isFinite(q?.y)
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
const median=a=>{const b=a.sort((a,b)=>a-b);return .5*(b[b.length>>1]+b[(b.length-1)>>1])}
const byFrame=list=>new Map((list||[]).map(o=>[o.f,o]))
export function compositionPoint(q,p,size,solved){
  const k=p.width/size.w
  return {x:q.x/size.scaleX,y:q.y/size.scaleY,relDepth:q.relDepth||0,
    world:solved&&q.world?[q.world[0]*k,p.height/2+(q.world[1]-size.h/2)*k,q.world[2]*k]:undefined}
}
function camera(k,plan,p,size){
  const eye=chain(translate(k.x,k.y,k.z),rotate(k.rx||0,k.ry||0,k.rz||0))
  const focal=p.width*(k.focal||plan.focalMm||35)/36,view=inverse(eye)
  return {eye,project(q){
    const [x,y,z]=pos(view,q.x,q.y,q.z),s=focal/Math.max(.01,z)
    return {x:(p.width/2+x*s)*size.scaleX,y:(p.height/2+y*s)*size.scaleY,s,z}
  }}
}
function neighbours(analysis,seed,lookup){
  const {w}=analysis.analysisSize
  return (analysis.firstPoints||[]).filter(q=>q.id!==seed.id&&!q.foreground&&lookup.has(q.id)
    &&(!q.solved||!seed.solved||Math.abs(q.relDepth-seed.relDepth)<.16*(1+seed.relDepth)))
    .map(q=>({q,d:distance(seed,q)})).filter(({d})=>d<w*.16).sort((a,b)=>a.d-b.d)
    .slice(0,12).map(({q,d})=>({q,d,obs:byFrame(lookup.get(q.id))}))
}
// A local, outlier-resistant correction to the global image motion. Only use
// this for gaps where no reliable observation of the anchor survives.
function localGuide(points,project,seed){
  const rows=[]
  for(const {q,d,obs} of points){
    const actual=obs.get(project.f)
    if(!actual?.inlier)continue
    const g=project.at(q)
    rows.push({x:actual.x-g.x,y:actual.y-g.y,d})
  }
  if(rows.length<3)return null
  const m={x:median(rows.map(q=>q.x)),y:median(rows.map(q=>q.y))}
  let x=0,y=0,t=0,hits=0
  for(const q of rows){
    const e=distance(m,q)
    if(e>1.15)continue
    const w=1/((6+q.d)*(1+e*e))
    t+=w;x+=w*q.x;y+=w*q.y;hits++
  }
  return hits>=3?{x:seed.x+x/t,y:seed.y+y/t}:null
}
function anchors(analysis,plan,p,layer,seed,point,track,plane,views,mode){
  const size=analysis.analysisSize,{w,h}=size
  const lookup=new Map((analysis.cloud||[]).map(t=>[t.id,t.obs]))
  const pts=(plane?.points||[seed]).map((q,j)=>{
    const c=compositionPoint(q,p,size,plan.solved)
    const world=trackedPointWorld(plan,layer,p,c.x,c.y,plan.solved?c.relDepth:0,c.world)
    return {q,world,depth:views[0].project(world).z,obs:byFrame(lookup.get(q.id)),patch:track?.anchor?.[j]}
  })
  const near=mode==='surface'&&!seed.foreground?neighbours(analysis,seed,lookup):[]
  const basis=trackedPlaneTransform(plan,layer,p,point,{alignPlane:!!plane,useDepth:plan.solved})
  const rows=views.map((view,i)=>{
    const raw=view.project(basis),H=analysis.poses?.[i]?.H
    const at=q=>H?projectH(H,q.x,q.y,w,h):q
    const global=at(seed)
    const fallback=plan.solved&&!!(seed.solved||plane)||!ok(global)||!H?raw:global
    let dx=0,dy=0,weight=0,hits=0,confidence=0
    for(const {q,world,depth,obs,patch} of pts){
      const pred=view.project(world),o=obs.get(i),reg=patch?.[i]
      const flow=!plane&&track?.points?.[i]
      // A fixed appearance match takes priority over seeded flow. The cloud
      // observation must have passed reverse-flow verification.
      const primary=o&&(o.inlier||q.foreground||mode==='feature')?o:null
      const ref=primary||(flow?.ok&&flow.ncc>=.78?flow:null)
      const trusted=reg&&reg.ncc>=.79&&(!ref||distance(reg,ref)<2.5||reg.ncc>.91)
      let actual=trusted?reg:ref,qual=trusted?reg.ncc:primary?.inlier ? .76 : .58
      if(i===0){actual=q;qual=1}
      if(!ok(actual)||pred.z<.01||raw.z<.01)continue
      if(!trusted&&patch?.length&&i&&!primary&&(!reg||!ref||distance(reg,ref)>1.5))continue
      if(!trusted&&mode==='surface'&&!q.foreground&&!primary&&distance(actual,pred)>w*.022&&distance(actual,at(q))>w*.022)continue
      if(!trusted&&patch?.length&&!reg&&primary&&!primary.inlier&&i)continue
      // At the projected triangle centroid the three barycentric image
      // weights are equal. Preserve the perspective of the original plane.
      const k=plane?pred.z/Math.max(1,depth):1
      weight+=k;dx+=(actual.x-pred.x)*k;dy+=(actual.y-pred.y)*k;hits++;confidence+=qual
    }
    const direct=hits>=(plane?2:1)
    const guide=direct||mode==='feature'||seed.foreground||fallback===raw?null:localGuide(near,{f:i,at},global)
    const goal=direct?{x:raw.x+dx/weight,y:raw.y+dy/weight}:guide
    const base=fallback
    return {raw,base,goal,confidence:direct?confidence/hits:guide ? .42 : 0,direct,frame:plan.keys[i].f}
  })
  return {rows,basis}
}
// Fill only the residual, never the actual screen path. Pans and deliberate
// shake survive a missing patch or a brief occlusion.
function bridge(rows,mode){
  const n=rows.length,valid=[]
  for(const r of rows)if(r.goal){r.dx=r.goal.x-r.base.x;r.dy=r.goal.y-r.base.y}
  for(let i=0;i<n;i++){
    const a=rows[i-1],r=rows[i],b=rows[i+1]
    if(a?.direct&&r.direct&&b?.direct){
      const ex=r.dx-(a.dx+b.dx)*.5,ey=r.dy-(a.dy+b.dy)*.5
      const delta=Math.hypot(ex,ey)
      if(delta>2.4+1.4*Math.hypot(a.dx-b.dx,a.dy-b.dy)&&r.confidence<.93){
        r.goal=null;r.direct=false
      }else if(mode==='surface'&&delta<.5){
        const gain=(r.confidence>.88 ? .32 : .56)*(1-delta/.5)
        r.noiseX=ex*gain;r.noiseY=ey*gain
      }
    }
    if(r.goal)valid.push(i)
  }
  let next=0
  for(let i=0;i<n;i++){
    const r=rows[i]
    if(r.goal){r.dx-=r.noiseX||0;r.dy-=r.noiseY||0;next++}
    else{
      const a=rows[valid[next-1]],b=rows[valid[next]]
      const t=a&&b?(r.frame-a.frame)/(b.frame-a.frame):a?0:1
      r.dx=(a?.dx||0)*(1-t)+(b?.dx||0)*t;r.dy=(a?.dy||0)*(1-t)+(b?.dy||0)*t
    }
    r.x=r.base.x+r.dx;r.y=r.base.y+r.dy
  }
}
function manual(rows,pins,fps){
  const radius=clamp(Math.round(fps*.42),5,30)
  const guides=(pins||[]).filter(q=>ok(q)&&rows[q.f]).map(q=>({
    f:rows[q.f].frame,x:q.x-rows[q.f].x,y:q.y-rows[q.f].y
  })).sort((a,b)=>a.f-b.f)
  if(!guides.length)return
  let next=0
  const fall=x=>{const a=clamp(x,0,1);return 1-a*a*(3-2*a)}
  for(const r of rows){
    const f=r.frame
    while(next<guides.length&&guides[next].f<=f)next++
    const a=guides[next-1],b=guides[next]
    const length=a&&b?Math.min(radius,b.f-a.f):radius
    const ka=a?fall((f-a.f)/length):0,kb=b?fall((b.f-f)/length):0
    r.x+=(a?.x||0)*ka+(b?.x||0)*kb;r.y+=(a?.y||0)*ka+(b?.y||0)*kb
    r.manual=a?.f===f
  }
}
export function anchorLock(analysis,plan,p,layer,seed,track,plane=null,mode='surface',pins=[]){
  if(!seed||!plan?.keys?.length||!analysis?.analysisSize)return null
  const size=analysis.analysisSize
  const map=q=>compositionPoint(q,p,size,plan.solved)
  const point={...map(seed),planePoints:plane?.points?.map(map)||null}
  const views=plan.keys.map(k=>camera(k,plan,p,size))
  const {rows,basis}=anchors(analysis,plan,p,layer,seed,point,track,plane,views,mode)
  bridge(rows,mode)
  if(mode!=='world')manual(rows,pins,p.fps)
  const offsets=[],basisR=rotate(basis.rx,basis.ry,basis.rz)
  let count=0,rawSquared=0,squared=0
  const preview=rows.map((r,i)=>{
    const {raw}=r,view=views[i]
    const dx=(r.x-raw.x)/size.scaleX,dy=(r.y-raw.y)/size.scaleY
    const use=mode!=='world'&&raw.z>.01&&Number.isFinite(dx+dy)&&Math.hypot(dx,dy)<Math.max(p.width,p.height)*3
    const off=use?pos(view.eye,dx/raw.s,dy/raw.s,0,0):[0,0,0]
    offsets.push([r.frame-plan.start,...off])
    const x=use?r.x:raw.x,y=use?r.y:raw.y
    if(r.direct&&ok(r.goal)){
      const err=(x,y)=>((r.goal.x-x)/size.scaleX)**2+((r.goal.y-y)/size.scaleY)**2
      rawSquared+=err(raw.x,raw.y);squared+=err(x,y);count++
    }
    const axes=[0,4].flatMap(k=>{
      const u=view.project({x:basis.x+off[0]+basisR[k],y:basis.y+off[1]+basisR[k+1],z:basis.z+off[2]+basisR[k+2]})
      return [u.x-x,u.y-y]
    })
    return {x,y,rawX:raw.x,rawY:raw.y,ok:r.direct,manual:r.manual,axes,visible:raw.z>.01}
  })
  const stats={before:Math.sqrt(rawSquared/(count||1)),after:Math.sqrt(squared/(count||1)),coverage:count/rows.length}
  return {point,preview,stats,lock:mode==='world'?null:{mode,offsets,fps:p.fps,...stats,manual:pins.length}}
}
