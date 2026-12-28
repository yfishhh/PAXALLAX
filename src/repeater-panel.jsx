import {tr} from './locale/i18n.mjs'
import React from 'react'
import {Link2,Unlink2,RotateCw,UnfoldHorizontal,Repeat2,ChevronRight} from 'lucide-react'
import {Button,Field,Row,Switch,Drop} from './ui.jsx'
import {readRepeat,repeatIndex,repeatRecipe,repeatSpec,repeatRecipes,repeatFields,repeatInstances} from './repeater.mjs'
import {LINEAR} from './keyframes.mjs'
import {dimensions} from './sources.mjs'
import {clockFx} from './retime.mjs'
import {evaluate,key,setValue} from './project.mjs'
import {update,pause,toast,patch,applyEffect} from './state.mjs'
import './repeater.css'

const diagram=Object.fromEntries(repeatRecipes.map(([id])=>{
  const pose=repeatRecipe(id,{width:100,height:76},{type:'shape',stretch:100,scale:100},{w:16,h:16})
  const fields=Object.fromEntries(repeatFields.map((k,i)=>[k,pose[i]]))
  const list=[],m=repeatInstances(fields)
  for(let i=0;i<m.length;i+=8){
    list.push({alpha:m[i+3],transform:'matrix('+[m[i],m[i+4],m[i+1],m[i+5],m[i+2],m[i+6]].join(' ')+')'})
  }
  return [id,list]
}))
export function ShapeRepeater({l}){
  const current=l.fx.some(f=>f.type==='repeater')
  return <Button kind="soft" icon={Repeat2} size={15} onClick={()=>current?patch({inspect:'效果'}):applyEffect('repeater')}>
    {current?'编辑中继器':'添加中继器'}<ChevronRight size={13}/>
  </Button>
}
export function RepeatControls({l,fx,s,index}){
  const {p,frame}=s
  const sample=evaluate(l,frame,frame,p,p.layers.indexOf(l)+1)
  const q=readRepeat(sample,fx),mode=Math.round(q.mode),split=q.split>=.5
  const prop=k=>fx.id+'_'+repeatIndex[k]
  const layerPlate=l.fx.slice(0,index).some(f=>f.enabled&&!clockFx(f.type))||['model','particles','adjust'].includes(l.type)
  const field=(k,step=1,label)=>{
    const [name,v,min,max,unit]=repeatSpec[2][repeatIndex[k]]
    return <Field key={k} l={l} prop={prop(k)} label={label||name} reset={v} {...{min,max,step,unit}}/>
  }
  function choose(k,v){
    pause()
    update(t=>{
      if(k==='split'&&v&&!t.k[prop('sy')]&&!t.expr?.[prop('sy')]&&t[prop('sy')]===100){
        t[prop('sy')]=t[prop('sx')]
        if(t.k[prop('sx')])t.k[prop('sy')]=structuredClone(t.k[prop('sx')])
      }
      setValue(t,prop(k),frame,+v)
    })
  }
  function recipe(id){
    pause()
    const values=repeatRecipe(id,p,sample,dimensions(sample),layerPlate)
    update(t=>repeatFields.forEach((k,i)=>{
      if(!t.expr?.[prop(k)]||t.exprDisabled?.[prop(k)])setValue(t,prop(k),frame,values[i])
    }))
  }
  function animate(expand){
    const which=expand?'copies':mode===1?'phase':'offset',name=prop(which)
    const end=Math.min(frame+Math.round(p.fps),l.end-1,p.frames-1)
    if(frame<l.start||end<=frame){toast('将播放头移到图层内，至少留出两帧');return}
    if(l.expr?.[name]&&!l.exprDisabled?.[name]){toast('该属性由表达式控制，请先停用表达式');return}
    if(l.k[name]?.some(k=>k.f>frame&&k.f<=end)){toast('这段时间已有关键帧，请换一个起点');return}
    pause()
    const a=expand?1:q[which],b=expand?Math.max(2,q.copies):a+(mode===1?360:1)
    const ease=expand?[.18,.76,.3,1]:LINEAR
    update(t=>{key(t,name,frame,a,ease);key(t,name,end,b,ease)},'',{expanded:{...s.expanded,[l.id]:true},keySel:{id:l.id,prop:name,f:frame}})
    toast('已添加两个关键帧，可在时间轴调整时长和曲线')
  }
  return <div className="rpControls">
    <div className="rpPatterns" role="group" aria-label="中继器预设">
      {repeatRecipes.map(([id,label])=><button type="button" key={id} title={'应用「'+tr(label)+'」并按素材大小调整间距'} aria-label={'中继器预设「'+tr(label)+'」'} onClick={()=>recipe(id)}>
        <svg aria-hidden="true" viewBox="-54 -42 108 84">{diagram[id].map(({alpha,transform},i)=><rect key={i} x="-7" y="-7" width="14" height="14" rx="2" opacity={alpha} fill="currentColor" transform={transform}/>)}</svg>
        <span>{label}</span></button>)}
    </div>
    <Row title="排列方式"><Drop tip="中继器排列方式" value={mode} options={[[0,'直线'],[1,'环形'],[2,'网格']]} onChange={v=>choose('mode',v)}/></Row>
    {field('copies')}{field('offset',.1)}
    <div className="rpActions">
      <Button size={14} icon={UnfoldHorizontal} kind="soft" onClick={()=>animate(true)}>一秒展开</Button>
      <Button size={14} icon={mode===1?RotateCw:Repeat2} kind="soft" onClick={()=>animate(false)}>{mode===1?'旋转一圈':'前进一格'}</Button>
    </div>
    {mode===0?<>{field('x')}{field('y')}</>:mode===1?<>{field('radius')}{field('arc')}{field('phase')}{field('growth',.5)}
      <Row title="朝向"><Switch label="沿圆周旋转" checked={q.orient>=.5} onChange={v=>choose('orient',v)}/><span>沿圆周旋转</span></Row>
    </>:<>{field('columns')}{field('gapX')}{field('gapY')}{field('stagger')}</>}
    {mode!==1&&<Row title="对齐"><Drop tip="中继器对齐" value={Math.round(q.center)} options={[[0,'从原位开始'],[1,'居中排列']]} onChange={v=>choose('center',v)}/></Row>}
    <div className="rpTitle"><b>变换</b><Button size={14} icon={split?Unlink2:Link2} tip={split?'关联中继器缩放':'分开中继器缩放'} onClick={()=>choose('split',!split)}>{split?'独立缩放':'等比缩放'}</Button></div>
    {field('size',.5)}
    {field('sx',.5,split?'缩放 X':'每份缩放')}
    {split&&field('sy',.5)}
    {field('angle',.5)}{field('ax')}{field('ay')}
    <div className="rpTitle"><b>合成</b></div>
    {field('start',.5)}{field('end',.5)}
    <Row title="叠放次序"><Drop tip="中继器叠放次序" value={Math.round(q.above)} options={[[0,'新副本在下'],[1,'新副本在上']]} onChange={v=>choose('above',v)}/></Row>
    <p className="hint">副本数含原件，小数部分按透明度呈现。偏移可为负数。{layerPlate?'当前复制的是已渲染画面。':'副本与原件共用图层，位置和旋转逐份累加。'}</p>
  </div>
}
