import {copyCurve,pasteCurve,openSelectedCurve} from './curve-actions.mjs'
import {modelLabel} from './model-keymap.mjs'
import {Music2,ClipboardPaste,Library,BookmarkPlus} from 'lucide-react'
import {commandLabel} from './keymap.mjs'
import React,{useEffect,useLayoutEffect,useRef} from 'react'
import {Diamond,Square,Hourglass,ChartSpline,Gauge,Copy,Trash2,Check} from 'lucide-react'
import {get,patch,useStudio,modal} from './state.mjs'
import {modes,modeOf,isPath} from './keyframes.mjs'
import {keyAt,changeMode,copyKeys,deleteKeys,graphFor} from './key-actions.mjs'
import {clamp} from './math.mjs'
export function KeyMenu(){
  const s=useStudio(),m=s.keyMenu,ref=useRef()
  const close=()=>patch({keyMenu:null})
  useLayoutEffect(()=>{
    const el=ref.current
    if(!el)return
    const {width,height}=el.getBoundingClientRect()
    el.style.left=clamp(m.x,6,window.innerWidth-width-6)+'px'
    el.style.top=clamp(m.y,6,window.innerHeight-height-6)+'px'
    el.querySelector('button')?.focus({preventScroll:true})
  },[m])
  useEffect(()=>{
    if(!m)return
    const outside=e=>{if(!ref.current?.contains(e.target))close()}
    const key=e=>{
      if(e.key==='Escape'){e.stopPropagation();close()}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();e.stopPropagation()
        const buttons=[...ref.current.querySelectorAll('button')]
        buttons[(buttons.indexOf(document.activeElement)+buttons.length+(e.key==='ArrowDown'?1:-1))%buttons.length].focus()
      }
    }
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('keydown',key,true)
    window.addEventListener('blur',close)
    return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',key,true);window.removeEventListener('blur',close)}
  },[m])
  if(!m||!s.keySel)return null
  const shortcut=id=>s.modeling?modelLabel(id):commandLabel(id)
  const selected=s.keySelection.map(r=>keyAt(s.p,r)).filter(Boolean)
  return <div className="menu keyMenu" role="menu" aria-label="关键帧菜单" ref={ref} onContextMenu={e=>e.preventDefault()}>
    <div className="keyMenuTitle">关键帧 <small>{selected.length} 个已选</small></div>
    {Object.entries(modes).map(([k,v])=>{
      const Icon={linear:Diamond,hold:Square,ease:Hourglass}[k]
      const on=selected.every(a=>modeOf(a)===k)
      return <button role="menuitemradio" aria-checked={on} aria-label={v} key={k} onClick={()=>changeMode(k)}>
        <Icon size={15}/><span>{v}</span>{k==='ease'&&<kbd>{s.modeling?modelLabel('ease'):commandLabel('ease',true)}</kbd>}{on&&<Check size={14}/>}
      </button>
    })}
    {!isPath(s.keySel.prop)&&<><hr/>
      <button role="menuitem" onClick={()=>graphFor('speed')}><Gauge size={15}/>速度曲线</button>
      <button role="menuitem" onClick={()=>graphFor('value')}><ChartSpline size={15}/>值曲线</button>
      <button role="menuitem" onClick={copyCurve}><Copy size={15}/>复制曲线<kbd>{shortcut('copyCurve')}</kbd></button>
      <button role="menuitem" onClick={()=>pasteCurve()}><ClipboardPaste size={15}/>粘贴曲线<kbd>{shortcut('pasteCurve')}</kbd></button>
      <button role="menuitem" onClick={()=>openSelectedCurve(true)}><BookmarkPlus size={15}/>保存为曲线预设</button>
      <button role="menuitem" onClick={()=>openSelectedCurve()}><Library size={15}/>自定义曲线<kbd>{shortcut('curvePanel')}</kbd></button>
    </>}
    <hr/>
    <button role="menuitem" onClick={()=>{close();modal('music',{page:'keys'})}}><Music2 size={15}/>音乐联动</button>
    <button role="menuitem" onClick={copyKeys}><Copy size={15}/>复制关键帧<kbd>{s.modeling?modelLabel('copy'):commandLabel('copy',true)}</kbd></button>
    <button role="menuitem" onClick={deleteKeys}><Trash2 size={15}/>删除关键帧<kbd>{s.modeling?modelLabel('remove'):commandLabel('remove',true)}</kbd></button>
  </div>
}
