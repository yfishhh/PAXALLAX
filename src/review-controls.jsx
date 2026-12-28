import React,{useRef,useState,useEffect,useLayoutEffect} from 'react'
import {createPortal} from 'react-dom'
import {ChevronsDownUp,ChevronLeft,ChevronRight,ChevronDown,Pin,ScanLine,FastForward,Columns2,Repeat2,X,RefreshCw,Settings2} from 'lucide-react'
import {get,patch,pause,toast,modal,importFiles} from './state.mjs'
import {previousContains} from './preview-impact.mjs'
import {frameCache as cache} from './frame-cache.mjs'
import {directMonitor,directMetrics} from './direct-clock.mjs'
import {motionStatus} from './motion-fields.mjs'
import {sampleLuma} from './review-histogram.mjs'
import {histogramShape} from './grade-scopes.jsx'
import {Button,Drop} from './ui.jsx'
import {continuousWindow,reviewModes,compareModes,comparisonLimit,reviewBounds,compareActive,hasPicture} from './review-range.mjs'
import {toggleReview,reviewPlan,updateReviewPrefs,adjustReview,chooseComparison,moveReview,expandReview,jumpGap,retryPreview,skipBlocked,retryLower} from './review-actions.mjs'

const closePopup=()=>patch({reviewPopup:false})
function useCache(enabled=true,meter=false){
  const [,tick]=useState(0)
  useEffect(()=>enabled?(meter?cache.subscribeMeter(tick):cache.subscribe(tick)):undefined,[enabled,meter])
}
function NumberStep({value,name,min,max,step=1,onChange}){
  const [draft,setDraft]=useState(null),cancelled=useRef(false)
  const save=n=>onChange(Math.min(max,Math.max(min,n)))
  return <div className="reviewStep">
    <button type="button" aria-label={name+'减少'} disabled={value<=min} onClick={()=>save(value-step)}><ChevronLeft size={13}/></button>
    <input aria-label={name} type="number" min={min} max={max} step={step} value={draft??value} onChange={e=>setDraft(e.target.value)}
      onBlur={e=>{if(cancelled.current){cancelled.current=false;return}if(draft!==null&&e.target.value!==''&&Number.isFinite(e.target.valueAsNumber))save(e.target.valueAsNumber);setDraft(null)}}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){e.stopPropagation();e.preventDefault();cancelled.current=true;setDraft(null);e.currentTarget.blur()}}}/>
    <button type="button" aria-label={name+'增加'} disabled={value>=max} onClick={()=>save(value+step)}><ChevronRight size={13}/></button>
  </div>
}
export function RetryFrame({s}){
  const h=s.previewIssue||cache.horizon
  if(h?.blocked==null)return null
  return <div className="reviewFault" role="alert"><strong>{h.branch==='before'?'修改前 · ':''}第 {h.blocked} 帧{h.timeout?'等待过久':'读取失败'}</strong>
    <div><Button icon={RefreshCw} size={13} onClick={retryPreview}>重试</Button>
    {h.asset&&<Button onClick={()=>{pause();patch({modal:null,reviewPopup:false});importFiles(null,h.asset)}}>重新链接</Button>}
    <Button icon={FastForward} size={12} onClick={skipBlocked}>跳过</Button></div></div>
}
function ReviewOptions({s,anchor}){
  const ref=useRef(null)
  const r=s.review,p=s.p,prefs=s.reviewPrefs
  const plan=r||reviewPlan(s),[a,b]=reviewBounds(s),n=plan.end-plan.start
  const limit=comparisonLimit(cache,plan)
  const head=r?.pending||plan
  const status=continuousWindow(s,cache)
  const visuals=hasPicture(p)||compareActive(s)
  const tracks=(p.beatTracks||[]).filter(t=>p.layers.some(l=>l.id===t.id))
  const change=updates=>updateReviewPrefs(updates)
  const lock=cache.previous?.locked
  const setting=r?.rangeMode||plan.mode
  const label=r?'退出回看':s.reviewSelection?'回看选段':plan.total?'回看改动':'回看附近'
  useLayoutEffect(()=>{
    const el=ref.current,button=anchor.current
    const fit=()=>{
      if(!el||!button)return
      const rect=button.getBoundingClientRect()
      // Leave the transport clickable even on short windows, including
      // when a failed frame adds recovery controls to the open panel.
      const above=Math.floor(rect.top-16),below=Math.floor(innerHeight-rect.bottom-16)
      const down=below>above
      el.toggleAttribute('data-short',Math.max(above,below)<405)
      el.style.maxHeight=Math.max(100,above,below)+'px'
      el.style.left=Math.round(Math.max(8,Math.min(innerWidth-el.offsetWidth-8,rect.right-el.offsetWidth*.52)))+'px'
      el.style.top=(down?Math.ceil(rect.bottom+8):Math.max(8,Math.floor(rect.top-el.offsetHeight-8)))+'px'
    }
    const outside=e=>{
      if(!el.contains(e.target)&&!button.contains(e.target))closePopup()
    }
    const observer=new ResizeObserver(fit)
    observer.observe(el);observer.observe(button);fit()
    const opener=button.querySelector('.reviewArrow')
    if(opener?.matches(':focus-visible'))el.querySelector('select')?.focus({preventScroll:true})
    window.addEventListener('resize',fit)
    window.addEventListener('pointerdown',outside,true)
    return()=>{observer.disconnect();window.removeEventListener('resize',fit);window.removeEventListener('pointerdown',outside,true)}
  },[])
  function menuKeys(e){
    if(e.nativeEvent.isComposing||e.defaultPrevented)return
    if(e.key===' '&&e.target.closest('button')){e.stopPropagation();return}
    if(e.key==='Tab'){
      const items=ref.current.querySelectorAll('button:enabled,input:enabled,select:enabled')
      if(e.target!==items[e.shiftKey?0:items.length-1])return
    }else if(e.key!=='Escape')return
    e.preventDefault();e.stopPropagation()
    closePopup()
    anchor.current?.querySelector('.reviewArrow')?.focus({preventScroll:true})
  }
  return createPortal(<section id="review-options" ref={ref} className="reviewOptions" aria-label="回看设置" role="dialog" onKeyDown={menuKeys}>
    <div className="reviewTitle"><strong>回看</strong><span>{head.reason}</span>
      <Button tip="预览缓存设置" icon={Settings2} size={15} onClick={()=>modal('cache')}/>
      <Button tip="关闭回看设置" icon={X} size={15} onClick={closePopup}/></div>
    <div className="reviewRow"><label>范围</label><Drop tip="回看范围" options={reviewModes} value={setting} onChange={rangeMode=>{
      if(rangeMode==='manual')adjustReview(plan.start,plan.end)
      else change({rangeMode})
    }}/>{setting==='fixed'&&<><NumberStep value={prefs.seconds} name="回看秒数" min={.05} max={600} step={.25} onChange={v=>change({seconds:+v.toFixed(2)})}/><span>秒</span></>}</div>
    {!!tracks.length&&['auto','two','four'].includes(setting)&&<div className="reviewRow"><label>踩点音轨</label>
      <Drop tip="回看踩点音轨" options={[[ '', '全部音轨' ],...tracks.map(t=>[t.id,p.layers.find(l=>l.id===t.id).name,true])]} value={prefs.track||''} onChange={track=>change({track})}/></div>}
    <div className="reviewEnds">
      <div><span>起始帧</span><NumberStep name="回看起始帧" min={a} max={plan.end-1} value={plan.start} onChange={v=>adjustReview(v,plan.end)}/></div>
      <div><span>结束帧（不含）</span><NumberStep name="回看结束帧" min={plan.start+1} max={b} value={plan.end} onChange={v=>adjustReview(plan.start,v)}/></div>
      <div className="reviewDuration"><strong>{(n/p.fps).toFixed(2)} s</strong><span>{n} 帧</span></div>
    </div>
    {!r&&<p>{s.reviewSelection?'Esc 取消选段，恢复之前的范围设置。':'按住 Alt 拖动时间尺，可临时框选回看范围。'}</p>}
    {!!plan.total&&<div className="reviewRow reviewExpand">
      <Button onClick={expandReview} icon={ChevronsDownUp} size={14}>{r?.pending?'取消下一圈切换':plan.expanded?'回到短段':'看完整改动'}</Button>
      {plan.total>1&&<><Button tip="上一处改动" icon={ChevronLeft} onClick={()=>moveReview(-1)}/>
      <span>{plan.index+1} / {plan.total}</span><Button tip="下一处改动" icon={ChevronRight} onClick={()=>moveReview(1)}/></>}
    </div>}
    {r?.pending&&<p>下一圈将从第 {r.pending.start} 帧播到第 {r.pending.end-1} 帧。</p>}
    <div className="reviewRow reviewCompareTitle"><strong>版本比较</strong>
      <Button size={13} active={lock} icon={Pin} disabled={!cache.compare||!p.layers.length&&!cache.previous}
        tip={lock?'取消固定修改前画面':cache.previous?'固定修改前画面':'将当前画面固定为比较基准'}
        onClick={()=>{cache.lockBefore(!lock);toast(lock?'已取消固定':'已固定比较基准')}}>{lock?'已固定':cache.previous?'固定修改前':'固定当前'}</Button>
    </div>
    <div className="reviewChoices">{Object.entries(compareModes).map(([mode,title])=>
      <button type="button" key={mode} title={mode==='current'?title:limit.disabled||title} disabled={mode!=='current'&&!!limit.disabled||mode==='alternate'&&(!!limit.still||n===1)}
        aria-pressed={(r?.mode||'current')===mode} onClick={()=>{closePopup();chooseComparison(mode)}}>{title}</button>)}</div>
    {(limit.disabled||limit.still)&&<p>{limit.disabled||limit.still}</p>}
    {visuals&&n>cache.capacity()&&<p>按当前精度约可容纳 {(cache.capacity()/p.fps).toFixed(2)} 秒。可缩短回看范围或降低精度。</p>}
    {visuals&&(limit.still||n>cache.capacity()||cache.horizon?.blocked!=null||s.previewIssue)&&<div className="reviewRow reviewRecover">
      <Button disabled={(s.nativeLive&&s.review?s.review.previewScale??1:s.quality)<=.25} onClick={retryLower}>降低预览精度</Button>
      {cache.capacity()>0&&n>cache.capacity()&&<Button onClick={()=>adjustReview(plan.start,plan.start+cache.capacity())}>仅看首段</Button>}
    </div>}
    <RetryFrame s={s}/>
    <div className="reviewFooter">{visuals?<Button tip={status.gap==null?'本段已可连播':'定位到第 '+status.gap+' 帧'} onClick={()=>{closePopup();jumpGap()}}>前方可连播 {status.seconds.toFixed(2)} 秒</Button>:<span>无需等待画面</span>}
      <Button kind="solid" onClick={()=>{closePopup();toggleReview()}}>{label}</Button></div>
  </section>,document.querySelector('.appShell')||document.body)
}

