import {mediaTracks} from './comps.mjs'
import {roleNames} from './model-spec.mjs'
import {resources} from './media.mjs'

// Check only media used in the requested time range, including nested layers,
// per-part materials and custom projector images.
export function missingSource(p,start,end,includeSound,used){
  const assets=new Map(p.assets.map(a=>[a.id,a]))
  for(const l of mediaTracks(p,undefined,false,true)){
    if(l.hidden||(l.playOut??l.end)<=start||(l.playIn??l.start)>=end)continue
    if(l.type==='audio'&&(l.muted||l.volume<=0))continue
    if(l.type==='audio'&&!includeSound){
      // Muted output may still animate the picture through amplitude expressions.
      if(l.asset)used?.add(l.asset)
      continue
    }
    const refs=[]
    if(l.asset)refs.push([l.asset,'素材'])
    if(l.type==='particles'&&l.particle==='image'&&l.particleAsset)refs.push([l.particleAsset,'粒子贴图'])
    if(l.type==='light'&&l.lightPattern==='image'&&l.lightType!=='point'&&l.goboAsset)refs.push([l.goboAsset,'投影图片'])
    if(l.type==='model')for(const m of [l,...Object.values(l.materials||{})]){
      for(const [role,name] of Object.entries(roleNames)){
        if(m[role]&&m[role]!=='auto'&&m[role]!=='off')refs.push([m[role],name+'贴图'])
      }
    }
    for(const [id,role] of refs){
      used?.add(id)
      if(resources.has(id))continue
      const a=assets.get(id)
      return {id:a?.id,reason:'「'+l.name+'」缺少'+role+(a?'「'+a.name+'」':'')}
    }
  }
  return null
}
