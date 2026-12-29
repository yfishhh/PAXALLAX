import {buildTracks,attachTracks,trackLayoutFor,insertSlot,trackWindow} from './track-window.mjs'
import {DepthIcon} from './depth/icon.jsx'
import {RotateCcw,Play,Pause,SkipBack,SkipForward,StepForward,Bone} from 'lucide-react'
import {openBoard} from './board/open.mjs'
import {Paintbrush as EditImage,Blend as GradeIcon} from 'lucide-react'
import {FrameDial} from './scrub-controls.jsx'
import {dropShelf,dropReplacement,swapIntent} from './shelf-actions.mjs'
import {visibleMarkers,nearbyMarkers} from './beat-marks.mjs'
import {Pipette} from 'lucide-react'
import {FrameButtons} from './media-tools.jsx'
import {canFrame} from './media-fit.mjs'
import {openLayerMenu,timeAction,play,shiftMarker} from './state.mjs'
import {cadenceOf,cadenceInfo} from './cadence.mjs'
import {timed,rate,retimed} from './retime.mjs'
import {Rewind,PauseCircle} from 'lucide-react'
import {boneTrack,boneMatch} from './rig.mjs'
import {motionWindow,stepBone,editJoint,keyBone} from './rig-actions.mjs'
import {channels} from './rig-edit.mjs'
import {labelColor} from './project.mjs'
import {commandFor,hintFor} from './keymap.mjs'
import React,{useState,useLayoutEffect,useRef,useEffect,useMemo,memo} from 'react'
import {Search,ScanSearch,Plus,Minus,Layers,ChevronRight,ChevronDown,Lock,LockOpen,Eye,EyeOff,Volume2,VolumeX,Box,Square,Diamond,GripVertical,Scissors,Trash2,Copy,Magnet,Flag,Music2,Waves,Timer,ZoomIn,ZoomOut,Maximize,AudioLines,Spline,FolderOpen,UnfoldVertical,Clock,StepBack,PenTool,Focus,Braces,ChevronLeft,ArrowUpDown,Link,BookmarkPlus,Pencil} from 'lucide-react'
import {createPortal,flushSync} from 'react-dom'
import {toggleThree,toggleTracks,selectLayer,enterComp,returnComp,addComp,requestPrecompose,requestFxPreset,get,patch,edit,select,selected,seek,pause,mark,duplicate,removeLayer,update,addMedia,reorderTo,renameLayer,modal,useStudio,range,toast,applyEffectTo} from './state.mjs'
import {sourceTime,shiftLayer,trimRange,visual,spatial,value,setValue,toggleKey,key,live} from './project.mjs'
import {timecode,parseTime,clamp,round} from './math.mjs'
import {Button,Icon,drag,NumberField,KeyButton} from './ui.jsx'
import {Waveform} from './library.jsx'
import {propName} from './inspector.jsx'
import {resources} from './media.mjs'
import {fractureRows,stepFracture} from './fracture-edit.mjs'
import {modelTip} from './model-keymap.mjs'
import {Graph,GraphSwitch} from './graph.jsx'
import {CurveShelf} from './curve-shelf.jsx'
import {KeyMenu} from './keymenu.jsx'
import {PickWhip} from './parent.jsx'
import {modeOf,modes,refFor,keyId,formatValue,isPath,axesFor,activeTrack,channelsFor,visibleValue} from './keyframes.mjs'
import {validateExpression} from './expressions.mjs'
import {keyMenu,graphFor,marquee,startKeyDrag,chooseKeys,includesKey,deleteKeys} from './key-actions.mjs'
import {frameCache} from './frame-cache.mjs'

