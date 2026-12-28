import React,{useMemo,useState} from 'react'
import {ChevronLeft,ChevronRight,RotateCcw,StepForward} from 'lucide-react'
import {Button,Drop} from './ui.jsx'
import {clamp,round} from './math.mjs'
import {inspectTrack} from './track-guides.mjs'

function horizontal(e,node=e.currentTarget,pad=0){
  const b=node.getBoundingClientRect()
  return clamp(((e.clientX-b.left)/b.width-pad)/(1-2*pad),0,1)
}
function sliderKeys(e,value,first,last,onChange){
  const by=e.shiftKey?10:1
  const v={Home:first,End:last,ArrowLeft:value-by,ArrowRight:value+by,ArrowUp:value+by,ArrowDown:value-by}[e.key]
  if(typeof v!=='number')return
  e.preventDefault();e.stopPropagation()
  onChange(clamp(v,first,last))
}
export function Wipe({percent,set}){
  const change=e=>set(clamp(Math.round(horizontal(e,e.currentTarget.parentElement)*100),3,97))
  return <>
    {percent>13&&<span className="wipeMark left">原片</span>}
    {percent<87&&<span className="wipeMark right">稳定</span>}
    <div className="trackWipe" role="slider" tabIndex={0} aria-label="分屏对比分界线"
      aria-valuemin={3} aria-valuemax={97} aria-valuenow={percent} aria-valuetext={'左侧原片 '+percent+'%'}
      title="左右拖动对比原片与稳定效果，双击居中" style={{left:percent+'%'}}
      onPointerDown={e=>{if(!e.button){e.currentTarget.setPointerCapture(e.pointerId);change(e)}}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))change(e)}}
      onKeyDown={e=>sliderKeys(e,percent,3,97,set)}
      onDoubleClick={()=>set(50)}>
      <b><ChevronLeft size={13}/><ChevronRight size={13}/></b>
    </div>
  </>
}
const series={tx:['X','px',1],ty:['Y','px',1],rot:['旋转','°',180/Math.PI],s:['缩放','%',100]}
export function MotionTelemetry({samples,target,viewIdx,seek}){
  const [axis,setAxis]=useState('tx')
  const [label,unit,multiplier]=series[axis]
  const W=400,H=48,pad=4
  const toX=i=>pad+(i/Math.max(1,samples.length-1))*(W-pad*2)
  const {raw,smooth}=useMemo(()=>{
    const read=p=>p[axis]*multiplier
    const a=samples.map(read),b=(target||samples).map(read)
    const all=[...a,...b]
    const lo=Math.min(...all),hi=Math.max(...all)
    const toY=v=>hi-lo<.00001?H/2:H-pad-(v-lo)/(hi-lo)*(H-pad*2)
    const path=arr=>arr.map((v,i)=>(i?'L':'M')+toX(i).toFixed(1)+','+toY(v).toFixed(1)).join(' ')
    return {raw:path(a),smooth:path(b)}
  },[samples,target,axis])
  if(samples.length<2)return null
  const n=samples.length-1,idx=clamp(viewIdx,0,n)
  const move=e=>seek(Math.round(horizontal(e,e.currentTarget,pad/W)*n))
  const cx=toX(idx),format=val=>round(val[axis]*multiplier,2)+unit
  const desc='原始 '+format(samples[idx])+' · 平滑目标 '+format((target||samples)[idx])
  return <div className="telemetry">
    <Drop tip="稳定轨迹通道" value={axis} onChange={setAxis} options={Object.fromEntries(Object.entries(series).map(([k,[name]])=>[k,name]))}/>
    <svg className="trackGraph" viewBox={'0 0 '+W+' '+H} preserveAspectRatio="none" role="slider" tabIndex={0}
      aria-label="相机抖动与平滑轨迹对比图" aria-valuemin={0} aria-valuemax={n} aria-valuenow={idx} aria-valuetext={desc}
      onPointerDown={e=>{if(!e.button){e.currentTarget.setPointerCapture(e.pointerId);move(e)}}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e)}}
      onKeyDown={e=>sliderKeys(e,idx,0,n,seek)}>
      <title>{label+' · '+desc+' · 拖动检查对应帧'}</title>
      <line x1={pad} y1={H/2} x2={W-pad} y2={H/2} className="trackGraphAxis"/>
      <path d={raw} className="trackGraphRaw" vectorEffect="non-scaling-stroke"/>
      <path d={smooth} className="trackGraphSmooth" vectorEffect="non-scaling-stroke"/>
      <line x1={cx} y1={2} x2={cx} y2={H-2} className="trackGraphPlay" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div className="telemetryValues"><span>原始　{format(samples[idx])}</span><b>目标　{format((target||samples)[idx])}</b></div>
  </div>
}

