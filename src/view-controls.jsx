import React,{useRef,useLayoutEffect,useState} from 'react'
import {createPortal} from 'react-dom'
import {ChevronDown,Scan,RotateCcw} from 'lucide-react'
import {Button,Drop,Switch,Row} from './ui.jsx'
import {clamp} from './math.mjs'
import {patch,updateGuides} from './state.mjs'
export function ViewControls({s}){
  const holder=useRef(),card=useRef(),trigger=useRef()
  const [open,set]=useState(false)
  const change=(k,v)=>updateGuides({...s.guides,[k]:v},true)
  useLayoutEffect(()=>{
    if(!open)return
    const position=()=>{
      if(!holder.current||!card.current)return
      const rect=holder.current.getBoundingClientRect(),panel=card.current
      panel.style.left=clamp(rect.right-panel.offsetWidth,8,innerWidth-panel.offsetWidth-8)+'px'
      panel.style.top=clamp(rect.bottom+8,8,innerHeight-panel.offsetHeight-8)+'px'
    }
    position()
    const close=e=>{if(!card.current?.contains(e.target)&&!holder.current?.contains(e.target))set(false)}
    const key=e=>{
      if(e.key==='Escape'){
        e.preventDefault();e.stopImmediatePropagation()
        set(false);trigger.current?.focus()
      }
    }
    window.addEventListener('resize',position)
    window.addEventListener('pointerdown',close,true)
    window.addEventListener('keydown',key,true)
    window.addEventListener('focusin',close,true)
    return ()=>{
      window.removeEventListener('resize',position)
      window.removeEventListener('pointerdown',close,true)
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('focusin',close,true)
    }
  },[open])
  return <div className="overlayTools" ref={holder}>
    <Button tip="显示图层控制框 (Ctrl+Shift+H)" icon={Scan} active={s.showHandles} onClick={()=>patch({showHandles:!s.showHandles,handlesHidden:s.showHandles})}/>
    <button type="button" ref={trigger} aria-label="辅助显示选项" title="辅助显示选项" aria-expanded={open}
      onClick={e=>{const next=!open;set(next);if(next&&e.detail===0)requestAnimationFrame(()=>card.current?.querySelector('select')?.focus())}}>
      <ChevronDown size={13}/></button>
    {open&&createPortal(<div className="viewControls" ref={card} role="group" aria-label="辅助显示">
      <header>辅助显示<Button icon={RotateCcw} size={13} tip="复位辅助显示" onClick={()=>updateGuides({},true)}/></header>
      <Row title="灯光"><Drop tip="灯光辅助线" options={{auto:'只展开选中灯光',selected:'只显示选中灯光',all:'显示全部光束',none:'隐藏灯光标记'}} value={s.guides.lights} onChange={v=>change('lights',v)}/></Row>
      <Row title="地面网格"><Drop tip="地面网格" options={{space:'仅空间透视图',all:'包括摄像机视图',none:'不显示'}} value={s.guides.grid} onChange={v=>change('grid',v)}/></Row>
      {[['bounds','模型边框'],['frustum','摄像机视锥'],['activeOnly','仅活动视口显示拖柄']].map(([k,t])=>
        <label key={k} className="viewChoice"><span>{t}</span><Switch checked={s.guides[k]} label={t} onChange={v=>change(k,v)}/></label>)}
      <p>辅助线仅用于编辑，不会导出。</p>
    </div>,document.body)}
  </div>
}

