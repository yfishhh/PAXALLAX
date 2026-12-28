import {tr} from './locale/i18n.mjs'
import React,{useRef,useState} from 'react'
import {RotateCcw,Trash2,Upload,Download,Check,Pipette,Eye,WandSparkles,SlidersHorizontal,Plus} from 'lucide-react'
import {Button,NumberField,Row,Switch} from './ui.jsx'
import {clamp,round} from './math.mjs'
import {autoGrade,tonalNames,bandNames,hueDegrees,curveNames,neutralGrade,evaluator,linear,gradeRanges,groups} from './grade.mjs'
import {histogramShape} from './grade-scopes.jsx'

export function GradeSlider({label,value,onChange,min=-100,max=100,step=1,unit='',initial=0,help}){
  const pos=n=>(n-min)*100/(max-min)+'%'
  return <div className="ccParam" style={{'--axis':pos(initial),'--from':pos(Math.min(initial,value)),'--to':pos(Math.max(initial,value))}}>
    <button className="ccName" title={help||'单击重置「'+tr(label)+'」'} aria-label={'重置'+label} onClick={()=>onChange(initial)}>{label}</button>
    <div className="ccRail"><input type="range" aria-label={label+'滑杆'} min={min} max={max} step={step} value={value} onDoubleClick={()=>onChange(initial)} onChange={e=>onChange(+e.target.value)}/></div>
    <NumberField n={value} tip={label} min={min} max={max} step={step} reset={initial} unit={unit} precision={step<1?2:0} onChange={onChange}/>
  </div>
}
function disc(x,y){
  const s=100/Math.max(100,Math.hypot(x,y))
  return [round(x*s,2),round(y*s,2)]
}
const arrows={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowRight:[1,0],ArrowLeft:[-1,0]}
function Wheel({i,value,apply}){
  const [x,y,lum]=value,name=tonalNames[i]
  const place=e=>{
    const r=e.currentTarget.getBoundingClientRect()
    apply([...disc(((e.clientX-r.left)/r.width-.5)*200,((e.clientY-r.top)/r.height-.5)*200),lum])
  }
  const rho=Math.round(Math.hypot(x,y)),phi=rho?(Math.round(Math.atan2(y,x)*180/Math.PI)+360)%360:0
  return <div className="ccWheel">
    <div className="ccCaption"><b>{name}</b><Button tip={'重置'+name+'色轮'} size={12} icon={RotateCcw} onClick={()=>apply([0,0,0])}/></div>
    <button type="button" className="ccDisc" aria-label={name+'色轮，色相 '+phi+' 度，强度 '+rho} title="拖动染色 · 方向键微调 · 双击回到中心"
      onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);place(e)}}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))place(e)}}
      onDoubleClick={()=>apply([0,0,lum])}
      onKeyDown={e=>{
        const d=arrows[e.key]
        if(!d&&e.key!=='Home')return
        e.preventDefault()
        const step=e.shiftKey?10:1
        apply(d?[...disc(x+d[0]*step,y+d[1]*step),lum]:[0,0,lum])
      }}>
      <span className="ccCross"/><i style={{left:(x+100)/2+'%',top:(y+100)/2+'%'}}/>
    </button>
    <div className="ccWheelRead">
      <NumberField n={phi} min={0} max={360} reset={0} precision={0} unit="°" tip={name+'色相'} onChange={v=>apply([...disc(Math.cos(v*Math.PI/180)*(rho||1),Math.sin(v*Math.PI/180)*(rho||1)),lum])}/>
      <NumberField n={rho} min={0} max={100} reset={0} precision={0} unit="%" tip={name+'染色量'} onChange={v=>apply([...disc(Math.cos(phi*Math.PI/180)*v,Math.sin(phi*Math.PI/180)*v),lum])}/>
    </div>
    <div className="ccLuma"><input type="range" title={name+'亮度'} aria-label={name+'亮度'} min={-100} max={100} value={lum} onDoubleClick={()=>apply([x,y,0])} onChange={e=>apply([x,y,+e.target.value])}/><span>{lum>0?'+':''}{lum}</span></div>
  </div>
}
function Wheels({g,set}){
  return <div className="ccWheels">{g.wheels.map((v,i)=>
    <Wheel key={i} i={i} value={v} apply={next=>set({wheels:g.wheels.map((a,j)=>i===j?next:a)},'wheel'+i)}/>
  )}</div>
}

