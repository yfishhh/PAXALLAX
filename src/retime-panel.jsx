import React,{useSyncExternalStore} from 'react'
import {pictureClocks} from './cadence.mjs'
import {motionStatus,observeMotion} from './motion-fields.mjs'
import {value} from './keyframes.mjs'
import {fxKey} from './catalog.mjs'
import {TimeMap} from './time-map.jsx'
import {ChevronLeft,ChevronRight,RotateCcw,GalleryHorizontalEnd,Timer,Rewind,Pause,Activity,Spline,TimerReset,Waves,Wind} from 'lucide-react'
import {Section,Row,Switch,Field,NumberField,Button} from './ui.jsx'
import {timeAction,patch,update,applyEffect,param,pause,seek} from './state.mjs'
import {sourcePick,chooseSource,slowOf,rate,setSlow,sourceTime,readSpeed,lastSample} from './retime.mjs'
import {graphFor} from './key-actions.mjs'
import {round} from './math.mjs'

import {engineText} from './acceleration.mjs'
const modes=['快速','均衡','人物与遮挡']
const repairOptions=[
  ['earlier','前原帧','只用源时间较早的原画'],
  [undefined,'自动','恢复当前帧的自动补帧'],
  ['later','后原帧','只用源时间较晚的原画']
]
function FrameRepair({p,l,fx,frame}){
  const active=frame>=l.start&&frame<l.end
  const sample=t=>Math.floor((pictureClocks(p,t)?.get(l.id)?.picture??t)+1e-7)
  const now=sample(frame),choice=active?sourcePick(l,now):undefined
  const keys=Object.keys(fx.framePicks||{}).map(Number).filter(t=>t>=l.start&&t<Math.min(l.end,p.frames)).sort((a,b)=>a-b)
  function jump(target){
    // A fractional sample starts on the first displayed frame after its time.
    seek(sample(target)===target?target:sample(target+1)===target?target+1:target)
  }
  const before=keys.findLast(t=>t<now),after=keys.find(t=>t>now)
  return <div className="repairFrame" title="只修正当前取样。遇到原片已有的帧，始终保留原画。">
    <div className="repairLine">
      <span>{active?'取样 '+now+' 帧':'当前帧在片段外'}</span>
      {!!keys.length&&<>
        <Button icon={ChevronLeft} tip="上一处原帧修正" size={13} disabled={before==null} onClick={()=>jump(before)}/>
        <span>已修 {keys.length} 帧</span>
        <Button icon={ChevronRight} tip="下一处原帧修正" size={13} disabled={after==null} onClick={()=>jump(after)}/>
        <Button icon={RotateCcw} tip="清除本层全部原帧修正，可撤销" size={12} disabled={l.locked} onClick={()=>{pause();update(t=>{delete slowOf(t).framePicks})}}/>
      </>}
    </div>
    <div className="slowChoices" role="group" aria-label="单帧修正">
      {repairOptions.map(([id,name,title])=><button type="button" key={name} title={title} disabled={l.locked||!active}
        aria-pressed={choice===id} onClick={()=>{if(choice!==id){pause();update(t=>chooseSource(t,now,id))}}}>{name}</button>)}
    </div>
  </div>
}
export function SlowQuality({l,fx,frame,p}){
  const state=useSyncExternalStore(observeMotion,motionStatus)
  const key=fxKey(fx,5)
  const q=Math.round(value(l,key,frame)??2)
  const enabled=value(l,fxKey(fx,4),frame)>0
  const local=(value(l,fxKey(fx,6),frame)??100)>0&&q>=2
  const status=!enabled?'插帧强度为零':local?engineText[state]:q===1?'快速光流':'仅光流'
  return <div className="slowQuality">
    <div className="slowChoices" role="group" aria-label="插帧模式">
      {modes.map((name,i)=><button key={name} type="button" aria-pressed={i+1===q} disabled={l.locked}
        title={['适合快速预览','平衡速度和轮廓细节','加强急转、穿过遮挡和出入画时的细节，计算较慢'][i]}
        onClick={()=>{pause();param(key,i+1)}}>{name}</button>)}
    </div>
    <small role="status">{status}</small>
    <FrameRepair {...{p,l,fx,frame}}/>
  </div>
}
export function SlowSpeed({l,p}){
  const effect=slowOf(l)
  if(!effect?.enabled)return null
  if(l.remapOn)return <p className="hint">当前由时间重映射曲线控制速度，动作慢放只负责光流插帧。</p>
  return <>
    <Row title="慢放速度">
      <NumberField tip="慢放速度" min={1} max={100} n={l.slowPercent??50} unit="%" reset={50} onChange={v=>update((t,p)=>setSlow(p,t,v),'slowPercent')}/>
    </Row>
    <div className="slowRates">{[12.5,25,50,75,100].map(v=><Button key={v} active={(l.slowPercent??50)===v} onClick={()=>update((t,p)=>setSlow(p,t,v))}>{v}%</Button>)}</div>
    <p className="hint">实际速率 {round(rate(l),3)}× · 片段 {round((l.end-l.start)/p.fps,3)} 秒。100% 可只补帧。</p>
  </>
}
export function TimeControls({s,l}){
  const p=s.p,f=s.frame,on=l.remapOn,step=pictureClocks(p,f)?.get(l.id)
  const seconds=sourceTime(p,l,step?.picture??f),speed=readSpeed(p,l,f)
  const has=k=>l.fx.find(q=>q.type===k&&q.enabled)
  function graph(mode){graphFor(mode,{id:l.id,prop:'timeRemap',f:s.frame})}
  return <Section name="时间控制" icon={Timer}>
    <div className="timeReport"><span>{step?'抽帧取样':'源时间'} <b>{seconds.toFixed(3)} s</b></span><span>{speed<0?'倒放':speed===0?'静止':'正放'} <b>{Math.abs(speed)}×</b></span></div>
    <TimeMap p={p} l={l} frame={f}/>
    <div className="two">
      <Button kind="soft" active={l.reversed} icon={Rewind} size={14} onClick={()=>timeAction('reverse')}>{l.reversed?'恢复正放':'倒放'}</Button>
      <Button kind="soft" icon={Pause} size={14} title="将整个图层固定到播放头对应的源画面，可撤销" onClick={()=>timeAction('freeze')}>定格当前帧</Button>
    </div>
    <Row title="时间重映射"><Switch checked={on} label="时间重映射" onChange={()=>timeAction('toggle')}/></Row>
    {on&&<>
      <Field l={l} prop="timeRemap" label={l.reversed?'源时间（反向）':'源时间'} min={0} max={lastSample(p,l)} step={.01} precision={4} unit="s"/>
      <div className="two">
        <Button kind="soft" icon={Spline} size={13} disabled={!l.k.timeRemap?.length} onClick={()=>graph('value')}>值曲线</Button>
        <Button kind="soft" icon={Activity} size={13} disabled={!l.k.timeRemap?.length} onClick={()=>graph('speed')}>速度曲线</Button>
      </div>
      <div className="timePresets">{[['ramp','快慢快'],['ping','往返'],['ease','缓入缓出'],['linear','重置']].map(([k,name])=><Button key={k} icon={k==='linear'?TimerReset:null} size={13} title="替换当前源时间关键帧，可撤销" onClick={()=>timeAction(k)}>{name}</Button>)}</div>
      <p className="hint">按 Shift 点小图打帧，竖拖圆点修改源时间。平线定格，下降段倒放。{l.reversed?'倒放后的关键帧已按播放顺序排列。':''}音高随速度变化。</p>
    </>}
    {l.type!=='audio'&&<Button kind="soft" className="cadenceShortcut" size={14} icon={GalleryHorizontalEnd} command="stepTime" title="按帧率或间隔抽帧"
      active={!!has('stepTime')} onClick={()=>has('stepTime')?patch({inspect:'效果'}):applyEffect('stepTime')}>抽帧</Button>}
    {l.type==='video'&&<><div className="two">
      <Button kind="soft" icon={Waves} size={14} active={!!has('flowSlow')} onClick={()=>has('flowSlow')?patch({inspect:'效果'}):applyEffect('flowSlow')}>动作慢放</Button>
      <Button kind="soft" icon={Wind} size={14} active={!!has('flowBlur')} onClick={()=>has('flowBlur')?patch({inspect:'效果'}):applyEffect('flowBlur')}>动态模糊</Button>
    </div>{!on&&<SlowSpeed l={l} p={p}/>}</>}
  </Section>
}
