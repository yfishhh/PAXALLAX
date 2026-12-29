import {tr} from './locale/i18n.mjs'
import React,{useRef,useState,useEffect} from 'react'
import {RotateCcw,Trash2,Upload,Download,Check,Pipette,Eye,WandSparkles,SlidersHorizontal,Plus} from 'lucide-react'
import {Button,NumberField,Row,Switch,ColorField,Drop} from './ui.jsx'
import {AreaControls} from './grade-area.jsx'
import {clamp,round} from './math.mjs'
import {autoGrade,tonalNames,bandNames,hueDegrees,curveNames,neutralGrade,evaluator,linear,gradeRanges,groups,relationNames,flatCurve,channelDefaults} from './grade.mjs'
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
function Curves({g,set,base,take,focusPoint,setPicker}){
  const [channel,pick]=useState(0),[active,choose]=useState(0),drag=useRef(null)
  const [relation,select]=useState(-1),secondary=relation>=0,wrap=secondary&&relation<3
  const field=secondary?'relations':'curves',which=secondary?relation:channel
  const points=g[field][which],c=colors[secondary?0:channel],selected=Math.min(active,points.length-1)
  useEffect(()=>{if(focusPoint&&focusPoint.k===relation)choose(focusPoint.index)},[focusPoint])
  const change=(curve,i)=>{
    set({[field]:g[field].map((v,j)=>which===j?curve:v)},field+which)
    choose(i)
  }
  const f=evaluator(points,wrap),xy=([x,y])=>(10+x*280)+' '+(290-280*y)
  const current=points[selected]
  const path=Array.from({length:161},(_,i)=>(i?'L':'M')+xy([i/160,f(i/160)])).join('')
  const update=(list,i,x,y)=>{
    const p=list.slice()
    p[i]=[i===0?0:i===p.length-1?1:clamp(x,p[i-1][0]+1/510,p[i+1][0]-1/510),clamp(y,0,1)]
    if(wrap&&(i===0||i===p.length-1))p[i?0:p.length-1]=[i?0:1,p[i][1]]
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
  const bg=secondary?relation===3?base?.hist[3]:null:base?.hist[channel?channel-1:3]
  const inputMax=wrap?360:secondary?100:255,outMax=relation===0?180:secondary?100:255
  return <div className="ccCurves">
    <Drop tip="曲线类型" options={[[-1,'RGB 与通道'],...relationNames.map((name,i)=>[i,name])]} value={relation} onChange={v=>{select(+v);choose(0);setPicker('')}}/>
    <div className="ccCaption">
      {secondary?take('relation'+relation,'取样定位'):<div className="ccSeg">{['RGB','R','G','B'].map((name,i)=><button key={name} aria-label={curveNames[i]} aria-pressed={channel===i} style={{color:colors[i]}} onClick={()=>{pick(i);choose(0)}}>{name}</button>)}</div>}
      <Button icon={RotateCcw} size={14} tip="重置当前曲线" onClick={()=>change(secondary?flatCurve():linear(),0)}/>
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
      <path d={secondary?'M10 150H290':'M10 290L290 10'} stroke="#64656c" strokeDasharray="4 4"/>
      <path d={path} stroke={c} strokeWidth="2.2" fill="none"/>
      {points.map(([x,y],i)=><circle key={i} cx={10+x*280} cy={290-y*280} r={selected===i?5:4} fill={selected===i?c:'#111'} stroke={c} strokeWidth="1.7"/>)}
    </svg>
    {secondary&&<div className={'ccSpectrum '+(wrap?'hues':relation===4?'sats':'')}/>}
    <div className="ccCurveRead">
      <button title="上一个点" disabled={selected===0} onClick={()=>choose(selected-1)}>‹</button><b>{selected+1} / {points.length}</b>
      <button title="下一个点" disabled={selected===points.length-1} onClick={()=>choose(selected+1)}>›</button>
      {['输入','输出'].map((name,i)=><label key={i}>{name}<NumberField tip={'曲线'+name} min={i&&secondary?-outMax:0} max={i?outMax:inputMax} precision={0} disabled={i===0&&(selected===0||selected===points.length-1)}
        n={Math.round(i?(secondary?2*current[1]-1:current[1])*outMax:current[0]*inputMax)} onChange={v=>update(points,selected,i?current[0]:v/inputMax,i?secondary?(1+v/outMax)*.5:v/outMax:current[1])}/></label>)}
      <Button icon={Trash2} size={14} tip="删除曲线点" disabled={!selected||selected===points.length-1} onClick={()=>remove(selected)}/>
    </div>
    {secondary&&<p className="hint">{relation===0?'输入为色相角度，输出为偏移角度。最左端与最右端联动。':'中线保持原值。向上增加，向下减少。取样会按原画颜色在曲线上定位。'}</p>}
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
const ramps=[
  ['晚霞',['#121631','#c94d6b','#fff2cc']],['蓝晒',['#020a2c','#235dcc','#e6faff']],
  ['琥珀',['#180e10','#ad4c18','#fff7c7']],['铂金',['#171419','#928c8b','#edeee9']],
  ['紫外',['#0a051f','#853bce','#ffd7ad']],['赤墨',['#080608','#d5001d','#ffefe4']]
]
function ColorMixer({g,set,sl,picker,setPicker}){
  const [row,select]=useState(0),unit=channelDefaults()
  const change=(v,i)=>set({channels:g.channels.map((line,j)=>j===row?v:line)},i==null?'':'mix'+row+i)
  const useMap=(mapColors,key='')=>{setPicker('');set({mapColors,mapMix:g.mapMix||85},key)}
  return <>
    <div className="ccCaption"><b>通道混合器</b><Button icon={RotateCcw} size={13} tip="重置输出通道" onClick={()=>change(unit[row])}/></div>
    <div className="ccSeg ccChannels">{['输出红','输出绿','输出蓝'].map((label,i)=><button key={i} aria-pressed={i===row} style={{color:colors[i+1]}} onClick={()=>select(i)}>{label}</button>)}</div>
    {['红分量','绿分量','蓝分量','常数偏移'].map((label,i)=><GradeSlider key={row+':'+i} label={label} value={g.channels[row][i]} initial={unit[row][i]} min={i===3?-100:-200} max={i===3?100:200} unit="%" onChange={v=>change(g.channels[row].map((x,j)=>i===j?v:x),i)}/>)}
    <Row title="保持亮度"><Switch label="混色保持亮度" checked={g.keepLuma} onChange={keepLuma=>set({keepLuma})}/></Row>
    <h4>渐变映射</h4>
    <div className="ccRamps">{ramps.map(([name,inks])=><button type="button" key={name} title={name} aria-label={name} aria-pressed={g.mapColors.every((c,i)=>c===inks[i])&&g.mapMix>0} style={{background:'linear-gradient(105deg,'+inks.join(',')+')'}} onClick={()=>useMap(inks)}/>)}</div>
    <div className="ccRamp" style={{background:'linear-gradient(90deg,'+g.mapColors[0]+','+g.mapColors[1]+' '+g.mapMid+'%,'+g.mapColors[2]+')'}}>
      <input type="range" aria-label="拖动渐变中点" min={2} max={98} value={g.mapMid} onChange={e=>set({mapMid:+e.target.value,mapMix:g.mapMix||85},'mapMid')}/>
    </div>
    {['暗部映射色','中间映射色','亮部映射色'].map((name,i)=><div className="ccInk" key={name}>
      <span>{name}</span><ColorField tip={name} color={g.mapColors[i]} onChange={v=>useMap(g.mapColors.map((c,j)=>i===j?v:c),'ink'+i)}/>
      <Button tip={'吸取'+name} icon={Pipette} size={13} active={picker==='ink'+i} onClick={()=>setPicker(picker==='ink'+i?'':'ink'+i)}/>
    </div>)}
    {sl('mapMid')}{sl('mapLuma')}{sl('mapMix')}
    <Button kind="soft" onClick={()=>set({mapColors:g.mapColors.slice().reverse(),mapMid:100-g.mapMid,mapMix:g.mapMix||85})}>反转渐变</Button>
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
    <p className="hint">保留混色、曲线、选色和当前强度。局部区域、颗粒、光晕与暗角请用「保存预设」保留。</p>
  </>
}
export function GradeTools({section,g,set,base,band,setBand,picker,setPicker,showMask,mask,load,save,outline,toggleOutline,focusPoint}){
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
    if(section===3||section===7)showMask(false)
    setPicker('')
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
      {section===2&&<Curves {...{g,set,base,take,focusPoint,setPicker}}/>}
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
        {['detail','diffusion','bloom','halation','halationHue','threshold','radius'].map(sl)}
        <h4>胶片颗粒</h4>{['grain','grainSize','grainColor'].map(sl)}
        <h4>镜头边缘</h4>{['vignette','reach','feather'].map(sl)}
        <p className="hint">暗角为负值时会提亮边缘。颗粒随画面时间变化，定格时保持静止。</p>
      </>}
      {section===5&&<Cube {...{g,set,save,load,sl}}/>}
      {section===6&&<ColorMixer {...{g,set,sl,picker,setPicker}}/>}
      {section===7&&<AreaControls {...{g,set,sl,mask,showMask,outline,toggleOutline}}/>}
      <Button size={13} className="ccReset" icon={RotateCcw} onClick={reset}>重置本页</Button>
    </div>
  </div>
}
