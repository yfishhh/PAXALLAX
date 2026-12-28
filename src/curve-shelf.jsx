import React,{useEffect,useRef,useState,useLayoutEffect} from 'react'
import {createPortal} from 'react-dom'
import {Check,ChevronDown,Copy,ClipboardPaste,GripHorizontal,Library,Save,Trash2,X,Play,FlipHorizontal2,Scissors} from 'lucide-react'
import {clamp,round} from './math.mjs'
import {Button,Drop,NumberField,drag} from './ui.jsx'
import {patch,toast} from './state.mjs'
import {sample} from './keyframes.mjs'
import {oneShape,reverseShape} from './curve-shapes.mjs'
import {copyCurve,loadPresets,pasteCurve,saveCurve,removeCurve,selectionShape,useCurves} from './curve-actions.mjs'

const starter=[
  ['匀速',[1/3,1/3,2/3,2/3]],['渐入',[.46,0,.78,.48]],['渐出',[.19,.74,.36,1]],
  ['缓入缓出',[.42,0,.58,1]],['急停',[.08,.88,.18,1]],['回弹',[.23,1.42,.54,1]]
].map(([name,c],i)=>({name,shape:oneShape(c),id:'core'+i}))
const axisName='XYZ'
const toPath=(c,x,y)=>'M'+x(0)+' '+y(0)+(Array.isArray(c)?
  ' C'+x(c[0])+' '+y(c[1])+' '+x(c[2])+' '+y(c[3])+' '+x(1)+' '+y(1):
  c==='reverse'?' V'+y(1)+' H'+x(1):' H'+x(1)+' V'+y(1))
