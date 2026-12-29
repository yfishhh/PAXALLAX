import {clamp,mix,rad,pos} from './math.mjs'
import {shapePaths} from './shape-style.mjs'

// Geometry shared by stroke animation, text shaping and particle emitters.
// Adaptive De Casteljau subdivision is exact at the original corner knots.
const mean=(a,b)=>[(a[0]+b[0])*.5,(a[1]+b[1])*.5]
export function flatten(path,closed=true,tolerance=.14){
  const points=[[path[0],path[1]]]
  function run(a,b,c,d,depth){
    const dx=d[0]-a[0],dy=d[1]-a[1],len=dx*dx+dy*dy
    const near=v=>{
      const dot=clamp(((v[0]-a[0])*dx+(v[1]-a[1])*dy)/(len||1),0,1)
      return (v[0]-a[0]-dx*dot)**2+(v[1]-a[1]-dy*dot)**2<=tolerance*tolerance
    }
    if(depth>=12||near(b)&&near(c)){points.push(d);return}
    const e=mean(a,b),f=mean(b,c),g=mean(c,d),h=mean(e,f),i=mean(f,g),j=mean(h,i)
    run(a,e,h,j,depth+1);run(j,i,g,d,depth+1)
  }
  for(let i=0;i<path.length-(closed?0:6);i+=6){
    const j=(i+6)%path.length,x=path[i],y=path[i+1],u=path[j],v=path[j+1]
    run([x,y],[x+path[i+4],y+path[i+5]],[u+path[j+2],v+path[j+3]],[u,v],0)
    if(points.length>100000)throw Error('路径过于复杂，请减少节点')
  }
  return points
}
export function pathMap(path,open=false){
  const points=flatten(path,!open),dist=[0]
  let w=0,h=0
  for(let i=0;i<points.length;i++){
    const [x,y]=points[i]
    w=Math.max(w,2*Math.abs(x));h=Math.max(h,2*Math.abs(y))
    if(i)dist.push(dist[i-1]+Math.hypot(x-points[i-1][0],y-points[i-1][1]))
  }
  return {points,dist,length:dist.at(-1),w,h,open}
}
export function pathPose(table,percent,normal=0){
  const {points,dist,length,open}=table,d=length*(open?clamp(percent*.01,0,1):((percent*.01)%1+1)%1)
  let lo=1,hi=dist.length-1
  while(lo<hi){const i=(lo+hi)>>1;if(dist[i]<=d)lo=i+1;else hi=i}
  while(lo>1&&dist[lo]===dist[lo-1])lo--
  const a=points[lo-1],b=points[lo],f=(d-dist[lo-1])/(dist[lo]-dist[lo-1]||1),angle=Math.atan2(b[1]-a[1],b[0]-a[0])
  return {x:mix(a[0],b[0],f)-normal*Math.sin(angle),y:mix(a[1],b[1],f)+normal*Math.cos(angle),angle}
}
export function restoreFlow(l){
  if(l.pathFollow!=null){
    const r=l.pathFollow
    if(typeof r.source!=='string'||r.source===l.id||!['layer','glyph','emit'].includes(r.mode)||!Number.isInteger(r.index)||r.index<0||
      ![l.followProgress,l.followNormal,l.followSpan].every(Number.isFinite)||!Array.isArray(r.origin)||r.origin.length!==3||!r.origin.every(Number.isFinite))throw Error('路径跟随参数有误')
  }
  if(l.morph!=null){
    const {a,b}=l.morph
    if(l.type!=='shape'||!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length>128||a.length!==b.length||!Number.isFinite(l.morphAmount)||
      a.some((path,i)=>!Array.isArray(path)||!Array.isArray(b[i])||path.length<12||path.length>24576||path.length%6||path.length!==b[i].length||!path.every(Number.isFinite)||!b[i].every(Number.isFinite)))throw Error('形状变形数据无效')
  }
}
export function morphPaths(l){
  const {a,b}=l.morph,u=clamp(l.morphAmount*.01,0,1)
  if(u<=0)return a
  if(u>=1)return b
  return a.map((path,j)=>path.map((n,i)=>mix(n,b[j][i],u)))
}
// Follow and parent edges share one world-transform graph. Preflight all
// selected followers in one traversal, so a group can't form a feedback loop.
export function followsAny(p,ids,source,byId=null){
  const seen=new Set([source])
  for(const id of seen){
    if(ids.has(id))return true
    const l=byId?byId.get(id):p.layers.find(a=>a.id===id)
    if(l?.pathFollow)seen.add(l.pathFollow.source)
    if(l?.parent)seen.add(l.parent)
  }
  return false
}
export function followAllowed(p,t,source){
  return !followsAny(p,new Set([t.id]),source,new Map(p.layers.map(l=>[l.id,l])))
}
export function verifyFollowers(p,byId){
  if(!p.layers.some(l=>l.pathFollow))return
  const pending=new Map(),dependents=new Map(),roots=[]
  for(const t of p.layers){
    if(t.pathFollow&&byId.get(t.pathFollow.source)?.type!=='shape')delete t.pathFollow
    const deps=new Set([t.parent,t.pathFollow?.source].filter(Boolean))
    if(!deps.size)roots.push(t.id)
    pending.set(t.id,deps.size)
    for(const id of deps){
      if(!dependents.has(id))dependents.set(id,[])
      dependents.get(id).push(t.id)
    }
  }
  for(let i=0;i<roots.length;i++)for(const target of dependents.get(roots[i])||[]){
    const n=pending.get(target)-1
    pending.set(target,n)
    if(n===0)roots.push(target)
  }
  if(roots.length!==p.layers.length)throw Error('请检查锁定状态，避免路径与父级互相引用')
}
export function attachPath(l,source,mode,origin,progress=0,index=0){
  l.pathFollow={source:source.id,mode,origin,index,turn:true}
  l.followProgress=progress;l.followNormal=0;l.followSpan=100
}
export function guideTable(guides,shape,index){
  const key=shape.id+'#'+index
  if(!guides.has(key)){
    const paths=shapePaths(shape)
    guides.set(key,pathMap(paths[index]||paths[0],shape.openPath))
  }
  return guides.get(key)
}
export function followerPose(l,source,table,sourceWorld,parent,grid,x,y,z,rz){
  const follow=l.pathFollow
  const orient=follow.turn!==false&&!grid
  const data=follow.mode==='glyph'&&l.type==='text'||follow.mode==='emit'&&l.type==='particles'
  const q=data?{x:0,y:0,angle:0}:pathPose(table,l.followProgress,l.followNormal)
  const u=pos(sourceWorld,q.x-source.ax,q.y-source.ay)
  const point=pos(parent,...u)
  // Position keys still offset the path, in parent coordinates. They are
  // neither baked into the guide nor used as its new origin on each frame.
  const dst=point.map((n,i)=>n+[x,y,z][i]-follow.origin[i])
  if(data){
    l._pathRun=table
    return [...dst,rz]
  }
  const arrow=pos(parent,...pos(sourceWorld,Math.cos(q.angle),Math.sin(q.angle),0,0),0)
  return [...dst,rz+(orient?Math.atan2(arrow[1],arrow[0])/rad:0)]
}
