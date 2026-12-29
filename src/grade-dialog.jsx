import {tr,searchLabel,uiLanguage} from './locale/i18n.mjs'
import React,{useState,useMemo,useRef,useEffect} from 'react'
import {X,Check,Undo2,Redo2,Trash2,Save,Search,Blend,RotateCcw,ChevronDown,ChevronUp,Eye,EyeOff,SlidersHorizontal,ImagePlus} from 'lucide-react'
import {Button,Drop,Field,Section} from './ui.jsx'
import {patch,edit,toast,update,modal} from './state.mjs'
import {evaluate,value,visual,live,layer,setValue} from './project.mjs'
import {clamp} from './math.mjs'
import {parseCube} from './grade-lut.mjs'
import {neutralGrade,cleanGrade,gradeSections,sampledTone,hueDegrees,whitePoint,insertRangePoint} from './grade.mjs'
import {gradePresets,presetGroups} from './grade-presets.mjs'
import {personalGrades,storeGrade,removeGrade,writeCube} from './grade-library.mjs'
import {GradePreview} from './grade-preview.jsx'
import {GradeTools,GradeSlider} from './grade-widgets.jsx'

export function GradeEntry({l}){
  function remove(){
    update(t=>{
      delete t.grade;delete t.k.gradeMix;delete t.expr?.gradeMix;delete t.exprDisabled?.gradeMix
      t.gradeMix=100
    },'',{keySel:null,graphProp:''})
  }
  return l.grade?<Section name="调色" right={<div className="flex tight">
    <Button icon={l.grade.enabled?Eye:EyeOff} size={14} tip={l.grade.enabled?'旁路调色':'启用调色'} onClick={()=>update(t=>{t.grade.enabled=!t.grade.enabled})}/>
    <Button icon={Trash2} size={14} tip="移除调色" onClick={remove}/>
  </div>}>
    <Button kind="soft" icon={Blend} size={15} tip="编辑调色" className="ccEdit" onClick={()=>modal('grade')}>{l.grade.name}　·　编辑调色</Button>
    <Field l={l} prop="gradeMix" min={0} max={100} unit="%"/>
  </Section>:<Button kind="soft" icon={Blend} size={14} tip="打开调色面板" onClick={()=>modal('grade')}>调色面板</Button>
}
function history(x){
  return {past:[],future:[],at:0,key:'',item:x}
}
function useDraft(initial){
  const [h,set]=useState(()=>history(initial))
  function push(patch,key=''){
    set(h=>{
      const item={...h.item,modified:true,...patch},at=performance.now()
      const merge=key&&key===h.key&&at-h.at<700
      return {...h,item,at,key,future:[],past:merge?h.past:[...h.past,h.item].slice(-75)}
    })
  }
  function pop(redo=false){
    set(h=>{
      const from=redo?'future':'past',to=redo?'past':'future'
      if(!h[from].length)return h
      return {...h,key:'',item:h[from].at(-1),[from]:h[from].slice(0,-1),[to]:[...h[to],h.item]}
    })
  }
  return {draft:h.item,push,pop,dirty:h.item.modified,back:!!h.past.length,next:!!h.future.length}
}

