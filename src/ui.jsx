import {trackOf} from './keyframes.mjs'
import {flushSync} from 'react-dom'
import {bindingTip,commandLabel} from './keymap.mjs'
import React,{useRef,useState,useEffect} from 'react'
import {Layers,Route,ChevronDown,ChevronRight,Type,Image,Film,Music2,Video,Scan,SlidersHorizontal,Shapes,Sparkles,Diamond,Check,ChevronLeft,LockKeyhole,Link2,Unlink2,Lightbulb,Box} from 'lucide-react'
import {clamp,round} from './math.mjs'
import {get,patch,pause,seek,breakGroup,param,toggle,assign,update,useFieldLayer} from './state.mjs'
import {names,value,isSplitScale,ensureSplitScale,setValue,toggleKey} from './project.mjs'
export const icons={comp:Layers,text:Type,image:Image,video:Film,audio:Music2,camera:Video,null:Scan,adjust:SlidersHorizontal,shape:Shapes,particles:Sparkles,light:Lightbulb,model:Box}
export function Icon({type,size=15,...rest}){
  const Comp=icons[type]||Scan
  return <Comp size={size} {...rest}/>
}
export function Button({icon:I,tip,children,active=false,kind='',size=16,className='',onClick,command,title:explicit,...attrs}){
  const fixed=get().modeling,label=fixed?tip:bindingTip(tip)
  const key=!fixed&&command?commandLabel(command):''
  const title=(explicit?fixed?explicit:bindingTip(explicit):label)||''
  return <button type="button" title={key?title+' ('+key+')':title||undefined} aria-label={label} aria-pressed={active||undefined} className={['btn',kind,active?'active':'',!children?'icon':'',className].join(' ')} onClick={onClick} {...attrs}>
    {I&&<I size={size} aria-hidden="true"/>} {children}
  </button>
}
export function Tabs({items,current,onChange,className=''}){
  return <div className={'tabs '+className}>{items.map((label,i)=><button key={label} className={label===current?'on':''} aria-pressed={label===current} onClick={()=>onChange(label)}><span title={label}>{compactLabel(label)}</span></button>)}</div>
}
export function Drop({options,value,onChange,tip,style,className='',rawLabels=false,...attrs}){
  const items=Array.isArray(options)?options.map(s=>Array.isArray(s)?s:[s,s]):Object.entries(options)
  const [opened,open]=useState(false)
  // A closed layer/font selector needs just its current item. Populate
  // the native menu before the first pointer, keyboard or focus action.
  const long=!opened&&items.length>96&&(attrs['data-property']||tip==='轨道遮罩'||tip==='字体'||attrs['data-matte-source']!=null)
  const choices=long?[items.find(([v])=>String(v)===String(value))||items[0]]:items
  return <label className={'drop '+className} style={style} title={tip}
    onPointerDownCapture={long?()=>flushSync(()=>open(true)):undefined}
    onFocusCapture={long?()=>open(true):undefined} onKeyDownCapture={long?()=>flushSync(()=>open(true)):undefined}>
    <select value={value} aria-label={tip} onChange={e=>{onChange(e.target.value);e.target.blur()}} {...attrs}>
      {choices.map(([v,label,raw])=><option translate={raw||rawLabels||v&&(attrs["data-matte-source"]!=null||['parent','target','lightTarget'].includes(attrs["data-property"]))?'no':undefined} key={v} value={v}>{label}</option>)}
    </select><ChevronDown size={12}/>
  </label>
}
export function Section({name,children,initial=true,right,icon:I,onToggle}){
  const [open,set]=useState(initial)
  return <section className="group">
    <div className="sectionHead"><button className="groupTitle" aria-expanded={open} onClick={()=>{set(!open);onToggle?.(!open)}}>{open?<ChevronDown size={13}/>:<ChevronRight size={13}/>} {I&&<I size={14}/>}{name}</button>{right}</div>
    {open&&<div className="sectionBody">{children}</div>}
  </section>
}
export function Switch({checked,onChange,label,disabled=false}){
  return <button className={'switch'+(checked?' on':'')} role="switch" disabled={disabled} onClick={()=>onChange(!checked)} title={label} aria-label={label} aria-checked={!!checked}><span/></button>
}
export function CheckBox({checked,onChange,children,disabled}){
  return <button type="button" role="checkbox" disabled={disabled} className={'checkbox'+(checked?' on':'')} aria-checked={checked} onClick={()=>onChange(!checked)}><span>{checked&&<Check size={12}/>}</span>{children}</button>
}
export function Row({title,children,className=''}){return <div className={'row '+className}><span title={typeof title==='string'?title:undefined}>{compactLabel(title)}</span><div>{children}</div></div>}
export function drag(e,move,end,cursor='ew-resize',atRefresh=false){
  if(e.button!==0&&e.button!==1)return
  e.preventDefault();e.stopPropagation();breakGroup()
  const x=e.clientX,y=e.clientY
  const prev=document.body.style.cursor
  document.body.style.cursor=cursor
  document.body.classList.add('dragging')
  let last=null,raf=0
  const apply=ev=>move(ev.clientX-x,ev.clientY-y,ev)
  const flush=()=>{const ev=last;last=null;raf=0;if(ev)apply(ev)}
  const onMove=ev=>{
    if(e.pointerId!=null&&ev.pointerId!=null&&ev.pointerId!==e.pointerId)return
    if(!atRefresh)return apply(ev)
    last=ev
    if(!raf)raf=requestAnimationFrame(flush)
  }
  const onUp=ev=>{
    if(e.pointerId!=null&&ev.pointerId!=null&&ev.pointerId!==e.pointerId)return
    if(raf){cancelAnimationFrame(raf);flush()}
    document.body.style.cursor=prev
    document.body.classList.remove('dragging')
    window.removeEventListener('pointermove',onMove);window.removeEventListener('pointerup',onUp);window.removeEventListener('pointercancel',onUp);window.removeEventListener('blur',onUp)
    breakGroup();end?.(ev)
  }
  window.addEventListener('pointermove',onMove);window.addEventListener('pointerup',onUp);window.addEventListener('pointercancel',onUp);window.addEventListener('blur',onUp)
}
export function NumberField({n,onChange,min=-100000,max=100000,step=1,unit='',tip,label='',disabled=false,precision=2,className='',reset,commitOnRelease=false,mixed=false}){
  const [editing,set]=useState(false),ref=useRef(null),[draft,showDraft]=useState(null)
  function change(v){if(Number.isFinite(v))onChange(round(clamp(v,min,max),precision))}
  function start(e){
    if(disabled||e.button!==0)return
    let moved=false,pending=n
    drag(e,(dx,dy,ev)=>{
      if(Math.abs(dx)>2||moved){
        moved=true;pending=n+dx*step*(ev.shiftKey?10:ev.altKey?.1:1)
        if(commitOnRelease)showDraft(clamp(pending,min,max));else change(pending)
      }
    },()=>{if(!moved)set(true);else if(commitOnRelease){showDraft(null);change(pending)}})
  }
  useEffect(()=>{if(editing)ref.current?.select()},[editing])
  const shown=Number.isFinite(n)?round(draft??n,precision):0
  return editing?<input ref={ref} className={'num editing '+className} type="text" aria-label={tip} placeholder={mixed?'—':undefined} defaultValue={mixed?'':shown} onBlur={e=>{
    if(e.target.value.trim()!=='')change(Number(e.target.value));set(false);breakGroup()
  }} onKeyDown={e=>{if(e.nativeEvent.isComposing||e.keyCode===229)return
    if(e.key==='Enter')e.target.blur();if(e.key==='Escape'){e.target.value=mixed?'':String(n);e.target.blur()}
    if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.target.value=String(round(clamp((mixed&&e.target.value===''?n:Number(e.target.value))+(e.key==='ArrowUp'?1:-1)*step*(e.shiftKey?10:1),min,max),precision))}
  }}/>:<button className={'num '+className} title={(tip||'数值')+' · 拖动调整，单击输入，Shift 加速，Alt 精调'} aria-label={tip} onPointerDown={start} disabled={disabled} onClick={e=>{if(e.detail===0)set(true)}} onContextMenu={e=>{if(reset!=null){e.preventDefault();change(reset)}}}>
    {label&&<i>{label}</i>}<b>{mixed&&draft==null?'—':shown}</b><small>{unit}</small>
  </button>
}
export function ColorField({color,onChange,tip}){
  return <label className="colorbox" title={tip}><span style={{background:color}}></span><input aria-label={tip} type="color" value={color} onChange={e=>onChange(e.target.value)}/><em>{color.toUpperCase()}</em></label>
}
export function KeyButton({l,prop,label}){
  const track=prop==='position'||prop==='poi'||prop==='spread'?prop:prop
  const keys=l.k[track]||[],on=keys.some(k=>k.f===get().frame),hasExpr=Boolean(l.expr?.[track])
  return <button type="button" className={'diamond '+(on?'keyed':keys.length?'animated':'')+(hasExpr?' exprOn':'')} data-parameter={prop} title={(on?'删除':'添加')+(label||names[prop]||'')+'关键帧 · Alt+单击编辑表达式'} aria-label={(on?'删除':'添加')+(label||names[prop]||'')+'关键帧'} onClick={e=>{if(e.altKey){e.stopPropagation();pause();patch({inspect:'动效',exprProp:track});return}toggle(prop)}}><Diamond size={12} fill={on?'currentColor':'none'}/></button>
}
export function Field(props){
  const clock=props.l.k[trackOf(props.prop)]?.length||props.l.expr?.[props.prop]?get().frame:null
  return <FieldControl {...props} clock={clock}/>
}
const FieldControl=React.memo(function FieldControl({l:source,prop,label,min,max,step,unit,reset,precision,animated=true}){
  const l=useFieldLayer(source,prop)
  const x=label||names[prop]||prop,f=get().frame,keys=l.k[prop],hasExpr=animated&&Boolean(l.expr?.[prop])
  const n=animated?value(l,prop,f):l[prop]
  const goto=dir=>{
    const k=(dir<0?keys.slice().reverse():keys).find(k=>dir*(k.f-f)>0)
    if(k){pause();seek(k.f);patch({keySel:{id:l.id,prop,f:k.f}})}
  }
  return <div className="field">
    <span title={x}>{x}</span>
    <div className="fieldValue">
      {hasExpr&&<button type="button" className="exprBadge" title={'表达式: '+l.expr[prop]} onClick={()=>{pause();patch({inspect:'动效',exprProp:prop})}}>ƒ</button>}
      {keys?.length>0&&<button title="上一个关键帧" className="prev" onClick={()=>goto(-1)}><ChevronLeft size={11}/></button>}
      <NumberField n={n} onChange={v=>{pause();animated?param(prop,v,prop,true):assign({[prop]:v},prop)}} tip={x} {...{min,max,step,unit,reset,precision}}/>
      {keys?.length>0&&<button title="下一个关键帧" className="prev" onClick={()=>goto(1)}><ChevronRight size={11}/></button>}
      {animated&&<KeyButton l={l} prop={prop} label={x}/>}
    </div>
  </div>
})
export function TemplateIcon({size=25}){
  return <img width={size} height={size} alt="" src="./icon.png" draggable={false}/>
}


