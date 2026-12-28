import React,{useRef,useEffect,useState} from 'react'
import {Plus,Minus,X,Brush,Eye,EyeOff,Lock,LockOpen,MoveUp,MoveDown,Copy,Trash2,Eraser,Hand,PaintBucket,Pipette,PenLine,RectangleHorizontal,Circle,Lasso,Scan,Paintbrush,MousePointer2,Blend,ZoomIn,ZoomOut,StepBack,StepForward,Play,Pause,ChevronLeft,ChevronRight,ArrowLeft,ArrowRight,ArrowLeftRight,ChevronsRight,TriangleAlert,ClipboardCopy,ClipboardPaste,Check} from 'lucide-react'
import {Button,Drop,Switch} from '../ui.jsx'
import {clamp} from '../math.mjs'
import {brushes,choices,blends,strokeOn} from './ink.mjs'
import {uid,sheet,stamp,ordered} from './data.mjs'

export function Slider({label,value,min=0,max=100,step=1,unit='%',onChange,disabled=false}){
  const [str,set]=useState(null)
  const commit=()=>{if(str!=null&&str.trim()&&Number.isFinite(+str))onChange(clamp(+str,min,max));set(null)}
  return <label className="bdSlide"><span>{label}</span>
    <input disabled={disabled} aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(+e.target.value)}/>
    <span><input aria-label={label+'数值'} disabled={disabled} inputMode="decimal" value={str??value} onFocus={e=>e.target.select()} onChange={e=>set(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')e.target.blur();if(e.key==='Escape')set(null)}}/>{unit}</span>
  </label>
}
export function Toggle({label,value,onChange,tip}){
  return <div className="bdToggle" title={tip}><span>{label}</span><Switch label={label} checked={value} onChange={onChange}/></div>
}
export const tools=[
  ['brush','画笔 B',Brush],['erase','橡皮 E',Eraser],['pipette','吸色 I',Pipette],['bucket','油漆桶 G',PaintBucket],
  ['line','直线 L',PenLine],['box','矩形 U',RectangleHorizontal],['ellipse','椭圆 O',Circle],['lasso','套索填色',Lasso],['hand','平移 H',Hand]
]
export const cutTools=[
  ['auto','智能保留 B',Plus],['minus','智能排除 E',Minus],['region','框选主体 R',Scan],['draw','手动补回 D',Paintbrush],['erase','手动擦除 X',Eraser],
  ['color','按颜色选择 G',Pipette],['lasso','套索选区 L',Lasso],['hand','平移 H',Hand]
]
export const titles={region:'框选主体',auto:'智能保留',minus:'智能排除',draw:'手动补回',erase:'手动擦除',color:'颜色选区',lasso:'套索选区'}
export function Rail({cut,tool,pick}){
  return <div role="toolbar" className="bdRail" aria-label={cut?'抠图工具':'绘画工具'}>
    {(cut?cutTools:tools).map(([id,name,I])=><Button key={id} icon={I} size={17} active={id===tool} tip={name} onClick={()=>pick(id)}/>)}
  </div>
}
function sample(g,brush){
  const [mode,label,size,opacity,hard]=brush
  const path=Array.from({length:56},(_,i)=>[6+i*2,16+Math.sin(i*.13)*7,(.22+.7*Math.sin(Math.PI*i/55))])
  g.clearRect(0,0,124,34)
  if(['erase','mix','blur'].includes(mode)){
    g.fillStyle='#abaeb5';g.fillRect(5,13,110,7)
  }
  strokeOn(g.canvas,{mode,size:mode==='air'?27:mode==='pencil'?5:mode==='spray'?19:mode==='glow'?6:10,pts:path,color:'#ebedf0',opacity:Math.max(opacity,58),hard,pressure:true},124,34)
}
function BrushIcon({item}){
  const ref=useRef(null)
  useEffect(()=>sample(ref.current.getContext('2d'),item),[item])
  return <canvas ref={ref} width="124" height="34" aria-hidden="true"/>
}
function hsv(hex){
  const v=parseInt(hex.slice(1),16),r=(v>>16)/255,g=(v>>8&255)/255,b=(v&255)/255
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min
  return [!d?0:((max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d)*60+360)%360,max===0?0:d/max,max]
}
function rgb(h,s,v){
  const f=n=>{
    const a=(n+h/60)%6
    return Math.round(255*v*(1-s*clamp(Math.min(a,4-a),0,1))).toString(16).padStart(2,'0')
  }
  return '#'+f(5)+f(3)+f(1)
}
function Palette({color,set,history}){
  const input=useRef(null),[angle,s,v]=hsv(color),[hue,setHue]=useState(angle||12)
  const h=s===0?hue:angle
  function pick(e){
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    const r=e.currentTarget.getBoundingClientRect()
    set(rgb(h,clamp((e.clientX-r.left)/r.width,0,1),1-clamp((e.clientY-r.top)/r.height,0,1)))
  }
  return <div className="bdColor">
    <div className="bdColorHead"><label title="系统取色器" style={{background:color}}><input type="color" value={color} aria-label="画笔颜色" onChange={e=>set(e.target.value)}/></label>
      <input ref={input} aria-label="十六进制颜色" key={color} defaultValue={color.toUpperCase()} maxLength={7} spellCheck={false} onBlur={e=>{const str=e.target.value.trim().replace(/^#/,'');if(/^[a-f0-9]{6}$/i.test(str))set('#'+str.toLowerCase());else e.target.value=color.toUpperCase()}} onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}}/>
      <div className="bdRecent">{history.slice(0,4).map(v=><button type="button" key={v} aria-label={'最近颜色 '+v} title={v} style={{background:v}} onClick={()=>set(v)}/>)}</div>
    </div>
    <div className="bdSV" role="group" aria-label="饱和度与明度" style={{backgroundColor:rgb(h,1,1)}}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);pick(e)}} onPointerMove={pick}>
      <i style={{left:s*100+'%',top:(1-v)*100+'%'}}/>
      <input type="range" aria-label="画笔饱和度" value={Math.round(s*100)} onChange={e=>set(rgb(h,+e.target.value*.01,v))}/>
      <input type="range" aria-label="画笔明度" value={Math.round(v*100)} onChange={e=>set(rgb(h,s,+e.target.value*.01))}/>
    </div>
    <input className="bdHue" type="range" min="0" max="359" aria-label="画笔色相" value={Math.round(h)} onChange={e=>{setHue(+e.target.value);set(rgb(+e.target.value,s||.8,v||1))}}/>
    <div className="bdSwatches">{choices.map(v=><button aria-label={'选择颜色 '+v} key={v} title={v} onClick={()=>set(v)} style={{background:v}}/>)}</div>
  </div>
}
export function PaintOptions({cfg,tune,tool,pick,history}){
  const o=cfg
  return <>
    <h3>颜色</h3>
    <Palette color={o.color} set={color=>tune({color})} history={history}/>
    <h3>笔触</h3>
    <Slider label="笔刷大小" min={1} max={500} value={o.size} unit="px" onChange={size=>tune({size})}/>
    <Slider label="笔刷浓度" min={1} value={o.opacity} onChange={opacity=>tune({opacity})}/>
    <Slider label="硬度" value={o.hard} onChange={hard=>tune({hard})}/>
    <Slider label="防抖" value={o.smooth} onChange={smooth=>tune({smooth})}/>
    <Toggle label="数位笔压感" value={o.pressure} onChange={pressure=>tune({pressure})}/>
    {['box','ellipse'].includes(tool)&&<Toggle label="填充形状" value={o.solid} onChange={solid=>tune({solid})}/>}
    {tool==='bucket'&&<>
      <Slider label="填充容差" value={o.tolerance} onChange={tolerance=>tune({tolerance})}/>
      <Toggle label="所有可见层取样" value={o.merged} onChange={merged=>tune({merged})}/>
    </>}
    <div className="bdBrushes" role="group" aria-label="笔刷库">{brushes.map(item=><button type="button" key={item[0]} aria-pressed={tool==='brush'&&item[0]===o.brush||tool==='erase'&&item[0]==='erase'} onClick={()=>pick(item[0])}><BrushIcon item={item}/>{item[1]}</button>)}</div>
  </>
}
export function Sheets({book,video,current,select,change,solo,setSolo,once,setOnce,onion,setOnion,copy,paste,hasClip}){
  const paper=book.paper,active=paper.find(s=>s.id===current)||paper.at(-1),index=paper.indexOf(active)
  const set=(id,data,group)=>change({...book,paper:paper.map(s=>s.id===id?{...s,...data}:s)},group)
  function add(dup=false){
    const s=dup?{...active,id:uid(),name:active.name.replace(/\s*\d+$/,'')+' '+(paper.length+1),locked:false}:sheet(paper.length+1)
    const items=paper.slice();items.splice(index+1,0,s)
    change({...book,paper:items,inkOn:true});select(s.id);setSolo(false)
  }
  function move(step){
    const items=paper.slice();items.splice(index,1);items.splice(index+step,0,active)
    change({...book,paper:items})
  }
  function remove(){
    const items=paper.filter(v=>v!==active)
    if(!items.length)items.push(sheet(1))
    select(items[Math.min(index,items.length-1)].id);change({...book,paper:items})
  }
  return <>
    <div className="bdSheetHead"><h3>绘画层</h3><Button icon={Plus} tip="添加绘画层" onClick={()=>add()}/><Button icon={Copy} tip="复制绘画层" onClick={()=>add(true)}/><Button icon={MoveUp} tip="上移绘画层" disabled={index===paper.length-1} onClick={()=>move(1)}/><Button icon={MoveDown} tip="下移绘画层" disabled={!index} onClick={()=>move(-1)}/><Button icon={Trash2} size={14} tip="删除绘画层，可撤销" onClick={remove} disabled={active.locked}/></div>
    <div className="bdSheets scroll">
      {[...paper].reverse().map(s=><div key={s.id} className={s===active?'selected':''}>
        <Button icon={s.visible?Eye:EyeOff} tip={(s.visible?'隐藏':'显示')+s.name} size={14} onClick={()=>set(s.id,{visible:!s.visible})}/>
        <button type="button" aria-pressed={s===active} translate="no" title={s.name} onClick={()=>select(s.id)}><b>{s.clip?'↳ ':''}{s.name?literal(s.name):'未命名'}</b><small>{s.lines.length} 笔</small></button>
        <Button icon={s.locked?Lock:LockOpen} size={13} tip={(s.locked?'解锁':'锁定')+s.name} onClick={()=>set(s.id,{locked:!s.locked})}/>
      </div>)}
    </div>
    <div className="bdLine"><input className="bdName" aria-label="绘画层名称" maxLength="64" value={active.name} onChange={e=>set(active.id,{name:e.target.value},'name'+active.id)}/>
      <Drop value={active.blend} tip="绘画层混合模式" options={blends} onChange={blend=>set(active.id,{blend})}/></div>
    <Slider label="不透明度" value={active.opacity} onChange={opacity=>set(active.id,{opacity},'opacity'+active.id)}/>
    <Toggle label="锁定透明像素" value={!!active.lockAlpha} onChange={lockAlpha=>set(active.id,{lockAlpha})}/>
    {index>0&&<Toggle label="剪贴到下层" value={!!active.clip} onChange={clip=>set(active.id,{clip})}/>}
    <Toggle label="仅看当前绘画层" value={solo} onChange={setSolo}/>
    {!book.blank&&!!Object.keys(book.cut.frames).length&&<>
      <Toggle label="限制在抠图内" value={!!active.subject} onChange={subject=>set(active.id,{subject})} tip="按本帧的抠图轮廓裁剪这一层的笔迹，原笔迹会保留"/>
      {video&&<Toggle label="笔迹跟随主体" value={!!active.follow} onChange={follow=>set(active.id,{follow})} tip="先跟踪抠图，再让整段笔迹随主体平移。单帧笔迹保持原位。"/>}
    </>}
    <h3>逐帧绘制</h3>
    <div className="bdPair">
      <button aria-pressed={!once} onClick={()=>setOnce(false)}>整段可见</button>
      <button aria-pressed={once} onClick={()=>setOnce(true)}>只画当前帧</button>
    </div>
    <Toggle label="洋葱皮（上一帧）" value={onion} onChange={setOnion}/>
    <div className="bdLine"><Button kind="soft" icon={ClipboardCopy} size={14} onClick={copy}>复制帧</Button><Button kind="soft" icon={ClipboardPaste} size={14} disabled={!hasClip} onClick={paste}>粘贴帧</Button></div>
  </>
}

export function CutOptions({cut,setCut,tool,cfg,tune,choose,choices:variants,index,hasSelection,reselect,fine,undoFrame,canClear,eraseFrame,keep,local,setLocal}){
  const {size,tolerance,connected}=cfg
  const tips={
    auto:'点主体或沿内部划一笔。只选中局部时，用 R 框住主体。',
    region:'沿外缘拖框，留一点空隙。框内自动找主体，按 B 或 E 可加减。',
    minus:'在误选的部分点一下。按住 Alt 可以临时切换到保留。',
    erase:'擦掉多余轮廓。按住 Alt 临时切换为补回。',
    draw:'直接涂出想保留的部分。按住 Alt 临时切换为擦除。',
    lasso:'沿着要保留的区域画一圈。按住 Alt 可扣掉一块。',
    color:'点画面选中相近颜色，按住 Alt 可排除选中区域。',
    hand:'拖动画布。滚轮缩放，双击手形工具恢复视图。'
  }
  return <>
    <h3>{titles[tool]||'平移画面'}</h3>
    <p className="bdHelp">{tips[tool]}</p>
    {['auto','minus'].includes(tool)&&<Toggle label="仅用颜色选区" value={local} onChange={setLocal}/>}
    {!['hand','lasso','region'].includes(tool)&&<Slider label="笔刷大小" value={size} min={1} max={500} unit="px" onChange={size=>tune({size})}/>}
    {(tool==='color'||local)&&<>
      <Slider label="选色容差" value={tolerance} onChange={tolerance=>tune({tolerance})}/>
      <Toggle label="只选相连区域" value={connected} onChange={connected=>tune({connected})}/>
    </>}
    {!!variants.length&&<>
      <h3>候选轮廓</h3>
      <div className="bdChoices">
        {variants.map((q,i)=><button key={q.index} onClick={()=>choose(i)} aria-pressed={i===index} aria-label={'候选轮廓 '+(i+1)}><img alt="" src={q.url}/><span>{i===index?<Check size={13}/>:i+1}</span></button>)}
      </div>
    </>}
    <div className="bdPair">
      <Button kind="soft" onClick={reselect} disabled={!hasSelection}>重新选取</Button>
      <Button kind="soft" onClick={fine} disabled={!hasSelection}>贴合边缘</Button>
    </div>
    <h3>边缘细化</h3>
    <Slider label="收缩扩展" value={cut.edge} min={-24} max={24} step={.5} unit="px" onChange={edge=>setCut({edge},'edge')}/>
    <Slider label="羽化" value={cut.feather} min={0} max={36} unit="px" step={.5} onChange={feather=>setCut({feather},'feather')}/>
    <Slider label="边缘对比" value={cut.contrast} onChange={contrast=>setCut({contrast},'contrast')}/>
    <Slider label="净化边色" value={cut.spill} onChange={spill=>setCut({spill},'spill')}/>
    <Slider label="去小孔" value={cut.fillHoles} unit="px" max={900} onChange={fillHoles=>setCut({fillHoles},'fillHoles')}/>
    <Toggle label="反转选区" value={cut.invert} onChange={invert=>setCut({invert})}/>
    <Toggle label="启用抠图" value={cut.enabled} onChange={enabled=>setCut({enabled})}/>
    <Button kind="soft" onClick={()=>setCut({edge:0,feather:1,contrast:15,spill:0,fillHoles:0,invert:false})}>恢复默认边缘</Button>
    <h3>当前帧</h3>
    <div className="bdPair"><Button kind="soft" onClick={keep} disabled={!hasSelection}>锁为手动帧</Button><Button kind="soft" onClick={undoFrame} disabled={!canClear}>移除本帧</Button></div>
    <Button kind="soft" onClick={eraseFrame}>本帧全部透明</Button>
  </>
}
export function TrackOptions({l,p,frame,cut,setCut,prefs,tune,record,busy,run,cancel,clearAuto,jump,canJump,hasSelection,hasAuto,copy,paste,hasClip}){
  const {first,last,level,detail,interval}=prefs
  const isVideo=l.type==='video',end=Math.min(l.end,p.frames)-1,start=Math.max(0,l.start)
  return <>
    <h3>{isVideo?'跟踪范围':'主体抠图'}</h3>
    {isVideo?<>
      <div className="bdRange">
        <button type="button" title="把当前帧设为起点" disabled={busy} onClick={()=>tune({first:frame,last:Math.max(frame,last)})}>起点 <b>{first+1}</b></button>
        <button type="button" title="恢复整段范围" disabled={busy} onClick={()=>tune({first:start,last:end})}>整段</button>
        <button type="button" title="把当前帧设为终点" disabled={busy} onClick={()=>tune({last:frame,first:Math.min(frame,first)})}>终点 <b>{last+1}</b></button>
      </div>
      <p className="bdHelp">移动到目标帧，点起点或终点设置范围。</p>
      <div className="bdPair"><Button icon={ArrowLeft} size={13} kind="soft" disabled={!hasSelection||busy||frame<=first} onClick={()=>run('back')}>向前追</Button><Button icon={ArrowRight} size={13} kind="soft" disabled={!hasSelection||busy||frame>=last} onClick={()=>run('next')}>向后追</Button></div>
      {busy?<Button kind="solid" onClick={cancel}>停止并保留已完成帧</Button>:<Button icon={ArrowLeftRight} kind="solid" disabled={!hasSelection||first===last||frame<first||frame>last} onClick={()=>run('both')}>双向跟踪</Button>}
      <div className="bdLine"><span>精度</span><Drop tip="跟踪精度" value={level} disabled={busy} options={[[0,'快速'],[1,'标准'],[2,'精细']]} onChange={v=>tune({level:+v})}/></div>
      <div className="bdLine"><span>智能复检</span><Drop tip="智能复检间隔" disabled={busy} value={interval} options={[[0,'仅跟踪'],[.25,'每 0.25 秒'],[.5,'每半秒'],[1,'每秒'],[2,'每 2 秒']]} onChange={v=>tune({interval:+v})}/></div>
      <Slider label="吸附边缘" value={detail} disabled={busy} onChange={detail=>tune({detail})}/>
      <div className="bdLine"><span>范围外</span><Drop tip="未跟踪区间" value={cut.outside} disabled={busy} options={{nearest:'沿用最近帧',clear:'透明',off:'保留原画'}} onChange={outside=>setCut({outside})}/></div>
      <h3>修正与复核</h3>
      <div className="bdPair">
        <Button kind="soft" disabled={busy||!canJump} onClick={()=>jump(-1)}>上一处疑点</Button>
        <Button kind="soft" disabled={busy||!canJump} onClick={()=>jump(1)}>下一处疑点</Button>
      </div>
      <div className="bdPair"><Button kind="soft" disabled={!hasSelection||busy} onClick={copy}>复制选区</Button><Button kind="soft" disabled={!hasClip||busy} onClick={paste}>粘贴选区</Button></div>
      <Button kind="soft" disabled={busy||!hasAuto} onClick={clearAuto}>只清除自动帧</Button>
      <p className="bdHelp">白色菱形表示手动帧，重算时保留。三角形标记建议检查的帧。</p>
    </>:<p className="bdHelp">单张图片的选区对整段生效。在左侧补回遗漏，或按住反斜杠键查看原图。</p>}
  </>
}
export function FrameBar({p,l,frame,go,book,cut,playing,toggle,range,lock,prevMark}){
  const min=Math.max(0,l.start),end=Math.min(l.end,p.frames)-1,n=Math.max(1,end-min)
  const c=useRef(null)
  const annotated=React.useMemo(()=>{
    const frames=book.cut.frames
    const drawings=new Set(book.paper.flatMap(s=>s.lines.filter(v=>v.at!=null).map(v=>v.at)))
    const marks=[]
    if(!drawings.size&&!Object.keys(frames).length)return marks
    for(let f=min;f<=end;f++){
      const entry=l.type==='video'?frames[stamp(p,l,f,true)]:null,draw=drawings.has(stamp(p,l,f))
      if(entry||draw)marks.push([f,entry,draw])
    }
    return marks
  },[p,l,book.paper,book.cut.frames,min,end])
  useEffect(()=>{
    const cv=c.current
    const draw=()=>{
      cv.width=Math.max(2,Math.floor(cv.clientWidth*devicePixelRatio))
      cv.height=Math.floor(32*devicePixelRatio)
      const g=cv.getContext('2d'),w=cv.clientWidth
      g.scale(devicePixelRatio,devicePixelRatio)
      const x=f=>7+(f-min)/n*(w-14)
      g.fillStyle='#303033';g.fillRect(7,13,w-14,7)
      g.fillStyle='#4a4a4f';g.fillRect(x(range.first),13,x(range.last)-x(range.first),7)
      g.fillStyle='#96969a'
      const step=Math.max(1,Math.ceil(n*7/w))
      for(let f=min;f<=end;f+=step)g.fillRect(x(f),9,1,(f-min)%(step*5)?2:4)
      const symbol=(f,shape)=>{
        const px=x(f)
        g.fillStyle=shape?'#fff':'#f3be75';g.beginPath()
        g.moveTo(px,shape?7:0);g.lineTo(px+4,shape?13:7)
        if(shape)g.lineTo(px,19)
        g.lineTo(px-4,shape?13:7);g.closePath();g.fill()
      }
      for(const [f,v,ink] of annotated){
        if(v){g.fillStyle='#969696';g.fillRect(x(f)-1,13,Math.max(2,(w-14)/n),7)}
        if(ink){g.fillStyle='#f8f8fa';g.fillRect(x(f)-1.5,22,3,5)}
      }
      for(const [f,v] of annotated)if(v?.manual||v?.check)symbol(f,v.manual)
      g.fillStyle='#fff';g.fillRect(x(frame)-.75,2,1.5,29)
      g.fillRect(x(frame)-3.5,0,7,4)
    }
    const ro=new ResizeObserver(draw);ro.observe(cv);draw()
    return()=>ro.disconnect()
  },[frame,end,min,n,annotated,range])
  function jump(dir){
    const list=annotated.filter(([,v,ink])=>cut?v?.manual:ink)
    if(dir<0)list.reverse()
    const dest=list.find(([key])=>(key-frame)*dir>0)||list[0]
    if(dest)go(dest[0])
  }
  return <footer className="bdFrames">
    <Button icon={ChevronLeft} tip="上一标记" size={14} disabled={lock} onClick={()=>jump(-1)}/>
    <Button icon={StepBack} tip="上一帧" size={15} disabled={lock||frame===min} onClick={()=>go(frame-1)}/>
    <Button icon={playing?Pause:Play} tip={playing?'暂停画板预览':'播放画板预览'} size={15} disabled={lock} onClick={toggle}/>
    <Button icon={StepForward} tip="下一帧" size={15} disabled={lock||frame===end} onClick={()=>go(frame+1)}/>
    <Button icon={ChevronRight} tip="下一标记" size={14} disabled={lock} onClick={()=>jump(1)}/>
    <div className="bdTransport"><canvas ref={c}/><input type="range" aria-label="画板当前帧" disabled={lock} min={min+1} max={end+1} value={frame+1} onChange={e=>go(+e.target.value-1)}/></div>
    <input type="number" aria-label="跳到画板帧" min={min+1} max={end+1} disabled={lock} key={frame} defaultValue={frame+1} onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}} onBlur={e=>{if(e.target.value.trim())go(clamp(Math.round(+e.target.value)-1,min,end))}}/>
    <small>/ {end+1} 帧</small>
  </footer>
}

