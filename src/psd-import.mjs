import {readArtwork,psdSource,placeArtwork} from './psd.mjs'
import {id} from './project.mjs'
import {matchArtwork} from './psd-layers.mjs'
import {remapImages} from './model-spec.mjs'
import {makeAsset,discardAsset} from './media.mjs'
import {get,edit,patch,toast,modal} from './state.mjs'

export async function importArtwork(file,prior,active,cancel){
  const choice=prior?{merged:!!prior.psd.merged}:await new Promise(resolve=>{
    let done=false
    const respond=value=>{
      if(done)return
      done=true
      if(get().modal?.type==='psd')patch({modal:null})
      resolve(value)
    }
    modal('psd',{name:file.name,respond})
  })
  if(!choice||!active())return
  const ctrl=new AbortController(),book=prior?.psd.book||id(),assets=[]
  const progress=n=>{if(active())patch({busy:'读取 PSD · '+n})}
  patch({busy:'读取 PSD',cancelRead:()=>{ctrl.abort();cancel()}})
  const check=()=>{if(!active())throw new DOMException('Cancelled','AbortError');ctrl.signal.throwIfAborted()}
  let result,applied=false
  try{
    const decoded=await readArtwork(file,{...choice,signal:ctrl.signal,progress})
    check()
    const previous=get().p.assets.filter(a=>a.psd?.book===book)
    const matching=prior?matchArtwork(previous,decoded.items):null
    if(previous.length&&!prior)throw Error('请重新导入 PSD')
    for(const item of decoded.items){
      check()
      if(prior&&!matching.has(item)){assets.push(null);continue}
      assets.push(await psdSource(file,item,makeAsset))
      if(assets.length%4===0)progress(assets.length)
    }
    check()
    const extra={tab:'素材',shelf:'project',inspect:'属性',keySel:null}
    applied=edit((p,_,doc)=>{
      result=placeArtwork(p,doc,{decoded,file,assets,book,frame:p.layers.length?get().frame:0,refresh:!!prior,...choice},remapImages)
      if(prior)extra.missing=(get().missing||[]).filter(a=>!result.used.has(a.id))
      else extra.selected=result.rows.find(l=>!l.hidden)?.id||result.rows[0].id
    },'',extra)
    if(!applied)return
    if(prior)toast('已同步 '+result.updated+' 层'+(result.extra||result.missing?' · 新增和未匹配的层未改动，请按需重新导入':''))
    else toast('已导入 '+result.rows.length+' 层'+(decoded.warnings.length?' · '+decoded.warnings[0]:''))
  }finally{
    for(const a of assets)if(a&&(!applied||result.keep&&!result.keep.has(a.id)))discardAsset(a.id)
    if(active())patch({busy:null,cancelRead:null})
  }
}