export function Review({analysis,mode,plan,a,b,viewIdx,seek}){
  const review=useMemo(()=>inspectTrack(analysis,mode,plan,a,b),[analysis,mode,plan,a,b])
  const {entries,issues,spans,repairs}=review
  const item=entries[viewIdx]
  if(!item)return null
  const current=spans.find(s=>viewIdx>=s.from&&viewIdx<=s.to)
  const n=entries.length-1
  const jump=()=>seek((spans.find(s=>s.from>viewIdx)||spans[0]).from)
  const move=e=>seek(Math.round(horizontal(e)*n))
  return <div className="inspectMotion">
    <div title={item.label} className={current?'reviewIssue':''}>第 {item.f} 帧　{item.issue||item.label}</div>
    <svg className="reviewRail" aria-label="跟踪质量与手动修正位置" tabIndex={0} role="slider" aria-valuemin={0} aria-valuemax={n}
      aria-valuenow={viewIdx} aria-valuetext={'第 '+item.f+' 帧 '+(item.issue||item.label)}
      viewBox="0 0 500 18" preserveAspectRatio="none"
      onPointerDown={e=>{if(!e.button){e.currentTarget.setPointerCapture(e.pointerId);move(e)}}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(e)}}
      onKeyDown={e=>sliderKeys(e,viewIdx,0,n,seek)}>
      <title>拖动查看每帧数据。橙色表示需要复查的范围，蓝色标记手动修正。</title>
      <path d="M0 9 H500" stroke="currentColor" strokeWidth="3" opacity=".24"/>
      {spans.map(s=><rect key={s.from} x={clamp(s.from*500/n-1,0,496)} width={Math.max(4,(s.to-s.from+1)*500/(n+1))} y="4.5" height="9" fill="#ff9a62" rx="1"><title>{s.issue+' · '+entries[s.from].f+'–'+entries[s.to].f}</title></rect>)}
      {repairs.map(i=><rect key={i} x={clamp(i*500/n-2,0,496)} y="1" width="4" height="16" fill="#72b9ff"/>)}
      <rect x={clamp(viewIdx*500/n-1,0,497)} y="0" width="3" height="18" fill="currentColor"/>
    </svg>
    {issues.length>0?<Button size={13} tip="跳到下一段需要检查的帧" icon={StepForward} onClick={jump}>待查 {issues.length} 帧</Button>
      :<span>{mode==='point2d'&&!a?'计算中':repairs.length?'手动 '+repairs.length:'已检查 '+entries.length+' 帧'}</span>}
  </div>
}
export function RepairTools({mode,change,twoPoint,viewIdx,pins,setPins,seek}){
  const [clearing,setClearing]=useState('')
  const keys=twoPoint?['P1','P2']:['P1']
  const active=pins[mode]||[],current=active.find(p=>p.f===viewIdx)
  return <section className="repairTools">
    <div className="repairModes">
      <button type="button" aria-pressed={!mode} onClick={()=>{setClearing('');change('')}}>选择特征</button>
      {keys.map(k=><button key={k} type="button" aria-pressed={mode===k} onClick={()=>{setClearing('');change(k)}}>修正 {k}{pins[k].length>0&&<small> {pins[k].length}</small>}</button>)}
    </div>
    {mode?<><p className="trackNote">在错误帧点选正确位置。固定该帧，向前和向后重新跟踪到相邻修正点。</p>
      <div className="flex tight">
        <Button size={13} kind="soft" tip="跳到上一个修正点" icon={ChevronLeft} disabled={!active.length} onClick={()=>seek((active.filter(x=>x.f<viewIdx).at(-1)||active.at(-1)).f)}/>
        <Button size={13} kind="soft" tip="跳到下一个修正点" icon={ChevronRight} disabled={!active.length} onClick={()=>seek((active.find(x=>x.f>viewIdx)||active[0]).f)}/>
        <Button size={13} kind="soft" icon={RotateCcw} disabled={!current} onClick={()=>setPins(p=>({...p,[mode]:p[mode].filter(x=>x.f!==viewIdx)}))}>移除本帧修正</Button>
      </div>
      {active.length>0&&(clearing===mode?<div className="flex tight">
        <Button kind="soft" onClick={()=>setClearing('')}>保留</Button>
        <Button kind="soft" onClick={()=>{setPins(p=>({...p,[mode]:[]}));setClearing('');change('')}}>确认清除 {active.length} 个修正</Button>
      </div>:<Button kind="soft" onClick={()=>setClearing(mode)}>清除 {mode} 修正并重选特征</Button>)}
    </>:<p className="trackNote">{keys.some(k=>pins[k].length)?'拖动已修正的特征会继续修正。若要重选，请先清除该点的修正。':'拖动跟踪框选择新特征。原轨迹偏移时，可切换到修正模式。'}</p>}
  </section>
}
