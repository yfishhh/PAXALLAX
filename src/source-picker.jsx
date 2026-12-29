import React,{useEffect,useId,useMemo,useRef,useState} from 'react'
import {Check,Replace,Search,X,RefreshCw} from 'lucide-react'
import {Button,Icon} from './ui.jsx'
import {get,modal,replaceLayerSource,importFiles} from './state.mjs'
import {replacementKinds,sourceTarget} from './layer-source.mjs'
import {canInsert} from './comps.mjs'
import {resources} from './media.mjs'
import {useShelf,refreshShelf,insertShelf} from './shelf-actions.mjs'
import {basisItems} from './shelf-art.mjs'
import {ArtPreview} from './shelf.jsx'
import {tr,searchLabel} from './locale/i18n.mjs'

const libraries={project:'项目素材',basis:'预设素材',mine:'我的素材',sound:'我的音效库'}
const kinds={image:'图片',video:'视频',audio:'音频',model:'模型',comp:'预合成'}
const itemHeight=56
const originOf=(p,l)=>l.type==='comp'?p.comps[l.compId]:p.assets.find(a=>a.id===l.asset)
const displayName=a=>a?.basis?tr(a.name):(a?.name??a?.title)
const matches=(a,q)=>searchLabel(a.name,q)||searchLabel(kinds[a.type],q)||a.group&&searchLabel(a.group,q)
export function LayerSourceRow({l,s}){
  if(!replacementKinds(l).length)return null
  const source=originOf(s.p,l),name=displayName(source)||l.name
  return <div className="layerSource">
    <Icon type={l.type} size={14} aria-hidden="true"/>
    <span translate="no" title={name}>{name}</span>
    {source?.psd&&<Button icon={RefreshCw} size={14} tip="同步 PSD" title="同步 PSD 中已导入的图层，保留动画" disabled={s.loading||!!s.busy} onClick={()=>importFiles(null,undefined,{psdAsset:source})}/>}
    <Button icon={Replace} size={14} tip="替换素材" kind="soft" disabled={l.locked||s.loading||s.working}
      onClick={()=>modal('sourcePicker',{target:sourceTarget(l)})}>替换素材</Button>
  </div>
}
function sources(s,l,mode,items){
  const {p}=s,origin=originOf(p,l),allowed=replacementKinds(l)
  if(l.type==='comp'){
    const parent=s.trail.at(-1)?.id
    return Object.entries(p.comps).filter(([id])=>id!==l.compId&&canInsert(s.doc,parent,id))
      .map(([id,c])=>({id,name:c.title,type:'comp',width:c.width,height:c.height,duration:c.frames/c.fps}))
  }
  if(mode==='project')return p.assets.filter(a=>a.id!==l.asset&&allowed.includes(a.type)&&resources.has(a.id))
  return (mode==='basis'?basisItems:items).filter(a=>!a.missing&&!a.archived&&allowed.includes(a.type)&&
    (a.basis?origin?.basis!==a.basis:origin?.shelfKey!==a.key))
}
function Thumbnail({item:a,project}){
  const r=project&&resources.get(a.id)
  const thumb=project?(a.type==='image'?r?.url:r?.thumb):a.preview?.startsWith('data:image/webp;base64,')?a.preview:''
  return <span className="sourceThumb" aria-hidden="true">
    {a.basis?<ArtPreview item={a}/>:thumb?<img src={thumb} loading="lazy" crossOrigin="anonymous" decoding="async" alt="" draggable={false}/>:<Icon type={a.type} size={18}/>}
  </span>
}
function details(a){
  return [tr(kinds[a.type]),a.basis&&a.group?tr(a.group):a.group,a.width&&a.height&&a.type!=='model'&&a.width+' × '+a.height,
    a.duration&&Math.round(a.duration*100)/100+' s',a.format?.toUpperCase()].filter(Boolean).join(' · ')
}
export function SourcePicker({s,m,close}){
  const db=useShelf(),list=useRef(null),input=useRef(null),id=useId()
  const [mode,tab]=useState('project'),[query,search]=useState(''),[picked,select]=useState(''),[offset,scroll]=useState(0)
  const l=s.p.layers.find(x=>x.id===m.target.id),allowed=replacementKinds(l)
  const tabs=['project']
  if(allowed.includes('image'))tabs.push('basis')
  if(allowed.length&&l.type!=='comp')tabs.push(l.type==='audio'?'sound':'mine')
  const personal=mode==='mine'||mode==='sound'
  useEffect(()=>{if(personal)void refreshShelf()},[personal])
  useEffect(()=>{
    // The dialog is still closed when React first mounts its input.
    const frame=requestAnimationFrame(()=>input.current?.focus({preventScroll:true}))
    return ()=>cancelAnimationFrame(frame)
  },[])
  const items=useMemo(()=>l?sources(s,l,mode,db.items):[],[l,s.p,s.revision,s.doc,s.trail,mode,db.items])
  const rows=useMemo(()=>query.trim()?items.filter(a=>matches(a,query)):items,[query,items])
  const key=a=>mode==='project'?a.id:a.key
  const index=picked?rows.findIndex(a=>key(a)===picked):-1
  const start=Math.max(0,Math.min(offset-4,rows.length-15)),end=Math.min(start+15,rows.length)
  const valid=l&&!l.locked&&l.type===m.target.type&&l.asset===m.target.asset&&l.compId===m.target.compId
  function reset(q=''){
    search(q);select('');scroll(0)
    if(list.current)list.current.scrollTop=0
  }
  function choose(a){
    if(!a||!valid||error||get().modal!==m)return
    close()
    if(mode!=='project')void insertShelf(a,s.frame,false,m.target)
    else if(a.type==='comp')replaceLayerSource(m.target,null,a.id)
    else replaceLayerSource(m.target,a)
  }
  function keyDown(e){
    if(e.nativeEvent.isComposing||e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey)return
    if(e.key==='Enter'){
      e.preventDefault()
      choose(rows[index]||(rows.length===1?rows[0]:null))
      return
    }
    const box=list.current
    if(!box||!rows.length)return
    const step=Math.max(1,Math.floor(box.clientHeight/itemHeight))
    const next=({ArrowDown:index+1,ArrowUp:index<0?rows.length-1:index-1,PageDown:index+step,PageUp:index-step})[e.key]
    if(!Number.isFinite(next))return
    e.preventDefault()
    const i=Math.min(rows.length-1,Math.max(0,next))
    select(key(rows[i]))
    box.scrollTop=Math.max((i+1)*itemHeight-box.clientHeight,Math.min(i*itemHeight,box.scrollTop))
  }
  const error=personal&&db.error,active=index>=0&&index>=start&&index<end?id+'-'+index:undefined
  return <>
    <div className="sourceCurrent"><span>当前素材</span><b translate="no">{l&&(displayName(originOf(s.p,l))||l.name)}</b></div>
    {tabs.length>1&&<div className="sourceTabs" role="group" aria-label="素材来源">
      {tabs.map(t=><button type="button" key={t} aria-pressed={mode===t} onClick={()=>{if(t!==mode){tab(t);reset()}input.current.focus({preventScroll:true})}}>{libraries[t]}</button>)}
    </div>}
    <div className="sourceSearch"><Search size={15} aria-hidden="true"/>
      <input ref={input} role="combobox" autoComplete="off" spellCheck={false} aria-expanded="true" aria-controls={id} aria-activedescendant={active}
        aria-label="搜索素材" placeholder="搜索素材" value={query} onChange={e=>reset(e.target.value)} onKeyDown={keyDown}/>
      {query&&<Button icon={X} size={14} tip="清空搜索" onClick={()=>{reset();input.current.focus()}}/>}
      <small aria-live="polite">{rows.length}</small>
    </div>
    <div className="sourceResults" ref={list} role="listbox" id={id} aria-label="可替换素材" tabIndex={0} aria-activedescendant={active}
      onKeyDown={keyDown} onScroll={e=>scroll(Math.floor(e.currentTarget.scrollTop/itemHeight))}>
      {!valid||error||!rows.length?<div className="sourceEmpty" role="status">
        {!valid?'目标图层已更改或锁定，素材未替换':error||(
          personal&&!db.loaded?'读取中':query.trim()?'没有匹配的素材':l.type==='comp'?'没有可替换的预合成':
            allowed.length===1&&l.type==='video'?'此图层有时间重映射，请用视频替换':
            mode==='project'?'项目中没有其他兼容素材。请切换素材库或先导入素材。':'此处没有其他兼容素材')}
        {error&&<Button icon={RefreshCw} tip="刷新列表" onClick={refreshShelf}/>}
      </div>:<div style={{height:rows.length*itemHeight,position:'relative'}}>
        {rows.slice(start,end).map((a,k)=>{
          const i=k+start,name=displayName(a)
          return <div role="option" translate="no" id={id+'-'+i} key={key(a)} aria-label={name} aria-selected={index===i} aria-posinset={i+1} aria-setsize={rows.length}
            title={a.path||name} className="sourceOption" style={{top:i*itemHeight,height:itemHeight}}
            onClick={()=>{select(key(a));list.current.focus({preventScroll:true})}} onDoubleClick={()=>choose(a)}>
            <Thumbnail item={a} project={mode==='project'}/>
            <div><strong translate="no">{name}</strong><small translate="no">{details(a)}</small></div>
            {i===index&&<Check size={17} aria-hidden="true"/>}
          </div>
        })}
      </div>}
    </div>
    <div className="modalFoot"><small>仅替换此层，保留属性和关键帧</small>
      <Button kind="soft" onClick={close}>取消</Button>
      <Button icon={Replace} size={14} kind="solid" disabled={!valid||!!error||index<0} onClick={()=>choose(rows[index])}>确认替换</Button>
    </div>
  </>
}
