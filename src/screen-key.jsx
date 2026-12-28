import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Pipette,Wand2} from 'lucide-react'
import {Button,Row,ColorField} from './ui.jsx'
import {keyColors,keySpec,dominantScreen,samplePlate} from './screen-key.mjs'
import {sourceTime,layer,empty,value} from './project.mjs'
import {addFx,fxKey} from './catalog.mjs'
import {Renderer} from './renderer.mjs'
import {resources} from './media.mjs'
import {get,toast,pause,update} from './state.mjs'
import {clamp} from './math.mjs'

let renderer,subject
function drawKey(raw,dst,fx,params,mask){
  const ctx=dst.getContext('2d',{willReadFrequently:true}),{width,height}=raw
  dst.width=width;dst.height=height
  if(!mask){ctx.drawImage(raw,0,0);return}
  // Reuse one small context. The alpha proof never becomes an export option.
  subject=raw
  if(!renderer||renderer.gl.isContextLost())renderer=new Renderer(document.createElement('canvas'),()=>subject)
  const p={...empty(),width,height},plate=layer(p,'image',0,{asset:'keyProof',w:width,h:height,three:false})
  addFx(plate,'screenKey',params,fx.colors)
  p.layers=[plate]
  try{
    renderer.render(p,0,{width,height,transparent:true})
    ctx.drawImage(renderer.canvas,0,0)
    const matte=ctx.getImageData(0,0,width,height),pixels=matte.data
    for(let i=0;i<pixels.length;i+=4){
      pixels[i]=pixels[i+1]=pixels[i+2]=pixels[i+3];pixels[i+3]=255
    }
    ctx.putImageData(matte,0,0)
  }finally{subject=null}
}
function KeySample({l,fx,color,change,s}){
  const view=useRef(null),plate=useRef(null),[revision,refresh]=useState(0),[point,hover]=useState(null)
  const [mask,show]=useState(false),[error,warn]=useState(''),[ready,setReady]=useState(false)
  const url=resources.get(l.asset)?.url,frame=s.frame,playing=s.playing||s.ramBuilding||s.working
  const video=l.type==='video',decoder=useRef(null)
  const time=video?sourceTime(s.p,l,frame):0
  useEffect(()=>{
    if(!video||!url)return
    const v=document.createElement('video')
    v.muted=true;v.crossOrigin='anonymous';v.playsInline=true;v.preload='metadata'
    v.src=url;decoder.current=v
    return()=>{v.pause();v.removeAttribute('src');v.load();decoder.current=null}
  },[url,video])
  useEffect(()=>{
    if(playing)return
    const src=video?decoder.current:resources.get(l.asset)?.el
    if(!src){warn('请先重新链接素材。');return}
    warn('')
    let ended=false
    const fail=()=>{warn('暂时无法读取原片，请选用颜色按钮。');setReady(false)}
    const read=()=>{
      if(ended)return
      if(video){
        if(src.readyState<1)return
        const t=clamp(time+.0005,0,Math.max(0,src.duration-.001))
        if(Math.abs(t-src.currentTime)>.0001){src.currentTime=t;return}
        if(src.seeking||src.readyState<2)return
      }
      try{
        const base=plate.current??=document.createElement('canvas')
        const ratio=Math.min(512/l.w,300/l.h,1)
        const w=base.width=Math.max(1,Math.round(l.w*ratio)),h=base.height=Math.max(1,Math.round(l.h*ratio))
        const ctx=base.getContext('2d',{willReadFrequently:true})
        ctx.setTransform(l.mirrorX?-1:1,0,0,l.mirrorY?-1:1,l.mirrorX?w:0,l.mirrorY?h:0)
        ctx.drawImage(src,0,0,w,h)
        ended=true;setReady(true);refresh(r=>r+1)
      }catch{fail()}
    }
    setReady(false)
    for(const name of ['loadedmetadata','loadeddata','seeked','canplay'])src.addEventListener(name,read)
    src.addEventListener('error',fail)
    read()
    return()=>{
      for(const name of ['loadedmetadata','loadeddata','seeked','canplay'])src.removeEventListener(name,read)
      src.removeEventListener('error',fail)
    }
  },[url,video,time,playing,l.asset,l.mirrorX,l.mirrorY,l.w,l.h])
  const args=keySpec[2].map((_,i)=>value(l,fxKey(fx,i),frame)),signature=args.join('|')
  useLayoutEffect(()=>{
    if(!ready||playing||!view.current||!plate.current)return
    try{drawKey(plate.current,view.current,fx,args,mask)}
    catch{warn('遮罩预览不可用，可以在合成视图检查结果。');show(false)}
  },[ready,playing,revision,mask,color,signature])
  function auto(){
    const el=plate.current
    if(!el||!ready)return
    const {width:w,height:h}=el
    const picked=dominantScreen(el.getContext('2d').getImageData(0,0,w,h).data,w,h)
    if(picked)change(picked)
    else toast('没有检测到一致的底色，请在原片上单击取色')
  }
  function coords(e){
    const r=view.current.getBoundingClientRect()
    return [clamp((e.clientX-r.x)/r.width,0,1),clamp((e.clientY-r.y)/r.height,0,1)]
  }
  function pick(pos){
    if(!ready||playing)return
    const c=samplePlate(plate.current,...pos)
    if(c)change(c)
    else toast('这里已经透明，请选择带有颜色的区域')
  }
  function key(e){
    const k=e.shiftKey?10:1
    const step={ArrowLeft:[-k,0],ArrowRight:[k,0],ArrowUp:[0,-k],ArrowDown:[0,k]}[e.key]
    if(!step||!ready)return
    e.stopPropagation();e.preventDefault()
    hover((point||[.5,.5]).map((v,i)=>clamp(v+step[i]/(i?plate.current.height:plate.current.width),0,1)))
  }
  return <>
    <div className="keySampleModes">
      <Button kind="soft" size={14} icon={Pipette} active={!mask} aria-pressed={!mask} onClick={()=>show(false)}>原片取色</Button>
      <Button kind="soft" active={mask} aria-pressed={mask} onClick={()=>show(true)}>遮罩预览</Button>
      <Button kind="soft" size={14} icon={Wand2} disabled={!ready||playing} tip="识别当前帧底色" onClick={auto}>识别</Button>
    </div>
    <div className="keySample">
      <button type="button" disabled={!ready||playing||mask} className="keySampleView" aria-label="单击原片取色" title="单击取色，或用方向键移动后按 Enter" onKeyDown={key}
        onClick={e=>pick(e.detail?coords(e):point||[.5,.5])} onPointerMove={e=>hover(coords(e))} onFocus={()=>hover(v=>v||[.5,.5])} onBlur={()=>hover(null)} onPointerLeave={()=>hover(null)}>
        <canvas ref={view} width="290" height="146"/>
        {point&&!mask&&!playing&&<i style={{left:point[0]*100+'%',top:point[1]*100+'%'}}/>}
      </button>
      {playing&&<span>暂停后更新取样</span>}
    </div>
    <small>{error||(mask?'白色保留，黑色透明，灰色半透明。':'在原片中点选幕布底色。方向键可微调取样点。')}</small>
  </>
}
export function ScreenKey({l,fx,s}){
  const color=fx.colors[0]
  function change(c){
    if(get().selected!==l.id||l.locked)return
    pause()
    update(item=>{
      const effect=item.fx.find(v=>v.id===fx.id)
      if(!effect)return false
      effect.colors[0]=c;effect.enabled=true
    })
  }
  return <div className="keyWorkbench">
    <div className="keyPresets" role="group" aria-label="快速去幕">
      {keyColors.map(([name,c])=><button type="button" key={name} aria-pressed={color===c} onClick={()=>change(c)}>{name}</button>)}
    </div>
    <Row title="幕布底色"><ColorField color={color} tip="自定义幕布颜色" onChange={change}/></Row>
    {['video','image'].includes(l.type)&&<KeySample {...{l,fx,color,change,s}}/>}
  </div>
}
