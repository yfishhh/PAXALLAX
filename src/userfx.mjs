import {clamp} from './math.mjs'
import {layer,key,id} from './project.mjs'
import {specs,addFx,fxKey} from './catalog.mjs'

// User effect presets: a stack of adjustment layers with their effects, effect keyframes,
// layer opacity and masks. Everything is stored relative to the earliest layer start
// so a preset drops in at any playhead position.
import {maskProps as MASK_PROPS} from './mask-path.mjs'

const relKeys=(keys,start)=>keys?.length?keys.map(k=>({...structuredClone(k),f:k.f-start})):null

export function snapshotFxPreset(layers,name){
  const base=Math.min(...layers.map(l=>l.start))
  const span=Math.max(1,...layers.map(l=>l.end-base))
  return {
    id:id(),name,span,layers:layers.map(l=>({
      name:l.name,color:l.color,blend:l.blend,opacity:l.opacity,
      opacityKeys:relKeys(l.k.opacity,l.start),
      offset:l.start-base,length:Math.max(1,l.end-l.start),
      fx:l.fx.map(f=>{
        const params=specs[f.type]?.[2]||[]
        return {type:f.type,...(f.type==='stepTime'&&f.mode==='interval'?{mode:'interval'}:{}),enabled:f.enabled!==false,colors:[...(f.colors||[])],
          values:params.map((_,i)=>l[fxKey(f,i)]),
          keys:params.map((_,i)=>relKeys(l.k[fxKey(f,i)],l.start))}
      }),
      masks:(l.masks||[]).map(m=>{
        const props={},keys={}
        for(const p of MASK_PROPS){
          const v=l[m.id+'_'+p]
          if(v!==undefined)props[p]=structuredClone(v)
          const list=relKeys(l.k[m.id+'_'+p],l.start)
          if(list)keys[p]=list
        }
        return {...m,id:undefined,props,keys}
      }),
    })),
  }
}

function restore(l,prop,at,k,frames){
  const f=clamp(at+k.f,0,Math.max(0,frames-1))
  const made=key(l,prop,f,k.v,k.e)
  if(made){if(k.h)made.h=structuredClone(k.h);if(k.mode)made.mode=k.mode}
  return made
}

export function userFxLayers(p,preset,start=0){
  const out=[]
  for(const spec of preset?.layers||[]){
    const at=clamp(Math.round(start+(spec.offset||0)),0,Math.max(0,p.frames-1))
    const end=Math.min(p.frames,at+Math.max(1,spec.length||1))
    const l=layer(p,'adjust',at,{name:spec.name||'调整图层',end,color:spec.color,blend:spec.blend||'normal',opacity:spec.opacity??100})
    for(const k of spec.opacityKeys||[])restore(l,'opacity',at,k,p.frames)
    for(const f of spec.fx||[]){
      const fx=addFx(l,f.type,f.values||[],f.colors||[])
      if(f.type==='stepTime'&&f.mode==='interval')fx.mode='interval'
      if(f.enabled===false)fx.enabled=false
      ;(f.keys||[]).forEach((list,i)=>{
        if(!list?.length)return
        const prop=fxKey(fx,i)
        for(const k of list)restore(l,prop,at,k,p.frames)
      })
    }
    for(const m of spec.masks||[]){
      const mid='ms'+id()
      l[mid+'_mx']=l[mid+'_my']=100;l[mid+'_angle']=0
      l.masks.push({id:mid,kind:m.kind,space:m.space,linked:m.linked,name:m.name||'蒙版',mode:m.mode||'add',enabled:m.enabled!==false,invert:!!m.invert})
      for(const [p2,v] of Object.entries(m.props||{}))l[mid+'_'+p2]=structuredClone(v)
      for(const [p2,list] of Object.entries(m.keys||{}))for(const k of list)restore(l,mid+'_'+p2,at,k,p.frames)
    }
    out.push(l)
  }
  return out
}