function Library({base,engine,current,apply,items,group,select,onSave,onRemove}){
  const [query,filter]=useState(''),box=useRef()
  const choices=useMemo(()=>[...gradePresets,...items].filter(a=>query.trim()?searchLabel(a.name,query):a.group===group),[group,query,items])
  useEffect(()=>{
    if(!base||!engine.current)return
    const r=engine.current,els=Array.from(box.current.querySelectorAll('canvas')),image=base.thumbnail
    let i=0,req
    function paint(){
      if(r.disposed)return
      const w=Math.min(184,Math.max(38,Math.round(130*image.width/image.height))),h=Math.round(w*image.height/image.width)
      for(let j=0;j<2&&i<els.length;j++,i++){
        if(!els[i].isConnected)return
        try{r.gradePass().thumb(r,image,choices[i].grade,els[i],w,Math.min(360,h))}
        catch{els[i].getContext('2d').drawImage(image,0,0,els[i].width,els[i].height)}
      }
      if(i<els.length)req=requestAnimationFrame(paint)
    }
    req=requestAnimationFrame(paint)
    return()=>cancelAnimationFrame(req)
  },[choices,base])
  return <aside className="ccLibrary">
    <div className="ccCaption"><strong>调色预设</strong><button type="button" className="ccSavePreset" onClick={onSave} aria-label="保存调色预设"><Save size={13}/>保存预设</button></div>
    <label className="search"><Search size={14}/><input type="search" placeholder="查找预设" aria-label="搜索调色预设" value={query} onChange={e=>filter(e.target.value)}/></label>
    <div className="ccCategories">{presetGroups.map(name=><button type="button" aria-pressed={!query&&group===name} key={name} onClick={()=>{select(name);filter('')}}>{uiLanguage()==='en'&&name==='动画'?'Anime':name}</button>)}</div>
    <div className="ccGrid scroll" ref={box} key={group}>
      {choices.map(item=><div key={item.id} className="ccPreset">
        <button type="button" translate="no" title={item.group==='我的'?item.name:tr(item.name)} aria-label={tr('应用调色预设「')+(item.group==='我的'?item.name:tr(item.name))+tr('」')} aria-pressed={current===item.id} onClick={()=>apply(item)}>
          <canvas width="168" height="95" aria-hidden="true"/><span translate={item.group==='我的'?'no':undefined}>{item.name}</span>
        </button>
        {item.group==='我的'&&<Button className="ccRemove" size={12} icon={Trash2} tip={'删除调色预设「'+item.name+'」'} onClick={()=>onRemove(item)}/>}
      </div>)}
      {!choices.length&&<div className="ccEmpty">{query?'没有找到相关预设':'还没有个人预设。调好颜色后，点「保存预设」即可跨工程使用。'}</div>}
    </div>
  </aside>
}
const draftFrom=t=>({modified:false,grade:t.layer.grade?{...t.layer.grade,enabled:true}:neutralGrade(),target:t,mix:null,preset:''})
export function GradeDialog({s,m}){
  const {p}=s
  const targets=useMemo(()=>{
    const global={layer:layer(p,'adjust',0,{name:tr('全局调色')}),existing:false,label:'全合成 · 新建调整层'}
    return [global,...p.layers.flatMap((l,i)=>(visual(l)||l.type==='adjust')&&!l.locked&&!l.hidden?
      [{layer:l,existing:true,label:(i+1)+'  /  '+l.name}]:[])]
  },[p])
  const original=targets.find(t=>t.layer.id===(m.id||s.selected))||targets[0]
  const [first]=useState(()=>draftFrom(original))
  const {draft,push,pop,back,next,dirty}=useDraft(first)
  const {target,grade:g}=draft,l=target.layer
  const start=clamp(Math.round(s.frame),l.start,Math.min(l.end-1,p.frames-1))
  const [frame,move]=useState(start),[base,setBase]=useState(null),[section,go]=useState(0),[band,setBand]=useState(0)
  const [mode,setMode]=useState('after'),[mask,showMask]=useState(false),[picker,setPicker]=useState('')
  const [outline,toggleOutline]=useState(true),[focusPoint,focus]=useState(null)
  const [items,replace]=useState([]),[group,select]=useState('日常'),[name,setName]=useState('')
  const [msg,say]=useState(''),[busy,lock]=useState(false),[ask,confirm]=useState(null)
  const timer=useRef(),engine=useRef(null)
  const driven=!!l.expr?.gradeMix&&!l.exprDisabled?.gradeMix
  const mix=useMemo(()=>{
    const raw=driven?evaluate(l,frame,frame,p,p.layers.indexOf(l)+1).gradeMix:draft.mix??value(l,'gradeMix',frame)
    return Number.isFinite(raw)?clamp(raw,0,100):100
  },[driven,draft.mix,frame,p,l])
  function tell(text){
    clearTimeout(timer.current);say(text)
    timer.current=setTimeout(()=>say(''),3700)
  }
  useEffect(()=>{
    let live=true
    personalGrades().then(list=>{if(live)replace(list)}).catch(()=>tell('无法读取个人预设，当前调色仍可保存到工程。'))
    return()=>{live=false;clearTimeout(timer.current)}
  },[])
  function set(obj,group=''){
    push({grade:{...g,...obj}},group)
    if(mode==='before')setMode('after')
  }
  function reset(){
    push({grade:neutralGrade(),mix:100,preset:''});showMask(false);setPicker('')
  }
  function apply(item){
    push({grade:item.grade,preset:item.id,mix:item.mix??null})
    showMask(false);setMode('after');setPicker('')
  }
  function switchTarget(id){
    const next=targets.find(t=>t.layer.id===id)
    if(!next||next===target)return
    // Browsing targets should never move one layer's existing grade onto another layer.
    push(dirty?{target:next}:draftFrom(next))
    setPicker('');showMask(false)
    if(!live(next.layer,frame))move(clamp(frame,Math.max(0,next.layer.start),Math.min(next.layer.end-1,p.frames-1)))
    if(dirty)tell('当前调色将应用到「'+next.label+'」')
  }
  function take(rgb){
    if(!rgb)return
    const tone=sampledTone(rgb)
    if(picker.startsWith('ink')){
      const color='#'+rgb.map(c=>c.toString(16).padStart(2,'0')).join('')
      set({mapMix:g.mapMix||85,mapColors:g.mapColors.map((v,i)=>picker==='ink'+i?color:v)})
    }else if(picker.startsWith('relation')){
      const k=Number(picker.slice(8))
      if(k<3&&tone.sat<.04){tell('请选择颜色更鲜明的位置');return}
      const hi=Math.max(...rgb),lo=Math.min(...rgb)
      const x=k<3?tone.hue/360:k===3?tone.y:(hi-lo)/Math.max(1,255-Math.abs(hi+lo-255))
      const [points,index]=insertRangePoint(g.relations[k],x,k<3)
      set({relations:g.relations.map((row,i)=>k===i?points:row)})
      focus({index,k})
    }else if(picker==='white'){
      if(tone.y<.03||tone.y>.985){tell('请选择未过曝的白色或中性灰位置');return}
      set(whitePoint(rgb));tell('已按取样点校正白平衡')
    }else{
      if(tone.sat<.04){tell('请选择颜色更鲜明的位置');return}
      const distance=d=>Math.min(Math.abs(tone.hue-d),360-Math.abs(tone.hue-d))
      setBand(hueDegrees.indexOf(hueDegrees.reduce((a,b)=>distance(a)<distance(b)?a:b)))
      if(picker==='isolate'){set({isolate:true,keyHue:tone.hue});showMask(true)}
    }
    setPicker('')
  }
  async function load(file){
    if(!file)return
    lock(true)
    try{
      if(file.size>33554432||!file.name.toLowerCase().endsWith('.cube'))throw Error('请选择 32 MB 以内的 .cube 文件')
      const lut=parseCube(await file.text(),file.name)
      set({lut,lutMix:100,name:g.name==='自定义'?lut.name.slice(0,60):g.name})
      tell('已导入 '+lut.size+'³ LUT')
    }catch(e){tell(e.message)}finally{lock(false)}
  }
  async function save(){
    lock(true)
    try{if(await writeCube(engine.current,g,mix))tell('已导出 33³ LUT')}
    catch(e){tell(e.message)}finally{lock(false)}
  }
  async function persist(){
    lock(true)
    try{
      const item=await storeGrade(name,g,mix)
      replace([item,...items]);select('我的');push({grade:item.grade,preset:item.id})
      confirm(null);tell('调色预设已保存在本机')
    }catch(e){tell(e.message)}finally{lock(false)}
  }
  async function discard(item){
    try{
      await removeGrade(item.id)
      replace(items.filter(a=>a.id!==item.id));confirm(null);tell('已从个人预设中移除')
    }catch(e){tell(e.message)}
  }
  function close(){
    if(busy)return
    if(ask){confirm(null);return}
    if(picker){setPicker('');return}
    if(dirty)confirm({type:'exit'})
    else patch({modal:null})
  }
  function commit(){
    if(busy)return
    try{
      const grade=cleanGrade(g)
      const ok=edit(doc=>{
        const layer=target.existing?doc.layers.find(t=>t.id===l.id):structuredClone(l)
        if(!layer||layer.locked)return false
        if(!target.existing)doc.layers.unshift(layer)
        layer.grade=grade
        if(!driven&&draft.mix!=null)setValue(layer,'gradeMix',frame,mix,target.existing&&s.auto)
      },'',{frame,modal:null,selected:l.id,inspect:'效果',keySel:null,tool:'select',graph:null,graphProp:'',showHandles:false})
      if(!ok){tell('无法写入图层，请检查工程或锁定状态');return}
      toast('已应用到「'+l.name+'」')
    }catch(e){tell(e.message)}
  }
  useEffect(()=>{
    const key=e=>{
      if(ask||e.target.closest?.('input:not([type=range]),textarea,select'))return
      if((e.ctrlKey||e.metaKey)&&['KeyY','KeyZ'].includes(e.code)){
        e.preventDefault();pop(e.shiftKey||e.code==='KeyY')
      }
    }
    window.addEventListener('keydown',key);window.addEventListener('gradeExit',close)
    return()=>{window.removeEventListener('keydown',key);window.removeEventListener('gradeExit',close)}
  })
  const info=!live(l,frame)?'当前帧在图层范围外':!p.layers.some(t=>visual(t)&&live(t,frame))?'当前帧没有可见素材，可先为合成底色调色':''
  return <div className="ccStudio">
    <div className="ccTop">
      <div className="ccTitle"><Blend size={20}/><strong>调色</strong></div>
      <span className="ccFor">应用到</span>
      <Drop tip="调色目标" value={l.id} options={targets.map(t=>[t.layer.id,t.label])} onChange={switchTarget}/>
      <div className="spacer"/>
      <Button icon={Undo2} size={16} tip="撤销调色" disabled={!back} onClick={()=>pop()}/>
      <Button icon={Redo2} size={16} tip="重做调色" disabled={!next} onClick={()=>pop(true)}/>
      <Button icon={RotateCcw} size={14} tip="重置全部调色" onClick={reset}>重置</Button>
      <i className="sep"/>
      <Button onClick={()=>patch({modal:null})} disabled={busy}>取消</Button>
      <Button kind="solid" size={15} icon={Check} onClick={commit} disabled={busy||(!dirty&&!l.grade)}>应用调色</Button>
    </div>
    <div className="ccDesk" inert={!!ask||busy}>
      <Library key={items[0]?.id||'default'} {...{engine,base,items,group,select,apply}} current={draft.preset} onSave={()=>{setName(g.name==='自定义'?'':g.name);confirm({type:'save'})}} onRemove={item=>confirm({type:'delete',item})}/>
      <GradePreview {...{p,target,mix,frame,move,mode,setMode,picker,take,mask,engine,base,setBase,info,set}} draft={g} outline={section===7&&outline}/>
      <aside className="ccSettings">
        <div className="ccIntensity"><div className="ccCaption"><strong title={g.name}>{g.name}</strong><small>{driven?'强度由表达式控制':l.k.gradeMix?.length?'强度已有关键帧':'图层调色'}</small></div>
          <fieldset disabled={driven} title={driven?'在效果面板停用调色强度的表达式后可手动调节':undefined}>
            <GradeSlider label="强度" value={mix} min={0} max={100} initial={100} unit="%" onChange={v=>{push({mix:v},'mix');setMode(mode==='before'?'after':mode)}}/>
          </fieldset>
        </div>
        <div className="ccTabs">{[0,1,2,3,6,7,4,5].map(i=><button type="button" aria-pressed={i===section} key={i} onClick={()=>{go(i);showMask(false);setPicker('');if(i===7)setMode('after')}}>{gradeSections[i]}</button>)}</div>
        <GradeTools key={section} {...{section,g,set,base,band,setBand,picker,setPicker,showMask,mask,save,load,outline,toggleOutline,focusPoint}}/>
      </aside>
    </div>
    {ask&&<div className="ccCurtain">
      <div className="ccPrompt" role="alertdialog" aria-label={ask.type==='save'?'保存调色预设':ask.type==='delete'?'删除预设':'保留调色'}>
        <h3>{ask.type==='save'?'保存调色预设':ask.type==='delete'?'删除「'+ask.item.name+'」？':'应用当前调色后退出？'}</h3>
        {ask.type==='save'?<>
          <input type="text" aria-label="调色预设名称" placeholder="预设名称" maxLength={50} autoFocus value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&name.trim()&&!busy&&!e.nativeEvent.isComposing)persist()}}/>
          <p className="hint">保存调色参数、强度和查找表，其他工程也可使用。</p>
        </>:<p className="hint">{ask.type==='delete'?'已经调色的工程不会受到影响。':'尚未写入工程，可继续调整或放弃本次修改。'}</p>}
        <div className="flex">
          {ask.type==='exit'&&<Button onClick={()=>patch({modal:null})}>放弃修改</Button>}
          <div className="spacer"/><Button autoFocus={ask.type!=='save'} onClick={()=>confirm(null)}>{ask.type==='exit'?'继续调色':'取消'}</Button>
          <Button kind="solid" disabled={busy||ask.type==='save'&&!name.trim()} onClick={()=>ask.type==='save'?persist():ask.type==='exit'?commit():discard(ask.item)}>{ask.type==='save'?'保存':ask.type==='exit'?'应用':'删除'}</Button>
        </div>
      </div>
    </div>}
    {msg&&<div className="ccMessage" role="status">{msg}</div>}
  </div>
}
