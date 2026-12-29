import React,{useEffect,useState,useRef} from 'react'
import {Bone,Box,Rotate3D,Move3d,Scaling,ChevronLeft,ChevronRight,ChevronDown,Search,RotateCcw,ClipboardPaste,Copy,Diamond,ListTree,KeyRound,Eye,EyeOff,BetweenHorizontalStart,ArrowLeft,Import,Check,Film,LocateFixed} from 'lucide-react'
import {Button,Switch,Field,Drop,NumberField} from './ui.jsx'
import {get,patch,pause,assign,seek,toast,importFiles,select} from './state.mjs'
import {value} from './keyframes.mjs'
import {round,clamp} from './math.mjs'
import {TripoLauncher} from './tripo-panel.jsx'
import {boneTrack,boneChannels,identityPose,clipTime} from './rig.mjs'
import {keyedBone,channels} from './rig-edit.mjs'
import {pickBone,editJoint,keyBone,keyPose,stepBone,resetBone,bakeSelected,poseCopy,posePaste,motionWindow} from './rig-actions.mjs'
import {enterModels,leaveModels} from './components.jsx'
import './rig.css'

const stem=name=>name.split(/[|:]/).pop()||name
const modes={R:Rotate3D,T:Move3d,S:Scaling}
const options=rig=>[['-1','绑定姿势'],...rig.clips.map((a,i)=>[String(i),a.name+'  ·  '+round(a.duration,2)+' s',true])]
const setSource=(values,group)=>{pause();assign(values,group)}
const chooseClip=v=>{setSource({rigClip:+v});patch({keySel:null})}
import {useModelKeys} from './model-keys.jsx'
export function JointShelf({rig,index,s,l,setTab}){
  const [filter,setFilter]=useState(''),[closed,setClosed]=useState(new Set()),[keyed,showKeyed]=useState(false)
  const selected=useRef(null)
  const expanded=filter.trim().length>0||keyed
  const parents=new Set(rig.bones.map(i=>rig.nodes[i].up))
  const hidden=new Set(),visible=[]
  for(const i of rig.bones){
    const n=rig.nodes[i]
    if(!expanded&&(hidden.has(n.up)||closed.has(n.up))){hidden.add(i);continue}
    if(keyed&&!keyedBone(l,i))continue
    if(!n.name.toLowerCase().includes(filter.trim().toLowerCase()))continue
    visible.push(i)
  }
  useEffect(()=>{
    const list=selected.current?.closest('.jointList')
    if(!list)return
    const reveal=()=>selected.current?.scrollIntoView({block:'nearest',inline:'nearest'})
    const observer=new ResizeObserver(reveal)
    observer.observe(list);reveal()
    return ()=>observer.disconnect()
  },[index,filter,closed,keyed])
  useEffect(()=>{
    if(!visible.includes(index)&&!expanded){
      const next=new Set(closed)
      let i=index
      while(i>=0){next.delete(i);i=rig.nodes[i].up}
      setClosed(next)
    }
  },[index])
  const collapse=i=>{
    const n=new Set(closed)
    if(n.has(i))n.delete(i);else n.add(i)
    setClosed(n)
  }
  const step=d=>{
    if(!visible.length)return
    const at=visible.indexOf(index)
    pickBone(l,visible[at<0?0:Math.min(visible.length-1,Math.max(0,at+d))])
  }
  useModelKeys({bonePrev:()=>step(-1),boneNext:()=>step(1)})
  const modelList=s.p.layers.filter(x=>x.type==='model')
  return <aside className="meshShelf rigShelf">
    <div className="meshTitle"><ListTree size={16}/><b>骨骼层级</b><small>{rig.bones.length}</small><span className="spacer"/>
      <Button icon={Box} tip="返回模型库" onClick={()=>setTab('形体')}>模型库</Button></div>
    <TripoLauncher/>
    <div className="rigChoices">
      <div><Drop rawLabels tip="当前角色" options={modelList.map(m=>[m.id,m.name,true])} value={l.id} onChange={id=>{pause();select(id)}}/>
        <Button tip="导入绑定模型" icon={Import} onClick={()=>importFiles(null,undefined,{modelsOnly:true})}/></div>
      <div><label><Search size={14}/><input aria-label="查找骨骼" placeholder="查找骨骼" value={filter} onChange={e=>setFilter(e.target.value)} onKeyDown={e=>{
        if(e.key==='Escape'){setFilter('');e.target.blur()}
        if(e.key==='Enter'&&visible.length){pickBone(l,visible[0]);e.target.blur()}
      }}/></label><Button icon={Diamond} size={14} tip="只显示已打帧的骨骼" active={keyed} onClick={()=>showKeyed(!keyed)}/></div>
    </div>
    <div className="meshScroll jointList" role="tree" aria-label="角色骨架">
      {visible.map(i=>{
        const n=rig.nodes[i],child=parents.has(i)&&!expanded,chosen=i===index
        const hasKey=channels.some(k=>l.k[boneTrack(i,k)]?.some(a=>a.f===s.frame))
        return <div key={i} ref={chosen?selected:null} className={'jointLine'+(chosen?' selected':'')} style={{'--indent':expanded?0:Math.min(n.level,8)}} role="treeitem" translate="no" aria-label={n.name} aria-selected={chosen} aria-level={n.level+1}>
          {child?<button className="treeToggle" title={closed.has(i)?'展开子级':'折叠子级'} onClick={()=>collapse(i)}>{closed.has(i)?<ChevronRight size={12}/>:<ChevronDown size={12}/>}</button>:<i/>}
          <button type="button" className="boneSelect" translate="no" title={n.name} onClick={()=>pickBone(l,i)}>
            <Bone size={13}/><span translate="no">{stem(n.name)}</span>{keyedBone(l,i)&&<Diamond size={9} fill={hasKey?'currentColor':'none'}/>}
          </button>
        </div>
      })}
      {!visible.length&&<p className="meshHint">没有符合条件的骨骼</p>}
    </div>
    <div className="shelfFoot"><Button icon={ArrowLeft} tip="返回合成 (Esc)" onClick={()=>leaveModels({view:'camera',focus:false,graph:null})}>返回合成</Button><kbd>Esc</kbd></div>
  </aside>
}
export function PoseControls({s,l,rig,index,compact=false}){
  const name=rig.nodes[index].name,tool=s.boneTool||'R',baked=!!l.rigBaked?.[index]
  const clip=rig.clips[l.rigClip],span=motionWindow(l,clip,s.p)
  const t=clipTime({...l,rigSeconds:(s.frame-l.origin)/s.p.fps},clip?.duration||0)
  const [confirm,setConfirm]=useState(null)
  useEffect(()=>setConfirm(null),[index,l.id,s.frame,l.rigClip])
  function navigate(dir){
    const idx=rig.bones.indexOf(index)
    pickBone(l,rig.bones[(idx+dir+rig.bones.length)%rig.bones.length])
  }
  return <div className={'poseControls'+(compact?' compact':'')}>
    <div className="rigSection">
      {!compact&&<div className="rigHeading"><Film size={15}/><b>动作片段</b><span className="spacer"/><small>{rig.clips.length} 段</small></div>}
      <Drop tip="动作片段" options={options(rig)} value={clip?String(l.rigClip):'-1'} onChange={chooseClip}/>
      {clip&&<>
        {!compact&&<><div className="motionStatus"><span>{round(t,3).toFixed(3)} / {round(clip.duration,3)} s</span>
          {span&&<button title="跳到片段开始帧" onClick={()=>seek(Math.round(span.start))}>回到起点</button>}</div>
          <div className="motionBar" role="progressbar" aria-label="片段播放进度" aria-valuenow={Math.round(100*t/(clip.duration||1))}><i style={{width:100*t/(clip.duration||1)+'%'}}/></div></>}
        <div className="clipTiming"><Drop tip="片段播放方式" value={l.rigPlay} options={{once:'单次保持',loop:'循环',pingpong:'往返'}} onChange={v=>setSource({rigPlay:v})}/>
          <NumberField n={l.rigRate} label="速度" unit="×" tip="动作速度" min={-8} max={8} step={.02} reset={1} onChange={v=>setSource({rigRate:v},'rigRate')}/></div>
        {!compact&&<>
          <div className="rigLine"><span>时间偏移</span><NumberField n={l.rigOffset} unit="s" tip="动作时间偏移" min={-86400} max={86400} step={1/s.p.fps} precision={4} reset={0} onChange={v=>setSource({rigOffset:v},'rigOffset')}/></div>
          <Field prop="rigWeight" l={l} unit="%" min={0} max={100} reset={100}/>
          <div className="rigLine"><span title="去掉原片段中沿地面方向的根骨位移，保留跳跃">原地播放</span><Switch checked={l.rigInPlace} label="原地播放" onChange={v=>setSource({rigInPlace:v})}/></div>
        </>}
      </>}
      {compact&&<>
        <Button kind="soft" icon={Bone} tip="进入骨骼编辑" onClick={()=>{enterModels();patch({openRig:l.id})}}>编辑骨骼 · {rig.bones.length}</Button>
        <Drop rawLabels tip="选中骨骼" value={String(index)} options={rig.bones.map(i=>[String(i),rig.nodes[i].name])} onChange={v=>pickBone(l,+v)}/>
      </>}
    </div>
    <div className="rigSection">
      <div className="rigHeading"><Bone size={14}/><b translate="no" title={name}>{stem(name)}</b><span className="spacer"/>
        <Button icon={ChevronLeft} tip="上一根骨骼" size={13} onClick={()=>navigate(-1)}/>
        <Button icon={ChevronRight} tip="下一根骨骼" size={13} onClick={()=>navigate(1)}/></div>
      <div className="jointAuto"><span>调整时自动打帧</span><Switch label="调整骨骼时自动打帧" checked={s.jointAuto!==false} onChange={v=>patch({jointAuto:v})}/></div>
      {channels.map(k=>{
        const prop=boneTrack(index,k),v=value(l,prop,s.frame),row=boneChannels[k],I=modes[k]
        const keys=l.k[prop]||[],has=keys.some(a=>a.f===s.frame)
        return <div key={prop} className={'jointChannel'+(tool===k?' current':'')}>
          <div><button title={'切换到'+row} onClick={()=>pickBone(l,index,k)}><I size={13}/>{row}</button><span className="spacer"/>
            <Button icon={RotateCcw} size={12} tip={'重置当前'+row} onClick={()=>editJoint(l,index,k,identityPose(k),'restore')}/>
            <button className={'diamond'+(has?' keyed':keys.length?' animated':'')} data-parameter={prop} aria-label={(has?'移除':'添加')+'骨骼'+row+'关键帧'} title={(has?'移除':'添加')+row+'关键帧'} onClick={()=>keyBone(l,index,k)}>
              <Diamond size={12} fill={has?'currentColor':'none'}/>
            </button></div>
          <div className="jointNumbers">{v.map((x,i)=><NumberField key={i} n={x} min={k==='S'?.01:-100000} max={k==='S'?10000:100000} label={'XYZ'[i]} step={k==='R'?.4:.5}
            unit={k==='R'?'°':k==='T'?'':'%'} tip={'骨骼'+row+' '+'XYZ'[i]} reset={identityPose(k)[i]} precision={2} onChange={q=>editJoint(l,index,k,v.map((a,j)=>i===j?q:a))}/>)}</div>
        </div>
      })}
      <div className="poseButtons">
        <Button icon={Diamond} kind="solid" tip="记录选中骨骼的姿势 (Shift+I)" onClick={()=>keyPose(l,index)}>记录姿势</Button>
        <Button icon={Copy} tip="复制骨骼姿势" onClick={()=>poseCopy(l,index)}/><Button icon={ClipboardPaste} tip="粘贴为姿势关键帧" onClick={()=>posePaste(l,index)}/>
      </div>
      {!compact&&<>
        {confirm?<div className="bakeCheck"><span>{confirm==='bake'?'将当前图层时段内这根骨骼的动作逐帧写入时间轴。此后它独立于原片段。':'移除这根骨骼的手动调整和关键帧，恢复原片段。'}</span>
          <div><Button kind="soft" onClick={()=>setConfirm(null)}>取消</Button>
            <Button kind="solid" onClick={()=>{if(confirm==='bake')bakeSelected(l,rig,index);else resetBone(l,index);setConfirm(null)}}>确认{confirm==='bake'?'展开':'恢复'}</Button></div>
        </div>:<>
          {clip&&!baked&&<Button icon={BetweenHorizontalStart} kind="soft" tip="把选中骨骼的原动作展开为逐帧关键帧" onClick={()=>setConfirm('bake')}>展开原动作到时间轴</Button>}
          {(baked||keyedBone(l,index)||channels.some(k=>l[boneTrack(index,k)]))&&<Button tip="清除这根骨骼的调整" onClick={()=>setConfirm('reset')}>恢复原动作</Button>}
          <p className="rigNote">{baked?'此骨骼使用独立关键帧。切换片段时会保留已展开的动作。':clip?'手调值会叠加在原动作上。选择「绑定姿势」可从静止开始。':'在时间轴上移动播放头，拖动关节或调整数值。'}</p></>}
      </>}
    </div>
  </div>
}
