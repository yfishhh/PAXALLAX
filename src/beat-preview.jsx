import React,{useLayoutEffect,useState,useRef,useEffect,memo} from 'react'
import {Play,Pause,ZoomIn,ZoomOut,Maximize,SkipBack,SkipForward} from 'lucide-react'
import {Button} from './ui.jsx'
import {clamp,timecode} from './math.mjs'
import {BeatAudition} from './beat-audition.mjs'

const atFrame=(plan,t)=>clamp(Math.round(t*plan.fps),plan.first,plan.last-1)
const drawStrip=(el,plan,data,marks,lo,hi)=>{
  const {width:w,height:h}=el.getBoundingClientRect()
  if(!w||!h)return
  const s=getComputedStyle(el),ink=k=>s.getPropertyValue('--n'+k).trim()
  const dpr=Math.min(2,window.devicePixelRatio||1)
  el.width=Math.round(w*dpr);el.height=Math.round(h*dpr)
  const g=el.getContext('2d')
  g.scale(dpr,dpr)
  const {wave,hz}=data
  const x=t=>w*(t-lo)/(hi-lo)
  const center=.48*h
  const gap=Math.max(1,Math.ceil((hi-lo)*100/w))
  const tick=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,3600,10800].find(d=>d*w/(hi-lo)>=56)||gap
  g.fillStyle=ink(8);g.fillRect(0,center,w,1)
  g.font='11px Consolas, monospace'
  for(let t=Math.ceil(lo/tick-1e-7)*tick;t<hi;t+=tick){
    const px=Math.round(x(t)),sec=Math.round(t*10)/10
    g.fillStyle=ink(7);g.fillRect(px,17,1,h-24)
    g.fillStyle=ink(18)
    const value=sec>=60?Math.floor(sec/60)+'∶'+String(Math.floor(sec%60)).padStart(2,'0'):sec+'s'
    if(px+g.measureText(value).width+5<w)g.fillText(value,px+4,13)
  }
  let max=.002
  for(let j=0;j<wave.length;j++)if(wave[j]>max)max=wave[j]
  g.fillStyle=s.getPropertyValue('--beatWave').trim()||ink(14)
  for(let i=0;i<w;i+=2){
    const from=lo+(hi-lo)*i/w,to=lo+(hi-lo)*(i+2)/w
    const k0=Math.max(0,Math.floor((from-plan.start)*hz)),k1=Math.min(wave.length,Math.ceil((to-plan.start)*hz))
    let v=0
    for(let j=k0;j<k1;j++)if(wave[j]>v)v=wave[j]
    const r=Math.max(.45,Math.sqrt(v/max)*(h*.34-2))
    g.fillRect(i,center-r,1.34,2*r)
  }
  const slots=new Map()
  for(const m of marks){
    const t=m.f/plan.fps
    if(t<lo-1e-7||t>=hi)continue
    const u=Math.round(clamp(x(t),3,w-4)),k=Math.round(u/4)
    if(m.accent||!slots.has(k))slots.set(k,{u,accent:m.accent})
  }
  for(const {u,accent} of slots.values()){
    g.fillStyle=accent?ink(23):ink(18)
    g.fillRect(u,accent?20:h-24,1,accent?h-34:10)
    g.beginPath()
    if(accent){
      g.moveTo(u+.5,h-15);g.lineTo(u+5,h-10);g.lineTo(u+.5,h-5);g.lineTo(u-4,h-10)
    }else g.arc(u+.5,h-10,2.3,0,Math.PI*2)
    g.fill()
  }
}
const Strip=memo(function Strip({plan,data,marks,lo,hi}){
  const ref=useRef(null)
  useLayoutEffect(()=>{
    const draw=()=>drawStrip(ref.current,plan,data,marks,lo,hi)
    const watch=new ResizeObserver(draw)
    watch.observe(ref.current);draw()
    return ()=>watch.disconnect()
  },[plan,data,marks,lo,hi])
  return <canvas ref={ref} aria-hidden="true"/>
})
export function BeatPreview({plan,data,marks,scan,initial}){
  const {fps,first,last}=plan
  const [t,setTime]=useState(initial>=first&&initial<last?Math.max(plan.start,initial/fps):plan.start)
  const [playing,setPlaying]=useState(false),[error,setError]=useState(''),[zoom,setZoom]=useState(1)
  const ref=useRef(),frame=atFrame(plan,t)
  function stop(){
    ref.current?.stop();ref.current=null;setPlaying(false)
  }
  useEffect(()=>()=>ref.current?.stop(),[])
  function toggle(){
    if(playing){stop();return}
    setError('');setPlaying(true)
    const audio=ref.current=new BeatAudition(scan,plan,setTime,e=>{
      if(e)setError('无法试听，请检查音频设备或重新链接素材。')
      else setTime(plan.start)
      setPlaying(false);ref.current=null
    })
    audio.play(t>=plan.end-.01?plan.start:t)
  }
  const go=f=>{stop();setTime(clamp(f/fps,plan.start,plan.end-.000001))}
  const prev=marks.findLast(m=>m.f<frame),next=marks.find(m=>m.f>frame)
  const maxZoom=Math.max(1,Math.min(2048,plan.seconds/1.25))
  const left=first/fps,right=last/fps,span=(right-left)/zoom
  const lo=zoom<=1?left:clamp(left+span*Math.floor((t-left)/span),left,right-span)
  const hi=lo+span,cursor=clamp((t-lo)/span*100,0,100)
  const tc=timecode(frame,fps)
  return <div className="beatPreview">
    <div className="beatPlot">
      <Strip {...{plan,data,marks,lo,hi}}/>
      <div className="beatNeedle" style={{left:cursor+'%'}}/>
      <input type="range" min={Math.round(lo*fps)} max={Math.min(last-1,Math.round(hi*fps))} step="1"
        value={frame} aria-valuetext={tc} aria-label="试听位置" onChange={e=>go(+e.target.value)}
        onKeyDown={e=>{
          if(e.key===' '){e.preventDefault();if(!e.repeat)toggle()}
          if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
            e.preventDefault()
            go(e.key==='Home'?first:e.key==='End'?last-1:clamp(frame+(e.key==='ArrowLeft'?-1:1),first,last-1))
          }
        }}/>
    </div>
    <div className="beatTransport">
      <Button icon={SkipBack} size={14} tip="上一踩点" disabled={!prev} onClick={()=>go(prev.f)}/>
      <Button icon={playing?Pause:Play} size={15} tip={playing?'暂停试听':'试听音轨'} active={playing} onClick={toggle}/>
      <Button icon={SkipForward} size={14} tip="下一踩点" disabled={!next} onClick={()=>go(next.f)}/>
      <output aria-live="off">{tc}</output>
      <span className="spacer"/>
      <Button icon={ZoomOut} size={15} tip="缩小波形" disabled={zoom<=1} onClick={()=>setZoom(Math.max(1,zoom/2))}/>
      <Button icon={ZoomIn} size={15} tip="放大波形" disabled={zoom>=maxZoom} onClick={()=>setZoom(Math.min(maxZoom,zoom*2))}/>
      <Button icon={Maximize} size={14} tip="完整波形" disabled={zoom===1} onClick={()=>setZoom(1)}/>
    </div>
    {error&&<p className="beatIssue" role="alert">{error}</p>}
  </div>
}