import {vectors} from './keyframes.mjs'
export function VectorField({l,prop='position'}){
  const s=get(),keys=l.k[prop]||[],label=names[prop],hasExpr=Boolean(l.expr?.[prop])
  function goto(d){
    const k=(d===1?keys:[...keys].reverse()).find(k=>d*(k.f-s.frame)>0)
    if(k){seek(k.f);patch({keySel:{id:l.id,prop,f:k.f}})}
  }
  return <div className="vectorField">
    <div className="field">
      <span>{label}<small>{l.three?'XYZ':'XY'}</small></span>
      <div className="fieldValue"><div className="spacer"/>
        {hasExpr&&<button type="button" className="exprBadge" title={'表达式: '+l.expr[prop]} onClick={()=>{pause();patch({inspect:'动效',exprProp:prop})}}>ƒ</button>}
        {prop==='position'&&keys.length>1&&<Button icon={Route} size={13} tip="显示运动路径" active={s.pathView} onClick={()=>{pause();patch({pathView:!s.pathView,tool:'select',view:!s.pathView&&l.type==='camera'?'top':s.view,showHandles:true})}}/>}
        {keys.length>0&&<><button title="上一个关键帧" className="prev" onClick={()=>goto(-1)}><ChevronLeft size={12}/></button>
          <button className="openTrack" title="在时间轴中展开关键帧" onClick={()=>patch({expanded:{...s.expanded,[l.id]:true},graphProp:prop,graph:null})}>{keys.length} 帧</button>
          <button title="下一个关键帧" className="prev" onClick={()=>goto(1)}><ChevronRight size={12}/></button></>}
        <KeyButton l={l} prop={prop}/>
      </div>
    </div>
    <div className="vectorInputs">{vectors[prop].slice(0,l.three?3:2).map((axis,i)=>
      <NumberField key={axis} className={'axis'+i} n={value(l,axis,s.frame)} label={'XYZ'[i]} tip={label+' '+'XYZ'[i]} min={prop==='spread'?0:-100000} step={1} onChange={v=>{pause();param(axis,v,prop+axis)}}/>
    )}</div>
  </div>
}