function DirectMeter({playing,width,height,realtime,starting}){
  const [rate,measure]=useState(null),[stalled,wait]=useState(false)
  useEffect(()=>{
    measure(null);wait(false)
    if(!playing)return
    const timer=setInterval(()=>{
      const q=directMetrics()
      wait(q&&q.waitingMs>400?(motionStatus()==='loading'?'启动补帧引擎':'等待当前帧'):'')
      if(q?.completed>=2)measure(q.rate.toFixed(1))
    },260)
    return ()=>clearInterval(timer)
  },[playing,width,height])
  return <button type="button" className="reviewRun liveMeter" title={realtime?'直放 · 无声时保持原速，点击修改':'直放 · 无声时按帧顺序播放，点击修改'} onClick={()=>modal('cache')}>
    {playing&&<span>{starting?'启动补帧引擎':stalled||width+' × '+height}</span>}<b translate="no">{playing?(rate??'—')+' fps':width+'×'+height}</b>
  </button>
}

export function ReviewControls({s}){
  useCache(true,true)
  const anchor=useRef(null)
  const r=s.review,window=continuousWindow(s,cache)
  const active=cache.comp===s.p&&cache.change?.ranges.some(([x,y])=>x<window.b&&y>window.a)
  const label=r?'退出回看':s.reviewSelection?'回看选段':active?'回看改动':'回看附近'
  const seconds=window.seconds.toFixed(2)
  const gap=window.gap
  const noPicture=!hasPicture(s.p)&&!compareActive(s)
  const unavailable=s.viewLayout!=='1'||s.view!=='camera'
  const blocked=s.previewIssue?.blocked??cache.horizon?.blocked
  const failure=s.previewIssue?.timeout?'等待过久':'读取失败'
  return <div className="reviewControls">
    <div className="reviewPair" ref={anchor}>
      <Button command="review" className="reviewMain" tip={label} disabled={unavailable} onClick={()=>{if(s.reviewPopup)closePopup();toggleReview()}} active={!!r}>
        <ScanLine size={15}/><span>{label}</span>
      </Button>
      <Button className="reviewArrow" icon={ChevronDown} tip="回看设置" size={14} aria-expanded={s.reviewPopup} aria-haspopup="dialog" aria-controls={s.reviewPopup?'review-options':undefined} disabled={unavailable}
        onKeyDown={e=>{
          if(e.key===' ')e.stopPropagation()
          if(e.key==='ArrowDown'){
            e.preventDefault();e.stopPropagation()
            if(s.reviewPopup)document.querySelector('#review-options select')?.focus()
            else patch({reviewPopup:true,menu:null})
          }
        }}
        onClick={()=>patch({reviewPopup:!s.reviewPopup,menu:null})}/>
    </div>
    {directMonitor(s)&&!noPicture?<DirectMeter starting={s.directBoot} realtime={s.nativeRealtime} playing={s.playing} width={s.p.width} height={s.p.height}/>:noPicture?<span className="reviewRun" title="没有需要等待的画面"><b>{s.p.layers.some(l=>l.type==='audio')?'仅音频':'无画面'}</b></span>:
    <button type="button" className={'reviewRun'+(blocked!=null?' stalled':'')} aria-label={blocked!=null?'第 '+blocked+' 帧'+failure+'，点击处理':'前方可连播 '+seconds+' 秒'}
      onClick={()=>blocked!=null?patch({reviewPopup:true}):jumpGap()} title={blocked!=null?'第 '+blocked+' 帧'+failure+'，点击处理':gap==null?'本段已可连播':'定位第一个缺帧 · 第 '+gap+' 帧'}>
      <span>{blocked!=null?failure:'前方可连播'}</span><b>{blocked!=null?'!':seconds+' s'}</b>
    </button>}
    {s.reviewPopup&&!unavailable&&<ReviewOptions s={s} anchor={anchor}/>}
  </div>
}

