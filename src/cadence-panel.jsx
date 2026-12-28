import React from 'react'
import {Button,Field} from './ui.jsx'
import {param,pause} from './state.mjs'
import {specs,fxKey} from './catalog.mjs'
import {value} from './keyframes.mjs'
import {round,clamp} from './math.mjs'
import {cadenceFrame,cadenceInfo,canStepSource} from './cadence.mjs'
import './cadence-panel.css'

function Rhythm({l,fx,p,frame}){
  const f=clamp(Math.floor(frame),l.start,l.end-1),at=(n)=>cadenceFrame(p,l,fx,n)
  const n=Math.min(24,Math.max(1,l.end-l.start)),start=clamp(l.start+Math.floor((f-l.start)/n)*n,l.start,l.end-n)
  const {fps}=cadenceInfo(p,l,fx,f),now=at(f)
  const groups=[]
  for(let k=0;k<n;k++){
    const t=at(start+k),last=groups.at(-1)
    if(last&&last.sample===t)last.count++
    else groups.push({k,sample:t,count:1})
  }
  return <div className="cadencePlot" aria-label="抽帧节奏" title="每段代表一次取样，白色段是当前保持的画面">
    <div><span>{p.fps} → <b>{round(fps,2)} fps</b></span>
      <span>取样 <b>{round(now-l.start,2)}</b> 帧</span></div>
    <svg aria-hidden="true" viewBox="0 0 240 21" preserveAspectRatio="none">
      {groups.map(({sample,k,count})=><rect key={k} x={k*240/n+1} y="3" width={count*240/n-2} height="8" rx="1.5" fill="currentColor" opacity={sample===now?1:.34}/>)}
      {Array.from({length:n},(_,i)=><rect key={i} x={(i+.5)*240/n-1} y="14" width="2" height={f===i+start?6:3} fill="currentColor" opacity={f===i+start?1:.4}/>)}
    </svg>
  </div>
}
function Choice({options,active,onChange,disabled,label}){
  return <div className="slowChoices cadenceChoice" role="group" aria-label={label}>
    {options.map(([key,name])=><button type="button" key={key} disabled={disabled} aria-pressed={active===key}
      onClick={()=>{if(active!==key){pause();onChange(key)}}}>{name}</button>)}
  </div>
}
export function CadenceControls({l,fx,p,frame,change}){
  const step=fx.mode==='interval',i=step?1:0,key=fxKey(fx,i)
  const current=value(l,key,frame)
  const field=n=>{
    const [label,reset,min,max,unit]=specs.stepTime[2][n]
    return <Field key={n} l={l} prop={fxKey(fx,n)} {...{label,reset,min,max,unit}} step={1} precision={n===0?2:0}/>
  }
  const presets=step?[[2,'一拍二'],[3,'一拍三'],[4,'一拍四'],[6,'一拍六']]:[6,8,10,12,15,24].map(n=>[n,String(n)])
  return <div className="cadencePanel">
    <Choice label="抽帧方式" options={[[false,'按帧率'],[true,'按间隔']]} active={step} disabled={l.locked}
      onChange={v=>change(q=>{q.mode=v?'interval':'fps'})}/>
    {field(i)}
    <div className="slowRates" role="group" aria-label="抽帧预设">{presets.map(([v,name])=>
      <Button key={v} disabled={l.locked||!step&&v>p.fps} active={current===v}
        title={step?'每 '+v+' 帧取一帧':v+' fps'} onClick={()=>{pause();param(key,v)}}>{name}</Button>)}</div>
    {field(2)}
    {canStepSource(l)&&<Choice label="抽帧范围" options={[[false,'整层动画'],[true,'仅素材']]} active={fx.scope==='source'} disabled={l.locked}
      onChange={v=>change(q=>{q.scope=v?'source':'layer'})}/>}
    {fx.enabled&&<Rhythm {...{l,fx,p,frame}}/>}
    {l.type==='adjust'?<p className="hint">在调整图层的时段内，对下方图层统一抽帧。裁剪点照常切换。</p>:
     canStepSource(l)&&fx.scope==='source'?<p className="hint">外层位移、缩放和效果继续平滑播放。</p>:null}
  </div>
}
