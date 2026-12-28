import React,{useState,useRef} from 'react'
import {Diamond,ChevronLeft,ChevronRight,RotateCcw,Plus,Minus,Pipette,Paintbrush,PaintBucket,MoveUpRight,MoveDownLeft,Droplet,Eraser,Blend,Trash2,Crosshair,SlidersHorizontal,Focus} from 'lucide-react'
import {Drop,Switch,Button} from '../ui.jsx'
import {clamp,round} from '../math.mjs'
import {depthNumbers,depthModes,depthCurve,linearCurve,depthKeys,createDepth,setDepthKey,mapValue} from './data.mjs'
import {brushNames} from './paint.mjs'

export function Field({value,change,label,min,max,step=.1,digits=2,unit='',disabled=false}){
  const [draft,type]=useState(null),escape=useRef(false)
  function apply(){
    if(!escape.current&&draft!=null&&draft.trim()!==''&&Number.isFinite(Number(draft)))change(round(clamp(+draft,min,max),digits))
    escape.current=false;type(null)
  }
  return <label className="dpField">
    <input aria-label={label} type="number" inputMode="decimal" min={min} max={max} step={step} disabled={disabled}
      value={draft??String(round(value,digits))} onFocus={e=>e.target.select()} onChange={e=>type(e.target.value)}
      onKeyDown={e=>{
        if(e.key==='Escape'){e.stopPropagation();e.preventDefault();escape.current=true;e.currentTarget.blur()}
        if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}
        if(['ArrowUp','ArrowDown'].includes(e.key)){
          e.preventDefault()
          const current=draft!=null&&draft!==''&&Number.isFinite(+draft)?+draft:value
          const next=round(clamp(current+step*(e.key==='ArrowUp'?1:-1)*(e.shiftKey?10:1),min,max),digits)
          type(null);change(next)
        }
      }} onBlur={apply}/>
    {unit&&<span aria-hidden="true">{unit}</span>}
  </label>
}

export function Dial({label,value,change,min=0,max=100,unit='%',step=.1,digits=2,reset,keyButton}){
  const fill=100*clamp((value-min)/(max-min),0,1)
  return <div className="dpDial">
    <div className="dpDialLabel">{keyButton}<span title={reset?'双击恢复默认值':label} onDoubleClick={reset}>{label}</span></div>
    <input aria-label={label+'滑杆'} type="range" style={{'--fill':fill+'%'}} min={min} max={max} step={step} value={clamp(value,min,max)}
      onChange={e=>change(+e.target.value)} onDoubleClick={reset}/>
    <Field {...{label,value,change,min,max,unit,step,digits}}/>
  </div>
}