function snapFrame(frame,px,l,ev,anchor=get().frame){
  const {p,snap,beats}=get()
  if(!snap||ev.altKey)return Math.round(frame)
  const step=p.fps*60/p.bpm
  const nearest=p.beatOffset+Math.round((frame-p.beatOffset)/step)*step
  const stops=[0,p.frames,anchor,...nearbyMarkers(p.markers,frame),...(beats?[nearest]:[])]
  for(const a of p.layers)if(a.id!==l?.id)stops.push(a.start,a.end)
  let best=frame,distance=6
  for(const stop of stops){const d=Math.abs(frame-stop)*px;if(d<distance){best=stop;distance=d}}
  return Math.round(best)
}
function TimeField({s}){
  const [editTime,setEdit]=useState(false)
  const tc=timecode(s.frame,s.p.fps),idx=tc.lastIndexOf(':')+1
  return editTime?<input className="tc inputTime" aria-label="输入秒数或时间码" autoFocus defaultValue={tc} onFocus={e=>e.target.select()} onBlur={e=>{const f=parseTime(e.target.value,s.p.fps);if(isFinite(f))seek(f,true,true);setEdit(false)}} onKeyDown={e=>{if(e.key==='Enter')e.target.blur();if(e.key==='Escape')setEdit(false)}}/>:<button className="tc" title="单击输入秒数或时间码" onClick={()=>{pause();setEdit(true)}} aria-label={tc}>{tc.slice(0,idx)}<b>{tc.slice(idx)}</b></button>
}
function MotionIcon({size=16}){
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
    <circle cx="15.5" cy="12" r="6.8"/>
    <path d="M10 5.4a6.9 6.9 0 0 0 0 13.2" opacity=".72"/>
    <path d="M5.5 6.2a6.7 6.7 0 0 0 0 11.6" opacity=".48"/>
  </svg>
}
function ClockUnit(){
  const s=useStudio()
  return <div className="scrubUnit"><FrameDial s={s}/><TimeField s={s}/><span className="fps">{s.p.fps} fps</span></div>
}
function MarkerButton(){
  const s=useStudio()
  return <Button icon={Flag} tip="添加 / 移除标记 (M)" active={s.p.markers.includes(s.frame)} onClick={()=>mark()}>打点</Button>
}
function Playhead({px,left}){
  const {frame}=useStudio()
  if(left!=null)return <div className="playLine" style={{left:left+frame*px}}/>
  return <div className="playCap" style={{left:frame*px}}><span className="draftTick" role="img" aria-label="临时预览，未计入缓存" style={{width:Math.max(8,px)}}/></div>
}
function TimelineHead({s,resize,fitKeys}){
  const l=selected(s),disabled=!l||l.locked
  return <div className="tlTools">
    <ClockUnit/><i className="sep"/>
    <Button icon={Scissors} tip="在播放头处分割 (Ctrl+Shift+D)" disabled={disabled} onClick={()=>duplicate(true)}/>
    <Button icon={Copy} tip="复制图层 (Ctrl+D)" disabled={disabled} onClick={()=>duplicate()}/>
    <Button icon={Layers} tip="预合成 (Ctrl+Shift+C)" className="nestBtn" disabled={disabled} onClick={requestPrecompose}><span>预合成</span></Button>
    <Button icon={Trash2} tip={s.keySelection.length?'删除选中关键帧':'删除图层'} disabled={disabled} onClick={s.keySelection.length?deleteKeys:removeLayer}/>
    <i className="sep"/>
    <Button icon={Diamond} tip="自动关键帧 · 开启后直接调整属性即可打帧" active={s.auto} className="autoKey" onClick={()=>patch({auto:!s.auto})}>自动</Button>
    <Button icon={Spline} className="graphShortcut" tip="曲线编辑器" active={!!s.graph} onClick={()=>s.graph?patch({graph:null}):graphFor()}><span>{s.graph?'图层':'曲线'}</span></Button>
    <i className="sep"/>
    <div className="motionTools">
      <Button icon={MotionIcon} tip="运动模糊" title="所选图层运动模糊 (Shift+B) · 也可点图层名右侧的圆环" active={!!(l&&visual(l)&&l.motionBlur===true)} aria-pressed={!!(l&&visual(l)&&l.motionBlur===true)} disabled={!l||l.locked||!visual(l)} onClick={()=>{if(l&&!l.locked&&visual(l))update(t=>{t.motionBlur=t.motionBlur!==true},'motionBlur')}} onContextMenu={e=>{e.preventDefault();modal('motion')}}>
        <span>运动模糊</span>
      </Button>
      <Button icon={ChevronDown} size={13} tip="运动模糊设置" active={s.p.layers.some(a=>a.motionBlur===true&&a.type!=='adjust')} onClick={()=>modal('motion')}/>
    </div>
    <MarkerButton/>
    <Button icon={Music2} tip="自动踩点" command="autoBeat" title="自动踩点 · 识别鼓点与重拍" className="beatTool" active={!!s.p.beatTracks?.length} onClick={()=>modal('autoBeat')}><span>自动踩点</span></Button>
    <Button icon={AudioLines} tip="节拍设置与 BPM 分析" title={'节拍设置与 BPM 分析 · '+s.p.bpm+' BPM'} className="tempoTool" active={s.beats} onClick={()=>modal('beats')}><span>{s.p.bpm} BPM</span></Button>
    <Button icon={Magnet} tip="吸附到节拍、标记和边缘 (Shift+S) · 按住 Alt 暂时关闭" active={s.snap} onClick={()=>patch({snap:!s.snap})}/>
    <div className="spacer"/>
    {(s.workStart||s.workEnd!=null)?<Button icon={RotateCcw} tip="清除工作区间" className="resetWork" onClick={()=>patch({workStart:0,workEnd:null})}><span>重置区间</span></Button>:null}
    <Button icon={ScanSearch} size={15} tip="放大选中关键帧 (Shift+F)" onClick={fitKeys} disabled={!l||!Object.keys(l.k).some(k=>activeTrack(l,k)&&l.k[k].length)}/>
    <Button icon={ZoomOut} size={15} tip="缩小时间轴 (-)" onClick={()=>resize(s.tlZoom/1.45)}/>
    <input aria-label="时间轴缩放" type="range" min="0" max="10" step=".01" value={Math.log2(s.tlZoom)} onChange={e=>resize(2**Number(e.target.value))}/>
    <Button icon={ZoomIn} size={15} tip="放大时间轴 (+)" onClick={()=>resize(s.tlZoom*1.45)}/>
    <Button icon={Maximize} size={14} tip="全部时间轴" onClick={()=>resize(1)}/>
  </div>
}
const markerNames={manual:'手动标记',beat:'鼓点',accent:'重拍'}
const TimelineMarkers=memo(function TimelineMarkers({p,px,left,right}){
  const [move,moveTo]=useState(null)
  const items=visibleMarkers(p,left,right,px)
  const start=(e,f)=>{
    e.stopPropagation()
    if(e.button!==0)return
    pause()
    let target=f
    drag(e,dx=>{
      target=clamp(f+Math.round(dx/px),0,p.frames-1)
      moveTo({f,target})
    },ev=>{
      moveTo(null)
      if(ev?.type!=='pointerup'||get().p!==p)return
      if(target===f)seek(f)
      else shiftMarker(f,target)
    })
  }
  const onKey=(e,f)=>{
    if(!['ArrowLeft','ArrowRight','Delete','Backspace'].includes(e.key)||e.ctrlKey||e.altKey||e.metaKey)return
    e.preventDefault();e.stopPropagation()
    if(e.key==='Delete'||e.key==='Backspace'){mark(f);return}
    const to=f+(e.key==='ArrowLeft'?-1:1)
    if(to<0||to>=p.frames||p.markers.includes(to))return
    const ruler=e.currentTarget.parentNode
    shiftMarker(f,to)
    requestAnimationFrame(()=>ruler.querySelector('[data-mark="'+to+'"]')?.focus())
  }
  return <>{items.map(({f,kind,count},i)=>{
    const pos=move?.f===f?move.target:f
    const label=markerNames[kind]+' '+timecode(f,p.fps)
    const gap=px*Math.min(f-(items[i-1]?.f??-Infinity),(items[i+1]?.f??Infinity)-f)
    return <button type="button" key={f} data-mark={f} data-kind={kind} aria-label={label}
      style={{left:pos*px,width:clamp(gap-1,4,15)}} className={'marker musicMark '+(move?.f===f?'moving':'')}
      title={label+(count>1?' · 附近共 '+count+' 个标记，放大可分开查看':'')+' · 拖动或方向键微调，右键移除'}
      onPointerDown={e=>start(e,f)} onClick={e=>{if(e.detail===0)seek(f)}} onKeyDown={e=>onKey(e,f)}
      onContextMenu={e=>{e.preventDefault();e.stopPropagation();mark(f)}}/>
  })}
  {move&&<span className="markMoving" style={{left:move.target*px}}>{timecode(move.target,p.fps)}</span>}
  </>
})
import {ReviewBracket} from './review-controls.jsx'
const watchRuler=fn=>frameCache.subscribeRuler(fn)
const rulerVersion=()=>frameCache.version+frameCache.removals
const PreviewStrip=memo(function PreviewStrip({p,px,a,b,loop,direct}){
  React.useSyncExternalStore(watchRuler,rulerVersion)
  const spans=frameCache.rulerSpans(p,a,b,loop,!direct&&px>=9?1:Math.max(3,Math.ceil(2/px)))
  const copies=frameCache.comp!==p?[]:frameCache.store.coverage().filter(([x,y])=>(y-x)*px>=2)
  if(!spans.length&&!copies.length)return null
  const count=spans.reduce((n,[lo,hi])=>n+hi-lo,0)
  return <div className="ramBar" title="实蓝线可直接播放，灰色虚线需从本机还原" role="img" aria-label={'蓝色预览缓存，连续片段共 '+count+' 帧'+(copies.length?'，灰色虚线需从本机还原':'')}>
    {copies.map(([lo,hi])=><b key={'copy'+lo} className="localCopy" data-start={lo} data-end={hi} style={{left:lo*px,width:(hi-lo)*px}}/>)}
    {spans.map(([lo,hi],i)=><i key={i} data-start={lo} data-end={hi} style={{left:lo*px,width:(hi-lo)*px}}/>)}
  </div>
})
function Ruler({p,px,s,offset,visible,onSeek}){
  const [a,b]=range()
  const [brush,setBrush]=useState(null)
  const canBrush=!s.review&&!s.modeling&&s.viewLayout==='1'&&s.view==='camera'
  function selectTime(e){
    if(!canBrush||!e.altKey||e.button!==0)return onSeek(e)
    pause()
    const el=e.currentTarget,x=e.clientX
    const coordinate=ev=>clamp(Math.round((ev.clientX-el.getBoundingClientRect().left)/px),a,b)
    const origin=coordinate(e)
    let selected=null,cancelled=false
    const cancel=ev=>{
      if(ev.key!=='Escape')return
      ev.stopPropagation();ev.preventDefault()
      cancelled=true;setBrush(null)
    }
    window.addEventListener('keydown',cancel,true)
    drag(e,(_,__,ev)=>{
      if(cancelled||!el.isConnected||Math.abs(ev.clientX-x)<3&&!selected)return
      const edge=coordinate(ev),lo=Math.min(origin,edge,b-1)
      selected=[lo,Math.max(lo+1,origin,edge)]
      setBrush(selected)
    },ev=>{
      window.removeEventListener('keydown',cancel,true)
      setBrush(null)
      const now=get()
      if(ev.type!=='pointerup'||cancelled||!selected||!el.isConnected||now.p!==p||now.review||now.modal||now.playing||
        now.viewLayout!=='1'||now.view!=='camera'||now.modeling||range()[0]!==a||range()[1]!==b)return
      patch({reviewSelection:selected,reviewPopup:false})
    },'crosshair')
  }
  const left=Math.max(0,(offset-150)/px),right=Math.min(p.frames,(offset+visible+180)/px)
  const step=[...[1,2,3,4,5,6,8,10,12,15,20,24,30,40,60].filter(v=>v<p.fps&&p.fps%v===0),...[1,2,3,5,10,15,20,30,60,90,120,180,300,600,1200,1800,3600].map(v=>v*p.fps)].find(n=>n*px>=58)||p.frames
  const marks=[]
  for(let f=Math.floor(left/step)*step;f<right;f+=step){
    const sec=Math.floor(f/p.fps),label=f%p.fps?sec+'s '+(f%p.fps)+'f':sec>=60?Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'):sec+'s'
    marks.push(<span key={f} className="tick" style={{left:f*px}}>{label}</span>)
    let count=step%5===0?5:step%3===0?3:step%2===0?2:1
    for(let i=1;i<count;i++)if(f+i*step/count<p.frames)marks.push(<i key={f+'_'+i} className="subtick" style={{left:(f+i*step/count)*px}}/>)
  }
  function dragRange(e,start){
    pause()
    drag(e,(dx,_,ev)=>{
      const f=snapFrame((start?a:b)+dx/px,px,null,ev)
      if(start)patch({workStart:clamp(f,0,b-1)})
      else patch({workEnd:clamp(f,a+1,p.frames)})
    })
  }
  return <div className="ruler" title={canBrush?'拖动定位 · 按住 Alt 拖动可框选回看范围':undefined} onPointerDown={selectTime}>
    {marks}
    <PreviewStrip p={p} px={px} a={a} b={b} loop={s.loop} direct={s.nativeLive&&!s.ramBuilding&&!s.review}/>
    <div className="workRange" style={{left:a*px,width:(b-a)*px}}><div title="工作区起点 (B)" onPointerDown={e=>dragRange(e,true)}/><div title="工作区终点 (N)" onPointerDown={e=>dragRange(e,false)}/></div>
    <TimelineMarkers {...{p,px,left,right}}/>
    <ReviewBracket s={s} px={px} brush={brush}/>
    <Playhead px={px}/>
  </div>
}
let layerDrag=null
function beginLayerDrag(e,l){
  if(e.button!==0||l.locked||layerDrag)return
  if(e.target.closest('button,input,select,textarea,.pickWhip,.layerRename'))return
  const label=e.currentTarget,scroller=label.closest('.tlScroll')
  if(!scroller)return
  const startX=e.clientX,startY=e.clientY
  let active=false,slot=0,lastY=startY,line=null,raf=0
  function refresh(y){
    const layout=trackLayoutFor(scroller)
    if(!layout)return
    const origin=scroller.querySelector('.tlContent').getBoundingClientRect().top+scroller.querySelector('.rulerRow').offsetHeight
    const hit=insertSlot(layout,l.id,y-origin),boundary=origin+hit.boundary
    slot=hit.slot
    if(!line){line=document.createElement('div');line.className='layerDropLine';document.body.appendChild(line)}
    const sr=scroller.getBoundingClientRect()
    line.style.left=sr.left+'px'
    line.style.width=sr.width+'px'
    line.style.top=(Math.max(sr.top,Math.min(sr.bottom-2,boundary))-1)+'px'
  }
  function tick(){
    if(!active)return
    const sr=scroller.getBoundingClientRect(),edge=36
    let dy=0
    if(lastY<sr.top+edge)dy=-Math.ceil((sr.top+edge-lastY)/4)-2
    else if(lastY>sr.bottom-edge)dy=Math.ceil((lastY-(sr.bottom-edge))/4)+2
    if(dy){
      const before=scroller.scrollTop
      scroller.scrollTop+=dy
      if(scroller.scrollTop!==before)refresh(lastY)
    }
    raf=requestAnimationFrame(tick)
  }
  function onMove(ev){
    if(!active){
      if(Math.hypot(ev.clientX-startX,ev.clientY-startY)<5)return
      active=true
      document.body.classList.add('layerDragging')
      label.closest('.trackBlock')?.classList.add('draggingSource')
      raf=requestAnimationFrame(tick)
    }
    lastY=ev.clientY
    refresh(lastY)
    ev.preventDefault()
  }
  function wheel(ev){
    if(!active||!ev.deltaY)return
    ev.preventDefault();ev.stopPropagation()
    scroller.scrollTop+=ev.deltaY*(ev.deltaMode===1?16:ev.deltaMode===2?scroller.clientHeight:1)
    refresh(lastY)
  }
  function cleanup(){
    window.removeEventListener('pointermove',onMove)
    window.removeEventListener('pointerup',onUp)
    window.removeEventListener('pointercancel',onUp)
    window.removeEventListener('wheel',wheel,true)
    window.removeEventListener('blur',onBlur)
    cancelAnimationFrame(raf)
    document.body.classList.remove('layerDragging')
    line?.remove();line=null
    label.closest('.trackBlock')?.classList.remove('draggingSource')
    layerDrag=null
  }
  function swallow(ev){ev.stopPropagation();ev.preventDefault();window.removeEventListener('click',swallow,true)}
  function onUp(ev){
    if(!active){cleanup();return}
    lastY=ev.clientY
    refresh(lastY)
    const finalSlot=slot
    cleanup()
    window.addEventListener('click',swallow,true)
    setTimeout(()=>window.removeEventListener('click',swallow,true),180)
    const index=get().p.layers.findIndex(a=>a.id===l.id)
    if(index>=0&&finalSlot!==index)reorderTo(l.id,finalSlot)
  }
  function onBlur(){cleanup()}
  layerDrag={id:l.id}
  window.addEventListener('pointermove',onMove)
  window.addEventListener('pointerup',onUp)
  window.addEventListener('pointercancel',onUp)
  window.addEventListener('wheel',wheel,{capture:true,passive:false})
  window.addEventListener('blur',onBlur)
}
function Label({l,s,index}){
  const p=s.p,expanded=s.expanded[l.id],hasRevealed=Object.keys(s.revealed?.[l.id]||{}).length>0,open=expanded||hasRevealed
  const hasAudio=p.assets.find(a=>a.id===l.asset)?.hasAudio
  const renaming=s.renameId===l.id&&l.type!=='text'&&!l.locked
  function change(k){edit(p=>{const a=p.layers.find(a=>a.id===l.id);a[k]=!a[k];if(k==='hidden')delete a.matteAutoHidden})}
  return <div className="trackLabel" onClick={e=>selectLayer(l.id,e)} onPointerDown={e=>beginLayerDrag(e,l)}>
    <Button size={13} icon={l.hidden?EyeOff:Eye} tip={l.hidden?'显示图层':'隐藏图层'} className={l.hidden?'dim':''} onClick={e=>{e.stopPropagation();change('hidden')}}/>
    <Button size={12} icon={l.locked?Lock:LockOpen} tip={l.locked?'解锁':'锁定图层'} className={l.locked?'':'dim'} onClick={e=>{e.stopPropagation();change('locked')}}/>
    <Button size={13} icon={open?ChevronDown:ChevronRight} tip="展开或收起图层属性 (U)" aria-expanded={!!open} onClick={e=>{e.stopPropagation();toggleTracks(l.id)}}/>
    <small>{index+1}</small>
    <Icon type={l.type} size={14} style={{color:labelColor(l)}}/>
    {renaming?<input className="layerRename" aria-label="重命名图层" autoFocus defaultValue={l.name}
      onFocus={e=>e.target.select()} onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()}
      onBlur={e=>{const cancel=e.currentTarget.dataset.cancel==='1',value=e.target.value;patch({renameId:null});if(!cancel)renameLayer(l.id,value)}}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing||e.keyCode===229)return
        if(e.key==='Enter'){e.preventDefault();e.target.blur()}
        else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();e.currentTarget.dataset.cancel='1';e.target.blur()}
      }}/>:
      <span className="layerText" translate="no" onDoubleClick={()=>{
        if(l.type==='comp')return enterComp(l.id)
        patch({inspect:'属性'})
        if(l.type!=='text')requestAnimationFrame(()=>{const el=document.querySelector('[data-layer-name]');if(el&&!el.disabled){el.focus();el.select()}})
      }} title={l.name}>{l.name}</span>}
    {hasAudio&&<Button size={13} icon={l.muted?VolumeX:Volume2} tip={l.muted?'开启音频':'静音图层'} className={l.muted?'dim':''} onClick={e=>{e.stopPropagation();change('muted')}}/>}
    {visual(l)?<Button size={15} icon={MotionIcon} tip={'图层运动模糊「'+l.name+'」'} title={(l.motionBlur===true?'关闭':'启用')+'此层运动模糊'} disabled={l.locked}
      className={'layerBlur'+(l.motionBlur===true?'':' off')} active={l.motionBlur===true} aria-pressed={l.motionBlur===true}
      onClick={e=>{e.stopPropagation();if(!l.locked)change('motionBlur')}}/>:<i className="emptyButton"/>}
    <PickWhip {...{l,p}}/>
    {visual(l)||l.type==='null'?<Button size={13} icon={l.three?Box:Square} tip="切换 2D / 3D" className={l.three?'':'dim'} disabled={l.locked} onClick={e=>{e.stopPropagation();toggleThree(l.id)}}/>:<i className="emptyButton"/>}
  </div>
}
function KeyTrack({l,prop,s,px,onSeek,pose}){
  const joint=pose&&boneMatch(prop)
  const keys=l.k[prop]||[],hasExpr=Boolean(l.expr?.[prop]),name=propName(l,prop)
  const rawV=value(l,prop,s.frame)
  const v=hasExpr&&!l.exprDisabled?.[prop]?(validateExpression(l.expr[prop],prop,l,s.frame,s.p).value??rawV):rawV
  const selected=new Set(s.keySelection.filter(a=>a.id===l.id&&a.prop===prop).map(a=>a.f))
  function all(ev){
    ev.stopPropagation()
    if(l.locked||!keys.length)return
    const rows=keys.map(k=>refFor(l,prop,k.f)),prev=ev.shiftKey||ev.ctrlKey?s.keySelection.filter(a=>a.id!==l.id||a.prop!==prop):[]
    chooseKeys([...prev,...rows])
  }
  return <div className="trackRow keyRow" data-property={prop}>
    <div className="trackLabel keyLabel" onClick={()=>select(l.id)}>
      {hasExpr&&<button type="button" className={'exprBadge'+(l.exprDisabled?.[prop]?' muted':'')} title={'编辑表达式: '+l.expr[prop]} onClick={e=>{e.stopPropagation();select(l.id,{inspect:'动效',exprProp:prop})}}>ƒ</button>}
      <button className="layerText keyProperty" title={keys.length?'选择全部 '+name+' 关键帧':name} onClick={all}>{name}</button>
      {Array.isArray(v)&&!isPath(prop)&&!hasExpr?<div className="keyVector">{axesFor(prop).slice(0,channelsFor(l,prop).length).map((axis,i)=>
        <NumberField key={axis} className={'axis'+i} n={value(l,axis,s.frame)} label={'XYZ'[i]} tip={name+' '+'XYZ'[i]} disabled={l.locked} step={.5} onChange={n=>{if(joint){editJoint(l,+joint[1],joint[2],v.map((a,j)=>j===i?n:a),'tl'+axis);return}select(l.id);update(t=>setValue(t,axis,s.frame,n),'tl'+axis)}}/>
      )}</div>:
        Array.isArray(v)?<button title={formatValue(visibleValue(l,prop,v))} className="keyReadout" onClick={e=>{e.stopPropagation();select(l.id,hasExpr?{inspect:'动效',exprProp:prop}:{inspect:'蒙版',graphProp:prop})}}>{formatValue(visibleValue(l,prop,v))}</button>:
        hasExpr?<button title={'表达式计算值: '+round(v,2)} className="keyReadout exprReadout" onClick={e=>{e.stopPropagation();select(l.id,{inspect:'动效',exprProp:prop})}}>{round(v,2)}</button>:
        <NumberField n={rawV} tip={name} disabled={l.locked} step={.5} onChange={v=>{select(l.id);update(l=>setValue(l,prop,s.frame,v),'tl'+prop)}}/>}
      <button className={'diamond'+(hasExpr?' exprOn':'')} title={joint?'添加或移除'+name+'关键帧':'添加或移除关键帧 · Alt+单击编辑表达式'} disabled={l.locked} onClick={e=>{e.stopPropagation();if(e.altKey){select(l.id,{inspect:'动效',exprProp:prop});return}if(joint){keyBone(l,+joint[1],joint[2]);return}select(l.id);update(l=>toggleKey(l,prop,s.frame))}}><Diamond size={11} fill={keys.some(k=>k.f===s.frame)?'currentColor':'none'}/></button>
    </div>
    <div className="tlLane keyLane" onPointerDown={e=>marquee(e,px,onSeek)} onContextMenu={e=>{if(s.keySel)keyMenu(e,s.keySel)}}>
      {keys.length>1&&<div className="keyLine" style={{left:keys[0].f*px,width:(keys.at(-1).f-keys[0].f)*px}}/>}
      {keys.map(k=>{
        const ref=refFor(l,prop,k.f),mode=modeOf(k)
        const title=timecode(k.f,s.p.fps)+'　'+formatValue(visibleValue(l,prop,k.v))+'　'+modes[mode]+'，右键修改插值'
        return <button key={k.f} className={'keyPoint '+mode+(selected.has(k.f)?' chosen':'')} title={title} aria-label={name+'关键帧 '+k.f}
          aria-pressed={selected.has(k.f)} data-key-ref={JSON.stringify(ref)} data-locked={l.locked?'1':undefined} style={{left:k.f*px}}
          onPointerDown={e=>startKeyDrag(e,ref,px,{snap:(f,ev)=>snapFrame(f,px,l,ev,k.f)})} onDoubleClick={()=>graphFor(undefined,ref)}
          onKeyDown={e=>{if(e.key==='Enter')chooseKeys([ref],{frame:k.f})}}
          onContextMenu={e=>keyMenu(e,ref)}><i/></button>
      })}
    </div>
  </div>
}
function TempoTag({p,l,min}){
  const fx=cadenceOf(l),warped=retimed(l)
  if(!(warped||fx)||min<65)return null
  const labels=[]
  if(warped)labels.push((l.reversed?'◀ ':'')+(l.remapOn?'ƒ t':Math.round(rate(l)*100)+'%'))
  if(fx&&(min>135||!warped)){
    const key=fx.id+(fx.mode==='interval'?'_1':'_0')
    const animated=l.k[key]?.length||l.expr?.[key]&&!l.exprDisabled?.[key]
    const suffix=animated?'ƒ':round(cadenceInfo(p,l,fx,l.start).fps,2)+' fps'
    labels.push(min>(warped?160:94)?'抽帧 '+suffix:'抽帧')
  }
  return <b className="tempoTag">{labels.join(' · ')}</b>
}
const Track=memo(function Track({l,s,index,px,onSeek,list}){
  const {p}=s,sel=s.layerIds.includes(l.id),open=s.expanded[l.id]
  const keyProps=Object.keys(l.k).filter(k=>activeTrack(l,k)&&l.k[k].length)
  const peaks=resources.get(l.asset)?.peaks
  function move(ev,mode){
    ev.stopPropagation()
    if(ev.button!==0)return
    pause()
    if(ev.ctrlKey||ev.metaKey||ev.shiftKey)return selectLayer(l.id,ev)
    select(l.id)
    if(l.locked)return
    let last=0
    const [lo,hi]=trimRange(p,l)
    drag(ev,(dx,dy,e)=>{
      if(Math.abs(dx)<2&&!last)return
      const snap=f=>snapFrame(f,px,l,e,get().frame)
      let delta=dx/px
      if(mode==='start')delta=clamp(snap(l.start+delta),lo,l.end-1)-l.start
      if(mode==='end')delta=clamp(snap(l.end+delta),l.start+1,hi)-l.end
      if(mode==='slide'){
        const a=snap(l.start+delta)-l.start,b=snap(l.end+delta)-l.end
        delta=clamp(Math.abs(a-delta)>.51?a:Math.abs(b-delta)>.51?b:a,-l.start,Math.max(-l.start,p.frames-l.end))
      }
      if(last===delta)return
      update(target=>{
        if(mode==='slide')shiftLayer(target,delta-last)
        else target[mode]=l[mode]+delta
      },'trim')
      last=delta
    },null,mode==='slide'?'grabbing':'ew-resize')
  }
  const min=px*(l.end-l.start),color=labelColor(l)
  return <div data-parent-target={l.id}
    onDragOver={e=>{
      const swap=swapIntent(e),fx=e.dataTransfer.types.includes('fx')
      e.currentTarget.classList.toggle('swapOver',swap&&sel&&!l.locked)
      if(!swap&&!fx)return
      e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy'
      if(fx)e.currentTarget.classList.add('fxOver')
    }}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.classList.remove('fxOver','swapOver')}}
    onDrop={e=>{
      e.currentTarget.classList.remove('swapOver')
      if(dropReplacement(e,l.id))return
      if(!e.dataTransfer.types.includes('fx'))return
      e.preventDefault();e.stopPropagation()
      e.currentTarget.classList.remove('fxOver')
      const fx=e.dataTransfer.getData('fx')
      if(fx)applyEffectTo(l.id,fx)
    }}
    onContextMenu={e=>{
    if(!e.target.closest('.trackLabel:not(.keyLabel),.clip'))return
    openLayerMenu(e,l)
  }} className={'trackBlock '+(sel?'selected ':'')+(l.hidden?'hiddenLayer':'')} style={{'--track':color,'--tint':color+'45','--line':color+'8c'}}>
    <div className={'trackRow '+(peaks?'audioRow':'')}>
      <Label {...{l,s,index}}/>
      <div className="tlLane" onPointerDown={e=>marquee(e,px,onSeek)}>
        <div translate="no" className={'clip '+(l.locked?'isLocked':'')+(min<24?' short':'')} style={{left:l.start*px,width:Math.max(3,min)}} title={l.name+' · '+timecode(l.start,p.fps)+' – '+timecode(l.end,p.fps)} onPointerDown={e=>move(e,'slide')} onDoubleClick={e=>{e.stopPropagation();if(l.type==='comp')enterComp(l.id);else seek(l.start)}}>
          {peaks?<Waveform peaks={peaks} offset={sourceTime(p,l,l.start)} seconds={(l.end-l.start)/p.fps*rate(l)} mapped={retimed(l)?l:undefined} project={p} volume={l.muted?0:l.volume/100}/>:<span translate="no">{l.name}</span>}
          <TempoTag p={p} l={l} min={min}/>
          {!!l.matteSource&&<em className="matteClipTag" aria-hidden="true">遮罩</em>}
          {!open&&keyProps.length>0&&Array.from(new Set(keyProps.flatMap(k=>l.k[k].map(a=>a.f)))).map(f=><i className="tinyKey" key={f} style={{left:(f-l.start)*px}}/>)}
          {!l.locked&&<><div className="trim left" title="调整入点" onPointerDown={e=>move(e,'start')}/><div className="trim right" title="调整出点" onPointerDown={e=>move(e,'end')}/></>}
        </div>
      </div>
    </div>
    {list.length?list.map(prop=><KeyTrack key={prop} {...{l,prop,s,px,onSeek}}/>):open&&<div className="trackRow keyRow"><div className="trackLabel keyLabel"><span>点击属性旁的 ◇ 添加关键帧</span></div><div className="tlLane" onPointerDown={e=>marquee(e,px,onSeek)}/></div>}
  </div>
},(before,after)=>{
  const a=before.s,b=after.s,id=after.l.id
  if(a.p!==b.p||before.px!==after.px||a.revision!==b.revision||before.l!==after.l)return false
  if(a.uiLanguage!==b.uiLanguage||a.layerIds!==b.layerIds&&a.layerIds.includes(id)!==b.layerIds.includes(id)||(a.selected===id)!==(b.selected===id)||(a.renameId===id)!==(b.renameId===id)||a.expanded[id]!==b.expanded[id]||(a.revealed?.[id])!==(b.revealed?.[id]))return false
  const opened=b.expanded[id]||b.revealed?.[id]
  return !opened||(a.keySelection===b.keySelection&&a.frame===b.frame)
})
function PoseHead({s,pose,resize,fitKeys}){
  const {l,index,fracture}=pose
  const jump=dir=>{
    if(!fracture)return stepBone(l,index,dir)
    const f=stepFracture(l,s.frame,dir)
    if(f!=null)seek(f)
  }
  return <div className="tlTools boneTransport">
    <TimeField s={s}/><i className="sep"/>
    <Button icon={SkipBack} size={14} tip={fracture?'上一个破碎关键帧':'上一个姿势关键帧'} onClick={()=>jump(-1)}/>
    <Button icon={StepBack} size={15} tip="上一帧" onClick={()=>seek(s.frame-1)}/>
    <Button icon={s.playing?Pause:Play} tip={s.playing?'暂停动作 (空格)':'播放动作 (空格)'} onClick={play}/>
    <Button icon={StepForward} size={15} tip="下一帧" onClick={()=>seek(s.frame+1)}/>
    <Button icon={SkipForward} size={14} tip={fracture?'下一个破碎关键帧':'下一个姿势关键帧'} onClick={()=>jump(1)}/>
    <i className="sep"/>
    <Button icon={Spline} tip={fracture?modelTip('graph','破碎曲线'):'骨骼曲线 (F3)'} active={!!s.graph} onClick={()=>s.graph?patch({graph:null}):graphFor()}>{s.graph?'关键帧':'曲线'}</Button>
    <Button icon={Trash2} tip="删除选中关键帧" disabled={!s.keySelection.length} onClick={deleteKeys}/>
    <span className="spacer"/>
    <Button icon={ScanSearch} tip="放大选中关键帧 (Shift+F)" onClick={fitKeys}/>
    <Button icon={ZoomOut} size={14} tip="缩小时间轴 (-)" onClick={()=>resize(s.tlZoom/1.45)}/>
    <input aria-label="时间轴缩放" type="range" min="0" max="10" step=".01" value={Math.log2(s.tlZoom)} onChange={e=>resize(2**Number(e.target.value))}/>
    <Button icon={ZoomIn} size={14} tip="放大时间轴 (+)" onClick={()=>resize(s.tlZoom*1.45)}/>
    <Button icon={Maximize} size={14} tip="全部时间轴" onClick={()=>resize(1)}/>
  </div>
}
function PoseTracks({s,pose,px,onSeek}){
  if(pose.fracture)return <div className="trackBlock poseTrackBlock selected fractureTracks" style={{'--track':'#d2d6de','--tint':'#d2d6de40','--line':'#d2d6de80'}}>
    {fractureRows(pose.l).map(prop=><KeyTrack key={prop} l={pose.l} {...{prop,s,px,onSeek}}/>)}
  </div>
  const {l,rig,index}=pose,c=rig.clips[l.rigClip],span=motionWindow(l,c,s.p)
  const left=Math.max(l.start,0,span?.start??l.start),right=Math.min(l.end,s.p.frames,span?.end??l.end)
  const repeats=l.rigPlay!=='once'&&span
  return <div className="trackBlock poseTrackBlock selected" style={{'--track':'#d2d6de','--tint':'#d2d6de40','--line':'#d2d6de80'}}>
    <div className="trackRow sourceTake">
      <div className="trackLabel"><span>原动作</span><b>{c?literal(c.name):'绑定姿势'}</b><small>{l.rigBaked?.[index]?'已展开':c?round(c.duration,2)+' s':''}</small></div>
      <div className="tlLane" onPointerDown={e=>marquee(e,px,onSeek)}>
        {c&&<div className={'takeStrip'+(l.rigBaked?.[index]?' baked':'')} style={{left:(repeats?l.start:left)*px,width:Math.max(0,(repeats?l.end-l.start:right-left)*px),
          ...(repeats?{'--period':Math.max(2,(span.end-span.start)*px)+'px','--shift':(span.start-l.start)*px+'px'}:{})}}/>}
      </div>
    </div>
    {channels.map(k=><KeyTrack key={boneTrack(index,k)} prop={boneTrack(index,k)} {...{l,s,pose,px,onSeek}}/>)}
  </div>
}
function TrackList({s,px,onSeek,bounds}){
  const {p}=s,tail=useRef(null),dragRow=useRef(null),scrollY=useRef(0)
  const layout=useMemo(()=>buildTracks(s,bounds.compact??matchMedia('(max-height:750px)').matches,id=>resources.get(id)?.peaks),
    [p,s.trackH,s.expanded,s.revealed,s.revision,bounds.compact])
  const [pos,setPos]=useState(0),h=bounds.height||186
  const [lo,hi]=trackWindow(layout,pos,h)
  useLayoutEffect(()=>{
    const el=tail.current.parentElement.parentElement
    const detach=attachTracks(el,layout)
    if(!layout.virtual){
      const record=()=>{scrollY.current=el.scrollTop}
      el.addEventListener('scroll',record,{passive:true})
      return ()=>{detach();el.removeEventListener('scroll',record)}
    }
    const pointer=e=>{dragRow.current=e.target.closest('[data-parent-target]')?.dataset.parentTarget||null}
    const release=()=>{dragRow.current=null}
    // Keep enough rows for a wheel tick. For large scrollbar jumps update
    // the visible controls before the browser paints the new position.
    let last=scrollY.current
    function scroll(){
      const y=scrollY.current=el.scrollTop
      if(Math.abs(y-last)<86)return
      const far=Math.abs(y-last)>145
      last=y
      if(far)flushSync(()=>setPos(y))
      else setPos(y)
    }
    if(Math.abs(pos-last)>85)setPos(last)
    el.addEventListener('scroll',scroll,{passive:true})
    el.addEventListener('pointerdown',pointer,true)
    window.addEventListener('pointerup',release,true)
    window.addEventListener('pointercancel',release,true)
    window.addEventListener('blur',release)
    return ()=>{
      detach()
      el.removeEventListener('scroll',scroll)
      el.removeEventListener('pointerdown',pointer,true)
      window.removeEventListener('pointerup',release,true)
      window.removeEventListener('pointercancel',release,true)
      window.removeEventListener('blur',release)
    }
  },[layout])
  useLayoutEffect(()=>{
    if(!s.selected||s.loading||s.boxing)return
    const i=layout.indices.get(s.selected)
    if(i==null)return
    const el=tail.current.parentElement.parentElement,top=layout.top[i],bottom=top+layout.rows[i].h
    if(bounds.height==null)return
    const height=bounds.height-bounds.ruler,prev=scrollY.current
    if(height<=0||top>=prev&&bottom<=prev+height)return
    const y=Math.max(0,top<prev?top:bottom-height+3)
    scrollY.current=el.scrollTop=y
    if(layout.virtual)setPos(y)
  },[s.selected,s.findTick,s.loading,bounds.height==null])
  const indices=[]
  for(let i=lo;i<hi;i++)indices.push(i)
  if(layout.virtual){
    // Never unmount an active input or the source of a pick whip / drag.
    const active=document.activeElement?.closest('[data-parent-target]')?.dataset.parentTarget
    for(const id of [active,dragRow.current,s.renameId]){
      const i=layout.indices.get(id)
      if(i!=null&&(i<lo||i>=hi)&&!indices.includes(i))indices.push(i)
    }
    if(indices.length!==hi-lo)indices.sort((a,b)=>a-b)
  }
  const tracks=[]
  let end=0
  function pad(to){
    if(to>end)tracks.push(<div key={'gap:'+end} aria-hidden="true" style={{flex:'none',height:to-end}}/>)
  }
  for(const index of indices){
    const l=p.layers[index]
    pad(layout.top[index])
    tracks.push(<Track key={l.id} {...{l,s,index,px,onSeek}} list={layout.rows[index].props}/>)
    end=layout.top[index+1]
  }
  pad(layout.total)
  return <>
    {tracks}
    <div ref={tail} className="tlRest" onPointerDown={e=>marquee(e,px,onSeek)}>
      {!p.layers.length&&<div className="emptyTracks"><Layers size={16}/><span>{p.assets.length?'拖动素材到时间轴，指定开始时间':'还没有图层'}</span></div>}
    </div>
  </>
}

