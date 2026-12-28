import React from 'react'
import {tr} from './locale/i18n.mjs'
import {ScanLine,ChevronUp,ChevronDown,Eye,EyeOff,Unlink2,Trash2,Target,LocateFixed} from 'lucide-react'
import {get,patch,select,update,assign,edit,makeTrackSource,patchMatte,setTrackMatte} from './state.mjs'
import {Drop,Field,Switch,Button,Section,Row,NumberField} from './ui.jsx'
import {matteModes,matteOps,matteRefs,matteDefaults} from './track-matte.mjs'
import {visual} from './project.mjs'
import {startPick} from './parent.jsx'
function show(id){select(id,{tool:'select',inspect:'属性',maskVertex:null})}
export function MattePanel({s,l}){
  const idx=s.p.layers.findIndex(a=>a.id===l.id),above=s.p.layers[idx-1]
  const find=id=>s.p.layers.find(a=>a.id===id),src=find(l.matteSource)
  const refs=matteRefs(l)
  const choices=s.p.layers.map((a,i)=>[a,i]).filter(([a])=>a.id!==l.id&&visual(a)).map(([a,i])=>[a.id,(i+1)+' · '+a.name+(i===idx-1?tr(' (上一层)'):''),true])
  const more=choices.filter(([id])=>!refs.includes(id))
  const toggleSource=()=>edit(p=>{const a=p.layers.find(q=>q.id===src.id);a.hidden=!a.hidden;delete a.matteAutoHidden})
  return <Section name="图层遮罩" icon={ScanLine} right={src&&<div className="flex tight">
    <Switch label="启用图层遮罩" checked={l.matteEnabled!==false} onChange={matteEnabled=>assign({matteEnabled})}/>
    <Button tip="解除遮罩" icon={Unlink2} size={13} onClick={()=>setTrackMatte('')}/>
  </div>}>
    <div className="mattePick">
      <Button tip="拖到时间轴图层设置遮罩源，按住 Shift 追加" icon={Target} size={16}
        onPointerDown={e=>startPick(e,l,true)} onClick={e=>{if(!e.detail)document.querySelector('select[data-matte-source]')?.focus()}}/>
      <Drop data-matte-source="" tip="轨道遮罩源图层" value={l.matteSource||''} options={[['','选择遮罩来源…'],...choices]} onChange={v=>setTrackMatte(v)}/>
      {src&&<Button size={13} icon={src.hidden?EyeOff:Eye} tip={src.hidden?'同时显示遮罩源':'只用作遮罩'} onClick={toggleSource}/>}
    </div>
    {!src&&<>
      {above&&visual(above)&&<Button kind="soft" size={13} onClick={()=>setTrackMatte(above.id)}>用上一层「{literal(above.name.slice(0,11))}」作遮罩</Button>}
      <div className="two"><Button kind="soft" onClick={()=>makeTrackSource('ellipse')}>新建圆形遮罩</Button><Button kind="soft" onClick={()=>makeTrackSource('rect')}>新建方形遮罩</Button></div>
      <p className="hint">从圆靶拖向时间轴上的图层，或选择上方来源。遮罩源可供多层共用。</p>
    </>}
    {src&&<>
      <Row title="通道"><Drop tip="遮罩通道模式" value={l.matteMode||'alpha'} options={matteModes} onChange={v=>setTrackMatte(undefined,v)}/></Row>
      <div className="two"><Button kind="soft" size={12} icon={LocateFixed} onClick={()=>show(src.id)}>选中遮罩层</Button>
        <Button kind="soft" onClick={()=>setTrackMatte(undefined,l.matteMode.endsWith('Invert')?l.matteMode.slice(0,-6):l.matteMode+'Invert')}>反转通道</Button></div>
      {(l.matteExt||[]).map((q,i)=><div className="matteExtra" key={q.id}>
        <div className="matteLabel">
          <Button icon={q.enabled?Eye:EyeOff} size={13} tip={'切换附加遮罩 '+(i+1)} onClick={()=>patchMatte(i,{enabled:!q.enabled})}/>
          <button title="选中来源图层" onClick={()=>show(q.id)}>{literal(find(q.id)?.name)}</button>
          <Button icon={ChevronUp} size={13} tip="上移附加遮罩" disabled={!i} onClick={()=>patchMatte(i,{step:-1})}/>
          <Button icon={ChevronDown} size={13} tip="下移附加遮罩" disabled={i===l.matteExt.length-1} onClick={()=>patchMatte(i,{step:1})}/>
          <Button icon={Trash2} size={13} tip="移除附加遮罩" onClick={()=>patchMatte(i,null)}/>
        </div>
        <div className="two"><Drop options={matteOps} tip={'叠加方式 '+(i+1)} value={q.op} onChange={op=>patchMatte(i,{op})}/>
          <Drop options={matteModes} tip={'附加通道 '+(i+1)} value={q.mode} onChange={mode=>patchMatte(i,{mode})}/></div>
        <Row title="参与强度"><NumberField min={0} max={100} unit="%" tip={'参与强度 '+(i+1)} n={q.strength} onChange={strength=>patchMatte(i,{strength},'matte'+i)}/></Row>
      </div>)}
      {more.length>0&&refs.length<8&&<Drop tip="追加遮罩来源" value="" options={[['','＋ 追加遮罩来源…'],...more]} onChange={v=>v&&setTrackMatte(v,'alpha',true)}/>}
      <Field l={l} prop="matteMix" min={0} max={100} reset={100} unit="%"/>
      <Field l={l} prop="matteBlur" min={0} max={300} step={.5} reset={0} unit="px"/>
      <details><summary>黑白场与阈值</summary>
        <Field l={l} prop="matteBlack" min={0} max={99.99} step={.2} reset={0} unit="%"/>
        <Field l={l} prop="matteWhite" min={.01} max={100} step={.2} reset={100} unit="%"/>
        <p className="hint">黑白场越接近，边界越硬。白场低于黑场时，以黑场作为阈值。</p>
      </details>
    </>}
  </Section>
}
