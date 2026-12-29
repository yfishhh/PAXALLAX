import React,{useState} from 'react'
import {Maximize,LocateFixed,Link2,Unlink2,PenTool,Plus,Replace,Shapes,Spline,BoxSelect} from 'lucide-react'
import {anchorBox,patch,pause,toast,update,assign,splitSelected} from './state.mjs'
import {ShapeRepeater} from './repeater-panel.jsx'
import {setValue,value,evaluate} from './project.mjs'
import {clamp,round} from './math.mjs'
import {contourNames,presetNames,silhouette,fitPath} from './contour.mjs'
import {maskTransform,frameMask,segments} from './mask-path.mjs'
import {centered,alignMask,switchSpace,fromMask,enterVector,startVector,addShapeMask} from './vector-tools.mjs'
import {Button,Row,Section,Drop,CheckBox,Field,ColorField,KeyButton,NumberField} from './ui.jsx'
import './vector.css'

function symbol(kind){
  const ratio=['capsule','ellipse','rect','round'].includes(kind)?.68:1
  const path=fitPath(silhouette(kind,24,24*ratio,{sides:kind==='polygon'?6:kind==='gear'?8:5,innerRadius:kind==='gear'?75:43}),22,22*ratio,16,16)
  return 'M'+path[0]+','+path[1]+segments(path).map(([,b,c,d])=>'C'+b+' '+c+' '+d).join('')+'Z'+(kind==='ring'?'M16 9a7 7 0 1 1 0 14a7 7 0 1 1 0 -14Z':'')
}
const icons=Object.fromEntries([...new Set([...Object.keys(contourNames),...Object.keys(presetNames)])].map(k=>[k,symbol(k)]))
export function ContourIcon({kind,size=21}){
  return <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" fill="none"><path d={icons[kind]} stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round"/></svg>
}
export function QuickMasks({l,m,s}){
  const [mode,setMode]=useState('replace'),[wide,expand]=useState(false),[size,resize]=useState(0)
  const [space,setSpace]=useState('frame')
  const follow=!['adjust','model'].includes(l.type)&&space==='layer'
  const options=wide?Object.keys(presetNames):['circle','square','round','ellipse']
  const replace=!!m&&mode==='replace'
  const ev=evaluate(l,s.frame,s.frame,s.p,s.p.layers.indexOf(l)+1)
  const box=follow?anchorBox(ev):{w:s.p.width,h:s.p.height}
  const t=replace?maskTransform(ev,m):null
  const basis=t?round(Math.min(t.b.w*t.sx,t.b.h*t.sy)/(['rect','round','ellipse','capsule'].includes(m.kind)?.82:1),2):Math.round(Math.min(box.w,box.h)*.62)
  const side=clamp(size||basis,1,65536)
  const change=v=>{setMode(v);resize(0)}
  return <div className="maskSeed">
    <div className="seedHeader"><b>居中蒙版</b>
      <div className="spacer"/>
      {m&&<div className="vectorTabs">
        <button type="button" aria-pressed={replace} onClick={()=>change('replace')} title="替换选中蒙版，保留羽化和反转"><Replace size={12}/>替换当前</button>
        <button type="button" aria-pressed={!replace} onClick={()=>change('add')}><Plus size={12}/>新增</button>
      </div>}
    </div>
    <div className="seedShapes">{options.map(k=><button key={k} type="button" title={(replace?'替换为':'添加')+'居中'+presetNames[k]+'蒙版'}
      aria-label={'居中'+presetNames[k]+'蒙版'} aria-pressed={!!(replace&&m.kind===k)} onClick={()=>{if(centered(k,replace?m.id:null,follow?'layer':'frame',side))resize(0)}}>
      <ContourIcon kind={k} size={25}/><b>{presetNames[k]}</b></button>)}</div>
    <div className="seedFooter">
      {['adjust','model'].includes(l.type)?<span>固定画面</span>:<Drop tip="新蒙版坐标系" value={space} options={{frame:'固定画面',layer:'跟随图层'}} onChange={v=>{setSpace(v);resize(0)}}/>}
      <NumberField n={side} tip="居中蒙版尺寸" unit="px" min={1} max={65536} precision={1} onChange={resize}/>
      <Button size={12} tip={wide?'收起蒙版形状':'更多蒙版形状'} onClick={()=>expand(!wide)}>{wide?'收起':'更多'}</Button>
    </div>
  </div>
}
export function MaskDimensions({s,l,m,tool}){
  const f=s.frame,ev=evaluate(l,f,f,s.p,s.p.layers.indexOf(l)+1),t=maskTransform(ev,m),frame=frameMask(l,m)
  const width=t.sx*t.b.w,height=t.sy*t.b.h
  const resize=(v,x)=>{
    const ratio=v/Math.max(.0001,x?width:height)
    pause()
    update(tar=>{
      for(const [prop,initial] of [[m.id+'_mx',t.sx],[m.id+'_my',t.sy]]){
        if(!m.linked&&prop!==m.id+(x?'_mx':'_my'))continue
        setValue(tar,prop,f,round(clamp(initial*100*ratio,.01,100000),6),s.auto)
      }
    },'maskSize'+m.id)
  }
  return <>
    <div className="two"><Button kind="soft" icon={Maximize} size={13} active={s.tool==='maskBox'} onClick={()=>tool('maskBox')}>整体变换</Button>
      <Button kind="soft" icon={LocateFixed} size={13} tip="蒙版对齐画面中心" onClick={()=>alignMask(m,true)}>画面居中</Button></div>
    {!['adjust','model'].includes(l.type)&&<Row title="坐标系"><Drop tip="当前蒙版坐标系" value={frame?'frame':'layer'} options={{frame:'固定画面',layer:'跟随图层'}} onChange={space=>switchSpace(m,space)}/></Row>}
    <div className="maskSizes">
      <span>尺寸</span><NumberField n={width} label="宽" tip="蒙版宽度" min={1} max={65536} onChange={v=>resize(v,true)}/>
      <Button tip="锁定蒙版比例" icon={m.linked?Link2:Unlink2} active={m.linked} size={12} onClick={()=>update(t=>{t.masks.find(q=>q.id===m.id).linked=!m.linked})}/>
      <NumberField n={height} label="高" tip="蒙版高度" min={1} max={65536} onChange={v=>resize(v,false)}/>
    </div>
    <details><summary>缩放与旋转</summary>
      <Field l={l} prop={m.id+'_mx'} label="蒙版缩放 X" unit="%" min={.01} max={100000} reset={100}/>
      <Field l={l} prop={m.id+'_my'} label="蒙版缩放 Y" unit="%" min={.01} max={100000} reset={100}/>
      <Field l={l} prop={m.id+'_angle'} label="蒙版旋转" unit="°" step={.25} reset={0}/>
      <div className="two">
        <Button kind="soft" onClick={()=>alignMask(m,false)}>图层居中</Button>
        <Button kind="soft" onClick={()=>update(t=>{for(const k of ['mx','my','angle'])setValue(t,m.id+'_'+k,f,k==='angle'?0:100,s.auto)})}>重置变换</Button>
      </div>
    </details>
    <details><summary>提取当前轮廓</summary>
      <Button kind="soft" icon={Shapes} size={13} onClick={()=>fromMask(m,false)}>生成形状图层</Button>
      {!l.matteSource&&<Button kind="soft" icon={Spline} size={13} onClick={()=>fromMask(m,true)}>转为独立图层遮罩</Button>}
      <p className="hint">提取当前帧的路径。原来的关键帧和路径会保留。</p>
    </details>
  </>
}