// Keep guide coordinates tied to the ruler, even when the beat is fractional
// or the timeline extends far beyond a single GPU texture.
const BeatGrid=memo(function BeatGrid({enabled,beat,phase,visible,page,left}){
  if(!enabled||!Number.isFinite(beat)||!Number.isFinite(phase))return null
  const origin=Math.max(0,page-1)*visible,width=Math.ceil(visible*3+20)
  const base=(phase-origin)%(4*beat)
  let faint='',strong=''
  if(Number.isFinite(base))for(let index=Math.ceil(-base/beat);index<Math.ceil((width-base)/beat);index++){
    const pos=Math.round(base+index*beat)+.5
    if(index%4)faint+='M'+pos+' 0v1'
    else strong+='M'+pos+' 0v1'
  }
  return <div aria-hidden="true" className="beatGrid enabled" style={{left}}>
    <svg style={{left:origin,width}} viewBox={'0 0 '+width+' 1'} preserveAspectRatio="none" fill="none" stroke="currentColor" shapeRendering="crispEdges">
      <path d={faint} vectorEffect="non-scaling-stroke" opacity=".05"/>
      <path d={strong} vectorEffect="non-scaling-stroke" opacity=".088"/>
    </svg>
  </div>
})
export const Timeline=memo(function Timeline({labelWidth,setLabelWidth,pose}){
  const s=useStudio('timeline'),{p,frame}=s,ref=useRef(null)
  const [bounds,setBounds]=useState({width:920,label:270}),[offset,setOffset]=useState(0)
  const gutter=9,lastReveal=useRef(s.revealFrame)
  const visible=Math.max(10,bounds.width-bounds.label-2*gutter),px=Math.max(.0001,visible*s.tlZoom/p.frames)
  const size=px*p.frames+2*gutter
  useLayoutEffect(()=>{
    const el=ref.current
    const check=()=>{
      const label=el.querySelector('.trackLabel').offsetWidth
      const width=el.clientWidth,height=el.clientHeight,compact=media.matches,ruler=el.querySelector('.rulerRow').offsetHeight
      setBounds(prev=>prev.width===width&&prev.height===height&&prev.label===label&&prev.compact===compact&&prev.ruler===ruler?prev:{width,height,label,compact,ruler})
    }
    const media=matchMedia('(max-height:750px)')
    const ob=new ResizeObserver(check);ob.observe(el);ob.observe(el.querySelector('.labelTitle'));media.addEventListener('change',check)
    return()=>{ob.disconnect();media.removeEventListener('change',check)}
  },[])
  useLayoutEffect(()=>{
    const el=ref.current
    if(!el)return
    const requested=s.revealFrame!==lastReveal.current
    lastReveal.current=s.revealFrame
    if(!requested&&(!s.playing||s.tlZoom===1))return
    if(px*frame>el.scrollLeft+visible||px*frame<el.scrollLeft){
      if(requested)el.scrollLeft=Math.max(0,px*frame-visible/2)
      else if(s.playing)el.scrollLeft=px*frame
    }
  },[frame,px,visible,s.playing,s.revealFrame])
  useLayoutEffect(()=>{if(s.graph)ref.current.scrollTop=0},[s.graph])
  function resize(z){
    const {frame}=get()
    const zoom=clamp(z,1,Math.max(1,p.frames*72/visible))
    const x=clamp(frame*px-ref.current.scrollLeft,0,visible)
    patch({tlZoom:zoom});requestAnimationFrame(()=>{if(ref.current)ref.current.scrollLeft=zoom*frame*visible/p.frames-x})
  }
  // 滚轮缩放用原生非被动监听，Ctrl / Alt（或 Cmd）加滚轮都能缩放，并阻止页面跟着滚动或缩放
  const resizeRef=useRef(resize)
  resizeRef.current=resize
  useEffect(()=>{
    const el=ref.current
    if(!el)return
    const onWheel=e=>{
      if(!(e.ctrlKey||e.altKey||e.metaKey)||!e.deltaY)return
      e.preventDefault()
      resizeRef.current(get().tlZoom*(e.deltaY<0?1.25:.8))
    }
    el.addEventListener('wheel',onWheel,{passive:false})
    return()=>el.removeEventListener('wheel',onWheel)
  },[])
  function fitKeys(){
    const {frame}=get()
    const l=selected(s)
    if(!l)return
    const prop=s.keySel?.prop||s.graphProp,keys=l.k[prop]||[]
    let frames=s.keySelection.map(r=>r.f)
    if(frames.length<2&&keys.length>1){
      const i=clamp(keys.findLastIndex(k=>k.f<=(frames[0]??frame)),0,keys.length-2)
      frames=keys.slice(i,i+2).map(k=>k.f)
    }
    if(!frames.length)frames=Object.keys(l.k).filter(k=>activeTrack(l,k)).flatMap(k=>l.k[k].map(key=>key.f))
    if(!frames.length)return
    const from=frames.reduce((a,b)=>Math.min(a,b)),to=frames.reduce((a,b)=>Math.max(a,b))
    const z=Math.max(1,Math.min(p.frames/Math.max((to-from)*1.32,1),p.frames*72/visible,1024))
    patch({tlZoom:z})
    requestAnimationFrame(()=>{if(ref.current)ref.current.scrollLeft=(from+to)*.5*visible*z/p.frames-visible*.5})
  }
  useEffect(()=>{
    const fn=e=>{if(!e.defaultPrevented&&!s.modal&&!s.working&&!s.loading&&!e.isComposing&&commandFor(e,s.modeling)==='fitKeys'&&!e.target.closest('input,textarea,select,[contenteditable=true]')){e.preventDefault();fitKeys()}}
    window.addEventListener('keydown',fn)
    return()=>window.removeEventListener('keydown',fn)
  })
  const sec=p.fps*60/p.bpm,beat=sec*px
  const lines=s.beats&&beat>=4
  const scrollTo=e=>e.clientX-ref.current.getBoundingClientRect().left-bounds.label-gutter+ref.current.scrollLeft
  function clickFrame(ev){if(ev.type==='pointerup')seek(scrollTo(ev)/px)}
  function scrub(e){
    if(e.button!==0)return
    const to=ev=>{const f=scrollTo(ev)/px;seek(ev.shiftKey?snapFrame(f,px,null,ev,-100):f)}
    to(e);drag(e,(x,y,ev)=>to(ev),null,'col-resize')
  }
  const maxLabel=Math.min(620,Math.max(244,bounds.width-235))
  const resizeLabels=next=>setLabelWidth(next==null?null:Math.round(clamp(next,244,maxLabel)))
  const splitLabels=<div role="separator" tabIndex="0" aria-orientation="vertical" className="timeLabelSplit"
    aria-valuemin={244} aria-valuemax={maxLabel} aria-valuenow={bounds.label}
    aria-label="图层栏宽度" title="拖动调整图层名称栏 · 双击复位"
    onPointerDown={e=>drag(e,dx=>resizeLabels(bounds.label+dx),null,'col-resize')}
    onDoubleClick={()=>resizeLabels(null)} onKeyDown={e=>{
      if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return
      e.preventDefault();e.stopPropagation()
      resizeLabels(e.key==='Home'?null:bounds.label+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?40:10))
    }}/>
  return <section className="panel timeline" style={labelWidth?{'--labelW':Math.min(labelWidth,maxLabel)+'px'}:undefined}>
    <div className="tlFilm" aria-hidden="true"><Layers size={13}/><span translate="no">{s.p.title}</span></div>
    {pose?<PoseHead {...{s,pose,resize,fitKeys}}/>:<><CompPath s={s}/><TimelineHead {...{s,resize,fitKeys}}/></>}<KeyMenu/>{s.curvePanel&&<CurveShelf language={s.uiLanguage} request={s.curvePanel}/>} 
    <div ref={ref} className="tlScroll scroll" onScroll={e=>setOffset(e.currentTarget.scrollLeft)}
      onDragOver={e=>e.preventDefault()} onDrop={e=>{
        if(dropReplacement(e))return
        if(dropShelf(e,clamp(Math.round(scrollTo(e)/px),0,p.frames-1)))return
        if(e.dataTransfer.getData('fx'))return toast('请把特效拖到具体的图层行或合成画面上')
        const key=e.dataTransfer.getData('comp')
        if(key)return addComp(key,clamp(Math.round(scrollTo(e)/px),0,p.frames-1))
        const a=p.assets.find(a=>a.id===e.dataTransfer.getData('asset'))
        if(a)addMedia(a,clamp(Math.round(scrollTo(e)/px),0,p.frames-1))
      }}>
      <div className="tlContent" style={{width:bounds.label+size,'--trackH':s.trackH+'px'}}>
        <div className="trackRow rulerRow">
          <div className="trackLabel labelTitle">{s.graph?<GraphSwitch s={s}/>:pose?<>{pose.fracture?<><Box size={14}/><b>模型破碎</b></>:<><Bone size={14}/><b translate="no">{pose.rig.nodes[pose.index].name}</b></>}<span className="spacer"/>{!!s.keySelection.length&&<button className="selectionCount" onClick={e=>keyMenu(e,s.keySel)}>{s.keySelection.length} 帧已选</button>}</>:<><Button icon={Search} size={14} className="findLayer" tip="查找图层 (Ctrl+F)" onClick={()=>modal('findLayer')}/><b>图层</b><small>{s.layerIds.length>1?s.layerIds.length+' 层已选':p.layers.length}</small><span className="spacer"/>{!!s.keySelection.length&&<button className="selectionCount" onClick={e=>keyMenu(e,s.keySel)}>{s.keySelection.length} 帧已选</button>}<MotionIcon size={15}/><span>父级</span><Box size={13}/></>}{splitLabels}</div>
          <Ruler {...{p,s,offset,px,visible}} onSeek={scrub}/>
        </div>
        {s.graph?<Graph {...{s,px,offset,visible}} height={Math.max(145,(bounds.height||230)-32)} onSeek={clickFrame}/>:<>
          <BeatGrid enabled={lines} beat={beat} phase={p.beatOffset*px} visible={visible} page={Math.floor(offset/visible)} left={bounds.label+gutter}/>
          {pose?<><PoseTracks {...{s,pose,px}} onSeek={clickFrame}/><div className="tlRest" onPointerDown={e=>marquee(e,px,clickFrame)}/></>:
            <TrackList {...{s,px,bounds}} onSeek={clickFrame}/>}
        </>}
        <Playhead px={px} left={bounds.label+gutter}/>
      </div>
    </div>
  </section>
})


