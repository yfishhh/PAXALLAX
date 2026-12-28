import React,{useState,useLayoutEffect,useRef} from 'react'
import {takeSurface,parkSurface,unparkSurface,availableSurface} from './display-surface.mjs'
import {RefreshCw,Info} from 'lucide-react'
import {Button} from './ui.jsx'
import {Renderer} from './renderer.mjs'
import {sourceOf} from './media.mjs'
import {exitReview} from './review-actions.mjs'
import {pause,get,flushDraft,patch,toast,setNativeLive} from './state.mjs'
import {frameCache} from './frame-cache.mjs'
import {reportCrash} from './crash.mjs'

export function CameraSurface({canvas,label}){
  const host=useRef(null)
  useLayoutEffect(()=>{
    const el=takeSurface()
    // Size the display before submitting any shaders. Resizing a WebGL canvas
    // while programs are in flight can force the UI to wait for the driver.
    const s=get()
    if(s.nativeLive&&s.viewLayout==='1'&&s.view==='camera'&&!s.review){
      if(el.width!==s.p.width)el.width=s.p.width
      if(el.height!==s.p.height)el.height=s.p.height
    }
    el.id='composition'
    host.current.appendChild(el)
    canvas.current=el
    return ()=>{if(canvas.current===el)canvas.current=null;el.remove()}
  },[canvas])
  useLayoutEffect(()=>{canvas.current?.setAttribute('aria-label',label)},[canvas,label])
  return <span ref={host} style={{display:'contents'}}/>
}

// Each canvas owns its GL resources. Moving between single/split viewports
// can mount a new DOM canvas while keeping the parent React component alive.
export function usePreviewEngine(canvas,placement='single'){
  const firstSurface=useRef(null)
  const engine=useRef(null),lastReport=useRef(''),activeError=useRef('')
  const [linked,relayout]=useState(0),[waiting,wait]=useState(false)
  const [error,setError]=useState(''),[lost,setLost]=useState(false),[version,change]=useState(0)
  function restart(low=false){
    frameCache.clear()
    if(low){
      const s=get()
      if(s.nativeLive&&s.review)patch({review:{...s.review,previewScale:.5}})
      else{
        if(s.nativeLive)setNativeLive(false,.5)
        patch({quality:.5,adaptive:true})
      }
    }
    change(x=>x+1)
  }
  function failed(e,notify=true){
    const text=e?.message||String(e)||'预览初始化失败'
    activeError.current=text
    setError(text)
    if(!notify||engine.current?.gl.isContextLost()||lastReport.current===text)return
    lastReport.current=text
    pause()
    reportCrash({error:Error('WebGL · '+text),kind:'预览渲染中断'},{actions:[['降低精度并重试',()=>restart(true)]]})
  }
  function success(){
    if(firstSurface.current){
      firstSurface.current.setAttribute('aria-busy','false')
      firstSurface.current=null
    }
    if(activeError.current){activeError.current='';setError('')}
    lastReport.current=''
  }
  useLayoutEffect(()=>{
    const el=canvas.current
    if(!el)return
    let timer,delay,scheduled,renderer,disposed=false,invalidated=false
    unparkSurface(el)
    el.setAttribute('aria-busy','true');firstSurface.current=el
    setLost(false);wait(false)
    function lose(event){
      event.preventDefault()
      if(disposed)return
      invalidated=true
      el.setAttribute('aria-busy','true')
      clearTimeout(delay);cancelAnimationFrame(scheduled)
      if(engine.current)engine.current.disposed=true
      pause();exitReview();frameCache.deviceLost(engine.current?.gl)
      setLost(true);setError('图形设备中断，正在等待恢复…')
      if(get().dirty)flushDraft()
      clearTimeout(timer)
      timer=setTimeout(()=>{
        if(!disposed)reportCrash({error:Error('WebGL 图形设备没有自动恢复'),kind:'预览渲染中断'},{actions:[['重建预览',()=>restart(!get().nativeLive)]]})
      },4000)
    }
    function restored(){
      clearTimeout(timer)
      if(disposed)return
      setLost(false);setError('')
      change(x=>x+1)
      toast('图形设备已恢复，正在重建当前帧')
    }
    el.addEventListener('webglcontextlost',lose)
    el.addEventListener('webglcontextrestored',restored)
    try{
      renderer=new Renderer(el,sourceOf)
      setError('')
      // LINK_STATUS can synchronously wait for a graphics driver. Ask only
      // for completion, then let the ordinary draw validate the link.
      const links=[renderer.plane,renderer.blend,renderer.mesh]
      const pending=()=>links.some(p=>!p.ready())
      if(!pending())engine.current=renderer
      else{
        renderer.gl.flush()
        delay=setTimeout(()=>{if(!disposed&&!invalidated)wait(true)},140)
        const poll=()=>{
          if(disposed||invalidated||renderer.gl.isContextLost())return
          try{
            if(pending()){scheduled=requestAnimationFrame(poll);return}
            clearTimeout(delay)
            engine.current=renderer
            wait(false);relayout(n=>n+1)
          }catch(e){clearTimeout(delay);wait(false);failed(e)}
        }
        scheduled=requestAnimationFrame(poll)
      }
    }catch(e){failed(e)}
    return()=>{
      disposed=true
      clearTimeout(delay);cancelAnimationFrame(scheduled)
      clearTimeout(timer)
      el.removeEventListener('webglcontextlost',lose)
      el.removeEventListener('webglcontextrestored',restored)
      const active=renderer
      firstSurface.current=null
      engine.current=null
      if(active&&!invalidated){
        if(el.id==='composition'&&!activeError.current)try{parkSurface(el,active.gl)}catch{}
        try{active.dispose()}catch{}
        // Don't leave one full rendering context alive per workspace switch.
        queueMicrotask(()=>{if(!el.isConnected&&!availableSurface(el))try{active.gl.getExtension('WEBGL_lose_context')?.loseContext()}catch{}})
      }
    }
  },[version,placement])
  const alert=error&&<div className="errorStage" role="alert" onPointerDown={e=>e.stopPropagation()}>
    <strong>{lost?'预览设备暂时离线':'预览已暂停'}</strong>
    <span>{error}</span>
    <div className="flex">
      <Button kind="soft" icon={Info} onClick={()=>reportCrash({kind:'预览渲染中断',error:Error('WebGL · '+error)})}>错误详情</Button>
      <Button kind="solid" icon={RefreshCw} onClick={()=>restart()}>重建预览</Button>
    </div>
  </div>
  const busy=waiting&&!get().loading&&<span className="loading" role="status">正在准备画面…</span>
  return {engine,error,key:version,version:version+'-'+linked,alert:alert||busy,lost,failed,success}
}

