import {modelKinds} from './models.mjs'
import {live,sceneAt} from './project.mjs'
import {sceneItem} from './presentation-layers.mjs'
import {round,pos} from './math.mjs'

// Preserve layer indices and lazy parent/target lookup for expressions and
// transforms. A dedicated viewport needs no unrelated video, FX or text rows.
export function modelView(p,frame,only=null,observer=null,lights=true){
  return sceneAt(p,frame,undefined,null,observer,null,t=>
    t.type==='model'&&(!only||t.id===only)||lights&&t.type==='light')
}

// Spread only newly created models. Existing transforms, imported dimensions,
// geometry, materials and motion tracks must never change during placement.
export function placeModel(p,l,frame,config={}){
  const peers=p.layers.filter(t=>t.type==='model')
  const base=l.name||modelKinds[l.modelKind]||'模型'
  if(peers.some(t=>t.name===base)){
    const names=new Set(peers.map(t=>t.name))
    let n=2
    while(names.has(base+' '+n))n++
    l.name=base+' '+n
  }
  if(!peers.length||config.explicit||l.parent)return
  const liveIds=new Set(peers.filter(t=>live(t,frame)).map(t=>t.id))
  if(!liveIds.size)return
  const scene=modelView(p,frame,null,null,false)
  const used=[]
  for(const id of liveIds){
    const t=sceneItem(scene,id),m=scene.world(id),[x,y]=pos(m)
    const ext=i=>(Math.abs(t.w*m[i])+Math.abs(t.h*m[i+4])+Math.abs((t.d||0)*m[i+8]))/2
    used.push({x,y,w:Math.max(1,ext(0)),h:Math.max(1,ext(1))})
  }
  const gap=Math.max(4,Math.min(p.width,p.height)*.038)
  const w=Math.max(1,l.w*l.scale*.005),h=Math.max(1,l.h*l.scale*.005)
  const cx=p.width/2,cy=p.height/2
  const free=(x,y)=>used.every(a=>Math.abs(x-a.x)>=a.w+w+gap-.01||Math.abs(y-a.y)>=a.h+h+gap-.01)
  let best=Infinity,at
  function tryAt(x,y){
    const dx=Math.max(0,Math.abs(x-cx)+w-cx),dy=Math.max(0,Math.abs(y-cy)+h-cy)
    const score=Math.hypot(x-cx,y-cy)+(dx+dy)*5
    if(score>=best||!free(x,y))return
    at=[round(x,2),round(y,2)];best=score
  }
  tryAt(cx,cy)
  for(const a of used.slice(0,160)){
    const dx=w+a.w+gap,dy=h+a.h+gap
    for(const [x,y] of [[dx,0],[-dx,0],[0,dy],[0,-dy],[dx,dy],[-dx,dy],[dx,-dy],[-dx,-dy]])tryAt(a.x+x,a.y+y)
  }
  if(!at)at=[used.reduce((x,o)=>Math.max(x,o.x+o.w),0)+gap+w,cy]
  const dx=at[0]-l.x,dy=at[1]-l.y
  l.x=at[0];l.y=at[1]
  for(const key of l.k.position||[]){key.v[0]+=dx;key.v[1]+=dy}
  for(const key of l.k.x||[])key.v+=dx
  for(const key of l.k.y||[])key.v+=dy
}
export function assemblyBounds(p,frame,only=null){
  const scene=modelView(p,frame,only,null,false)
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(const l of scene.order){
    if(l.type!=='model'||only&&l.id!==only)continue
    const m=scene.world(l.id),c=pos(m,-l.ax,-l.ay,0)
    for(let i=0;i<3;i++){
      const e=(Math.abs(m[i]*l.w)+Math.abs(m[i+4]*l.h)+Math.abs(m[i+8]*(l.d||0)))*.5
      lo[i]=Math.min(lo[i],c[i]-e);hi[i]=Math.max(hi[i],c[i]+e)
    }
  }
  if(!Number.isFinite(lo[0]))return {center:[p.width/2,p.height/2,0],size:[p.width,p.height,p.height/2]}
  return {center:lo.map((v,i)=>(v+hi[i])/2),size:lo.map((v,i)=>Math.max(1,hi[i]-v))}
}