function CompPath({s}){
  const ref=useRef(null)
  useLayoutEffect(()=>{if(ref.current)ref.current.scrollLeft=ref.current.scrollWidth},[s.trail])
  if(!s.trail.length)return null
  return <div className="compPath">
    <Button icon={ChevronLeft} tip="返回上一级合成 (Alt+←)" onClick={()=>returnComp()}/>
    <nav ref={ref}>{[s.doc,...s.trail.map(t=>s.doc.comps[t.id])].map((c,i)=><React.Fragment key={i}>
      {i>0&&<ChevronRight size={12}/>}
      {i===s.trail.length?<b translate="no" title={c.title}>{c.title}</b>:<button translate="no" title={c.title} onClick={()=>returnComp(i)}>{c.title}</button>}
    </React.Fragment>)}</nav>
  </div>
}
export function LayerMenu({s}){
  const {x,y,id,asset}=s.layerMenu,ref=useRef(null)
  useLayoutEffect(()=>{
    const el=ref.current,prior=document.activeElement
    function place(){
      el.style.left=clamp(x,5,Math.max(5,innerWidth-el.offsetWidth-5))+'px'
      el.style.top=clamp(y,5,Math.max(5,innerHeight-el.offsetHeight-5))+'px'
    }
    function outside(e){if(!el.contains(e.target))patch({layerMenu:null})}
    place()
    el.querySelector('button:not(:disabled)')?.focus({preventScroll:true})
    window.addEventListener('resize',place)
    window.addEventListener('pointerdown',outside,true)
    return()=>{
      window.removeEventListener('pointerdown',outside,true)
      window.removeEventListener('resize',place)
      if(el.contains(document.activeElement))prior?.focus?.({preventScroll:true})
    }
  },[x,y,id,asset])
  function key(e){
    e.stopPropagation()
    if(e.key==='Escape'){e.preventDefault();patch({layerMenu:null});return}
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.preventDefault()
    const btns=[...ref.current.querySelectorAll('button:enabled')],i=btns.indexOf(document.activeElement)
    const step=e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1
    btns[e.key==='Home'?0:e.key==='End'?btns.length-1:(i+step+btns.length)%btns.length]?.focus()
  }
  const adjust=s.p.layers.some(l=>l.type==='adjust'&&s.layerIds.includes(l.id))
  const target=s.p.layers.find(l=>l.id===id)
  const source=asset&&s.p.assets.find(a=>a.id===asset)
  return createPortal(<div ref={ref} className="layerMenu" onKeyDown={key} role="group" aria-label={target?'图层操作':'素材操作'}
    onContextMenu={e=>e.preventDefault()} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))patch({layerMenu:null})}}>
    {source&&!target&&<button onClick={()=>addMedia(source)}><Plus size={15}/>加入合成</button>}
    {(!target&&source||canFrame(target)&&!target.locked)&&<>
      <div className="frameMenuLabel">{target?(source?<>调整已选图层 · {literal(target.name)}</>:'画面变换'):'新建图层并应用'}</div>
      <FrameButtons l={target} asset={source}/>
    </>}
    {!target&&source&&['video','image'].includes(source.type)&&<button onClick={()=>addMedia(source,s.frame,false,'screenKey')}><Pipette size={15}/>一键去幕</button>}
    {source&&target?.locked&&<div className="frameMenuLabel">当前图层已锁定</div>}
    {target&&<>
    {['image','video'].includes(target.type)&&<button onClick={()=>{select(id,{layerMenu:null});modal('depth',{id})}}><DepthIcon size={15}/>深度图</button>}
    {target&&!target.locked&&(visual(target)||target.type==='adjust')&&<button onClick={()=>{select(id,{layerMenu:null});modal('grade',{id})}}><GradeIcon size={15}/>调色面板</button>}
    {target&&!target.locked&&(['image','video'].includes(target.type)||target.board?.blank)&&<button onClick={()=>{select(id,{layerMenu:null});openBoard()}}><EditImage size={15}/>在画板中编辑</button>}
    {['image','video'].includes(target.type)&&!target.locked&&<button onClick={()=>{
      if(target.fx.some(f=>f.type==='screenKey'))select(id,{layerMenu:null,inspect:'效果'})
      else applyEffectTo(id,'screenKey')
    }}><Pipette size={15}/>{target.fx.some(f=>f.type==='screenKey')?'调整去幕':'一键去幕'}</button>}
    {target.type==='video'&&<button onClick={()=>modal('track',{mode:'planar',layerId:id})}><ScanSearch size={15}/>跟踪与稳定</button>}
    {target?.type==='comp'&&<button onClick={()=>enterComp(id)}><ChevronRight size={15}/>打开预合成</button>}
    {target&&target.type!=='text'&&!target.locked&&<button onClick={()=>patch({renameId:id,layerMenu:null})}><Pencil size={15}/>重命名图层</button>}
    {timed(target)&&!target.locked&&<>
      <button onClick={()=>timeAction('toggle',id)}><Timer size={15}/>{target.remapOn?'关闭时间重映射':'时间重映射'}<kbd>{hintFor('Ctrl+Alt+T')}</kbd></button>
      <button onClick={()=>timeAction('reverse',id)}><Rewind size={15}/>{target.reversed?'恢复正放':'倒放'}<kbd>{hintFor('Ctrl+Alt+R')}</kbd></button>
      <button onClick={()=>timeAction('freeze',id)}><PauseCircle size={15}/>定格当前帧</button>
    </>}
    {adjust&&<button onClick={requestFxPreset}><BookmarkPlus size={15}/>添加到自定义预设</button>}
    <button onClick={requestPrecompose}><Layers size={15}/>预合成…<kbd>{hintFor('Ctrl+Shift+C')}</kbd></button>
    </>}
  </div>,document.body)
}
