import React,{useMemo} from 'react'
import {sourceTime,lastSample,clipSeconds} from './retime.mjs'
import {get,seek,update} from './state.mjs'
import {drag} from './ui.jsx'
import {putKey} from './keyframes.mjs'
import {clamp,round} from './math.mjs'

// A compact plot follows the same clock as render and audio, including nested
// compositions. The outer horizontal scale is always the visible layer range.
export function TimeMap({p,l,frame}){
  const start=Math.max(0,l.start),end=Math.min(p.frames,l.end)-1
  const span=Math.max(1,end-start),max=lastSample(p,l)
  const shape=useMemo(()=>{
    const points=Array.from({length:121},(_,i)=>sourceTime(p,l,start+i*span/120))
    let lo=Math.min(...points),hi=Math.max(...points)
    if(hi-lo<.1||l.remapOn){lo=0;hi=Math.max(hi,clipSeconds(p,l),.1)}
    const y=t=>round(54-46*clamp((t-lo)/(hi-lo),0,1),2)
    const path=points.map((v,i)=>(i?'L':'M')+(10+2*i)+' '+y(v)).join('')
    const ticks=[]
    for(let i=0;i<=120;i+=5){
      const v=points[i],speed=Math.abs(points[Math.min(120,i+1)]-points[Math.max(i-1,0)])*60*p.fps/span
      ticks.push({x:10+2*i,h:round(1+Math.min(8,3*speed),2)})
    }
    const keys=l.remapOn?(l.k.timeRemap||[]).filter(k=>k.f>=start&&k.f<=end):[]
    return {path,ticks,lo,hi,keys,y}
  },[l,p,start,span,end])
  if(start>end)return null
  const f=clamp(frame,start,end),px=10+240*(f-start)/span
  const py=shape.y(sourceTime(p,l,f))
  const editable=!!l.remapOn&&!l.locked&&(!l.expr?.timeRemap||l.exprDisabled?.timeRemap)
  const write=(at,t)=>{
    if(get().selected!==l.id)return
    update(clip=>putKey(clip,'timeRemap',at,round(clamp(t,0,max),5)),'mapping'+at)
  }
  function begin(e){
    if(e.button!==0)return
    const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top
    const frameAt=left=>Math.round(start+clamp((left/r.width*260-10)/240,0,1)*span)
    const sample=y=>shape.lo+clamp((54-y/r.height*70)/46,0,1)*(shape.hi-shape.lo)
    const handle=e.target.getAttribute('data-frame')
    const at=handle!==null?+handle:frameAt(x)
    const edit=editable&&(e.shiftKey||handle!==null)
    seek(at)
    drag(e,(dx,dy)=>{
      if(edit)write(at,sample(y+dy))
      else seek(frameAt(x+dx))
    },null,edit?'ns-resize':'ew-resize')
    if(edit&&handle===null)write(at,sample(y))
  }
  function key(e){
    const k=e.key
    if(k==='ArrowRight'||k==='ArrowLeft')seek(clamp(f+(k==='ArrowRight'?1:-1)*(e.shiftKey?10:1),start,end))
    else if(k==='Home'||k==='End')seek(k==='Home'?start:end)
    else if(editable&&(k==='ArrowUp'||k==='ArrowDown'))write(f,sourceTime(p,l,f)+(k==='ArrowUp'?1:-1)/p.fps)
    else return
    e.stopPropagation();e.preventDefault()
  }
  return <div className="timeMap" role="slider" tabIndex={0} aria-label="源时间曲线" aria-valuemin={start} aria-valuemax={end} aria-valuenow={f} aria-valuetext={'第 '+(f+1)+' 帧，源时间 '+sourceTime(p,l,f).toFixed(3)+' 秒'} onKeyDown={key}
    title={editable?'横拖定位，竖拖圆点改源时间，Shift + 单击添加关键帧':'横拖定位，左右键逐帧查看'}
    onPointerDown={begin}>
    <svg viewBox="0 0 260 70" preserveAspectRatio="none" aria-hidden="true">
      <path className="tmGrid" d="M10 8H250M10 31H250M10 54H250M70 8V54M130 8V54M190 8V54"/>
      {shape.ticks.map(t=><path key={t.x} d={'M'+t.x+' 65v-'+t.h} className="tmTick"/>)}
      <path d={shape.path} className="tmLine"/>
      {frame===f&&<><path d={'M'+px+' 2V68'} className="tmNow"/><circle cx={px} cy={py} r={3.3} className="tmCurrent"/></>}
      {shape.keys.length<200&&shape.keys.map(k=><g key={k.f} transform={'translate('+(10+240*(k.f-start)/span)+' '+shape.y(k.v)+')'}>
        <circle r="3" className={k.f===f?'tmCurrent':'tmDot'}/>
        <circle r="7" data-frame={k.f} fill="transparent" style={{cursor:editable?'ns-resize':'pointer'}}/>
      </g>)}
    </svg>
  </div>
}
