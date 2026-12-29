import React,{useState} from 'react'
import {Blend,Waypoints,Spline,ArrowRight,Unlink,Shapes,PenTool} from 'lucide-react'
import {get,select,pause,update,assign,edit,toast,patch} from './state.mjs'
import {Row,Section,Drop,NumberField,Button,CheckBox,Field,Switch} from './ui.jsx'
import {value,sceneAt,live} from './project.mjs'
import {key,LINEAR} from './keyframes.mjs'
import {amplitudeFor} from './media.mjs'
import {booleanNames,combineShapes,matchMorph,animateVector} from './vector-ops.mjs'
import {followsAny,attachPath} from './path-flow.mjs'
import {shapePaths} from './shape-style.mjs'
import {contourNames} from './contour.mjs'
import {tr} from './locale/i18n.mjs'
import {enterVector} from './vector-tools.mjs'

function isVector(l){return l.type==='shape'&&!l.board?.blank}
function compose(op){
  const {p,layerIds,frame}=get()
  pause()
  try{
    const layers=p.layers.filter(a=>layerIds.includes(a.id))
    const item=combineShapes(sceneAt(p,frame,amplitudeFor(p,frame)),layers,op)
    item.name=tr(item.name)
    edit(p=>{
      const i=p.layers.findIndex(a=>a.id===layers[0].id)
      for(const l of p.layers)if(layerIds.includes(l.id))l.hidden=true
      p.layers.splice(i,0,item)
    },'',{selected:item.id,keySel:null,tool:'select',inspect:'属性',layerMenu:null})
  }catch(e){toast(e.message)}
}
export function BooleanPanel({s}){
  if(!s.layerIds?.length||s.layerIds.length<2)return null
  const list=s.p.layers.filter(a=>s.layerIds.includes(a.id))
  if(!list.every(isVector))return null
  return <div className="p32"><Section name="布尔运算" icon={Blend}>
    <div className="p32Boolean">{Object.entries(booleanNames).map(([op,name])=><Button key={op} kind="soft" data-boolean={op} onClick={()=>compose(op)}>
      <svg width="23" height="16" viewBox="0 0 23 16" aria-hidden="true">
        <path d="M11.5 2.64 A6.5 6.5 0 1 0 11.5 13.36 A6.5 6.5 0 0 1 11.5 2.64" fill={op==='intersection'?'none':'currentColor'}/>
        <path d="M11.5 2.64 A6.5 6.5 0 1 1 11.5 13.36 A6.5 6.5 0 0 0 11.5 2.64" fill={op==='union'||op==='xor'?'currentColor':'none'}/>
        {['union','intersection'].includes(op)&&<path d="M11.5 2.64 A6.5 6.5 0 0 0 11.5 13.36 A6.5 6.5 0 0 0 11.5 2.64" fill="currentColor"/>}
        {[8,15].map(x=><circle key={x} cx={x} cy="8" r="6.5" fill="none" stroke="currentColor" opacity=".7"/>)}
      </svg>{name}</Button>)}</div>
    <p className="hint">按当前帧轮廓生成可编辑路径，隐藏原层。相减时保留最下层。</p>
  </Section></div>
}
function startKeys(l,kind,n,prepare){
  const {frame,p,expanded}=get(),end=Math.min(frame+n,l.end-1,p.frames-1)
  if(frame<l.start||frame>=end)return toast('请把播放头移到图层范围内，并留出动画时间')
  pause()
  return update(t=>{prepare?.(t);animateVector(t,kind,frame,end)},'',{tool:'select',expanded:{...expanded,[l.id]:true},keySel:{id:l.id,prop:kind,f:frame}})
}
export function VectorMotion({l,s}){
  const [n,duration]=useState(s.p.fps),[target,choose]=useState('heart'),[fit,setFit]=useState(true),[reverse,flip]=useState(false),[offset,rotate]=useState(0)
  const shapes=s.p.layers.filter(a=>a.id!==l.id&&isVector(a)&&!!a.openPath===!!l.openPath)
  const choices=[...(!l.openPath?Object.entries(contourNames):[]),...shapes.map(a=>['@'+a.id,'↗ '+a.name,true])]
  const goal=choices.some(a=>a[0]===target)?target:choices[0]?.[0]
  const animated=!!l.morph,enabled=animated&&l.morph.enabled!==false
  function morph(){
    const sc=sceneAt(s.p,s.frame),a=sc.map.get(l.id),b=goal.startsWith('@')?sc.map.get(goal.slice(1)):{...a,shape:goal,_pathBlend:null}
    if(!b)return
    try{
      const from=shapePaths(a),to=shapePaths(b),pair=matchMorph(from,to,{fit,reverse,phase:offset,open:l.openPath})
      startKeys(l,'morphAmount',n,t=>{t.morph={...pair,enabled:true};t.morphAmount=0})
    }catch(e){toast(e.message)}
  }
  function bake(){
    const paths=shapePaths(sceneAt(s.p,s.frame).map.get(l.id))
    update(t=>{
      for(const k of Object.keys(t))if(/^sv\d+_path$/.test(k)||k==='morphAmount'){delete t[k];delete t.k[k];delete t.expr[k]}
      delete t.morph;t.shape='path';t.path=structuredClone(paths);t.sv0_path=paths[0].slice()
      if(paths.length>1)t.winding='evenodd'
    },'',{keySel:null})
    enterVector(0)
  }
  return <div className="p32"><Section name="矢量动画" icon={Waypoints} right={animated?<Switch label="启用形状变形" checked={enabled} onChange={enabled=>update(t=>{t.morph.enabled=enabled})}/>:null}>
    <Row title="动画帧数"><NumberField precision={0} min={1} max={s.p.frames} n={n} tip="矢量动画帧数" unit="f" onChange={duration}/><Button onClick={()=>duration(Math.max(1,Math.round(s.p.fps*60/s.p.bpm)))}>一拍</Button></Row>
    <div className="p32Bar"><Button kind="soft" onClick={()=>startKeys(l,'trimB',n)}>描边生长</Button>
      <Button kind="soft" onClick={()=>startKeys(l,'dashOffset',n)}>虚线流动</Button></div>
    {l.shape==='path'&&<Row title="开放路径"><Switch label="开放路径" checked={!!l.openPath} disabled={l.openPath&&l.path.some(a=>a.length<18)} onChange={v=>assign(v?{openPath:true,stroke:l.stroke||4,outline:l.stroke?l.outline:l.fill}:{openPath:false})}/></Row>}
    {animated?<><Field l={l} prop="morphAmount" min={0} max={100} unit="%" step={.25}/>
      <div className="p32Bar"><Button title="将当前变形固定为可编辑路径，可撤销" onClick={bake} disabled={!enabled}>固定为路径</Button>
        <Button onClick={()=>update(t=>{delete t.morph;delete t.k.morphAmount;delete t.expr.morphAmount;t.morphAmount=0})}>移除变形</Button></div>
      <p className="hint">变形使用创建时的两份轮廓。关闭开关可查看原始形状。</p></>:
      goal?<details><summary>形状变形</summary><div className="p32Parts">
        <Row title="目标轮廓"><Drop tip="变形目标" value={goal} options={choices} onChange={choose}/></Row>
        <div className="p32Bar"><CheckBox checked={fit} onChange={setFit}>适配当前尺寸</CheckBox><CheckBox checked={reverse} onChange={flip}>反向匹配</CheckBox></div>
        {!l.openPath&&<Row title="起点偏移"><NumberField tip="目标起点偏移" n={offset} precision={0} min={-4096} max={4096} onChange={rotate}/></Row>}
        <Button kind="soft" onClick={morph}>生成变形关键帧</Button>
        <p className="hint">自动匹配节点和轮廓方向。目标图层的位置与可见性保持原样。</p>
      </div></details>:<p className="hint">添加第二条开放路径后即可变形。</p>}
  </Section></div>
}
const eligible=l=>l&&!['audio','adjust','camera'].includes(l.type)
export function FollowPanel({l,s,multi=false}){
  const {p,frame}=s
  const guides=p.layers.filter(isVector)
  const group=multi?p.layers.filter(t=>s.layerIds.includes(t.id)): [l]
  const chosen=multi&&guides.find(a=>s.layerIds.includes(a.id))
  const [picked,set]=useState(''),[along,setAlong]=useState(true),[reverse,flip]=useState(false)
  const guide=guides.find(t=>t.id===picked)||chosen||guides.find(t=>t.id!==l.id)
  if(!multi&&!eligible(l)||multi&&(!chosen||group.length<2))return null
  const r=multi?null:l.pathFollow
  if(!r&&(!guide||!multi&&guide.id===l.id))return null
  const targets=group.filter(t=>eligible(t)&&t.id!==guide?.id)
  const chooseMode=t=>t.type==='text'?'glyph':t.type==='particles'?'emit':'layer'
  function bind(mode){
    if(!targets.length||targets.some(t=>t.locked)||followsAny(p,new Set(targets.map(t=>t.id)),guide.id,new Map(p.layers.map(t=>[t.id,t]))))return toast('请检查锁定状态，避免路径与父级互相引用')
    pause()
    const ids=targets.map(t=>t.id),indices=new Map(ids.map((key,i)=>[key,i]))
    const subject=ids[0]
    const scene=sceneAt(p,frame)
    edit(p=>{
      for(const t of p.layers){
        const j=indices.get(t.id)
        if(j==null)continue
        const source=scene.map.get(t.id)
        const pos=[source.x,source.y,source.z]
        const kind=mode||chooseMode(t)
        const progress=kind==='layer'?(reverse?ids.length-1-j:j)/Math.max(1,ids.length-(guide.openPath?1:0))*100:0
        attachPath(t,guide,kind,pos,progress)
        t.pathFollow.turn=along;t.pathFollow.fit=kind!=='layer'
        if(kind==='emit')t.pathFollow.depth=false
        if(t.k.followProgress?.length)key(t,'followProgress',frame,progress)
      }
    },'',{selected:subject,keySel:null,inspect:'动效',tool:'select'})
  }
  function change(data){update(t=>{Object.assign(t.pathFollow,data)})}
  if(r){
    const source=guides.find(t=>t.id===r.source)
    const n=source?.shape==='path'?source.path.length:source?.shape==='ring'?2:1
    return <div className="p32"><Section name="路径跟随" icon={Spline} right={<Switch label="启用路径跟随" checked={r.enabled!==false} onChange={enabled=>change({enabled})}/>}>
      <Row title="路径来源"><Button tip="定位路径图层" onClick={()=>source&&select(source.id,{inspect:'属性'})}><span className="p32Ellipsis" translate="no">{source?.name||tr('来源已移除')}</span></Button>
        <Button icon={Unlink} size={14} tip="解除路径跟随" onClick={()=>update(t=>{delete t.pathFollow})}/></Row>
      {n>1&&<Row title="轮廓"><Drop tip="跟随轮廓" options={Array.from({length:n},(_,i)=>[i,String(i+1)])} value={r.index} onChange={index=>change({index:+index})}/></Row>}
      {chooseMode(l)!=='layer'&&<Row title="分布方式"><Drop tip="分布方式" options={{layer:'整个图层',[chooseMode(l)]:l.type==='text'?'沿线排字':'沿线发射'}} value={r.mode} onChange={mode=>change({mode})}/></Row>}
      <Field l={l} prop="followProgress" min={-10000} max={10000} step={.2} unit="%"/>
      <Field l={l} prop="followNormal" min={-20000} max={20000} step={1} unit="px"/>
      {r.mode==='emit'&&l.three&&<CheckBox checked={!!r.depth} onChange={depth=>change({depth})}>沿路径保留粒子深度</CheckBox>}
      {r.mode!=='emit'&&<CheckBox checked={r.turn} onChange={turn=>change({turn})}>随切线旋转</CheckBox>}
      {r.mode!=='layer'&&<>
        <CheckBox checked={!!r.fit} onChange={fit=>change({fit})}>{r.mode==='glyph'?'均匀排字':'等距发射'}</CheckBox>
        {(r.fit||r.mode==='emit')&&<Field l={l} prop="followSpan" min={-1000} max={1000} step={.5} unit="%"/>}
      </>}
      <Button kind="soft" onClick={()=>{
        const end=Math.min(l.end-1,p.frames-1,frame+Math.max(1,Math.round(p.fps*240/p.bpm)))
        if(end<=frame||frame<l.start)return toast('请先把播放头移到图层范围内')
        const from=source?.openPath?0:value(l,'followProgress',frame)
        pause();update(t=>{key(t,'followProgress',frame,from,LINEAR);key(t,'followProgress',end,from+100,LINEAR)},'',{expanded:{...s.expanded,[l.id]:true}})
      }}>四拍走完全程</Button>
    </Section></div>
  }
  return <div className="p32"><Section name="沿路径分布" icon={Spline} initial={multi}>
    <Row title="路径来源"><Drop tip="选择路径图层" value={guide.id} onChange={set} options={guides.filter(t=>multi?s.layerIds.includes(t.id):t.id!==l.id).map(t=>[t.id,t.name,true])}/></Row>
    <div className="p32Bar"><CheckBox checked={along} onChange={setAlong}>随切线旋转</CheckBox>{multi&&<CheckBox checked={reverse} onChange={flip}>逆序</CheckBox>}</div>
    <div className="p32Bar">
      {!multi&&chooseMode(l)!=='layer'&&<Button kind="soft" onClick={()=>bind(chooseMode(l))}>{l.type==='text'?'沿线排字':'沿线发射'}</Button>}
      <Button kind="soft" disabled={!targets.length} onClick={()=>bind('layer')}>{multi?'等距分布所选层':'图层跟随'}</Button>
    </div>
    <p className="hint">{multi?'从选择中指定一条路径，其余图层依次排列。':'路径可以隐藏。调整进度或原始位置得到移动和偏移。'}</p>
  </Section></div>
}
