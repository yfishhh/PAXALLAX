import {connections} from './links.mjs'
import {beatFx} from './fx3/beat.mjs'
// Visual identity is distinct from worker generation and transport state.
// Every interval is [first, end). Only compare immutable composition revisions.
export function equalValue(a,b){
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||a.constructor!==b.constructor)return false
  if(Array.isArray(a)||ArrayBuffer.isView(a)){
    if(a.length!==b.length)return false
    for(let i=0;i<a.length;i++)if(!equalValue(a[i],b[i]))return false
    return true
  }
  const keys=Object.keys(a)
  if(keys.length!==Object.keys(b).length)return false
  for(const k of keys)if(!Object.hasOwn(b,k)||!equalValue(a[k],b[k]))return false
  return true
}
export function rangesOf(list,end){
  const result=[]
  const ordered=list.map(([a,b])=>[Math.max(0,Math.floor(a)),Math.min(end,Math.ceil(b))]).filter(([a,b])=>a<b).sort((a,b)=>a[0]-b[0])
  for(const span of ordered){
    const last=result.at(-1)
    if(last&&span[0]<=last[1])last[1]=Math.max(last[1],span[1])
    else result.push(span)
  }
  return result
}
export function affected(ranges,f){
  let a=0,b=ranges.length
  while(a<b){
    const m=(a+b)>>>1
    if(ranges[m][1]<=f)a=m+1
    else b=m
  }
  return !!ranges[a]&&ranges[a][0]<=f
}
const meta=new Set(['expanded','locked','name','color','collapsed','label','folders','personalHidden','personalLocked'])
const mix=new Set(['volume','fadeIn','fadeOut','muted'])
const rootKnown=new Set(['layers','comps','assets','markers','beatTracks','bpm','beatOffset','title','id','frames'])
const timings=new Set(['start','end','origin','speed','source','remapOn','timeRemap','reversed','reversedKeys','slowPercent','slowSpan','pathRetime','sampleSeconds'])
const flags=l=>l.fx?.filter(f=>f.enabled!==false&&['stepTime','flowSlow','flowBlur'].includes(f.type))||[]
const usesAudio=l=>l.musicDrive||l.reactive&&l.reactive!=='none'||!!l.reactSource
const usesExpression=l=>Object.keys(l.expr||{}).some(k=>l.expr[k]&&!l.exprDisabled?.[k])
const spatial=l=>l.three||['light','camera','model','particles'].includes(l.type)||l.surfaceTrack
const movie=l=>l&&['audio','video','comp'].includes(l.type)
const byId=items=>new Map((items||[]).map(l=>[l.id,l]))
const allKeys=(a,b)=>new Set([...Object.keys(a||{}),...Object.keys(b||{})])
const life=(l,n)=>[l.start??0,l.end??n]
const sum=list=>list.reduce((s,[a,b])=>s+b-a,0)
export const rangeSize=sum

