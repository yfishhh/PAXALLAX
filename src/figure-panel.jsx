import React,{useState} from 'react'
import {PersonStanding,Scan,FlipHorizontal2,Tags,ChevronRight,ChevronLeft,Diamond,Check,Trash2,Undo2,Clipboard,Copy,BookmarkPlus} from 'lucide-react'
import {NumberField,Field,KeyButton,Drop,Row,Button,Switch} from './ui.jsx'
import {patch,toast,pause,seek,update} from './state.mjs'
import {tr} from './locale/i18n.mjs'
import {live,value} from './project.mjs'
import {removeFigure,joints,jointNames,isHinge,limbFor,restPoints,moveBind,alignFigure,opposite,
  keyedParts,poseKeyTimes,poseValues,mapPose,copyPose,storePose,motionPlan,applyMotion,actions} from './figure.mjs'
import {setupFigure,leaveFigure,dragMode,writePose,roleAt} from './figure-tools.mjs'
import './figure.css'

let clipboard=null
function JointMenu({s,l,r}){
  const actor=l.puppet.actor
  return <Row title="关节"><Drop tip="选择人物关节" value={r}
    onChange={v=>patch({figJoint:v,keySel:null,keySelection:[]})}
    options={joints(actor.layout).map(name=>[name,jointNames[name]])}/>
    <Button icon={Tags} tip="显示关节名称" active={s.figLabels} onClick={()=>patch({figLabels:!s.figLabels})}/>
    <Button icon={FlipHorizontal2} tip="左右同步拖动" active={s.figMirror} onClick={()=>patch({figMirror:!s.figMirror})}/>
  </Row>
}
function JointValues({l,s,r,bind}){
  const rig=l.puppet.actor,id=rig.ids[r],hinge=isHinge(r)
  const points=bind?restPoints(l):null,prop=id+'_pos'
  const pos=bind?points[r]:value(l,prop,s.frame)
  function number(i,n){
    pause()
    if(bind){
      const delta=[0,0];delta[i]=n-pos[i]
      const next=r==='root'?{...points,root:points.root.map((v,j)=>i===j?n:v)}:moveBind(l,points,r,delta,s.figMirror)
      update(t=>alignFigure(t,next,false),'alignFigure'+r+i)
    }else{
      const edits={[prop]:pos.map((q,j)=>i===j?n:q)}
      if(s.figMirror&&opposite(r)!==r){
        const k=rig.ids[opposite(r)]+'_pos'
        edits[k]=value(l,k,s.frame).map((v,j)=>i===j?v+(n-pos[i])*(i===0?-1:1):v)
      }
      writePose(edits,dragMode(s),'figurePos'+r+i)
    }
  }
  const chain=limbFor(r)
  const flip=chain&&rig.ids[chain[1]]+'_bend'
  return <>
    {(bind||!hinge)&&<Row title={bind?'布点坐标':'关节偏移'} className="figureOffset">
      {pos.map((v,i)=>{
        const max=bind?(i?l.h:l.w)*.5:32768
        return <NumberField key={i} n={v} tip={i?'关节 Y':'关节 X'} min={-max} max={max} label={'XY'[i]} step={.5} onChange={n=>number(i,n)}/>
      })}
      {!bind&&<KeyButton l={l} prop={prop} label="关节位置"/>}
    </Row>}
    {!bind&&!hinge&&!(rig.plant&&r.endsWith('Hip'))&&<Row title="局部旋转">
      <NumberField tip="局部旋转" n={value(l,id+'_turn',s.frame)} min={-3600} max={3600} step={.5} unit="°" reset={0} onChange={n=>{
        const edits={[id+'_turn']:n}
        if(s.figMirror&&opposite(r)!==r)edits[rig.ids[opposite(r)]+'_turn']=-n
        writePose(edits,dragMode(s),'figureTurn'+r)
      }}/>
      <KeyButton l={l} prop={id+'_turn'} label="局部旋转"/>
    </Row>}
    {!bind&&chain&&<div className="figLine">
      <Button kind="soft" active={value(l,flip,s.frame)>=.5} onClick={()=>{
        const edits={[flip]:+(value(l,flip,s.frame)<.5)}
        if(s.figMirror)edits[rig.ids[opposite(chain[1])]+'_bend']=edits[flip]
        writePose(edits,dragMode(s))
      }}>{chain[1].endsWith('Knee')?'反转膝盖':'反转手肘'}</Button>
      <KeyButton l={l} prop={flip} label="弯曲方向"/>
    </div>}
  </>
}
function PoseLibrary({l,s}){
  const rig=l.puppet.actor,[name,rename]=useState(''),[revise,change]=useState(0)
  const f=s.frame
  function save(){
    const title=name.trim()||tr('姿势')+' '+(rig.poses.length+1)
    if(rig.poses.length>=32)return toast('每个人物最多保存 32 个姿势')
    if(!update(t=>storePose(t,title,copyPose(t,f))))return
    rename('')
  }
  function recall(pose){
    if(!pose)return
    writePose(mapPose(l,pose))
  }
  return <details className="v31Fold figureShelf">
    <summary>姿势库<span>{rig.poses.length||''}</span></summary>
    <div className="figLine">
      <Button icon={Copy} size={13} onClick={()=>{clipboard=copyPose(l,f);change(revise+1);toast('已复制人物姿势')}}>复制姿势</Button>
      <Button icon={Clipboard} size={13} disabled={!clipboard} onClick={()=>recall(clipboard)}>粘贴姿势</Button>
    </div>
    <div className="figLine">
      <input maxLength={60} placeholder="姿势名称" aria-label="姿势名称" value={name} onChange={e=>rename(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();save();e.currentTarget.blur()}}}/>
      <Button icon={BookmarkPlus} size={14} onClick={save}>保存姿势</Button>
    </div>
    {rig.poses.length>0&&<div className="figList">{rig.poses.map((item,i)=><div className="figLine" key={i}>
      <Button onClick={()=>recall(item.pose)} title={item.name}><span translate="no">{item.name}</span></Button>
      <Button icon={Trash2} size={14} tip="移除保存的姿势" onClick={()=>update(t=>{t.puppet.actor.poses.splice(i,1)})}/>
    </div>)}</div>}
    <p className="hint">姿势跟随图层保存。粘贴时按骨长适配，不改动布点。</p>
  </details>
}
function MotionCreator({l,s}){
  const rig=l.puppet.actor
  const [type,pick]=useState('wave'),[amount,strength]=useState(55),[side,setSide]=useState('r')
  const [frames,duration]=useState(()=>Math.max(4,Math.round(s.p.fps*120/s.p.bpm)))
  const [check,confirm]=useState(null)
  const kind=type==='step'&&rig.layout!=='full'?'wave':type
  const end=Math.min(l.end,s.p.frames)
  function generate(){
    pause()
    try{
      const plan=motionPlan(l,s.frame,frames,kind,amount,side)
      const stamp=JSON.stringify([kind,s.frame,frames,amount,side])
      if(plan.conflicts.length&&!(check?.layer===l&&check.stamp===stamp))return confirm({layer:l,stamp})
      update(t=>applyMotion(t,plan),'',{keySel:null,expanded:{...s.expanded,[l.id]:true}})
      confirm(null);toast('动作已写入时间轴')
    }catch(e){toast(e.message)}
  }
  const overwrite=check?.layer===l&&check.stamp===JSON.stringify([kind,s.frame,frames,amount,side])
  return <details className="v31Fold figureMotion">
    <summary>生成动作</summary>
    <Row title="动作预设"><Drop tip="人物动作预设" options={Object.entries(actions).filter(([a])=>rig.layout==='full'||a!=='step')} value={kind} onChange={pick}/></Row>
    {kind==='wave'&&<Row title="招手侧"><Drop tip="招手侧" options={{l:'画面左侧',r:'画面右侧',both:'双手'}} value={side} onChange={setSide}/></Row>}
    <Row title="动作幅度"><NumberField n={amount} min={1} max={120} precision={0} unit="%" tip="动作幅度" onChange={strength}/></Row>
    <Row title="动作帧数"><NumberField n={frames} min={4} max={2160000} precision={0} unit="f" tip="动作帧数" onChange={n=>duration(Math.round(n))}/>
      <Button onClick={()=>duration(Math.max(4,Math.round(s.p.fps*120/s.p.bpm)))}>两拍</Button>
    </Row>
    {s.frame+frames>=end?<p className="hint">图层剩余时间不足，请缩短动作或前移播放头</p>:<>
      {overwrite&&<p role="alert" className="hint">这段时间内已有相同关节的关键帧。确认后只替换该动作使用的属性。</p>}
      <div className="figLine">
        <Button kind="soft" onClick={generate}>{overwrite?'确认替换关键帧':'写入动作关键帧'}</Button>
        {overwrite&&<Button onClick={()=>confirm(null)}>取消</Button>}
      </div>
    </>}
  </details>
}

