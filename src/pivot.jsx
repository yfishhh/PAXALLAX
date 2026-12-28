import React,{useState} from 'react'
import {Focus,AlignCenter} from 'lucide-react'
import {gridPivot,anchorNames} from './pivot.mjs'
import {dimensions} from './sources.mjs'
import {value} from './keyframes.mjs'
import {centerSelection} from './state.mjs'
import {Button,CheckBox} from './ui.jsx'
import './pivot.css'

export function Pivot({s,l}){
  const [keep,retain]=useState(true),[over,hover]=useState(-1)
  const f=s.frame,ax=value(l,'ax',f),ay=value(l,'ay',f)
  const box=dimensions({...l,w:value(l,'w',f),h:value(l,'h',f),size:value(l,'size',f),tracking:value(l,'tracking',f)})
  const active=anchorNames.findIndex((_,i)=>{
    const [x,y]=gridPivot(i,box)
    return Math.abs(x-ax)<.01&&Math.abs(y-ay)<.01
  })
  return <div className="pivot">
    <div className="pivotGrid" role="group" aria-label="锚点九宫格" onPointerLeave={()=>hover(-1)}>
      {anchorNames.map((name,i)=><button type="button" key={name} aria-pressed={active===i} aria-label={'锚点'+name}
        onFocus={()=>hover(i)} onBlur={()=>hover(-1)} onPointerEnter={()=>hover(i)}
        title={'锚点'+name+(keep?'，补偿当前位置':'，只移动锚点')+(s.auto?'，自动打帧':'')}
        onClick={()=>centerSelection(true,i,keep)}><i/></button>)}
    </div>
    <div className="pivotOptions">
      <div><b>锚点</b><span>{anchorNames[over>=0?over:active]||'自定义'}</span>
        {s.auto&&<small>自动打帧</small>}</div>
      <CheckBox checked={keep} onChange={retain}>保持画面位置</CheckBox>
      <div className="two centerPair">
        <Button kind="soft" icon={Focus} size={13} tip="锚点居中 (Ctrl+Alt+Home)" onClick={()=>centerSelection(true,4,keep)}>居中</Button>
        <Button kind="soft" icon={AlignCenter} size={13} tip="画面居中 (Ctrl+Home)" onClick={()=>centerSelection(false)}>画面居中</Button>
      </div>
    </div>
  </div>
}