// A key owns its adjacent interpolation segments. The first and last key
// additionally own the held values beyond the track. Re-evaluate boundary
// frames too: the shutter and hold interpolation depend on the sample center.
export function trackImpact(oldTrack,newTrack,from,to){
  if(!oldTrack?.length||!newTrack?.length)return [[from,to]]
  const changed=[]
  for(const [a,b] of [[oldTrack,newTrack],[newTrack,oldTrack]]){
    const other=new Map(b.map(k=>[k.f,k]))
    for(let i=0;i<a.length;i++){
      const k=a[i]
      if(equalValue(k,other.get(k.f)))continue
      if(k.auto||k.mode==='auto'||k.fit)return [[from,to]]
      changed.push([Math.max(from,a[i-1]?.f??from),Math.min(to,a[i+1]?a[i+1].f+1:to)])
    }
  }
  return changed.length?changed:[[from,to]]
}
function references(l){
  return [...connections(l),l.parent,l.target,l.lightTarget,l.matteSource,l.reactSource,l.surfaceTrack?.camera,
    l.plateSync?.id,l.planePin?.source,...(l.matteExt||[]).map(row=>row.id)].filter(Boolean)
}
function childChanged(id,oldDoc,newDoc,seen){
  if(seen.has(id))return true
  const a=oldDoc.comps?.[id],b=newDoc.comps?.[id]
  if(!a||!b||!equalValue(a,b))return true
  seen.add(id)
  const result=b.layers.some(l=>l.type==='comp'&&childChanged(l.compId,oldDoc,newDoc,seen))
  seen.delete(id)
  return result
}
function referencedAssets(l){
  const list=[l.asset]
  for(const map of [l,...Object.values(l.materials||{})]){
    if(map)for(const key of Object.keys(map))if(key.endsWith('Asset')&&map[key])list.push(map[key])
  }
  return list
}
function analyze(before,after,change){
  const frames=after.frames,prev=before?.frames??0
  const out={ranges:[],changed:[],reason:'仅界面或音频',audio:false,retimed:false,unavailable:false,format:false,unstable:false}
  const full=(reason,format=false)=>({...out,ranges:[[0,frames]],reason,format})
  if(!before||!Array.isArray(before.layers)||change?.reset)return full('工程或合成已切换',true)
  if(before===after&&!change?.assets)return out
  if(before.width!==after.width||before.height!==after.height)return full('合成尺寸已改变',true)
  const rateChanged=before.fps!==after.fps
  if(rateChanged&&!(before.fps>0&&after.fps>0))return full('合成规格已改变',true)
  const globalChange=[...allKeys(before,after)].some(k=>!rootKnown.has(k)&&!equalValue(before[k],after[k]))
  const old=byId(before.layers),next=byId(after.layers)
  if(old.size!==before.layers.length||next.size!==after.layers.length||old.has(undefined)||next.has(undefined))return full('图层身份不确定')
  const oldAssets=byId(before.assets),newAssets=byId(after.assets)
  const changedAssets=new Set(change?.assets||[])
  for(const [id,a] of oldAssets)if(!equalValue(a,newAssets.get(id)))changedAssets.add(id)
  // A missing reference can start drawing even when the layer record
  // itself did not change. Adding an unrelated library item is harmless.
  if([...newAssets.keys()].some(id=>!oldAssets.has(id))){
    for(const c of [before,...Object.values(before.comps||{})]){
      for(const l of c.layers)for(const id of referencedAssets(l))
        if(id&&!oldAssets.has(id)&&newAssets.has(id))changedAssets.add(id)
    }
  }
  const all=[...before.layers,...after.layers]
  const dependencies=new Map(),changed=new Set(),ranges=[]
  const is3d=all.some(spatial),dependentAudio=all.some(usesAudio)
  const specialTime=all.some(l=>l.fx?.some(f=>f.type==='stepTime'&&f.enabled!==false))
  const unknownExpr=all.some(usesExpression)
  // A changed asset can invalidate an old hidden matte, subcomposition or
  // secondary material slot even if another change forces a full redraw.
  if(changedAssets.size){
    const linked=l=>l.type!=='audio'&&(l.board||referencedAssets(l).some(k=>changedAssets.has(k)))
    out.unavailable=before.layers.some(linked)||Object.values(before.comps||{}).some(c=>c.layers.some(linked))
  }
  if(rateChanged){
    out.timeScale=before.fps/after.fps
    out.retimed=true
    return full('合成帧率已改变')
  }
  if(unknownExpr&&(!equalValue(before,after)||changedAssets.size)){
    out.retimed=true
    return full('表达式需要重新求值')
  }
  const rhythm=['beatTracks','beatOffset','bpm','markers'].some(k=>!equalValue(before[k],after[k]))
  if(prev!==frames){
    out.retimed=true
    if(frames>prev)ranges.push([prev,frames])
  }
  let reason='',world=false
  const affect=(id,why,local=null)=>{
    const a=old.get(id),b=next.get(id)
    if(spatial(a||b)||spatial(b||a))world=true
    changed.add(id)
    if(local)ranges.push(...local)
    else for(const l of [a,b])if(l&&!l.hidden&&l.type!=='audio'&&l.type!=='null')ranges.push(life(l,frames))
    if(!reason)reason=why
  }
  for(const l of all)for(const from of references(l)){
    if(!dependencies.has(from))dependencies.set(from,new Set())
    dependencies.get(from).add(l.id)
  }
  for(const id of new Set([...old.keys(),...next.keys()])){
    const a=old.get(id),b=next.get(id),l=b||a
    if(!a||!b||a.type!==b.type){
      if(movie(a)||movie(b))out.audio=true
      affect(id,'新增、删除或替换图层')
      continue
    }
    if(changedAssets.size&&(referencedAssets(l).some(k=>changedAssets.has(k))||l.type==='comp'||l.board)){
      if(movie(l))out.audio=true
      affect(id,'素材已替换')
    }
    if(l.type==='comp'&&childChanged(l.compId,before,after,new Set())){
      // Non-monotonic time maps can revisit the same sample many times.
      // The whole instance lifetime is a conservative reverse projection.
      out.audio=true
      affect(id,'预合成内容改变')
    }
    if(a===b)continue
    const keys=[...allKeys(a,b)].filter(k=>!meta.has(k)&&!equalValue(a[k],b[k]))
    if(!keys.length)continue
    const temporal=[...flags(a),...flags(b)]
    const parameter=k=>temporal.some(f=>k.startsWith(f.id+'_'))
    const time=movie(l)&&keys.some(k=>timings.has(k))||
      keys.includes('k')&&[...allKeys(a.k,b.k)].some(k=>(timings.has(k)||parameter(k))&&!equalValue(a.k?.[k],b.k?.[k]))||
      keys.includes('fx')&&!equalValue(flags(a),flags(b))||keys.some(parameter)
    if(time)out.retimed=true
    if(movie(l)){
      if(time||keys.some(k=>mix.has(k)||k==='asset'||k==='hidden')||l.type==='audio')out.audio=true
      if(a.asset!==b.asset&&a.type!=='audio'&&a.asset&&!newAssets.has(a.asset))out.unavailable=true
    }
    if(l.type==='audio'||keys.every(k=>mix.has(k)))continue
    // Never narrow key intervals for clocks, simulations, cross-layer
    // samplers, linked 3D groups or parameters that read neighbouring frames.
    if(keys.length===1&&keys[0]==='k'&&!l.hidden&&!spatial(l)&&!dependencies.has(id)&&!specialTime&&!flags(l).length&&
       !l.motionBlur&&(!l.physics||l.physics==='off')&&!l.musicDrive&&!l.puppet&&!l.board&&!l.depthMap&&!l.planePin&&!l.parent&&!l.matteSource){
      const props=[...allKeys(a.k,b.k)].filter(k=>!equalValue(a.k?.[k],b.k?.[k]))
      if(props.length&&props.every(k=>!timings.has(k))){
        const [from,to]=life(l,frames)
        const local=props.flatMap(k=>trackImpact(a.k?.[k],b.k?.[k],from,to))
        affect(id,'相邻关键帧改变',local)
        continue
      }
    }
    affect(id,keys.some(k=>k==='start'||k==='end')?'图层范围改变':'图层内容改变')
  }
  // Compare relative ranks of surviving layers. Inserting one layer does
  // not invalidate all of the unaffected layers shifted down the list.
  const prior=before.layers.filter(l=>next.has(l.id)&&l.type!=='audio')
  const current=after.layers.filter(l=>old.has(l.id)&&l.type!=='audio')
  if(prior.length!==current.length)return full('图层类型改变')
  for(let i=0;i<current.length;i++)if(current[i].id!==prior[i].id)affect(current[i].id,'图层顺序改变')
  if(rhythm||out.audio){
    if(dependentAudio)for(const l of all)if(usesAudio(l))affect(l.id,'声音驱动画面')
    if(rhythm)for(const l of all)if(l.type==='particles'||l.type==='comp'||l.fx?.some(f=>f.enabled!==false&&beatFx(f.type)))affect(l.id,'节拍依赖改变')
  }
  // Set iterators include newly added dependents, so nested parenting and
  // arbitrarily long matte chains are visited exactly once.
  for(const id of changed)for(const to of dependencies.get(id)||[])if(!changed.has(to)){
    affect(to,'关联图层改变')
    reason='父子级、遮罩或关联图层'
  }
  out.changed=[...changed]
  if(globalChange)return full('全局画面设置改变')
  if(world&&is3d)return full('三维场景或摄影机改变')
  if(specialTime&&ranges.length){
    for(const l of all)if(l.type==='adjust'&&l.fx?.some(f=>f.type==='stepTime'&&f.enabled!==false))ranges.push(life(l,frames))
  }
  if(out.audio&&Object.values(after.comps||{}).some(c=>c.layers.some(l=>usesAudio(l)||usesExpression(l))))
    for(const l of after.layers)if(l.type==='comp')ranges.push(life(l,frames))
  out.ranges=rangesOf(ranges,frames)
  if(out.ranges.length)out.reason=reason||'合成区间改变'
  return out
}
// A retained revision is indexed in the current timeline. On an FPS edit
// the source sample is the old frame whose interval contains this time.
export function previousSample(a,f){
  return Math.floor(f*(a?.diff?.timeScale||1)+1e-7)
}
export function previousContains(a,f){
  return !!a&&!a.diff.unavailable&&!a.diff.format&&f>=0&&previousSample(a,f)<a.doc.frames
}
export function impact(before,after,change={}){
  try{return analyze(before,after,change)}
  catch{return {ranges:[[0,after.frames]],changed:[],reason:'无法确定依赖，重新生成',audio:true,format:true,unavailable:true,retimed:true}}
}