const colors=['#eeeeee','#ff8084','#70d6a4','#79a7ff']
function Curves({g,set,base}){
  const [channel,pick]=useState(0),[active,choose]=useState(0),drag=useRef(null)
  const points=g.curves[channel],c=colors[channel],selected=Math.min(active,points.length-1)
  const change=(curve,i)=>{
    set({curves:g.curves.map((v,j)=>channel===j?curve:v)},'curve'+channel)
    choose(i)
  }
  const f=evaluator(points),xy=([x,y])=>(10+x*280)+' '+(290-280*y)
  const current=points[selected]
  const path=Array.from({length:161},(_,i)=>(i?'L':'M')+xy([i/160,f(i/160)])).join('')
  const update=(list,i,x,y)=>{
    const p=list.slice()
    p[i]=[i===0?0:i===p.length-1?1:clamp(x,p[i-1][0]+1/510,p[i+1][0]-1/510),clamp(y,0,1)]
    change(p,i);return p
  }
  const remove=i=>{if(i>0&&i<points.length-1)change(points.filter((_,j)=>i!==j),i-1)}
  function coords(e){
    const r=e.currentTarget.getBoundingClientRect()
    return [clamp(((e.clientX-r.left)/r.width*300-10)/280,0,1),clamp(1-((e.clientY-r.top)/r.height*300-10)/280,0,1)]
  }
  function down(e){
    if(e.button!==0)return
    const [x,y]=coords(e)
    let i=points.findIndex(([a,b])=>Math.hypot(x-a,y-b)<.045),curve=points
    if(i<0){
      if(points.length>=24)return
      i=points.findIndex(([a])=>a>=x)
      if(i<=0||points[i][0]-x<1/510||x-points[i-1][0]<1/510)return
      curve=points.slice();curve.splice(i,0,[x,y]);change(curve,i)
    }
    choose(i);drag.current={curve,i};e.currentTarget.setPointerCapture(e.pointerId)
  }
  const bg=base?.hist[channel?channel-1:3]
  return <div className="ccCurves">
    <div className="ccCaption">
      <div className="ccSeg">{['RGB','R','G','B'].map((name,i)=><button key={name} aria-label={curveNames[i]} aria-pressed={channel===i} style={{color:colors[i]}} onClick={()=>{pick(i);choose(0)}}>{name}</button>)}</div>
      <Button icon={RotateCcw} size={14} tip="重置当前曲线" onClick={()=>change(linear(),0)}/>
    </div>
    <svg aria-label="调色曲线编辑器" className="ccCurve" viewBox="0 0 300 300" tabIndex={0}
      onPointerDown={down} onPointerMove={e=>{
        if(!drag.current||!e.currentTarget.hasPointerCapture(e.pointerId))return
        const d=drag.current;d.curve=update(d.curve,d.i,...coords(e))
      }} onLostPointerCapture={()=>{drag.current=null}}
      onContextMenu={e=>{e.preventDefault();const [x,y]=coords(e);remove(points.findIndex(([a,b])=>Math.hypot(a-x,b-y)<.05))}}
      onKeyDown={e=>{
        if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove(selected);return}
        const d=arrows[e.key]
        if(!d)return
        e.preventDefault()
        const k=(e.shiftKey?10:1)/255
        update(points,selected,current[0]+k*d[0],current[1]-k*d[1])
      }}>
      {Array.from({length:9},(_,i)=>{const a=10+35*i;return <path key={i} d={'M10 '+a+'H290M'+a+' 10V290'} stroke={i%2?'#202126':'#37383d'}/>})}
      {bg&&<path transform="translate(10 10)" fill={c} opacity=".13" d={histogramShape(bg,280,280)+'L280 280L0 280Z'}/>}
      <path d="M10 290L290 10" stroke="#64656c" strokeDasharray="4 4"/>
      <path d={path} stroke={c} strokeWidth="2.2" fill="none"/>
      {points.map(([x,y],i)=><circle key={i} cx={10+x*280} cy={290-y*280} r={selected===i?5:4} fill={selected===i?c:'#111'} stroke={c} strokeWidth="1.7"/>)}
    </svg>
    <div className="ccCurveRead">
      <button title="上一个点" disabled={selected===0} onClick={()=>choose(selected-1)}>‹</button><b>{selected+1} / {points.length}</b>
      <button title="下一个点" disabled={selected===points.length-1} onClick={()=>choose(selected+1)}>›</button>
      {['输入','输出'].map((name,i)=><label key={i}>{name}<NumberField tip={'曲线'+name} min={0} max={255} precision={0} disabled={i===0&&(selected===0||selected===points.length-1)}
        n={Math.round(current[i]*255)} onChange={v=>update(points,selected,...current.map((n,j)=>i===j?v/255:n))}/></label>)}
      <Button icon={Trash2} size={14} tip="删除曲线点" disabled={!selected||selected===points.length-1} onClick={()=>remove(selected)}/>
    </div>
    <p className="hint">单击添加点，拖动调整。右键点或按 Delete 删除。方向键可微调选中的点。</p>
  </div>
}