export function Param({api,k,label,unit='%',step=.1,digits=2}){
  const {d,live,tick,update}=api
  const key=depthKeys.includes(k),has=d.keys[k]?.some(row=>row[0]===tick)
  const [a,b,reset]=depthNumbers[k]
  const min=k==='high'?Math.max(a,round(d.low+.1,2)):a
  const max=k==='low'?Math.min(b,round(d.high-.1,2)):b
  function change(v){
    update(cur=>mapValue(cur,k,tick,v),k+'-'+tick)
  }
  const labelKey=label+(has?' · 移除关键帧':' · 添加关键帧')
  const keyButton=key&&<button className={'dpDiamond'+(d.keys[k]?' keyed':'')} aria-label={labelKey} title={labelKey}
    aria-pressed={!!has} onClick={()=>update(cur=>setDepthKey({...cur,[k]:live[k]},k,tick,has?null:live[k]))}>
    <Diamond size={12} fill={has?'currentColor':'none'}/></button>
  return <Dial {...{label,min,max,unit,step,digits,keyButton,change}} reset={()=>change(clamp(reset,min,max))} value={live[k]}/>
}
export function Check({label,value,change}){
  return <div className="dpCheck"><span>{label}</span><Switch label={label} checked={value} onChange={change}/></div>
}
export function Choose({label,value,change,options}){
  return <div className="dpChoose"><span>{label}</span><Drop tip={label} value={value} options={options} onChange={change}/></div>
}
export function Segments({label,value,change,options}){
  return <div className="dpSeg" role="group" aria-label={label}>{Object.entries(options).map(([v,text])=>
    <button key={v} onClick={()=>change(v)} aria-pressed={v===value} title={text}>{text}</button>)}</div>
}
function Head({children,right}){
  return <div className="dpHead"><h3>{children}</h3>{right}</div>
}
function KeyStrip({api,params}){
  const {d,layer:l,tick,go,frame,range,update}=api
  const keys=[...new Set(params.flatMap(k=>d.keys[k]?.map(row=>row[0])||[]))].filter(t=>t+l.origin>=range.start&&t+l.origin<=range.last).sort((a,b)=>a-b)
  const before=keys.findLast(t=>t<tick),after=keys.find(t=>t>tick)
  function reset(){
    update(cur=>{
      const keys={...cur.keys},next={...cur,keys}
      for(const k of params){delete keys[k];next[k]=api.live[k]}
      return next
    })
  }
  return <div className="dpKeyStrip">
    <span><Diamond size={11}/>{keys.length?'关键帧':'点菱形设置关键帧'} {keys.length||''}</span>
    <Button size={14} icon={ChevronLeft} tip="上一关键帧" disabled={before==null} onClick={()=>go(frame-tick+before)}/>
    <Button size={14} icon={ChevronRight} tip="下一关键帧" disabled={after==null} onClick={()=>go(frame-tick+after)}/>
    <Button size={13} icon={Trash2} tip="清除当前效果的关键帧" disabled={!keys.length} onClick={reset}/>
  </div>
}