function follow(e,move,finish){
  if(e.button!==0)return
  e.stopPropagation();e.preventDefault()
  const el=e.currentTarget
  el.setPointerCapture(e.pointerId)
  const release=()=>{
    el.removeEventListener('pointermove',move)
    el.removeEventListener('lostpointercapture',release)
    finish?.()
  }
  el.addEventListener('pointermove',move)
  el.addEventListener('lostpointercapture',release)
}
export function ReviewBracket({s,px,brush}){
  const selection=brush||(!s.review&&s.reviewSelection)
  const r=selection?{start:selection[0],end:selection[1],reason:'选段 · '+(selection[1]-selection[0])+' 帧'}:s.review
  if(!r)return null
  const [a,b]=reviewBounds(s),width=(r.end-r.start)*px
  function handle(first){
    const start=first?r.start:r.end
    const change=x=>first?adjustReview(Math.max(a,Math.min(x,r.end-1)),r.end):adjustReview(r.start,Math.min(b,Math.max(x,r.start+1)))
    const label=first?'拖动回看起点':'拖动回看终点'
    return <button type="button" title={label+' · '+start+' 帧'} aria-label={label} className={first?'start':'end'}
      onKeyDown={e=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();change(start+(e.key==='ArrowLeft'?-1:1))}
      }}
      onPointerDown={e=>{
        pause();const origin=e.clientX
        follow(e,ev=>change(start+Math.round((ev.clientX-origin)/px)))
      }}/>
  }
  return <div className={'reviewBrace'+(selection?' selection':'')+(width<25?' short':'')} style={{left:r.start*px,width}} data-start={r.start} data-end={r.end}>
    {handle(true)}{width>=92&&<span>{r.reason}</span>}{handle(false)}
  </div>
}
function ReviewHistogram({frame,side,handle}){
  const [result,setResult]=useState(null)
  useEffect(()=>{
    let active=true
    const valid=()=>{
      const s=get()
      return active&&!s.playing&&s.review?.mode==='split'&&s.frame===frame&&cache.comp===s.p&&
        (side==='before'?cache.beforeAt(frame):cache.frames.get(frame)?.handle)===handle
    }
    const timer=setTimeout(async()=>{
      if(!valid())return
      try{
        const data=await sampleLuma(handle,cache,valid)
        if(valid())setResult({data,handle})
      }catch{if(valid())setResult({data:null,handle})}
    },60)
    return ()=>{active=false;clearTimeout(timer)}
  },[frame,side,handle])
  const data=result?.handle===handle?result.data:undefined
  const label=compareModes[side]+' · 亮度直方图'
  return <div className={'reviewHistogram '+side} role="group" aria-label={label}>
    <div>{label}</div>
    {data?.total>0?<><svg viewBox="0 0 255 62" aria-hidden="true">
      <path d="M0 31H255 M64 0V62 M128 0V62 M192 0V62" stroke="#444"/>
      <path d={histogramShape(data.bins,255,61)+'L255 62H0Z'} fill="#fff" fillOpacity=".35" stroke="#eee" strokeWidth="1.6"/>
    </svg>
    <span>整帧抽样 · 平均亮度 {data.mean} / 255</span></>:
      <span>{data===undefined?'正在抽样…':data?'画面透明':'暂时无法抽样，请稍后重试'}</span>}
  </div>
}
function SplitLabels({frame,before,current,playing}){
  const [side,pick]=useState(null)
  const label=key=>{
    const name=compareModes[key],className='reviewFlag'+(key==='current'?' right':'')
    const content=<>{key==='before'&&<Columns2 size={13} aria-hidden="true"/>}{name}</>
    if(playing)return <div className={className}>{content}</div>
    return <button type="button" className={className} aria-label={name+'亮度直方图'} aria-pressed={side===key}
      title={'查看'+name+'的整帧亮度直方图'} onClick={()=>pick(side===key?null:key)}>{content}
      <svg aria-hidden="true" width="13" height="13" viewBox="0 0 13 13"><path d="M2 11V8 M5 11V3 M8 11V6 M11 11V5" stroke="currentColor" strokeWidth="2"/></svg>
    </button>
  }
  return <>{label('before')}{label('current')}
    {side&&!playing&&<ReviewHistogram key={side} side={side} frame={frame} handle={side==='before'?before:current}/>}
  </>
}
export function ReviewOverlay({s}){
  useCache(compareActive(s))
  const r=s.review
  if(!r)return null
  const side=r.mode==='alternate'?(r.pass%2===0?'before':'current'):r.mode
  const split=side==='split'
  const ready=cache.has(s.p,s.frame)
  const prior=cache.beforeAt(s.frame)
  const missing=compareActive(s)&&(!ready||!prior)
  const update=split=>{
    const current=get().review
    if(current?.mode==='split')patch({review:{...current,split:Math.max(.005,Math.min(.995,split))}})
  }
  return <div className={'reviewOverlay'+(missing?' missing':'')} onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
    {missing&&<span className="reviewWaiting" role="status">{cache.horizon?.blocked!=null?'读取失败，请在回看设置中重试':!previousContains(cache.previous,s.frame)?'修改前画面不可用':!prior?'正在准备修改前画面…':'正在准备当前画面…'}</span>}
    {!missing&&!split&&<div className="reviewFlag"><Repeat2 size={13}/>
      {r.mode==='current'?r.reason:compareModes[side]}
      {r.mode==='alternate'&&<span>第 {r.pass+1} 圈</span>}
    </div>}
    {split&&!missing&&<>
      <SplitLabels frame={s.frame} before={prior} current={cache.frames.get(s.frame)?.handle} playing={s.playing}/>
      <button type="button" className="reviewSplit" style={{left:r.split*100+'%'}} aria-label="分屏分界线" role="slider" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(100*r.split)} title="拖动比较画面，双击居中" onDoubleClick={e=>{e.stopPropagation();update(.5)}} onPointerDown={e=>{
          const rect=e.currentTarget.parentElement.getBoundingClientRect()
          follow(e,ev=>update((ev.clientX-rect.left)/rect.width))
        }} onKeyDown={e=>{
          if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();update(r.split+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?.1:.01))}
          if(e.key==='Home'||e.key==='End'){e.preventDefault();e.stopPropagation();update(e.key==='Home'?.005:.995)}
          if(e.key==='Enter'){e.preventDefault();e.stopPropagation();update(.5)}
        }}><span><ChevronLeft size={11}/><ChevronRight size={11}/></span></button>
    </>}
  </div>
}