const preview=e=>e.shape.tracks[0].segments[0][e.shape.tracks[0].axis]
function Mini({e,selected,choose,apply}){
  const curve=preview(e)
  const lo=Array.isArray(curve)?Math.min(-.2,curve[1],curve[3]):-.2,hi=Array.isArray(curve)?Math.max(1.2,curve[1],curve[3]):1.2
  const y=t=>33-30*(t-lo)/(hi-lo)
  return <button type="button" className="curveThumb" aria-pressed={selected} title={e.name}
    onClick={()=>choose(e)} onDoubleClick={()=>apply(e.shape)}>
    <svg viewBox="0 0 64 36" aria-hidden="true">
      <path className="curveBaseline" d={'M6 '+y(0)+' L58 '+y(1)}/>
      <path d={toPath(curve,t=>6+t*52,y)}/>
    </svg>
    <span translate={e.id.startsWith('core')?undefined:'no'}>{e.name}</span>
  </button>
}
function Sketch({curve,onChange,trial}){
  const dot=useRef(null),lastTrial=useRef(0)
  const [lock,freeze]=useState(null)
  const editable=Array.isArray(curve)
  const [lo,hi]=lock||[Math.min(-.23,editable?curve[1]-.08:0,editable?curve[3]-.08:0),Math.max(1.23,editable?curve[1]+.08:1,editable?curve[3]+.08:1)]
  const x=t=>14+264*t,y=t=>169-154*(t-lo)/(hi-lo)
  useEffect(()=>{
    const el=dot.current
    if(!trial||!el||lastTrial.current===trial)return
    lastTrial.current=trial
    let frame=0
    const start=performance.now(),a={v:0,e:editable?curve:'hold',reverseHold:curve==='reverse'},b={v:1,f:1}
    const run=time=>{
      const t=clamp((time-start)/1050,0,1)
      el.setAttribute('cx',x(t));el.setAttribute('cy',y(sample(a,b,0,t)))
      el.style.opacity=t===1?'0':'1'
      if(t<1)frame=requestAnimationFrame(run)
    }
    frame=requestAnimationFrame(run)
    return ()=>{cancelAnimationFrame(frame);el.style.opacity='0'}
  },[trial,curve])
  function adjust(e,i){
    const svg=e.currentTarget.ownerSVGElement
    const r=svg.getBoundingClientRect(),scale=Math.min(r.width/292,r.height/184)
    freeze([lo,hi])
    drag(e,(dx,dy,ev)=>{
      const next=curve.slice(0,4)
      const sensitivity=ev.altKey?.1:1
      next[i]=clamp(round(curve[i]+dx*sensitivity/scale/264,4),0,1)
      next[i+1]=ev.shiftKey?i/2:clamp(round(curve[i+1]-dy*sensitivity/scale*(hi-lo)/154,4),-10,10)
      onChange(next)
    },()=>freeze(null),'grabbing',true)
  }
  return <svg className="curveSketch" viewBox="0 0 292 184" aria-label="自定义曲线画布">
    {[0,.25,.5,.75,1].map(k=><g key={k} className={k===0||k===1?'major':'minor'}>
      <line x1={x(k)} x2={x(k)} y1={y(0)} y2={y(1)}/><line x1={x(0)} x2={x(1)} y1={y(k)} y2={y(k)}/>
    </g>)}
    <path className="curveBaseline" d={'M'+x(0)+' '+y(0)+' L'+x(1)+' '+y(1)}/>
    <path className="curveInk" d={toPath(curve,x,y)}/>
    {editable&&[0,2].map(i=><g key={i}>
      <line className="shelfArm" x1={x(i/2)} y1={y(i/2)} x2={x(curve[i])} y2={y(curve[i+1])}/>
      <g className="shelfKnob" transform={'translate('+x(curve[i])+' '+y(curve[i+1])+')'} data-end={i?'in':'out'} onPointerDown={e=>adjust(e,i)}>
        <circle r={11} fill="transparent"/><circle r={5}/>
      </g>
    </g>)}
    {[0,1].map(t=><circle key={t} cx={x(t)} cy={y(t)} r={3} fill="currentColor" pointerEvents="none"/>)}
    <circle ref={dot} className="curveTrial" r={5.5} pointerEvents="none"/>
  </svg>
}
export function CurveShelf({language,request}){
  const {presets,clipboard}=useCurves(),root=useRef(null)
  const [shape,setShape]=useState(()=>request?.shape||selectionShape()||clipboard||starter[3].shape)
  const [track,selectTrack]=useState(0),[span,selectSpan]=useState(0),[axis,selectAxis]=useState(()=>shape.tracks[0].axis)
  const [name,rename]=useState(''),[selected,select]=useState(''),[confirm,ask]=useState(false)
  const [compact,fold]=useState(false),[trial,run]=useState(0),lastClip=useRef(clipboard)
  const [editing,edit]=useState('')
  const current=shape.tracks[track],segment=current.segments[span],curve=segment[axis],editable=Array.isArray(curve)
  useEffect(loadPresets,[])
  const place=(l,t)=>{
    const el=root.current
    if(!el)return
    el.style.left=clamp(l,6,innerWidth-el.offsetWidth-6)+'px'
    el.style.top=clamp(t,6,innerHeight-el.offsetHeight-6)+'px'
  }
  useLayoutEffect(()=>{
    const el=root.current
    const tick=()=>{const r=el.getBoundingClientRect();place(r.left,r.top)}
    const observer=new ResizeObserver(tick)
    observer.observe(el)
    window.addEventListener('resize',tick)
    return ()=>{observer.disconnect();window.removeEventListener('resize',tick)}
  },[])
  const move=e=>{
    if(e.target.closest('button'))return
    const r=root.current.getBoundingClientRect()
    drag(e,(dx,dy)=>place(r.left+dx,r.top+dy),null,'grabbing',true)
  }
  function choose({shape,id='',name=''}){
    setShape(shape);selectTrack(0);selectSpan(0);selectAxis(shape.tracks[0].axis)
    select(id);edit(id.startsWith('core')?'':id);ask(false);rename(id.startsWith('core')?'':name)
  }
  useLayoutEffect(()=>{
    if(!request?.shape)return
    choose({shape:request.shape})
    fold(false)
    if(!request.save)return
    const tick=requestAnimationFrame(()=>{
      const field=root.current?.querySelector('.curveSave input')
      field?.focus({preventScroll:true})
      field?.scrollIntoView({block:'nearest'})
    })
    return ()=>cancelAnimationFrame(tick)
  },[request])
  useEffect(()=>{
    if(lastClip.current!==clipboard&&clipboard)choose({shape:clipboard})
    lastClip.current=clipboard
  },[clipboard])
  function modify(curve){
    const tracks=shape.tracks.slice(),segments=current.segments.slice()
    const channels=segment.slice()
    channels[axis]=curve;segments[span]=channels
    tracks[track]={axis,segments}
    setShape({version:1,tracks})
    select('');ask(false)
  }
  const selectChannel=i=>{
    selectAxis(i)
    const tracks=shape.tracks.slice()
    tracks[track]={...current,axis:i}
    setShape({...shape,tracks})
  }
  const stored=presets?.find(e=>e.id===editing)
  const overwrite=stored&&stored.name===name.trim()
  const save=()=>{
    const label=name.trim()
    if(!label)return root.current.querySelector('.curveSave input')?.focus()
    const key=saveCurve(label,shape,overwrite?editing:'')
    if(key){select(key);edit(key);ask(false);toast('曲线预设已保存到本机')}
  }
  return createPortal(<aside className="curveShelf" ref={root} role="region" aria-label="自定义曲线" onPointerDown={e=>e.stopPropagation()}>
    <header onPointerDown={move}><Library size={15}/><strong>自定义曲线</strong><GripHorizontal size={16} className="curveGrip"/>
      <Button icon={ChevronDown} tip={compact?'展开预设面板':'折叠预设面板'} className={compact?'folded':''} onClick={()=>fold(!compact)}/>
      <Button icon={X} tip="关闭自定义曲线" onClick={()=>patch({curvePanel:false})}/>
    </header>
    {!compact&&<div className="curveShelfBody">
      <div className="curveOperations">
        <Button icon={Copy} size={13} tip="复制曲线" kind="soft" onClick={()=>{const shape=copyCurve();if(shape)choose({shape})}}>复制曲线</Button>
        <Button icon={ClipboardPaste} size={13} tip="粘贴曲线" disabled={!clipboard} kind="soft" onClick={()=>{if(pasteCurve())choose({shape:clipboard})}}>粘贴曲线</Button>
        <Button icon={Check} size={13} kind="solid" tip="应用自定义曲线" onClick={()=>pasteCurve(shape)}>应用</Button>
      </div>
      <div className="curveSource">
        {shape.tracks.length>1&&<Drop tip="来源轨道" value={track} options={shape.tracks.map((t,i)=>[i,'轨道 '+(i+1)])} onChange={i=>{selectTrack(+i);selectSpan(0);selectAxis(shape.tracks[+i].axis)}}/>}
        {current.segments.length>1&&<Drop tip="来源曲线段" value={span} options={current.segments.map((t,i)=>[i,'曲线段 '+(i+1)])} onChange={i=>selectSpan(+i)}/>}
        {segment.length>1&&<Drop tip="来源分量" value={axis} options={segment.map((c,i)=>[i,axisName[i]])} onChange={i=>selectChannel(+i)}/>}
        {shape.tracks.length===1&&current.segments.length===1&&segment.length===1&&<span className="curveKind">{editable?'贝塞尔曲线':'定格'}</span>}
        <Button icon={Play} size={13} tip="试播当前曲线" onClick={()=>run(n=>n+1)}/>
        <Button icon={FlipHorizontal2} size={14} tip="反转全部曲线" onClick={()=>{setShape(reverseShape(shape));selectSpan(current.segments.length-span-1);select('');ask(false)}}/>
        {(shape.tracks.length>1||current.segments.length>1||segment.length>1)&&<Button icon={Scissors} size={14} tip="只取当前曲线段" onClick={()=>choose({shape:oneShape(curve)})}/>}
      </div>
      <Sketch curve={curve} onChange={modify} trial={trial}/>
      <div className="curveNumbers">
        {editable?['X1','Y1','X2','Y2'].map((label,i)=><label key={i}>{label}
          <NumberField tip={'曲线 '+label} n={curve[i]} precision={4} min={i%2?-10:0} max={i%2?10:1} step={.005} onChange={n=>{
            const next=curve.slice(0,4);next[i]=n;modify(next)
          }}/>
        </label>):<Button kind="soft" onClick={()=>modify([.42,0,.58,1])}>定格转缓动</Button>}
      </div>
      <div className="curveThumbs">{starter.map(e=><Mini key={e.id} {...{e,choose,apply:pasteCurve}} selected={e.id===selected}/>)}</div>
      <div className="curveSave">
        <input value={name} onChange={e=>rename(e.target.value)} maxLength={50} placeholder="预设名称" aria-label="曲线预设名称" onKeyDown={e=>{
          e.stopPropagation();if(e.nativeEvent.isComposing||e.keyCode===229)return
          if(e.key==='Enter'){e.preventDefault();save();e.target.blur()}else if(e.key==='Escape')e.target.blur()
        }}/>
        <Button kind="soft" icon={Save} size={14} tip={overwrite?'更新选中预设':'保存为曲线预设'} onClick={save}>{overwrite?'更新预设':'保存预设'}</Button>
        {stored&&selected&&<Button size={14} icon={Trash2} tip="删除曲线预设" onClick={()=>ask(!confirm)}/>}
      </div>
      {confirm&&stored&&<div className="curveRemove"><span>删除选中的预设？</span><Button onClick={()=>ask(false)}>取消</Button>
        <Button kind="solid" onClick={()=>{if(removeCurve(selected)){select('');edit('');rename('');ask(false)}}}>确认删除</Button></div>}
      {!!presets?.length&&<div className="curveThumbs myCurves" aria-label="我的曲线预设">
        {presets.map(e=><Mini key={e.id} {...{e,choose,apply:pasteCurve}} selected={e.id===selected}/>)}
      </div>}
      <p>{shape.tracks.length>1||current.segments.length>1?'按图层与时间顺序匹配，多出的目标循环使用曲线。':'双击预设可直接应用。保留关键帧的时间和值。'}</p>
    </div>}
  </aside>,document.querySelector('.appShell')||document.body)
}
