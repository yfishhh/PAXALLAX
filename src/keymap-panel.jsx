import {searchLabel} from './locale/i18n.mjs'
import React,{useState,useEffect,useRef} from 'react'
import {Keyboard,Search,RotateCcw,X,ArrowLeftRight,Check} from 'lucide-react'
import {Button,Drop} from './ui.jsx'
import {get,patch} from './state.mjs'
import {keyText,eventKey,keyError} from './keymap.mjs'
import * as composition from './keymap.mjs'
import {modelCommands,modelGroups,modelDefaults,currentModelKeys,setModelKeys,modelConflicts,validModelMap} from './model-keymap.mjs'
import './keymap-panel.css'

export function KeymapPanel({done}){
  const [models,switchWorkspace]=useState(!!get().modeling)
  const {commands,commandGroups,defaults,currentKeys,setKeys}=models?{commands:modelCommands,commandGroups:modelGroups,defaults:modelDefaults,currentKeys:currentModelKeys,setKeys:setModelKeys}:composition
  const [map,show]=useState(currentKeys),[group,filter]=useState('全部'),[q,search]=useState('')
  const [record,listen]=useState(''),[pending,confirm]=useState(null),[msg,say]=useState('')
  const capture=commands.find(c=>c.id===record)
  const ref=useRef(null)
  const changed=commands.filter(c=>c.key!==map[c.id])
  const view=group==='已修改'?changed:group==='全部'?commands:commands.filter(c=>c.group===group)
  const rows=view.filter(c=>searchLabel([c.group,c.name,map[c.id],keyText(map[c.id]),c.key].join(' '),q))
  function stop(){
    confirm(null);listen('');say('')
  }
  function save(next,text){
    try{
      setKeys(next)
      show(currentKeys());stop();say(text)
      patch({keymapRevision:(get().keymapRevision||0)+1})
    }catch{say('按键没有保存，请检查本机存储空间或重试。')}
  }
  function bind(c,key){
    listen('')
    const conflict=models?modelConflicts(map,c,key)[0]:composition.bindingFor(map,key)
    if(models&&conflict&&!validModelMap({...map,[c.id]:key,[conflict.id]:map[c.id]})){
      say('该按键在多个建模模式下有冲突。请先解除冲突的绑定，或换一个按键。');return
    }
    if(conflict&&conflict.id!==c.id){confirm({c,key,conflict});say('');return}
    save({...map,[c.id]:key},c.name+'　'+keyText(key))
  }
  useEffect(()=>{
    if(!capture&&!pending)return
    const key=e=>{
      if(e.isComposing||e.keyCode===229)return
      if(e.key==='Escape'){e.stopImmediatePropagation();e.preventDefault();stop();return}
      if(!capture)return
      if(e.key==='Tab'){stop();return}
      e.stopImmediatePropagation();e.preventDefault()
      if(e.repeat)return
      if(e.metaKey){say('系统键无法录入，请改用 Ctrl、Alt 或 Shift。');return}
      const k=eventKey(e)
      if(!k)return
      const error=keyError(k)
      if(error){say(error);return}
      bind(capture,k)
    }
    const blur=()=>{if(capture)stop()}
    window.addEventListener('keydown',key,true)
    window.addEventListener('blur',blur)
    return ()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('blur',blur)}
  },[capture,pending,map])
  useEffect(()=>{if(ref.current)ref.current.scrollTop=0},[q,group])
  const resetAll=()=>save({...defaults},'已恢复全部默认按键')
  return <section className="keymapPanel" aria-label="按键绑定" onPointerDownCapture={e=>{
    if(capture&&!e.target.closest('.keyCapture'))stop()
  }}>
    <div className="keyFilters">
      <label><Search size={15}/><input type="search" aria-label="搜索按键绑定" placeholder="搜索功能或按键" value={q} onChange={e=>{search(e.target.value);stop()}}/></label>
      <Drop tip="按键工作区" options={['合成','建模']} value={models?'建模':'合成'} onChange={v=>{
        stop();filter('全部');search('');switchWorkspace(v==='建模');show(v==='建模'?currentModelKeys():composition.currentKeys())
        if(ref.current)ref.current.scrollTop=0
      }}/>
      <Drop tip="按键分类" options={['全部','已修改',...commandGroups]} value={group} onChange={v=>{filter(v);stop()}}/>
    </div>
    <div className="keyFeedback" role="status">
      {pending?.all?<><span>恢复当前工作区的默认按键？将清除 {changed.length} 项更改。</span><Button kind="solid" onClick={resetAll}>确认恢复</Button><Button onClick={stop}>取消</Button></>:pending?<>
        <span><strong>{keyText(pending.key)}</strong> 正用于「{pending.conflict.name}」。确认后{map[pending.c.id]?'互换两个操作的按键':'将解除原绑定'}。</span>
        <Button kind="solid" size={13} icon={map[pending.c.id]?ArrowLeftRight:Check} onClick={()=>{
          const {c,conflict,key}=pending
          save({...map,[c.id]:key,[conflict.id]:map[c.id]},c.name+'　'+keyText(key))
        }}>{map[pending.c.id]?'交换按键':'改绑到此项'}</Button>
        <Button onClick={stop}>取消</Button></>:<span>{msg||(capture?'正在录入「'+capture.name+'」，请按新组合键。Esc 取消。':models?'建模按键独立保存。场景、网格、骨骼可分别使用同一按键。':'单击按键即可修改。切换到「建模」可设置模型工具。')}</span>}
    </div>
    <div className="keyRows" ref={ref}>
      {rows.map(c=><div key={c.id} className={'keyCommand'+(record===c.id?' recording':'')}>
        <div><span>{c.name}</span>{map[c.id]!==c.key?<small>默认 {keyText(c.key)}</small>:<small>{c.group}</small>}</div>
        <button type="button" className="keyCapture" aria-pressed={record===c.id} aria-label={'绑定'+c.name}
          onClick={()=>{stop();listen(record===c.id?'':c.id)}}>
          {record===c.id?<><Keyboard size={14}/> 请按键</>:map[c.id]?keyText(map[c.id]).split('+').map(k=><kbd key={k}>{k}</kbd>):<span>未绑定</span>}
        </button>
        <Button tip={'解除绑定 '+c.name} disabled={!map[c.id]} size={14} icon={X} onClick={()=>bind(c,'')}/>
        <Button tip={'恢复默认 '+c.name} disabled={map[c.id]===c.key} size={14} icon={RotateCcw} onClick={()=>bind(c,c.key)}/>
      </div>)}
      {!rows.length&&<p className="hint">{group==='已修改'&&!changed.length?'目前都在使用默认按键。':'没有匹配的操作。'}</p>}
    </div>
    <div className="modalFoot"><Button icon={RotateCcw} kind="soft" disabled={!changed.length} onClick={()=>{stop();confirm({all:true})}}>恢复默认按键</Button>
      <span>{rows.length} 项　已修改 {changed.length} 项</span><div className="spacer"/><Button kind="solid" onClick={done}>完成</Button>
    </div>
  </section>
}
