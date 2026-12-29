import React,{useState,useEffect,useRef} from 'react'
import {ScanSearch,Focus,Video,ScanLine,ArrowLeft,Import,Film,Check,History,ChevronDown} from 'lucide-react'
import {editStabilizer} from './stabilizer-recipe.mjs'
import {tr} from './locale/i18n.mjs'
import {patch,selected,addMedia,importFiles} from './state.mjs'
import {Button,Drop} from './ui.jsx'
import {resources} from './media.mjs'
import {TrackDialog} from './track-panel.jsx'
import {PlanePanel} from './plane-panel.jsx'

const modes=[['planar','平面跟踪',ScanSearch],['point2d','2D 运动跟踪',Focus],['camera','3D 跟踪摄像机',Video],['stabilize','变形稳定器',ScanLine]]
const close=()=>patch({modal:null})
function TrackFoot({label,action,disabled,extra}){
  return <div className="modalFoot">{extra}<div className="spacer"/>
    <Button kind="soft" onClick={()=>window.dispatchEvent(new Event('trackExit'))}>取消</Button>
    <Button kind="solid" onClick={action} disabled={disabled} icon={Check}>{label}</Button>
  </div>
}
function EmptySource({s,source}){
  const assets=s.p.assets.filter(a=>a.type==='video'&&resources.get(a.id)?.url)
  return <section className="trackEmpty">
    <div><Film size={29}/><h3>{source?'视频未链接':'选择要跟踪的视频'}</h3>
      <p>{source?'请重新链接「'+source.name+'」，或切换到另一个视频图层。':'将视频加入合成，即可圈选平面、追踪运动、反求摄像机或稳定画面。'}</p>
      <Button kind="solid" icon={Import} disabled={!!s.busy} onClick={()=>importFiles(null,source?.asset,{forTrack:true})}>{s.busy||(source?'重新链接视频':'导入视频并加入合成')}</Button>
      {!source&&assets.length>0&&<div className="trackFiles">{assets.map(a=><button key={a.id} onClick={()=>addMedia(a)}><Film size={16}/><span translate="no">{a.name}</span><small>加入合成</small></button>)}</div>}
    </div>
  </section>
}
// Applied tracking data lives with the target layer, which need not be the
// source video. Keep all editable takes reachable from this workspace.
function savedResults(p,active){
  const results=[],videos=new Set(p.layers.filter(l=>l.type==='video').map(l=>l.id))
  for(const [i,host] of p.layers.entries()){
    if(host.locked)continue
    const name=(i+1)+' · '+host.name
    if(host.planePin&&videos.has(host.planePin.source))results.push({
      name:tr('编辑平面跟踪')+' · '+name,host:host.id,open:{mode:'planar',layerId:host.planePin.source,pinHost:host.id}
    })
    for(const [j,fx] of (host.fx||[]).entries()){
      if(fx.type!=='stabilizer'||!fx.analysis)continue
      const open=editStabilizer(p,host,fx)
      if(open)results.push({name:tr('调整稳定参数')+' · '+name+'  /  FX '+(j+1),host:host.id,open})
    }
  }
  return results.sort((a,b)=>Number(b.host===active)-Number(a.host===active))
}
export function TrackStudio({s,m}){
  const {p}=s,active=selected(s),videos=p.layers.filter(l=>l.type==='video')
  const current=videos.find(l=>l.id===m.layerId)||videos.find(l=>l.id===active?.id)||videos.find(l=>l.start<=s.frame&&s.frame<l.end&&!l.hidden)||videos[0]
  const [sourceId,choose]=useState(current?.id),[mode,switchTo]=useState(m.mode||'planar')
  const source=videos.find(l=>l.id===sourceId)||current
  const [seen,setSeen]=useState(()=>new Set([mode]))
  const [dirty,markDirty]=useState(false),[pending,confirm]=useState(null),[analyzing,setWorking]=useState(false)
  const [classicBusy,reportClassic]=useState(false),working=analyzing||classicBusy
  const edit=m.fxId||m.pinHost
  const results=React.useMemo(()=>edit?[]:savedResults(p,active?.id),[p,active?.id,edit,s.uiLanguage])
  const list=edit?modes.filter(([id])=>id===mode):modes
  const prior=useRef('camera'),focusBefore=useRef(null)
  if(mode!=='planar')prior.current=mode
  function runNext(next){
    if(next==='close')return close()
    if(typeof next==='function')return next()
    if(next?.open)return patch({modal:{type:'track',...next.open}})
    choose(next);markDirty(false);setWorking(false);reportClassic(false)
  }
  function navigate(next){
    if(!dirty&&!working)return runNext(next)
    focusBefore.current=document.activeElement
    confirm({next})
  }
  function resume(){
    confirm(null)
    const before=focusBefore.current
    requestAnimationFrame(()=>{if(before?.isConnected)before.focus({preventScroll:true})})
  }
  useEffect(()=>{
    const exit=()=>pending?resume():navigate('close')
    window.addEventListener('trackExit',exit)
    return()=>window.removeEventListener('trackExit',exit)
  },[dirty,pending,working])
  function selectMode(id){
    if(id===mode)return
    switchTo(id)
    if(!seen.has(id))setSeen(new Set([...seen,id]))
  }
  function navKey(e){
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.preventDefault()
    const i=list.findIndex(a=>a[0]===mode)
    const idx=e.key==='Home'?0:e.key==='End'?list.length-1:(i+(e.key==='ArrowLeft'?-1:1)+list.length)%list.length
    selectMode(list[idx][0])
    e.currentTarget.children[idx].focus()
  }
  const ready=source&&resources.get(source.asset)?.url
  const modal={...m,layerId:source?.id}
  return <div className="trackStudio">
    <div className="modalTitle" inert={!!pending}>
      <Button tip="关闭" icon={ArrowLeft} onClick={()=>navigate('close')}>返回</Button>
      <h2>跟踪与稳定</h2>
      <div className="trackModeTabs" role="tablist" aria-label="跟踪与稳定模式" onKeyDown={navKey}>
        {list.map(([id,label,Icon])=><button key={id} type="button" role="tab" id={'track-tab-'+id} aria-selected={id===mode} tabIndex={id===mode?0:-1}
          aria-controls={!ready?'trackEmpty':id==='planar'?'planePanel':'classicPanel'} onClick={()=>selectMode(id)}>
          <Icon size={16} aria-hidden="true"/>{label}</button>)}
      </div>
      {videos.length?<div className="trackSource">
        {results.length?<label className="trackHistory" title="编辑已有分析">
          <History size={15} aria-hidden="true"/><span>已应用</span><ChevronDown size={12} aria-hidden="true"/>
          <select aria-label="编辑已有分析" value="" disabled={!!pending} onChange={e=>{
            const item=results[Number(e.target.value)]
            if(item)navigate(item)
          }}>
            <option value="" disabled>编辑已有分析</option>
            {results.map(({name,open},i)=><option key={open.fxId||open.pinHost} value={i} translate="no">{name}</option>)}
          </select>
        </label>:edit?<Button kind="soft" tip="全部工具" onClick={()=>navigate({open:{mode,layerId:source.id}})}>全部工具</Button>:<Film size={15}/>}
        <Drop rawLabels tip="跟踪源图层" value={source.id} disabled={!!edit||videos.length===1||!!pending}
        options={videos.map(l=>[l.id,(p.layers.indexOf(l)+1)+' · '+l.name])} onChange={navigate}/></div>:<i/>}
    </div>
    {pending&&<div className="trackConfirm" role="alertdialog" aria-modal="true" aria-labelledby="trackExitTitle" aria-describedby="trackExitDetails">
      <div><b id="trackExitTitle">{working?'分析还在进行':'平面跟踪有未应用的更改'}</b>
        <p id="trackExitDetails">{working?'离开会终止本次分析。':'离开将丢弃这次修改，已经写入合成的结果会保留。'}</p>
        <div className="flex"><Button kind="soft" onClick={()=>{confirm(null);runNext(pending.next)}}>{typeof pending.next==='function'?'放弃并应用':working?'停止并离开':'放弃更改'}</Button>
          <Button kind="solid" autoFocus onClick={resume}>继续编辑</Button></div></div>
    </div>}
    <div key={source?.id||'empty'} className="trackBody" inert={!!pending}>
      {!ready?<div id="trackEmpty" className="trackBody" role="tabpanel" aria-labelledby={'track-tab-'+mode}><EmptySource s={s} source={source}/></div>:<>
        <div id="planePanel" className="trackPlane" role="tabpanel" aria-labelledby="track-tab-planar" hidden={mode!=='planar'}>
          {seen.has('planar')&&<PlanePanel {...{s,source,markDirty,setWorking}} m={modal} active={mode==='planar'&&!pending}/>}
        </div>
        <div className="trackClassic modalBody" id="classicPanel" role="tabpanel"
          aria-labelledby={'track-tab-'+prior.current} hidden={mode==='planar'}>
          {Array.from(seen).some(id=>id!=='planar')&&<TrackDialog s={s} m={modal} Foot={TrackFoot} toolMode={prior.current}
            onApply={navigate} onWorking={reportClassic} active={mode!=='planar'&&!pending}/>}
        </div>
      </>}
    </div>
  </div>
}
