import {enText} from './locale/i18n.mjs'
import {activeTrack} from './keyframes.mjs'
import React,{useState,useMemo,useRef,useEffect} from 'react'
import {Search,EyeOff,Lock,CornerDownLeft} from 'lucide-react'
import {Icon} from './ui.jsx'
import {patch,seek} from './state.mjs'
import {types,names} from './project.mjs'
import {specs} from './catalog.mjs'
import {timecode} from './math.mjs'
const normalize=s=>String(s).normalize('NFKC').toLowerCase().trim()
function indexLayers(p){
  const assets=new Map(p.assets.map(a=>[a.id,a.name])),parents=new Map(p.layers.map(l=>[l.id,l.name]))
  return p.layers.map((l,i)=>{
    const anim=Object.keys(l.k||{}).filter(k=>activeTrack(l,k)&&l.k[k]?.length)
    const fx=l.fx?.map(f=>specs[f.type]?.[0]||f.type)||[]
    const content=[l.name,...(l.folders||[]).map(f=>f.name),types[l.type],l.type,l.type==='text'?l.text:'',assets.get(l.asset),parents.get(l.parent),
      ...fx,l.modelKind,l.type==='light'?l.lightType:'',l.three?'3d 三维':'2d 二维',l.locked?'锁定':'',l.hidden?'隐藏':'',
      l.masks?.length?'蒙版':'',anim.length?'动画 关键帧 '+anim.map(k=>names[k]||k).join(' '):'']
    return {l,index:i+1,search:normalize(content.concat(content.map(enText)).join(' ')),hint:fx[0]||parents.get(l.parent)||assets.get(l.asset)}
  })
}
export default function LayerFinder({s}){
  const {p}=s,[text,setText]=useState(''),[cursor,setCursor]=useState(0),list=useRef(),input=useRef()
  const items=useMemo(()=>indexLayers(p),[p])
  const results=useMemo(()=>{
    const words=normalize(text).split(/\s+/)
    return items.filter(({search,index})=>words.every(w=>/^#\d+$/.test(w)?Number(w.slice(1))===index:search.includes(w)))
  },[items,text])
  function jump(l){
    if(!l)return
    const folded={...s.folded}
    for(const f of l.folders||[])delete folded[f.id]
    patch({selected:l.id,folded,modal:null,menu:null,graph:null,focus:false,keySel:null,inspect:'属性',findTick:performance.now(),tool:'select'})
    if(s.frame<l.start||s.frame>=l.end)seek(l.start)
  }
  const n=results.length
  useEffect(()=>{
    const id=requestAnimationFrame(()=>input.current?.focus())
    return ()=>cancelAnimationFrame(id)
  },[])
  useEffect(()=>{list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})},[cursor,text])
  const key=e=>{
    if(e.isComposing||e.keyCode===229||!n)return
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();setCursor(i=>(i+(e.key==='ArrowDown'?1:n-1))%n)
    }else if(e.key==='Enter'){e.preventDefault();jump(results[cursor]?.l)}
  }
  return <div className="findPanel">
    <div className="guideSearch"><Search size={16}/><input autoFocus ref={input} role="combobox" aria-label="查找图层" aria-expanded="true" aria-controls="layerList" aria-activedescendant={n?'match-'+cursor:undefined}
      placeholder="名称、类型、文字、特效或 #序号" value={text} onKeyDown={key} onChange={e=>{setCursor(0);setText(e.target.value)}}/>
      <small>{n} / {items.length}</small></div>
    <div className="findRows scroll" ref={list} role="listbox" id="layerList" aria-label="匹配图层">
      {results.map(({l,index,hint},i)=><button type="button" role="option" tabIndex={-1} id={'match-'+i} key={l.id} aria-selected={cursor===i}
        onClick={()=>jump(l)}>
        <small>{index}</small><Icon type={l.type}/><b translate="no" title={l.name}>{l.name}</b><span>{l.hidden&&<EyeOff size={12}/>}{l.locked&&<Lock size={12}/>}</span>
        <em>{[types[l.type],hint].filter(Boolean).join(' · ')}</em>
        <time>{timecode(l.start,p.fps)}</time>
      </button>)}
      {!n&&<p className="hint">{items.length?'没有找到图层，试试「灯光」「关键帧」或「隐藏」。':'当前合成没有图层。按 Shift+A 可以新建图层。'}</p>}
    </div>
    <footer><span>↑ ↓ 选择</span><span><CornerDownLeft size={12}/> 定位图层</span><span>Esc 关闭</span></footer>
  </div>
}

