import {reconnect32} from './links.mjs'
import {reconcileBeats} from './beat-marks.mjs'
import {sheetStart} from './music-envelope.mjs'
import {id,shiftLayer} from './project.mjs'
import {layerDraft} from './depth/draft.mjs'
import {canInsert} from './comps.mjs'
import {filterMattes,releaseMattes} from './track-matte.mjs'
import {remapLayerLinks} from './expressions.mjs'

export function captureLayers({p,selected,layerIds}){
  const picked=new Set(layerIds?.length?layerIds:[selected])
  const layers=p.layers.filter(l=>picked.has(l.id)).map(layerDraft)
  const rhythms={}
  for(const l of layers)if(l.musicDrive){
    const map=p.rhythms?.[l.musicDrive.id]
    if(map)rhythms[map.id]={...map,origin:0,start:sheetStart(p,map)}
  }
  return layers.length?{layers,selected,...(Object.keys(rhythms).length?{rhythms}:{})}:null
}

export function reconnectLayer(l,ids,existing){
  const ref=key=>ids.get(key)||(existing.has(key)?key:'')
  reconnect32(l,ref)
  for(const key of ['parent','target','lightTarget','reactSource']){
    if(l[key])l[key]=ref(l[key])
  }
  if(l.matteSource){
    filterMattes(l,key=>!!ref(key))
    l.matteSource=ref(l.matteSource)
    for(const row of l.matteExt||[])row.id=ref(row.id)
  }
  for(const [key,field] of [['targetPivot','id'],['plateSync','id'],['planePin','source']]){
    if(!l[key]?.[field])continue
    const target=ref(l[key][field])
    if(target)l[key][field]=target
    else delete l[key]
  }
  if(l.surfaceTrack?.camera)l.surfaceTrack.camera=ref(l.surfaceTrack.camera)
  for(const [prop,code] of Object.entries(l.expr||{}))l.expr[prop]=remapLayerLinks(code,ids)
}

const slots=['asset','textureAsset','normalAsset','roughnessAsset','metallicAsset',
  'occlusionAsset','emissiveAsset','particleAsset','environmentAsset','goboAsset']

// Validate the entire selection before mutating the destination. A missing
// source or a circular precomp must not leave a partially pasted stack.
export function planLayerPaste(clip,{p,doc,trail,frame}){
  const layers=clip.layers
  if(p.layers.length+layers.length>10000)throw Error('粘贴后图层数量超出上限')
  const assets=new Set(p.assets.map(a=>a.id)),existing=new Set(p.layers.map(l=>l.id))
  const ids=new Map(),parent=trail?.at(-1)?.id
  let first=Infinity,last=-Infinity
  for(const l of layers){
    for(const item of [l,...Object.values(l.materials||{})]){
      if(item&&slots.some(k=>item[k]&&item[k]!=='auto'&&item[k]!=='off'&&!assets.has(item[k])))throw Error('请先导入对应的素材')
    }
    if(l.type==='comp'&&!canInsert(doc||p,parent,l.compId))throw Error('预合成不存在或会循环嵌套')
    first=Math.min(first,l.start);last=Math.max(last,l.end)
    ids.set(l.id,id())
  }
  const delta=frame-first,frames=Math.max(p.frames,last+delta)
  if(frames>2160000)throw Error('粘贴后超出工程时长上限')
  const copies=layers.map(source=>{
    const copy=layerDraft(source)
    copy.id=ids.get(source.id);copy.locked=false
    reconnectLayer(copy,ids,existing)
    shiftLayer(copy,delta)
    return copy
  })
  releaseMattes({layers:copies})
  const selected=ids.get(clip.selected)||copies[0].id
  const links={layers:copies,markers:p.markers}
  reconcileBeats(links)
  const extra=links.linkedBeats?{linkedBeats:true}:{}
  if(clip.rhythms){
    const rhythms={...p.rhythms},remap=new Map()
    for(const s of Object.values(clip.rhythms)){
      const anchor=copies.find(l=>l.id===ids.get(s.anchor))
      if(rhythms[s.id]&&!anchor)continue
      const uid=id()
      rhythms[uid]={...s,id:uid,start:s.start+delta/p.fps,anchor:anchor?.id||'',origin:(anchor?.origin||0)/p.fps,
        track:anchor?[anchor.id,...s.track.split('/').slice(1)].join('/'):s.track}
      remap.set(s.id,uid)
    }
    for(const l of copies)if(l.musicDrive&&remap.has(l.musicDrive.id))l.musicDrive.id=remap.get(l.musicDrive.id)
    extra.rhythms=rhythms
  }
  return {copies,frames,...(Object.keys(extra).length?{extra}:{}),selection:{selected,layerIds:copies.map(l=>l.id),layerAnchor:selected,keySel:null}}
}
