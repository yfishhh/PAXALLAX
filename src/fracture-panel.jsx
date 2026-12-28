import React,{useState} from 'react'
import {ArrowUpRight,ArrowRight,ArrowLeft,Crosshair,RotateCcw,Shuffle,Diamond,Play,Pause,Orbit,Hand,Focus} from 'lucide-react'
import {get,assign,update,patch,param,toggle,pause,play,seek,toast,breakGroup} from './state.mjs'
import {setValue} from './project.mjs'
import {clamp,round} from './math.mjs'
import {Button,Field,Row,Section,VectorField,ColorField,NumberField,Switch,drag} from './ui.jsx'
import {enterModels} from './components.jsx'
import {fractureFields} from './fracture-spec.mjs'
import {fractureSpan} from './fracture.mjs'
import {fractureWindow,setFractureKeys,stepFracture} from './fracture-edit.mjs'
import {modelTip} from './model-keymap.mjs'
import {useModelKeys} from './model-keys.jsx'
import './fracture.css'

export function openFracture(l){
  if(l?.type!=='model'||l.locked)return
  pause()
  if(!get().modeling)enterModels()
  patch({modelScene:false,openRig:null,openFracture:l.id,graph:null,keySel:null,graphProp:'breakProgress',tool:'select'})
}
function change(data,group){pause();assign(data,group)}
function ProgressField({l,prop}){
  const [label,reset,min,max]=fractureFields[prop]
  return <Field {...{l,prop,label,reset,min,max}} step={prop==='breakSpin'?1:.5} unit={prop==='breakSpin'?'°':'%'}/>
}
function Enable({l,changeTool}){
  return <Switch label="启用模型破碎" checked={l.breakOn} onChange={v=>{change({breakOn:v});if(!v)changeTool?.('orbit')}}/>
}
export function FractureEntry({l}){
  return <Section name="模型破碎" right={<Enable l={l}/>}>
    {l.breakOn&&<ProgressField l={l} prop="breakProgress"/>}
    <Button className="fractureEntry" kind="soft" icon={ArrowUpRight} tip="打开破碎面板" onClick={()=>openFracture(l)}>全局与局部破碎</Button>
  </Section>
}
export function placeImpact(point){
  pause()
  const s=get()
  update(t=>{
    t.breakOn=true;t.breakMode='local'
    setValue(t,'breakCenter',s.frame,point.map(v=>round(v,3)),s.auto)
  },'',{graphProp:'breakCenter'})
}
function Generate({s,l}){
  const [duration,setDuration]=useState(.8),[confirm,setConfirm]=useState(null)
  const range=fractureWindow(l,s.p,s.frame,duration)
  const current=confirm?.layer===l&&confirm?.frame===s.frame&&confirm?.duration===duration?confirm.range:null
  function generate(reverse,confirmed=false){
    pause()
    const clip=fractureWindow(l,s.p,s.frame,duration,reverse)
    if(!clip)return toast('请将播放头移到模型出点之前')
    if(clip.conflicts&&!confirmed){setConfirm({layer:l,frame:s.frame,duration,range:clip});return}
    const prop='breakProgress',keySelection=[clip.a,clip.b].map(f=>({id:l.id,prop,f}))
    setConfirm(null)
    update(t=>setFractureKeys(t,clip),'',{keySelection,graphProp:prop,expanded:{...s.expanded,[l.id]:true}})
    if(s.frame!==clip.a)seek(clip.a)
  }
  return <div className="fractureGenerate">
    <Row title="动画时长">
      <div className="fractureDuration"><span>{range?range.b-range.a:0} 帧</span>
        <NumberField tip="破碎动画时长" unit="s" n={duration} min={1/s.p.fps} max={60} step={.05} precision={3} onChange={setDuration}/>
      </div>
    </Row>
    {current?<><p className="meshHint" role="alert">区间内已有进度关键帧，确认后会替换。</p>
      <div className="two"><Button kind="soft" onClick={()=>setConfirm(null)}>取消</Button>
        <Button kind="solid" onClick={()=>generate(current.reverse,true)}>替换关键帧</Button></div></>:
      <div className="two">
        <Button kind="solid" tip="一键破碎" icon={ArrowRight} onClick={()=>generate(false)}>一键破碎</Button>
        <Button kind="soft" tip="反向聚合" icon={ArrowLeft} onClick={()=>generate(true)}>反向聚合</Button>
      </div>}
    {!range&&<p className="meshHint">请将播放头移到模型出点之前</p>}
  </div>
}
export function FractureControls({s,l,obj,data,tool,pickTool}){
  const local=l.breakMode==='local',picking=tool==='impact'
  const canPick=!!data&&!l.locked
  function pick(){
    if(!canPick)return
    pause()
    if(picking)return pickTool('orbit')
    if(!local||!l.breakOn)assign({breakMode:'local',breakOn:true})
    pickTool('impact')
  }
  function stamp(){
    pause()
    if(!l.breakOn)assign({breakOn:true})
    toggle('breakProgress')
  }
  function jump(dir){
    const frame=stepFracture(l,s.frame,dir)
    if(frame!=null)seek(frame)
  }
  useModelKeys({impact:pick,keyProgress:stamp,priorKey:()=>jump(-1),nextKey:()=>jump(1)})
  const output=data?.fracture
  return <div className="fracturePanel">
    <Section name="模型破碎" right={<Enable l={l} changeTool={pickTool}/>}>
      <div className="two fractureModes">
        {['all','local'].map((mode,i)=><Button key={mode} active={l.breakOn&&l.breakMode===mode}
          onClick={()=>{pickTool('orbit');change({breakOn:true,breakMode:mode})}}>{i?'局部破碎':'全局破碎'}</Button>)}
      </div>
      {l.breakOn?<><ProgressField l={l} prop="breakProgress"/>
        <input className="fractureSlider" type="range" aria-label="拖动破碎进度" value={clamp(obj.breakProgress,0,100)} step=".1" min="0" max="100"
          onPointerDown={()=>{pause();breakGroup()}} onPointerUp={breakGroup} onBlur={breakGroup}
          onChange={e=>{pause();param('breakProgress',+e.target.value,'fractureSlider')}}/>
        {local&&<Button kind="soft" icon={Crosshair} active={picking} disabled={!canPick} tip="拾取冲击点" title={modelTip('impact')} onClick={pick}>{picking?'点击模型表面 · 再按取消':'拾取冲击点'}</Button>}
        <div className="fractureInfo">
          <span>{picking?'原始网格':output?.dense?'表面分片':'当前飞散'}</span>
          <strong>{output?.moved||0} / {output?.count||l.breakCount}</strong>
        </div>
      </>:<p className="meshHint">选择破碎范围后拖动进度，或直接生成关键帧。</p>}
      <Generate {...{l,s}}/>
    </Section>
    {l.breakOn&&<>
      {local&&<Section name="局部范围" right={<Button icon={RotateCcw} size={13} tip="冲击点归零" onClick={()=>placeImpact([0,0,0])}/>}>
        <ProgressField l={l} prop="breakRadius"/><ProgressField l={l} prop="breakFeather"/><ProgressField l={l} prop="breakPush"/>
        <VectorField l={l} prop="breakCenter"/>
        <p className="meshHint">半径按最长边计算。推力为正时向外飞散，为负时向内塌陷。</p>
      </Section>}
      <Section name="切割">
        <Row title="碎片数量"><NumberField n={l.breakCount} tip="碎片数量" min={2} max={160} precision={0} commitOnRelease onChange={n=>change({breakCount:n})}/></Row>
        <Row title="随机种子"><div className="fractureSeed">
          <NumberField n={l.breakSeed} tip="随机种子" min={1} max={99999} precision={0} commitOnRelease onChange={n=>change({breakSeed:n})}/>
          <Button icon={Shuffle} size={14} tip="更换切割方式" onClick={()=>change({breakSeed:l.breakSeed%99999+1})}/>
        </div></Row>
        {output?.dense?<p className="meshHint">{output.complex?'切面过于复杂，已按表面分片。可减少碎片数量后重试。':'超过 32,000 个三角面，按原始表面分片，不生成内部切面。'}</p>:
          l.modelKind!=='plane'&&<Row title="切面颜色"><ColorField tip="切面颜色" color={l.breakColor} onChange={breakColor=>change({breakColor},'breakColor')}/></Row>}
      </Section>
      <Section name="碎片运动">
        {['breakTravel','breakSpin','breakLift','breakGravity','breakDelay','breakScatter','breakShrink'].map(prop=><ProgressField key={prop} {...{l,prop}}/>)}
      </Section>
    </>}
  </div>
}
export function FractureToolbar({s,l,tool,pickTool,fit}){
  return <div className="meshToolDock fractureTools" role="toolbar" aria-label="破碎工具">
    <Button icon={Orbit} tip={modelTip('orbit')} active={tool==='orbit'} onClick={()=>pickTool('orbit')}/>
    <Button icon={Hand} tip={modelTip('pan')} active={tool==='pan'} onClick={()=>pickTool('pan')}/>
    <Button icon={Focus} tip="框入全部碎片" onClick={fit}/><i/>
    <Button icon={Diamond} tip={modelTip('keyProgress')} active={!!l.k.breakProgress?.some(k=>k.f===s.frame)} onClick={()=>{if(!l.breakOn)change({breakOn:true});toggle('breakProgress')}}>打帧</Button>
    <Button active={!!s.auto} tip="自动关键帧" onClick={()=>patch({auto:!s.auto})}>自动</Button>
    <Button icon={s.playing?Pause:Play} tip={modelTip('play')} onClick={play}/>
  </div>
}
export function ImpactGuide({obj,info,box,data}){
  const [x,y,z]=info.project(obj.breakX,obj.breakY,obj.breakZ)
  if(z<.5||!data)return null
  const unit=fractureSpan((data.intact||data).bounds)*.01*info.zoom/z
  const radius=clamp(obj.breakRadius,0,250)*unit
  const inner=radius*(1-clamp(obj.breakFeather,0,100)*.01)
  const start=e=>{
    pause()
    drag(e,dx=>param('breakRadius',round(clamp((radius+dx)/unit,0,250),2),'breakRadiusDrag'),null,'ew-resize',true)
  }
  return <svg className="meshSelection impactGuide" viewBox={'0 0 '+box.join(' ')} aria-label="局部破碎范围">
    <g transform={'translate('+x+' '+y+')'}>
      <circle className="impactRange" r={radius}/>{inner>0&&<circle className="impactSoft" r={inner}/>}
      <path d="M-10 0H10M0 -10V10"/><circle className="impactPoint" r="3.3"/>
      <g className="impactAdjust" transform={'translate('+radius+' 0)'} onPointerDown={start}>
        <title>拖动调整影响半径</title><circle r="11" fill="transparent"/><circle r="4.5" fill="#fff" stroke="#222"/>
      </g>
    </g>
  </svg>
}