function PoseActions({s,l}){
  const rig=l.puppet.actor,f=s.frame,times=poseKeyTimes(l)
  const previous=times.findLast(t=>t<f),next=times.find(t=>t>f)
  const keyed=keyedParts(l,f).length===joints(rig.layout).length
  return <>
    <div className="figLine figKeys">
      <Button icon={ChevronLeft} tip="上一姿势关键帧" disabled={previous==null} onClick={()=>seek(previous)}/>
      <Button kind="soft" icon={Diamond} size={13} active={keyed} onClick={()=>writePose(poseValues(l,f),'keyed')}>姿势打帧</Button>
      <Button icon={ChevronRight} tip="下一姿势关键帧" disabled={next==null} onClick={()=>seek(next)}/>
    </div>
    <div className="figLine">
      <Button icon={FlipHorizontal2} size={14} onClick={()=>writePose(mapPose(l,copyPose(l,f),true))}>镜像姿势</Button>
      <Button icon={Undo2} size={14} onClick={()=>writePose(mapPose(l))}>复位姿势</Button>
    </div>
  </>
}
function FigureSettings({l,r}){
  const rig=l.puppet.actor
  const [removing,ask]=useState(false)
  return <details className="v31Fold figureSettings" onToggle={e=>{if(!e.currentTarget.open)ask(false)}}>
    <summary>变形与网格</summary>
    <Field prop={rig.ids[r]+'_size'} l={l} label="影响半径" min={2} max={32768} unit="px"/>
    <Row title="整体影响范围"><NumberField n={rig.spread} tip="整体影响范围" min={35} max={225} unit="%" reset={100} onChange={n=>update(t=>{t.puppet.actor.spread=n},'figureSpread')}/></Row>
    <Row title="刚性"><NumberField n={l.puppet.stiff} tip="保持形状的强度" min={0} max={100} unit="%" onChange={n=>update(t=>{t.puppet.stiff=n},'pin-stiff')}/></Row>
    <Row title="网格密度"><Drop tip="网格密度" value={l.puppet.mesh} options={{32:'疏 · 32',56:'均衡 · 56',88:'精细 · 88',128:'高密 · 128'}} onChange={n=>update(t=>{t.puppet.mesh=+n})}/></Row>
    {removing?<><p className="hint" role="alert">移除人物关节、关联关键帧和保存的姿势。保留自由钉。</p>
      <div className="figLine">
        <Button kind="soft" onClick={()=>update(t=>removeFigure(t),'',{keySel:null,pinId:null,graph:null,figBind:true,figBox:''})}>确认移除布控</Button>
        <Button onClick={()=>ask(false)}>取消</Button>
      </div></>:<Button icon={Trash2} size={14} onClick={()=>ask(true)}>移除人物布控</Button>}
  </details>
}
export function FigurePanel({l,s}){
  const rig=l.puppet?.actor,bind=!!(s.figBind||s.figBox),r=roleAt(l,s)
  const [kind,pick]=useState('full')
  const layout=rig?.layout||kind
  function mode(figBind){
    pause()
    patch({figBind,figBox:'',keySel:null})
  }
  function framePerson(){
    pause()
    patch({figBind:true,figBox:s.figBox?'':layout,keySel:null})
  }
  const visible=live(l,s.frame)
  return <section className="v31 pinPanel figurePanel" aria-label="人物布控">
    <div className="v31Bar">
      <PersonStanding size={15}/><strong>人物布控</strong><small>2D</small>
      <span className="spacer"/>
      {rig&&<Switch checked={l.puppet.enabled} label="启用木偶变形" onChange={enabled=>update(t=>{t.puppet.enabled=enabled})}/>}
      <Button icon={Check} size={14} tip="完成人物布控" onClick={leaveFigure}>完成</Button>
    </div>
    {!visible?<p className="hint">请先显示图层并将播放头移到图层范围内</p>:<>
      {!rig?<div className="v31Modes">
        <button type="button" aria-pressed={layout==='full'} disabled={!!s.figBox} onClick={()=>pick('full')}>全身 · 16</button>
        <button type="button" aria-pressed={layout==='bust'} disabled={!!s.figBox} onClick={()=>pick('bust')}>半身 · 10</button>
      </div>:<div className="v31Modes">
        <button type="button" aria-pressed={bind} onClick={()=>mode(true)}>布点</button>
        <button type="button" aria-pressed={!bind} onClick={()=>mode(false)}>摆姿</button>
      </div>}
      {(!rig||bind)?<>
        <div className="figLine">
          {!s.figBox&&<Button kind="soft" onClick={()=>setupFigure(layout)}>{rig?'重新适配':layout==='full'?'全身布控':'半身布控'}</Button>}
          <Button icon={Scan} size={14} active={!!s.figBox} onClick={framePerson}>{s.figBox?'取消框选':'框定人物'}</Button>
        </div>
        {s.figBox?<p className="hint">在画面里从头顶框到脚底或腰部，按 Esc 取消。</p>:rig?<><JointMenu {...{s,l,r}}/><JointValues bind {...{l,s,r}}/>
          <p className="hint">拖动关节对齐原图。菱形移动整套关节，按住 Alt 只移骨盆，Shift 左右同步。</p>
          <Button className="figPrimary" kind="solid" onClick={()=>mode(false)}>开始摆姿<ChevronRight size={14}/></Button>
        </>:<p className="hint">透明图片按轮廓初排。背景不透明或画面有多人时，可以框定人物再微调。</p>}
      </>:!l.puppet.enabled?<p className="hint">请先启用木偶变形，再调整动作</p>:<>
        <div className="figToggles">
          <label><span>拖动打帧</span><Switch label="拖动打帧" checked={s.pinKeys!==false||s.auto} disabled={s.auto} onChange={pinKeys=>patch({pinKeys})}/></label>
          {rig.layout==='full'&&<label><span>双脚固定</span><Switch label="双脚固定" checked={rig.plant} onChange={v=>update(t=>{t.puppet.actor.plant=v})}/></label>}
        </div>
        <JointMenu {...{s,l,r}}/>
        <JointValues {...{l,s,r}}/>
        <PoseActions {...{l,s}}/>
        <p className="hint">{isHinge(r)?'拖肘膝带动整条肢体，也可以反转弯曲方向。':'拖手腕或脚踝带动肘膝。按住 Shift 同时调整两侧。'}</p>
        <MotionCreator {...{l,s}}/>
        <PoseLibrary {...{l,s}}/>
      </>}
      {rig&&!s.figBox&&<FigureSettings {...{l,r}}/>}
    </>}
  </section>
}
