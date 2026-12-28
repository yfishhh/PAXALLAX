import React,{useRef,useEffect} from 'react'
import {sourceTime} from './project.mjs'
import {resources} from './media.mjs'
import {drawMotionFrame} from './tracking.mjs'
import {clamp} from './math.mjs'

// All motion tools display the same transformed plate used by the solver.
export function MotionFrame({p,l,frame,style,painted,fail,active,still=false}){
  const view=useRef(null),decoder=useRef(null),url=resources.get(l.asset)?.url
  const scale=Math.min(1.4,1780/Math.max(p.width,p.height)),size={width:Math.max(1,Math.round(p.width*scale)),height:Math.max(1,Math.round(p.height*scale))}
  useEffect(()=>{
    if(!active||!url)return
    const v=document.createElement('video')
    v.muted=true;v.playsInline=true;v.crossOrigin='anonymous';v.preload='auto'
    decoder.current=v;v.src=url
    return ()=>{v.pause();v.removeAttribute('src');v.load();decoder.current=null}
  },[url,active])
  useEffect(()=>{
    const v=decoder.current,canvas=view.current
    if(!active||!v||!canvas)return
    let done=false
    const onError=()=>fail('无法显示这一帧，请确认源视频能正常播放，或在素材库重新链接。')
    function refresh(){
      if(v.readyState<1||done)return
      const time=clamp(sourceTime(p,l,frame)+.0005,0,Math.max(0,v.duration-.001))
      if(Math.abs(v.currentTime-time)>.0001){v.currentTime=time;return}
      if(v.seeking||v.readyState<2)return
      try{
        drawMotionFrame(canvas.getContext('2d'),v,p,l,frame)
        done=true;canvas.dataset.frame=String(frame);painted?.(frame)
      }catch{onError()}
    }
    for(const type of ['loadedmetadata','loadeddata','seeked','canplay'])v.addEventListener(type,refresh)
    v.addEventListener('error',onError)
    refresh()
    return ()=>{
      for(const type of ['loadedmetadata','loadeddata','seeked','canplay'])v.removeEventListener(type,refresh)
      v.removeEventListener('error',onError)
    }
  },[url,p,l,frame,active])
  return <canvas className={still?"trackStill":"planeSource"} aria-label={still?"素材起始帧":"平面跟踪视频帧"} style={style} ref={view} {...size}/>
}
