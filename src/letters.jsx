import React,{useMemo,useState} from 'react'
import {Diamond,ChevronLeft,ChevronRight,Type,RotateCcw,ListChecks,ArrowRightToLine} from 'lucide-react'
import {Section,Row,Button,NumberField,ColorField,Drop} from './ui.jsx'
import {get,pause,update,toast} from './state.mjs'
import {id} from './project.mjs'
import {tr} from './locale/i18n.mjs'
import {letterLabels,letterList,letterValue,changeLetters,toggleLetters,clearLetters,cascade,letterTimes,hex,rgb} from './letters.mjs'

export function LettersPanel({l,s}){
  return <Section name="逐字动画" initial={false} icon={Type}>
    <LetterFields l={l} s={s}/>
  </Section>
}
function LetterFields({l,s}){
  const chars=useMemo(()=>letterList(l.text),[l.text])
  const [selection,pick]=useState([0]),[page,flip]=useState(0),[step,delay]=useState(2),[span,duration]=useState(10)
  const [style,mode]=useState('lift'),f=s.frame,per=64,offset=Math.max(0,Math.min(Math.ceil(chars.length/per)-1,page))*per
  const indices=selection.filter(i=>i<chars.length)
  if(!indices.length&&chars.length)indices.push(0)
  const lead=indices.at(-1),timing=letterTimes(l,indices)
  if(!chars.length)return <p className="hint">先在文字内容里输入一行字。</p>
  const extra={keySel:null,expanded:{...s.expanded,[l.id]:true}}
  const change=(field,v,axis)=>{
    pause()
    update(t=>changeLetters(t,indices,field,get().frame,get().auto,id,v,axis),'letters:'+field+':'+lead)
  }
  const toggle=field=>{
    pause()
    update(t=>toggleLetters(t,indices,field,f,id),'',extra)
  }
  const read=field=>letterValue(l,lead,field,f)
  const ctrl=(field,children)=>{
    const on=indices.every(i=>l.k[l.letterIds?.[i]+'_'+field]?.some(k=>k.f===f))
    const animated=indices.some(i=>l.k[l.letterIds?.[i]+'_'+field]?.length)
    return <Row key={field} title={letterLabels[field]} className="letterField">
      {children}
      <button className={'diamond '+(on?'keyed':animated?'animated':'')} type="button" data-letter-key={field} aria-label={tr('逐字动画')+' · '+tr(letterLabels[field])+' ◇'} aria-pressed={on} title={on?'删除当前关键帧':'添加关键帧'} onClick={()=>toggle(field)}><Diamond size={12} fill={on?'currentColor':'none'}/></button>
    </Row>
  }
  const choose=(i,e)=>{
    if(e.shiftKey){
      const a=indices[0],d=a<=i?1:-1
      pick(Array.from({length:Math.abs(a-i)+1},(_,n)=>a+n*d))
    }else if(e.ctrlKey||e.metaKey)pick(indices.includes(i)?indices.length>1?indices.filter(n=>n!==i):indices:[...indices,i])
    else pick([i])
  }
  const generate=()=>{
    pause()
    if(!update(t=>cascade(t,indices,f,step,span,style,id),'',extra))toast('图层剩余时长不足，请前移播放头或缩短逐字间隔')
  }
  return <div className="v31 letterBox">
    <div className="v31Bar">
      <span>{indices.length} / {chars.length}</span>
      {chars.length>per&&<>
        <Button icon={ChevronLeft} tip="上一组字" disabled={!offset} onClick={()=>flip(offset/per-1)}/>
        <Button icon={ChevronRight} tip="下一组字" disabled={offset+per>=chars.length} onClick={()=>flip(offset/per+1)}/>
      </>}
      <span className="spacer"/>
      <Button icon={ListChecks} size={14} tip="选中全部文字" onClick={()=>pick(chars.map((_,i)=>i))}>全选</Button>
      <Button icon={RotateCcw} size={14} tip="重置选中的字和对应关键帧" onClick={()=>update(t=>clearLetters(t,indices),'',{keySel:null})}/>
    </div>
    <div className="letterStrip" role="group" aria-label="选择文字" title="Shift 连选，Ctrl 多选">
      {chars.slice(offset,offset+per).map((ch,j)=>{
        const i=offset+j
        return <button key={i} aria-label={String(i+1)+' · '+(ch.trim()||tr('空格'))} translate="no" title={String(i+1)+' · '+ch} data-letter={i}
          aria-pressed={indices.includes(i)} className={l.letterIds?.[i]?'hasDetail':''} onClick={e=>choose(i,e)}>{ch.trim()||'␣'}</button>
      })}
    </div>
    {ctrl('pos',['X','Y'].map((a,i)=><NumberField key={a} aria-label={a} n={read('pos')[i]} label={a} tip={'单字位置 '+a} step={.5} min={-8192} max={8192} onChange={v=>change('pos',v,i)}/>))}
    {[['turn','°',-36000,36000,1],['zoom','%',0,2000,1],['alpha','%',0,100,1],['soft','px',0,100,.2]].map(([field,unit,min,max,step])=>ctrl(field,
      <NumberField n={read(field)} tip={tr('逐字动画')+' · '+tr(letterLabels[field])} {...{unit,min,max,step}} onChange={v=>change(field,v)}/>))}
    {ctrl('tint',<ColorField tip="单字颜色" color={hex(read('tint'))} onChange={v=>change('tint',rgb(v))}/>)}
    {timing.tracks.length>0&&<Row title="首帧"><NumberField n={timing.first} min={Math.min(timing.first,l.start)} max={Math.max(timing.first,l.end-1-timing.last+timing.first)}
      step={1} precision={0} tip="整体移动所选字的关键帧" unit="帧" onChange={v=>update(t=>{
        const {tracks,first}=letterTimes(t,indices)
        for(const keys of tracks)for(const k of keys)k.f+=v-first
      },'letter-time',{keySel:null})}/></Row>}
    <details className="v31Fold">
      <summary>按顺序入场</summary>
      <Row title="动效"><Drop tip="逐字入场方式" value={style} options={{lift:'上浮',turn:'翻转',focus:'聚焦',cut:'放大落印',fade:'淡入'}} onChange={mode}/></Row>
      <Row title="间隔"><NumberField n={step} min={0} max={600} step={1} unit="帧" precision={0} tip="逐字间隔" onChange={delay}/></Row>
      <Row title="时长"><NumberField n={span} min={1} max={3600} step={1} unit="帧" precision={0} tip="单字时长" onChange={duration}/></Row>
      <Button kind="soft" icon={ArrowRightToLine} onClick={generate}>从当前帧生成</Button>
    </details>
  </div>
}