export function ShapePanel({l,s}){
  const isPath=l.shape==='path'&&l.path?.length>0,idx=isPath&&s.maskId?.startsWith('sv')?clamp(+s.maskId.slice(2),0,l.path.length-1):0
  const code='sv'+idx+'_path'
  const alphabet=l.path?.length?{path:'路径',...contourNames}:contourNames
  const setKind=k=>{
    if(k===l.shape)return
    const props={shape:k,openPath:k==='path'&&!!l.openPath}
    if(!l.k.sides&&(k==='polygon'||k==='star'||k==='gear'||k==='petal'))props.sides=k==='polygon'?6:k==='gear'?9:5
    if(!l.k.innerRadius)props.innerRadius=k==='ring'?66:k==='gear'?77:43
    assign(props);patch({tool:'select',maskVertex:null})
  }
  const field=(prop,min,max,unit,step,reset,label)=><Field {...{l,prop,min,max,step,reset,unit,label}} precision={['sides','copies'].includes(prop)?0:2}/>
  const color=(prop,tip)=><ColorField tip={tip} color={l[prop]} onChange={v=>assign({[prop]:v},prop)}/>
  function regular(circle){
    const k=Math.max(1,Math.min(value(l,'w',s.frame),value(l,'h',s.frame)))
    update(t=>{
      t.shape=circle?'ellipse':'rect';t.openPath=false
      if(!circle)setValue(t,'radius',s.frame,0,s.auto)
      setValue(t,'w',s.frame,k,s.auto);setValue(t,'h',s.frame,k,s.auto)
    },'',{tool:'select',maskVertex:null})
  }
  return <Section name="形状" right={<Button tip="钢笔绘制新形状" icon={PenTool} size={13} onClick={startVector}>钢笔</Button>}>
    <div className="shapeTypes">{Object.entries(contourNames).map(([kind,name])=><button type="button" key={kind} aria-label={'形状设为'+name} title={name} aria-pressed={l.shape===kind} onClick={()=>setKind(kind)}><ContourIcon kind={kind}/></button>)}</div>
    <Row title="类型"><Drop value={l.shape} tip="形状类型" options={alphabet} onChange={setKind}/></Row>
    {!isPath?<><div className="two"><Button kind="soft" onClick={()=>regular(true)}>正圆</Button><Button kind="soft" onClick={()=>regular(false)}>正方形</Button></div>
      {field('w',1,10000,'px')}{field('h',1,10000,'px')}
      {['star','petal','gear','polygon'].includes(l.shape)&&field('sides',3,60,'',1,5,l.shape==='star'?'星芒数':l.shape==='petal'?'花瓣数':l.shape==='gear'?'齿数':'边数')}
      {['ring','star','petal','spark','gear','arrow','cross'].includes(l.shape)&&field('innerRadius',1,99,'%',.25,43)}
      {['rect','diamond','star','gear','cross','arrow','polygon','triangle'].includes(l.shape)&&field('radius',0,5000,'px',.5,0)}
    </>:<>
      <div className="shapePathRow"><span>{l.path.length} 条轮廓</span>
        <Drop tip="编辑形状轮廓" options={l.path.map((_,i)=>[String(i),'轮廓 '+(i+1)])} value={String(idx)} onChange={v=>enterVector(+v)}/>
        {l[code]&&<KeyButton prop={code} label="形状路径" l={l}/>}</div>
      <Row title="填充规则"><Drop tip="轮廓填充规则" options={{nonzero:'非零环绕',evenodd:'奇偶镂空'}} value={l.winding} onChange={winding=>assign({winding})}/></Row>
      <Button kind="soft" tip="把每个连通部件拆成独立的形状图层" onClick={()=>splitSelected(true)}>拆分为部件</Button>
    </>}
    <div className="two">
      <Button kind="soft" size={13} icon={Spline} active={s.tool==='maskNodes'} tip={isPath?'编辑路径顶点':'按当前帧转为路径'} onClick={()=>enterVector(idx)}>{isPath?'编辑路径':'转为路径'}</Button>
      <Button kind="soft" size={13} icon={BoxSelect} tip="从形状轮廓生成蒙版" onClick={addShapeMask}>生成蒙版</Button>
    </div>
    {s.tool==='maskNodes'&&<p className="hint">拖动顶点或边线，双击边线加点，Alt 单击顶点切换曲柄。按 Enter 完成。</p>}
    {!l.openPath&&<Row title="填色">{color('fill','形状填色')}<CheckBox checked={!!l.hollow} onChange={v=>assign({hollow:v,stroke:v&&!l.stroke?4:l.stroke})}>空心</CheckBox></Row>}
    {!l.openPath&&!l.hollow&&<>
      <Row title="填充"><Drop value={l.fillMode} tip="形状填充方式" options={{solid:'纯色',linear:'线性渐变',radial:'径向渐变'}} onChange={fillMode=>assign({fillMode})}/></Row>
      {l.fillMode!=='solid'&&<>
        <Row title="终点颜色">{color('fillB','渐变终点色')}<Button kind="soft" onClick={()=>assign({fillB:l.fill,fill:l.fillB})}>交换</Button></Row>
        {field('fillAngle',-36000,36000,'°',.5,0)}{field('fillShift',-250,250,'%',.5,0)}
      </>}
      {field('fillAlpha',0,100,'%',1,100)}
    </>}
    <Row title="边框">{color('outline','边框颜色')}</Row>{field('stroke',0,600,'px',.5,0)}
    <details className="vectorMore"><summary>描边与路径修剪</summary>
      {!l.stroke&&!l.k.stroke&&<Button kind="soft" onClick={()=>assign({stroke:5,outline:'#e6e6e6'})}>开启描边</Button>}
      {field('outlineAlpha',0,100,'%',1,100)}
      <Row title="端点"><Drop tip="描边端点" value={l.lineCap} options={{round:'圆形',butt:'平头',square:'方头'}} onChange={lineCap=>assign({lineCap})}/></Row>
      <Row title="连接"><Drop tip="描边连接" value={l.lineJoin} options={{round:'圆角',bevel:'斜角',miter:'尖角'}} onChange={lineJoin=>assign({lineJoin})}/></Row>
      {field('dash',0,2000,'px',.5,0)}{field('gap',0,2000,'px',.5,10)}{field('dashOffset',-10000,10000,'px',.5,0)}
      {field('trimA',0,100,'%',.25,0)}{field('trimB',0,100,'%',.25,100)}{field('trimSpin',-36000,36000,'°',1,0)}
      <Button kind="soft" onClick={()=>{
        const end=Math.min(s.frame+s.p.fps,l.end-1,s.p.frames-1)
        if(s.frame>=end||s.frame<l.start)return toast('请先把播放头移到图层末帧以前')
        update(t=>{
          if(!t.stroke&&!t.k.stroke){t.stroke=5;t.outline=t.fill}
          if(!t.k.trimA)t.trimA=0
          t.hollow=true
          setValue(t,'trimB',s.frame,0,true)
          setValue(t,'trimB',end,100,true)
        },'',{expanded:{...s.expanded,[l.id]:true}})
      }}>一秒描边生长</Button>
      <p className="hint">仅修剪描边。生长会开启空心，在当前帧与终点写入两个关键帧。</p>
    </details>
    <ShapeRepeater l={l}/>
    <details className="vectorMore"><summary>重复排列</summary>
      <Row title="排列"><Drop value={l.repeater} options={{none:'关闭',linear:'直线',radial:'环形'}} tip="形状排列" onChange={repeater=>assign({repeater})}/></Row>
      {l.repeater!=='none'&&<>
        {field('copies',1,144,'',1,6)}
        {l.repeater==='linear'?<>{field('copyX',-4000,4000,'px',1,48)}{field('copyY',-4000,4000,'px',1,0)}</>:<>{field('copyRadius',0,10000,'px',.5,220)}{field('copySpan',-360,360,'°',1,360)}</>}
        {field('copyAngle',-36000,36000,'°',.5,0)}{field('copyScale',0,2000,'%',1,100)}{field('copyOpacity',0,100,'%',1,100)}
      </>}
    </details>
  </Section>
}