function Hsl({g,set,band,pick}){
  function update(i,n){
    set({bands:g.bands.map((v,j)=>j===band?v.map((m,k)=>i===k?n:m):v)},'band'+band+i)
  }
  return <>
    <div className="ccBands">{bandNames.map((name,i)=><button key={name} aria-label={name+'色段'} title={name+'色段'} aria-pressed={i===band} onClick={()=>pick(i)} style={{'--hue':hueDegrees[i]+'deg'}}/>)}</div>
    <div className="ccCaption"><b>{bandNames[band]}色段</b><Button icon={RotateCcw} tip="重置当前色段" size={14} onClick={()=>set({bands:g.bands.map((v,i)=>i===band?[0,0,0]:v)})}/></div>
    {['色相偏移','色段饱和度','色段明度'].map((label,i)=><GradeSlider key={i} label={label} value={g.bands[band][i]} onChange={n=>update(i,n)} min={i?-100:-180} max={i?100:180} unit={i?'%':'°'}/>)}
  </>
}
function Cube({g,set,save,load,sl}){
  const input=useRef(null)
  return <>
    <h4>3D 查找表</h4>
    <input type="file" hidden ref={input} accept=".cube" aria-label="读取调色 LUT 文件" onChange={e=>{load(e.target.files[0]);e.target.value=''}}/>
    <button className="ccFile" onClick={()=>input.current.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();load(e.dataTransfer.files[0])}}>
      {g.lut?<Check size={23}/>:<Upload size={23}/>}<b>{g.lut?.name?literal(g.lut.name):'导入 .cube 文件'}</b>
      <span>{g.lut?g.lut.size+'³　·　单击替换':'支持拖入 2 至 65 阶的 3D LUT'}</span>
    </button>
    {g.lut&&<>{sl('lutMix')}<Button kind="soft" icon={Trash2} size={14} onClick={()=>set({lut:null})}>移除查找表</Button></>}
    <p className="hint">查找表在曲线之后、质感之前应用。数据随工程保存。</p>
    <h4>导出颜色</h4>
    <Button icon={Download} kind="soft" size={15} onClick={save}>导出 33³ LUT</Button>
    <p className="hint">保留颜色、曲线、选色和当前强度。颗粒、晕染、暗角等空间效果请用「保存预设」保留。</p>
  </>
}
export function GradeTools({section,g,set,base,band,setBand,picker,setPicker,showMask,mask,load,save}){
  function sl(key){
    const [label,min,max,initial=0,step=1,unit='']=gradeRanges[key]
    return <GradeSlider key={key} {...{label,min,max,initial,step,unit}} value={g[key]} onChange={v=>{
      if(key==='lumMin')v=Math.min(v,g.lumMax)
      if(key==='lumMax')v=Math.max(v,g.lumMin)
      set({[key]:v},key)
    }}/>
  }
  const reset=()=>{
    const defaults=neutralGrade()
    set(Object.fromEntries(groups[section].map(k=>[k,defaults[k]])))
    if(section===3)showMask(false)
  }
  const take=(mode,label)=><Button size={14} kind="soft" icon={Pipette} active={picker===mode} onClick={()=>setPicker(picker===mode?'':mode)}>{label}</Button>
  return <div className="ccTools scroll">
    <div className="ccInner">
      {section===0&&<>
        <div className="ccPair"><Button kind="soft" size={14} icon={WandSparkles} disabled={!base} onClick={()=>set(autoGrade(base.hist[3]))}>自动校正</Button>{take('white','白平衡取样')}</div>
        <h4>白平衡与曝光</h4>
        {['exposure','warmth','tint'].map(sl)}
        <h4>明暗</h4>
        {['contrast','pivot','highlights','shadows','whites','blacks'].map(sl)}
        <h4>色彩</h4>
        {['vibrance','saturation','fade'].map(sl)}
      </>}
      {section===1&&<>
        <Wheels g={g} set={set}/>
        <h4>色调范围</h4>{sl('balance')}{sl('overlap')}
        <p className="hint">向外拖动加深染色，下方滑杆调整亮度。双击色轮回到中心。</p>
      </>}
      {section===2&&<Curves g={g} set={set} base={base}/>}
      {section===3&&<>
        <div className="ccPair">{take('band','取样色段')}{take('isolate','吸取选区')}</div>
        <Hsl g={g} set={set} band={band} pick={setBand}/>
        <h4>局部调色</h4>
        <Row title="仅限选区"><Switch label="仅对选区调色" checked={g.isolate} onChange={v=>{set({isolate:v});if(!v)showMask(false)}}/></Row>
        {g.isolate?<><div className="ccPair"><Button icon={Eye} size={14} kind="soft" active={mask} onClick={()=>showMask(!mask)}>{mask?'返回画面':'查看选区'}</Button>
          <Button kind="soft" active={g.invertKey} onClick={()=>set({invertKey:!g.invertKey})}>反转选区</Button></div>
          {['keyHue','keyWidth','keySoft','satMin','lumMin','lumMax'].map(sl)}
        </>:<p className="hint">吸取画面上的颜色，把整套调色限制在该颜色附近。可用反转保护指定颜色。</p>}
      </>}
      {section===4&&<>
        <h4>光线与细节</h4>
        {['detail','diffusion','bloom','threshold','radius'].map(sl)}
        <h4>胶片颗粒</h4>{['grain','grainSize','grainColor'].map(sl)}
        <h4>镜头边缘</h4>{['vignette','reach','feather'].map(sl)}
        <p className="hint">暗角为负值时会提亮边缘。颗粒随画面时间变化，定格时保持静止。</p>
      </>}
      {section===5&&<Cube {...{g,set,save,load,sl}}/>}
      <Button size={13} className="ccReset" icon={RotateCcw} onClick={reset}>重置本页</Button>
    </div>
  </div>
}
