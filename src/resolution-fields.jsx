import React,{useState} from 'react'
import {ArrowLeftRight,BookmarkPlus,Trash2,X,Check,Link2,Unlink2} from 'lucide-react'
import {Button,Row} from './ui.jsx'
import {sizeError,aspect,builtInSizes,loadSizes,writeSizes,MAX_EDGE} from './resolutions.mjs'
import './resolution-fields.css'

export function ResolutionFields({w,h,change,base,scope='',baseTitle='跟随合成'}){
  const [list,setList]=useState(loadSizes)
  const [active,select]=useState(null),[form,show]=useState(''),[name,setName]=useState(''),[msg,say]=useState('')
  const [ratio,lock]=useState(0)
  const id=w+'×'+h
  const equal=p=>p.w===w&&p.h===h
  const idx=list.findIndex(equal)
  const fallback=base&&equal(base)?'base':idx>=0?'saved'+idx:builtInSizes.some(([a,b])=>a===w&&b===h)?id:'custom'
  const value=active??fallback
  const curr=value.startsWith('saved')?list[Number(value.slice(5))]:null
  const warning=sizeError(w,h),dup=list.find(l=>l.name.toLowerCase()===name.trim().toLowerCase())
  function reset(){show('');say('')}
  function set(a,b,which='custom'){
    change(a,b)
    select(which);reset()
    if(ratio&&which!=='custom')lock(a/b)
  }
  function choose(v){
    if(v==='custom'){select(v);reset();return}
    if(v==='base'){set(base.w,base.h,v);return}
    if(v.startsWith('saved')){
      const r=list[Number(v.slice(5))]
      set(r.w,r.h,v);return
    }
    const [a,b]=v.split('×').map(Number)
    set(a,b,v)
  }
  function write(){
    if(form==='save'&&dup&&!equal(dup)){show('replace');return}
    const deleting=form==='delete'
    const item={name:name.trim(),w,h}
    try{
      const next=writeSizes(deleting?list.filter(i=>i!==curr):[item,...list.filter(i=>i!==dup)])
      setList(next);select(deleting?'custom':'saved0');show('')
      say(deleting?'已删除尺寸预设':'已保存到本机，可在其他工程复用')
    }catch{say('无法保存，请检查本机可用空间。')}
  }
  function dimension(width){
    const v=width?w:h
    return <label className="dimension"><span>{width?'宽':'高'}</span>
      <input type="number" inputMode="numeric" step="1" min="1" max={MAX_EDGE} aria-label={scope+(width?'宽度':'高度')} value={v}
        onFocus={e=>e.target.select()} onChange={e=>{
          const raw=e.target.value,n=raw===''?'':Number(raw)
          const linked=ratio&&Number.isFinite(n)&&n>0
          if(width)set(n,linked?Math.max(1,Math.round(n/ratio)):h)
          else set(linked?Math.max(1,Math.round(n*ratio)):w,n)
        }}/><small>px</small></label>
  }
  return <div className="resolutionFields">
    <Row title="尺寸预设">
      <label className="resolutionSelect">
        <select aria-label={scope+'尺寸预设'} value={value} onChange={e=>choose(e.target.value)}>
          {base&&<option value="base">{baseTitle}　{base.w} × {base.h}</option>}
          <option value="custom">自定义</option>
          {!!list.length&&<optgroup label="我的预设">{list.map((item,i)=><option translate="no" key={item.name} value={'saved'+i}>{item.name}　{item.w} × {item.h}</option>)}</optgroup>}
          <optgroup label="常用尺寸">{builtInSizes.map(([a,b,t])=><option key={a+'×'+b} value={a+'×'+b}>{a} × {b}　{t}</option>)}</optgroup>
        </select>
      </label>
      <Button icon={BookmarkPlus} tip="保存尺寸预设" size={14} disabled={!!warning} onClick={()=>{say('');setName(curr?.name||'');show(form==='save'?'':'save')}}>保存</Button>
      {curr&&<Button icon={Trash2} tip="删除尺寸预设" size={14} onClick={()=>{say('');show('delete')}}/>}
    </Row>
    <Row title="宽 × 高">
      {dimension(true)}
      <Button tip={ratio?'解除宽高比锁定':'锁定宽高比'} icon={ratio?Link2:Unlink2} active={!!ratio} size={14} disabled={!ratio&&!!warning} onClick={()=>lock(ratio?0:w/h)}/>
      {dimension(false)}
      <Button tip="交换宽高" icon={ArrowLeftRight} size={14} onClick={()=>{set(h,w);if(ratio)lock(1/ratio)}}/>
    </Row>
    {warning?<p className="dangerText">{warning}</p>:<div className="sizeMeta"><span>{aspect(w,h)}</span><span>{ratio?'已锁定比例':'宽高可独立设置'}</span></div>}
    {form&&<div className="sizeForm">
      {form==='save'?<input autoFocus className="textInput" aria-label="尺寸预设名称" maxLength={42} placeholder={'命名预设　'+id} value={name} onFocus={e=>e.target.select()}
        onChange={e=>setName(e.target.value)} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Enter'&&name.trim()){e.preventDefault();e.stopPropagation();write()}
          if(e.key==='Escape'){e.preventDefault();e.stopPropagation();reset()}
        }}/>:<span>{form==='delete'?'删除「'+curr.name+'」？':'覆盖「'+dup.name+'」的 '+dup.w+' × '+dup.h+'？'}</span>}
      <Button kind="soft" icon={Check} size={13} disabled={form!=='delete'&&(!name.trim()||!!warning)} onClick={write}>{form==='delete'?'确认删除':form==='replace'?'确认覆盖':'保存预设'}</Button>
      <Button tip="收起预设编辑" icon={X} size={13} onClick={reset}/>
    </div>}
    {msg&&<p role="status" className="sizeFeedback">{msg}</p>}
  </div>
}