function Curve({api}){
  const {d,set,histogram}=api
  const curve=d.curve,calc=depthCurve(curve)
  const [selected,choose]=useState(2),drag=useRef(null)
  const index=clamp(selected,0,curve.length-1)
  const [u,v]=curve[index]
  const interior=index>0&&index<curve.length-1
  const path=Array.from({length:241},(_,i)=>(i?'L':'M')+i+' '+(132-calc(i/240)*132).toFixed(3)).join(' ')
  function update(i,x,y,group=''){
    const points=curve.slice()
    const a=points[i-1]?.[0],b=points[i+1]?.[0]
    points[i]=[i===0?0:i===points.length-1?1:round(clamp(x,a+.01,b-.01),5),round(clamp(y,0,1),5)]
    set({curve:points},group)
  }
  function add(x,y){
    if(curve.length>=16||curve.some(p=>Math.abs(p[0]-x)<.01))return
    const i=curve.findIndex(p=>p[0]>x)
    if(i<=0)return
    set({curve:[...curve.slice(0,i),[round(x,5),round(y,5)],...curve.slice(i)]},'curve')
    choose(i);return i
  }
  function insert(){
    const gaps=curve.slice(1).map((point,i)=>point[0]-curve[i][0])
    const i=gaps.indexOf(Math.max(...gaps))
    const x=(curve[i][0]+curve[i+1][0])*.5
    add(x,calc(x))
  }
  function remove(i){
    if(!i||i>=curve.length-1)return
    set({curve:curve.filter((_,j)=>i!==j)});choose(i-1)
  }
  function xy(e){
    const r=e.currentTarget.getBoundingClientRect()
    return [clamp((e.clientX-r.x)/r.width,0,1),clamp(1-(e.clientY-r.y)/r.height,0,1)]
  }
  function indexAt(e){
    const [x,y]=xy(e)
    let nearest=-1,dist=10
    curve.forEach(([a,b],i)=>{
      const r=Math.hypot((a-x)*240,(b-y)*132)
      if(r<dist){nearest=i;dist=r}
    })
    return nearest
  }
  return <div className="dpCurveBlock">
    <Head right={<div className="dpRow">
      <Button icon={Plus} size={14} tip="添加曲线点" disabled={curve.length>=16} onClick={insert}/>
      <Button icon={Minus} size={14} tip="删除曲线点" disabled={!interior} onClick={()=>remove(index)}/>
      <Button icon={RotateCcw} size={13} tip="重置深度曲线" onClick={()=>{set({curve:linearCurve()});choose(2)}}/>
    </div>}>深度曲线</Head>
    <svg viewBox="0 0 240 132" className="dpCurve" tabIndex={0} preserveAspectRatio="none" role="group" aria-label="深度曲线"
      onPointerDown={e=>{
        if(e.button!==0)return
        e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId)
        let i=indexAt(e)
        if(i<0)i=add(...xy(e))
        if(i!=null){choose(i);drag.current=i}
      }}
      onPointerMove={e=>{if(drag.current!=null&&e.currentTarget.hasPointerCapture(e.pointerId))update(drag.current,...xy(e),'curve')}}
      onLostPointerCapture={()=>{drag.current=null}}
      onContextMenu={e=>{e.preventDefault();remove(indexAt(e))}}
      onKeyDown={e=>{
        const delta=e.shiftKey?.01:.001,k=e.key
        if(k==='Delete'||k==='Backspace'){remove(index);e.preventDefault()}
        if(k.startsWith('Arrow')){
          e.preventDefault()
          update(index,u+(k==='ArrowRight'?delta:k==='ArrowLeft'?-delta:0),v+(k==='ArrowUp'?delta:k==='ArrowDown'?-delta:0),'curve')
        }
      }}>
      <path d="M60 0V132 M120 0V132 M180 0V132 M0 33H240 M0 66H240 M0 99H240" className="dpGrid"/>
      <path d="M0 132L240 0" strokeDasharray="3 4" className="dpAxis"/>
      {histogram&&<path className="dpHist" d={'M0 132 '+histogram.bars.map((value,i)=>'L'+(i+.5)*240/128+' '+(132-122*value).toFixed(1)).join(' ')+' L240 132Z'}/>}
      <path d={path} className="dpCurveLine"/>
      {curve.map((point,i)=><circle key={i} cx={point[0]*240} cy={(1-point[1])*132} r={i===index?4.3:3.3} data-active={i===index}/>)}
    </svg>
    <div className="dpCurveRead">
      <span>输入</span><Field label="曲线输入" disabled={!interior} value={u*100} min={0} max={100} change={x=>update(index,x/100,v)} unit="%"/>
      <span>输出</span><Field label="曲线输出" value={v*100} min={0} max={100} change={y=>update(index,u,y/100)} unit="%"/>
    </div>
  </div>
}
function FineTune({api}){
  const {d,set,histogram,pick,selectPick}=api
  function reset(){const {low,high,gamma,invert,curve}=createDepth();set({low,high,gamma,invert,curve})}
  return <>
    <Head right={<div className="dpRow">
      <button className="dpMini" disabled={!histogram||histogram.high-histogram.low<2} onClick={()=>set({low:round(histogram.low,2),high:round(histogram.high,2)})}>自动定标</button>
      <Button tip="重置黑白场" size={13} icon={RotateCcw} onClick={reset}/>
    </div>}>远近范围</Head>
    <Param api={api} k="low" label="黑场"/>
    <Param api={api} k="high" label="白场"/>
    <Param api={api} k="gamma" label="中间调" step={.01} unit=""/>
    <div className="dpPickRow">
      {['low','high'].map((k,i)=><button key={k} aria-pressed={pick===k} onClick={()=>selectPick(pick===k?'':k)}>
        <Pipette size={13}/>{i?'取白点':'取黑点'}</button>)}
    </div>
    <Check label="反转远近" value={d.invert} change={invert=>set({invert})}/>
    <Curve api={api}/>
    <Head right={<Button tip="重置边缘细节" icon={RotateCcw} size={13} onClick={()=>{const {smooth,edge,expand,detail}=createDepth();set({smooth,edge,expand,detail})}}/>}>边缘与细节</Head>
    <Param api={api} k="smooth" label="平滑半径" unit="px" step={.05}/>
    <Param api={api} k="edge" label="原图护边"/>
    <Param api={api} k="expand" label="扩展近景" unit="px"/>
    <Param api={api} k="detail" label="细节增强"/>
    <p className="dpHint">负值收缩近景。护边强度越高，平滑时越贴合原图轮廓。</p>
  </>
}
const brushIcons={set:Paintbrush,near:MoveUpRight,far:MoveDownLeft,blur:Droplet,erase:Eraser,ramp:Blend,fill:PaintBucket}
function PaintTools({api}){
  const {d,set,brush,pen,layer:l,shot,pick,selectPick,size,show,view}=api
  const active=brush.single&&l.type==='video'
  const lines=d.strokes.filter(q=>active?q.at===shot.stamp:q.at==null)
  const fill=brush.tool==='fill',roundBrush=!fill&&brush.tool!=='ramp'
  const specified=brush.tool==='set'||brush.tool==='ramp'||fill
  return <>
    <Head>局部修深</Head>
    <div className="dpBrushTools">{Object.entries(brushNames).map(([k,v])=>{
      const Icon=brushIcons[k]
      return <button key={k} aria-pressed={brush.tool===k&&!pick} onClick={()=>{
        pen({tool:k});selectPick('')
        if(k==='fill'&&view==='result')show('map')
        if(k==='fill'&&!api.overlay)api.overlayMix(35)
        if(view==='source')show('map')
      }}><Icon size={16}/>{v}</button>
    })}</div>
    {l.type==='video'&&<Segments label="笔刷范围" value={active?'frame':'clip'} change={v=>pen({single:v==='frame'})} options={{frame:'仅当前帧',clip:'整个图层'}}/>}
    <Dial label="叠加原图" value={api.overlay} step={1} digits={0} change={v=>{api.overlayMix(v);if(!['heat','map','contours'].includes(api.view))api.show('map')}}/>
    <Head right={<Button icon={Pipette} tip="吸取笔刷深度" active={pick==='value'} onClick={()=>selectPick(pick==='value'?'':'value')}/>}>笔刷设置</Head>
    {specified&&<Dial label={brush.tool==='ramp'?'起始深度':'深度值'} value={brush.value} step={.01} change={value=>pen({value})}/>}
    {fill&&<>
      <Dial label="颜色容差" value={brush.tolerance} change={tolerance=>pen({tolerance})}/>
      <Dial label="向内羽化" value={brush.feather} unit="px" min={0} max={32} step={.1} change={feather=>pen({feather})}/>
    </>}
    {roundBrush&&<Dial label="笔刷直径" value={brush.size} min={1} max={Math.min(size*2,1800)} unit="px" step={1} digits={0} change={size=>pen({size})}/>}
    <Dial label="不透明度" value={brush.opacity} change={opacity=>pen({opacity})}/>
    {roundBrush&&<Dial label="边缘柔度" value={brush.softness} change={softness=>pen({softness})}/>}
    {roundBrush&&<Check label="压感控制大小" value={brush.pressure} change={pressure=>pen({pressure})}/>}
    {fill?<p className="dpHint">点一下画面，按原图颜色填充相连区域。按住 Alt 取深度。调小容差可减少溢出。</p>:brush.tool==='ramp'?<p className="dpHint">拖出一条线覆盖整幅深度图，终点深度为起始深度的反值。</p>:
      <p className="dpHint">在预览上涂抹。按住 Alt 取样，按 [ 或 ] 改变笔刷大小。按住空格拖动画面。</p>}
    <div className="dpRemove">
      <span>{'笔迹数'} {lines.length}</span>
      <Button icon={Trash2} size={13} kind="soft" disabled={!lines.length} onClick={()=>set({strokes:d.strokes.filter(q=>active?q.at!==shot.stamp:q.at!=null)})}>{active?'清除本帧笔迹':'清除全局笔迹'}</Button>
    </div>
    <p className="dpHint">原图叠加只辅助绘制，不会写入深度图。</p>
    <p className="dpHint">局部修深在黑白场和曲线之前生效。还原笔刷可以恢复分析或导入时的深度。</p>
  </>
}

