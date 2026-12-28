import {visual} from './project.mjs'
import {localFromScreen} from './math.mjs'
import {volume,particleHit} from './particles.mjs'
import {pickMesh} from './mesh-pick.mjs'
import {dimensions} from './sources.mjs'

// Compare depth at the cursor, preserving the composition's 2D stack breaks.
export function pickScene(scene,x,y,scale,geometry,{focus=false,currentNull=null}={}){
  let best=null
  const at=l=>{
    if(l.type==='particles')return volume(l)&&particleHit(scene,l,x,y,(focus?3:2)/scale)
    const info=scene.info(l)
    if(l.type==='model')return pickMesh(geometry(l),scene.p,info,x,y)
    const [a,b]=localFromScreen(info.mat,scene.p,info.zoom,x,y,0,info.ortho)
    const {w,h}=dimensions(l)
    if(Math.abs(a)>w*.5||Math.abs(b)>h*.5||l.type==='shape'&&l.shape==='ellipse'&&((2*a/w)**2+(2*b/h)**2>1))return null
    return {depth:info.project(a,b)[2]}
  }
  if(currentNull&&!currentNull.locked&&at(currentNull))return {obj:currentNull}
  for(const obj of scene.order){
    if(!focus&&best&&(!obj.three||!visual(obj)))return best
    if(!visual(obj)||focus&&(!obj.three||obj.opacity<=0)||!focus&&obj.locked)continue
    const hit=at(obj)
    if(!hit||!(hit.depth>=.5)||!Number.isFinite(hit.depth))continue
    if(!obj.three)return {obj,depth:hit.depth,hit}
    if(!best||hit.depth<best.depth-.0001)best={obj,depth:hit.depth,hit}
  }
  return best
}
export function boundShape(data,info){
  if(!data)return null
  const {min,max}=data.bounds
  const pts=Array.from({length:8},(_,k)=>info.project(...[0,1,2].map(i=>k&(1<<i)?max[i]:min[i])))
  const far=pts.reduce((j,q,i)=>q[2]>pts[j][2]?i:j,0)
  const edges=[]
  for(let i=0;i<8;i++)for(const mask of [1,2,4]){
    if(i&mask)continue
    const j=i|mask
    if(pts[i][2]<=.5||pts[j][2]<=.5)continue
    edges.push({a:pts[i],b:pts[j],back:i===far||j===far})
  }
  return {pts,edges,far}
}