export function ScaleField({l}){
  const s=get(),f=s.frame,linked=l.scaleLink!==false,split=isSplitScale(l)
  function toggleLink(){
    pause()
    update(target=>{
      if(target.scaleLink!==false){ensureSplitScale(target);target.scaleLink=false}
      else target.scaleLink=true
    },'scaleLink')
  }
  if(!linked){
    return <div className="scaleBlock">
      <div className="field scaleHead">
        <span>缩放<small>独立 XY</small></span>
        <div className="fieldValue"><div className="spacer"/>
          <Button icon={Unlink2} size={13} className="scaleLinkBtn" tip="独立 X / Y 缩放 · 点击锁定当前比例" onClick={toggleLink}>锁比例</Button>
        </div>
      </div>
      <Field l={l} prop="scaleX" label="缩放 X" unit="%" min={.01} max={10000} step={.5} reset={100}/>
      <Field l={l} prop="scaleY" label="缩放 Y" unit="%" min={.01} max={10000} step={.5} reset={100}/>
    </div>
  }
  if(!split){
    const val=value(l,'scale',f),keys=l.k.scale||[],hasExpr=Boolean(l.expr?.scale)
    const goto=dir=>{
      const k=(dir<0?keys.slice().reverse():keys).find(k=>dir*(k.f-f)>0)
      if(k){pause();seek(k.f);patch({keySel:{id:l.id,prop:'scale',f:k.f}})}
    }
    return <div className="vectorField scaleBlock">
      <div className="field">
        <span>缩放<small>等比</small></span>
        <div className="fieldValue"><div className="spacer"/>
          {hasExpr&&<button type="button" className="exprBadge" title={'表达式: '+l.expr.scale} onClick={()=>{pause();patch({inspect:'动效',exprProp:'scale'})}}>ƒ</button>}
          <Button icon={Link2} size={13} active className="scaleLinkBtn" tip="等比缩放已锁定 · 点击切换为单独缩放 X 或 Y" onClick={toggleLink}/>
          {keys.length>0&&<><button title="上一个关键帧" className="prev" onClick={()=>goto(-1)}><ChevronLeft size={11}/></button>
            <button title="下一个关键帧" className="prev" onClick={()=>goto(1)}><ChevronRight size={11}/></button></>}
          <KeyButton l={l} prop="scale" label="缩放"/>
        </div>
      </div>
      <div className="vectorInputs">
        <NumberField className="axis0" n={val} label="X" unit="%" tip="缩放" min={.01} max={10000} step={.5} reset={100} onChange={v=>{pause();param('scale',v,'scale')}}/>
        <NumberField className="axis1" n={val} label="Y" unit="%" tip="缩放 Y" min={.01} max={10000} step={.5} reset={100} onChange={v=>{pause();param('scale',v,'scale')}}/>
      </div>
    </div>
  }
  const vx=value(l,'scaleX',f),vy=value(l,'scaleY',f)
  const kx=l.k.scaleX||[],ky=l.k.scaleY||[]
  const on=kx.some(k=>k.f===f)||ky.some(k=>k.f===f),any=kx.length>0||ky.length>0
  const hasExpr=Boolean(l.expr?.scaleX||l.expr?.scaleY)
  const changeLinked=(axis,next)=>{
    pause()
    const cur=axis==='x'?vx:vy,ratio=next/Math.max(.01,cur)
    update(target=>{
      ensureSplitScale(target)
      if(axis==='x'){
        setValue(target,'scaleX',f,next,s.auto)
        setValue(target,'scaleY',f,round(clamp(vy*ratio,.01,10000),2),s.auto)
      }else{
        setValue(target,'scaleY',f,next,s.auto)
        setValue(target,'scaleX',f,round(clamp(vx*ratio,.01,10000),2),s.auto)
      }
    },'scaleXY')
  }
  return <div className="vectorField scaleBlock">
    <div className="field">
      <span>缩放<small>锁比例</small></span>
      <div className="fieldValue"><div className="spacer"/>
        {hasExpr&&<button type="button" className="exprBadge" title="编辑缩放表达式" onClick={()=>{pause();patch({inspect:'动效',exprProp:l.expr?.scaleX?'scaleX':'scaleY'})}}>ƒ</button>}
        {Math.abs(vx-vy)>.01&&<button type="button" className="ratioReset" title="将 Y 同步为 X，恢复 1:1 比例" onClick={()=>{pause();update(t=>{setValue(t,'scaleY',f,vx,s.auto)},'scale1to1')}}>1:1</button>}
        <Button icon={Link2} size={13} active className="scaleLinkBtn" tip="固定比例缩放 · 点击解除锁定单独调 X / Y" onClick={toggleLink}/>
        <button type="button" className={'diamond '+(on?'keyed':any?'animated':'')+(hasExpr?' exprOn':'')} title={(on?'删除':'添加')+'缩放关键帧 · Alt+单击编辑表达式'} aria-label={(on?'删除':'添加')+'缩放关键帧'} onClick={e=>{
          pause()
          if(e.altKey){patch({inspect:'动效',exprProp:'scaleX'});return}
          update(t=>{
            ensureSplitScale(t)
            if(on){
              if(t.k.scaleX?.some(k=>k.f===f))toggleKey(t,'scaleX',f)
              if(t.k.scaleY?.some(k=>k.f===f))toggleKey(t,'scaleY',f)
            }else{
              if(!t.k.scaleX?.some(k=>k.f===f))toggleKey(t,'scaleX',f)
              if(!t.k.scaleY?.some(k=>k.f===f))toggleKey(t,'scaleY',f)
            }
          },'',{expanded:{...s.expanded,[l.id]:true}})
        }}><Diamond size={12} fill={on?'currentColor':'none'}/></button>
      </div>
    </div>
    <div className="vectorInputs">
      <NumberField className="axis0" n={vx} label="X" unit="%" tip="缩放" min={.01} max={10000} step={.5} reset={100} onChange={v=>changeLinked('x',v)}/>
      <NumberField className="axis1" n={vy} label="Y" unit="%" tip="缩放 Y" min={.01} max={10000} step={.5} reset={100} onChange={v=>changeLinked('y',v)}/>
    </div>
  </div>
}
