import {queueProof} from './proof-queue.mjs'
import {tr,uiLanguage} from '../locale/i18n.mjs'

import React,{useState,useEffect,useRef,useMemo,useSyncExternalStore,memo} from 'react'
import {Star,History,Camera,ChevronLeft,ChevronRight,Plus,RefreshCw,X,Search} from 'lucide-react'
import {Drop,Button} from '../ui.jsx'
import {applyEffect,toast,previewBusy} from '../state.mjs'
import {specs} from '../catalog.mjs'
import {categories,facets,fxPreferences,subscribeShelf,matches,starEffect} from './browse.mjs'
import {renderProof,takeFrame,exampleSettings} from './proof.mjs'

const staticProofs=new Map()
const Tile=memo(function Tile({item,starred,still}){
  const ref=useRef(null),animate=useRef(false),[fail,retry]=useState(false)
  const {id,name,section}=item
  const label='应用「'+tr(name)+'」'
  const temporal=id==='flowBlur'||id==='flowSlow'||id==='stepTime'
  const example=!still&&id!=='chroma'&&exampleSettings[id]
  const tip=label+'　'+section+'\n'+(specs[id][4]||'点击应用或拖到图层、预览画面')+(temporal?'\n上下两行演示原始和处理后的运动。':'')+(example?'\n单击使用默认值。Shift 单击使用缩略图参数。':'')
  useEffect(()=>{
    const cv=ref.current,g=cv.getContext('2d'),owner=cv.parentNode
    const cache=still?.cache||staticProofs
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    let delay,raf,work,aborted=false,last=0,enterTime=0,view=false
    let drawing=false,wantStill=false,hoverId=0
    const paint=frame=>{g.clearRect(0,0,224,126);g.drawImage(frame,0,0)}
    async function draw(t){
      if(aborted||!view)return
      if(t==null&&cache.has(id)){paint(cache.get(id));return}
      if(drawing){if(t==null)wantStill=true;return}
      const stamp=hoverId,active=()=>!aborted&&view&&(t==null||animate.current&&stamp===hoverId)
      let frame
      drawing=true
      try{
        frame=await queueProof({id,source:still?.image,time:t},active,()=>renderProof(id,still?.image,t))
        if(!active()||!frame)return
        if(t==null){
          const snap=document.createElement('canvas')
          snap.width=224;snap.height=126;snap.getContext('2d').drawImage(frame,0,0)
          cache.set(id,snap)
          if(cache.size>112)cache.delete(cache.keys().next().value)
        }
        paint(frame);retry(false)
      }catch{if(!aborted)retry(true);stop(false)}
      finally{
        frame?.close?.();drawing=false
        const reset=wantStill
        wantStill=false
        if(reset&&!animate.current&&!aborted&&view)draw()
      }
    }
    function loop(time){
      if(!animate.current||aborted||!view)return
      // Resting on a card should not start another renderer during playback.
      if(previewBusy()){
        delay=setTimeout(()=>{if(animate.current&&!aborted&&view)raf=requestAnimationFrame(loop)},160)
        return
      }
      if(time-last>80){last=time;draw((time-enterTime)*.001)}
      if(animate.current)raf=requestAnimationFrame(loop)
    }
    function start(){
      if(reduced.matches||aborted||animate.current)return
      clearTimeout(delay)
      delay=setTimeout(()=>{if(!view||aborted)return;animate.current=true;enterTime=performance.now();raf=requestAnimationFrame(loop)},220)
    }
    function stop(reset=true){
      clearTimeout(delay);cancelAnimationFrame(raf)
      const active=animate.current;animate.current=false
      hoverId++
      if(active&&reset&&view&&!aborted)draw()
    }
    const observer=new IntersectionObserver(([e])=>{
      view=e.isIntersecting
      if(!view){stop();cancelIdleCallback(work);return}
      if(cache.has(id))draw()
      else work=requestIdleCallback(()=>{if(view&&(!animate.current||previewBusy()))draw()},{timeout:650})
      if(owner.matches(':hover'))start()
    })
    observer.observe(cv)
    const events={pointerenter:start,pointerleave:stop,focus:start,blur:stop,dragstart:stop}
    for(const [k,fn] of Object.entries(events))owner.addEventListener(k,fn)
    return()=>{aborted=true;stop(false);cancelIdleCallback(work);observer.disconnect();for(const [k,fn] of Object.entries(events))owner.removeEventListener(k,fn)}
  },[id,still])
  return <div className="tileWrap fxProof">
    <button type="button" className="tile fxTile" draggable aria-label={label} title={tip}
      onClick={e=>applyEffect(id,e.shiftKey&&example?example:undefined)}
      onDragStart={e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('fx',id);e.dataTransfer.setData('text/plain',name);e.stopPropagation()}}>
      <canvas ref={ref} width="224" height="126" aria-hidden="true"/>
      {temporal&&<small className="fxVideoTag">{id==='stepTime'?'节奏':'视频'}</small>}
      {fail&&<small className="fxVideoTag">预览不可用</small>}
      <span><b>{name}</b><Plus size={12} aria-hidden="true"/></span>
    </button>
    <button className="fxStar" type="button" aria-label={(starred?'取消收藏':'收藏')+'「'+tr(name)+'」'} title={starred?'取消收藏':'收藏此效果'} aria-pressed={starred} onClick={()=>starEffect(id)}><Star size={13} fill={starred?'currentColor':'none'}/></button>
  </div>
})
const pageSize=24
export const FxDirectory=memo(function FxDirectory({project}){
  const [query,setQuery]=useState(''),[cat,setCat]=useState('全部'),[sub,setSub]=useState(''),[shelf,setShelf]=useState(''),[page,flip]=useState(0),[still,hold]=useState(null)
  const prefs=useSyncExternalStore(subscribeShelf,fxPreferences)
  const found=useMemo(()=>matches(query,cat,sub,shelf,prefs),[query,cat,sub,shelf,prefs])
  const count=found.length,last=Math.max(0,Math.ceil(count/pageSize)-1),n=Math.min(page,last),scroll=useRef(null)
  function choose(next){setCat(next);setSub('');flip(0)}
  function reset(){setQuery('');setShelf('');choose('全部')}
  const collect=k=>{setShelf(s=>s===k?'':k);setQuery('');choose('全部')}
  function capture(){
    const image=takeFrame()
    if(!image)return toast('请先切换到合成预览，再抓取画面。')
    hold({image,cache:new Map()})
  }
  useEffect(()=>{hold(null)},[project])
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[n,cat,sub,shelf,query])
  const toggle=(k,label,Glyph)=><button type="button" aria-label={label} title={label} aria-pressed={shelf===k} onClick={()=>collect(k)}>{Glyph?<Glyph size={15} aria-hidden="true"/>:'3.0'}</button>
  return <>
    <div className="fxBrowse">
      <div className="fxSearchRow">
        <label className="search"><Search size={14} aria-hidden="true"/><input type="text" spellCheck={false} aria-label="搜索特效" placeholder="搜索特效" value={query} onChange={e=>{setQuery(e.target.value);flip(0)}}/>{query&&<Button icon={X} size={12} tip="清空搜索" onClick={()=>{setQuery('');flip(0)}}/>}</label>
        {toggle('stars','收藏的特效',Star)}{toggle('recent','最近使用',History)}{toggle('fresh','本版新增')}
        <button type="button" className="fxLatest" aria-pressed={shelf==='latest'} title="本次新增特效" onClick={()=>collect('latest')}>{uiLanguage()==='en'?'New':'新增'}</button>
      </div>
      <div className="categories" role="group" aria-label="特效分类">{categories.map(c=><button type="button" key={c} className={cat===c?'picked':''} aria-pressed={cat===c} onClick={()=>choose(c)}>{c}</button>)}
        <button type="button" className="fxSample" aria-label={still?'取消画面取样':'用当前帧预览特效'} title={still?'恢复标准样图':'抓取当前合成画面试效果'} aria-pressed={!!still} onClick={()=>still?hold(null):capture()}>{still?<X size={13}/>:<Camera size={14}/>}</button>
      </div>
      <div className="fxSubRow">
        <Drop tip="特效细分类" value={sub} options={[[ '', '全部分组'],...facets(cat).map(t=>[t,t])]} onChange={k=>{setSub(k);flip(0)}}/>
        {still&&<button type="button" title="换成当前画面" aria-label="重新取样" onClick={capture}><RefreshCw size={13}/></button>}
        {last>0?<div className="fxFlip"><button type="button" disabled={!n} aria-label="上一页特效" onClick={()=>flip(n-1)}><ChevronLeft size={14}/></button>
          <select aria-label="特效页码" value={n} onChange={e=>flip(+e.target.value)}>{Array.from({length:last+1},(_,i)=><option key={i} value={i}>{i+1}/{last+1}</option>)}</select>
          <button type="button" disabled={n===last} aria-label="下一页特效" onClick={()=>flip(n+1)}><ChevronRight size={14}/></button></div>:<small>{count} 项</small>}
      </div>
    </div>
    <div className="libraryScroll scroll fxPane" ref={scroll}><div className="gallery">
      {found.slice(n*pageSize,(n+1)*pageSize).map(item=><Tile key={item.id} item={item} starred={prefs.stars.includes(item.id)} still={still}/>)}
      {!count&&<div className="fxZero"><p>{shelf==='stars'&&!prefs.stars.length?'点缩略图上的星标，收藏常用效果。':shelf==='recent'&&!prefs.recent.length?'用过的特效会出现在这里。':'当前筛选下没有匹配的特效。'}</p><Button kind="soft" onClick={reset}>查看全部</Button></div>}
    </div></div>
  </>
})

