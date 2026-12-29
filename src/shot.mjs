import {precompose,compLayer,compView,checkComps,related} from './comps.mjs'
import {id,textLayerName} from './project.mjs'
import {key,LINEAR} from './keyframes.mjs'
import {docDraft} from './depth/draft.mjs'
import {remapLetters} from './letters.mjs'
import {clamp} from './math.mjs'
import {tr} from './locale/i18n.mjs'

function mapMedia(node,read){
  for(const l of node.layers)for(const item of [l,...Object.values(l.materials||{})]){
    if(!item)continue
    for(const k of Object.keys(item))if((k==='asset'||k.endsWith('Asset'))&&item[k]){
      const value=read(item[k],l)
      if(value!==item[k])item[k]=value
    }
  }
}
function nested(doc){
  const ids=new Set()
  const add=node=>{for(const l of node.layers)if(l.type==='comp')ids.add(l.compId)}
  add(doc)
  for(const k of ids)add(doc.comps[k])
  return ids
}
export function renderSnapshot(doc){
  const keys=nested(doc),files=new Set()
  const comps=Object.fromEntries(Array.from(keys,k=>[k,doc.comps[k]]))
  for(const c of [doc,...Object.values(comps)])mapMedia(c,k=>{files.add(k);return k})
  return {...doc,format:'Tideframe',version:2,comps,assets:doc.assets.filter(a=>files.has(a.id))}
}
export function shotSelection(p,ids,withCameras=true){
  const set=new Set(ids)
  if(withCameras)for(const l of p.layers)if(l.type==='camera'||l.type==='light')set.add(l.id)
  return related(p,[...set])
}
export function createShot(p,ids,name,autoCamera=true){
  if(!p.layers.length||!name?.trim())throw Error('请先添加内容并填写模板名称')
  const doc=docDraft(p)
  if(!ids?.length||ids.length===p.layers.length)return renderSnapshot({...doc,title:name,format:'Tideframe',version:2})
  const selected=shotSelection(doc,ids,autoCamera)
  if(!selected.length)throw Error('未选择可保存的图层')
  // Packaging must not change the original timeline or discard locked clips.
  const locked=new Set(doc.layers.filter(l=>l.locked).map(l=>l.id))
  for(const l of doc.layers)l.locked=false
  const wrapper=precompose(doc,selected,{name,trim:true})
  const scene=compView(doc,wrapper.compId)
  for(const l of scene.layers)l.locked=locked.has(l.id)
  return renderSnapshot({...scene,format:'Tideframe',version:2})
}
export function shotFields(doc){
  const rows=[]
  for(const [k,c] of [['',doc],...Object.entries(doc.comps||{})]){
    for(const l of c.layers)if(l.type==='text')rows.push({slot:JSON.stringify([k,l.id]),name:l.name,type:'text',value:l.text,where:c.title})
  }
  return rows
}
export function shotLength(p,doc,mode,beats){
  const original=doc.frames/doc.fps*p.fps
  const raw=mode==='original'?original:mode==='beats'?Number(beats)*p.fps*60/p.bpm:doc.frames/doc.fps*p.fps*doc.bpm/p.bpm
  if(!Number.isFinite(raw)||raw<=0||raw>2160000)throw Error('模板时长超出合成范围')
  return Math.max(1,Math.round(raw))
}
// The wrapper owns all retiming. Child frames, keyframe tangents, physics,
// beat markers, expressions and audio clocks keep their original timebase.
export function planShot(p,doc,{start=0,mode='original',beats=4,fit=true,fields={},replace={}}={}){
  const frames=shotLength(p,doc,mode,beats)
  if(!Number.isInteger(start)||start<0||start+frames>2160000||p.layers.length>=10000)throw Error('插入位置或时长超出限制')
  const copy=docDraft(doc),comps={},keys=new Map(),assetMap=new Map(),books=new Map(),assets=[]
  for(const k of ['',...Object.keys(copy.comps||{})])keys.set(k,id())
  for(const a of copy.assets){
    const replacement=Object.hasOwn(replace,a.id)&&replace[a.id]
    if(replacement){
      if(!p.assets.some(t=>t.id===replacement&&t.type===a.type))throw Error('替换素材不匹配，请重新选择')
      assetMap.set(a.id,replacement);continue
    }
    const old=p.assets.find(t=>!a.psd&&!t.psd&&a.type===t.type&&(a.basis&&a.basis===t.basis&&a.width===t.width&&a.height===t.height||
      a.shelfKey&&a.shelfKey===t.shelfKey||a.path&&a.path===t.path&&!a.path.startsWith('./')))
    const fresh=old?.id||id()
    assetMap.set(a.id,fresh)
    if(!old){
      const next={...a,id:fresh}
      if(a.psd){
        const before=a.psd.book
        if(!books.has(before))books.set(before,id())
        next.psd={...a.psd,book:books.get(before)}
      }
      assets.push(next)
    }
  }
  for(const [old,k] of keys){
    const {comps:children,assets:all,format,version,...c}=old?copy.comps[old]:copy
    mapMedia(c,id=>assetMap.get(id)||id)
    for(const l of c.layers){
      if(l.type==='comp')l.compId=keys.get(l.compId)
      const slot=JSON.stringify([old,l.id])
      if(l.type==='text'&&Object.hasOwn(fields,slot)){
        const text=String(fields[slot]).slice(0,3000)
        if(text!==l.text){
          if(l.letterIds)remapLetters(l,text)
          delete l.lyricTime
          l.text=text;l.name=textLayerName(text)
        }
      }
    }
    comps[k]=c
  }
  const wrapper=compLayer({...p,comps},keys.get(''),start)
  wrapper.end=start+frames
  if(fit)wrapper.scale=100*Math.min(p.width/doc.width,p.height/doc.height)
  if(Math.abs(frames-doc.frames/doc.fps*p.fps)>1e-6){
    wrapper.remapOn=true;wrapper.timeRemap=0
    key(wrapper,'timeRemap',start,0,LINEAR)
    key(wrapper,'timeRemap',start+Math.max(1,frames-1),Math.max(0,doc.frames-1)/doc.fps,LINEAR)
  }
  const plan={comps,wrapper,assets,frames}
  checkComps({...p,comps:{...p.comps,...comps},layers:[wrapper,...p.layers]})
  return plan
}
export function insertShot(p,plan,index=0){
  Object.assign(p.comps??={},plan.comps)
  p.assets.push(...plan.assets)
  p.frames=Math.max(plan.wrapper.end,p.frames)
  p.layers.splice(clamp(index,0,p.layers.length),0,plan.wrapper)
}
export function shotInfo(p){
  return {name:p.title.slice(0,84),width:p.width,height:p.height,fps:p.fps,frames:p.frames,bpm:p.bpm,
    layers:p.layers.length,assets:p.assets.length,created:Date.now(),lanes:p.layers.slice(0,7).map(l=>[clamp(l.start/p.frames,0,1),clamp(l.end/p.frames,0,1)])}
}