function OutputTools({api}){
  const {d,set,show,selectPick,pick}=api,mode=d.mode
  const params={map:[],focus:['focal','band','radius'],fog:['focal','band','density'],matte:['focal','band'],parallax:['focal','shiftX','shiftY']}[mode]
  return <>
    <Head>应用方式</Head>
    <div className="dpModes">{Object.entries(depthModes).map(([k,v])=><button key={k} aria-pressed={mode===k} onClick={()=>{
      set({mode:k,side:k==='fog'?'far':'both'});show('result');selectPick('')
    }}><i data-mode={k}/>{v}</button>)}</div>
    {mode==='map'&&<p className="dpHint">作为灰度画面输出，可新建独立图层供亮度遮罩使用。</p>}
    {mode!=='map'&&<>
      <Head right={<button className="dpMini" aria-pressed={pick==='focal'} onClick={()=>selectPick(pick==='focal'?'':'focal')}><Crosshair size={13}/>{mode==='focus'?'点选焦点':'点选深度'}</button>}>深度控制</Head>
      {mode!=='parallax'&&<Segments label="作用范围" value={d.side} change={side=>set({side})} options={{far:'远景',both:'双侧',near:'近景'}}/>}
      <Param api={api} k="focal" label={mode==='focus'?'焦点深度':mode==='parallax'?'固定平面':'中心深度'}/>
      {mode!=='parallax'&&<>
        <Param api={api} k="band" label={mode==='focus'?'清晰范围':'范围宽度'}/>
        <Param api={api} k="falloff" label="过渡宽度"/>
      </>}
      {mode==='focus'&&<Param api={api} k="radius" label="虚化半径" unit="px"/>}
      {mode==='fog'&&<>
        <div className="dpCheck"><span>雾色</span><input type="color" aria-label="雾色" value={d.fogColor} onChange={e=>set({fogColor:e.target.value},'tint')}/></div>
        <Param api={api} k="density" label="雾浓度"/>
      </>}
      {mode==='matte'&&<Check label="反选深度范围" value={d.matteInvert} change={matteInvert=>set({matteInvert})}/>}
      {mode==='parallax'&&<>
        <Param api={api} k="shiftX" label="水平位移" unit="px"/>
        <Param api={api} k="shiftY" label="垂直位移" unit="px"/>
      </>}
      <KeyStrip api={api} params={params}/>
      {mode==='matte'&&<p className="dpHint">双侧保留中心范围，近景或远景保留相应一侧，其余区域透明。</p>}
      {mode==='parallax'&&<p className="dpHint">固定平面保持原位。位移过大会拉伸被遮挡的边缘。</p>}
    </>}
    <div className="dpSep"/>
    <Param api={api} k="strength" label="效果混合"/>
    <button className="dpWide" onClick={()=>show('result')}><Focus size={15}/>查看应用效果</button>
  </>
}
export function Adjustments({api}){
  const {tab,switchTab}=api
  return <aside className="dpRight">
    <div className="dpTabs">{[[SlidersHorizontal,'tune','精调'],[Paintbrush,'paint','笔刷'],[Focus,'effect','效果']].map(([Icon,k,label])=>
      <button key={k} aria-pressed={tab===k} onClick={()=>switchTab(k)}><Icon size={15}/>{label}</button>)}</div>
    <div className="dpPanelScroll" key={tab}>
      {tab==='tune'?<FineTune api={api}/>:tab==='paint'?<PaintTools api={api}/>:<OutputTools api={api}/>}
    </div>
  </aside>
}
