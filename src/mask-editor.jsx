import React,{useState,useRef,useEffect} from 'react'
import {QuickMasks,MaskDimensions} from './vector-panel.jsx'
import {MattePanel} from './matte-panel.jsx'
import {centered,closeVector} from './vector-tools.mjs'
import {frameMask,maskTransform,copyMask,compensatePath} from './mask-path.mjs'
import {Maximize,PenTool,SquareDashed,CircleDashed,MousePointer2,Plus,ChevronUp,ChevronDown,Trash2,Eye,EyeOff,X,Copy,BetweenHorizontalStart,Diamond,Minus,CornerDownLeft,Spline,Check} from 'lucide-react'
import {canMask,maskProps,maskModes,tools,segments,shortPath,cubicPoint,makePath,changeTopology,nearestParameter,newMask,removeMask,setVertex,smoothVertex} from './mask-path.mjs'
import {drag,Drop,Field,Button,Section,NumberField,KeyButton,Switch,Row} from './ui.jsx'
import {setTrackMatte,get,selected,patch,pause,update,toast,breakGroup} from './state.mjs'
import {matteModes,visual,value,setValue,live} from './project.mjs'
import {clamp,round,localFromScreen} from './math.mjs'
const icons={maskBox:Maximize,maskEdit:MousePointer2,maskPen:PenTool,maskRect:SquareDashed,maskOval:CircleDashed}
const palette=['#f5a524','#6fa8e0','#eef2f8','#ff6b57','#a78bfa']
export const maskActive=s=>s.tool.startsWith('mask')
const current=(l,s)=>l?.masks?.find(m=>m.id===s.maskId)||l?.masks?.at(-1)
function ready(l,s){
  if(!canMask(l)){toast('先选择一个画面图层或调整图层');return false}
  if(l.locked){toast('请先解锁图层');return false}
  if(!live(l,s.frame)){toast('请将播放头移入可见图层的时间范围');return false}
  return true
}
export function maskTool(tool){
  const s=get(),l=selected(s)
  if(!ready(l,s))return
  pause()
  if(!tool)tool=l.masks.length?'maskEdit':'maskPen'
  patch({tool,view:'camera',inspect:'蒙版',maskId:current(l,s)?.id,maskVertex:null,keySel:null})
}
const exitMask=()=>patch({tool:'select',maskVertex:null})
function ToolButtons({s}){
  return Object.entries(icons).map(([type,Icon])=><Button key={type} icon={Icon} active={s.tool===type} tip={tools[type]+'蒙版'} onClick={e=>e.altKey&&['maskOval','maskRect'].includes(type)?centered(type==='maskOval'?'circle':'square'):maskTool(type)} size={14}>{tools[type]}</Button>)
}
export function MaskButton({s}){
  return <Button icon={PenTool} tip="蒙版工具 (G)" active={maskActive(s)} onClick={()=>maskActive(s)?exitMask():maskTool()}/>
}
export function MaskBar({s}){
  const drawing=s.tool==='maskDrawShape',nodes=s.tool==='maskNodes'
  return <div className="maskStrip">{drawing||nodes?<span className="vectorStripTitle">{drawing?'钢笔形状　Enter 闭合 · Shift+Enter 开放':'形状路径　拖动顶点，双击边线加点'}</span>:<ToolButtons s={s}/>}<div className="spacer"/>
    <Button size={14} icon={Check} tip="完成并退出蒙版工具" onClick={()=>{if(window.dispatchEvent(new Event('maskfinish',{cancelable:true})))exitMask()}}>完成</Button>
  </div>
}
function moveMask(id,dir){
  update(l=>{
    const from=l.masks.findIndex(m=>m.id===id),to=from+dir
    if(from<0||to<0||to>=l.masks.length)return false
    l.masks.splice(to,0,...l.masks.splice(from,1))
  })
}
function cloneMask(id){
  const extra={maskVertex:null,tool:'maskEdit',view:'camera'}
  update(l=>{
    const m=l.masks.find(m=>m.id===id)
    const next=copyMask(l,m).id
    extra.maskId=next
  },'',extra)
}
function changeMask(id,data,group=''){
  update(l=>Object.assign(l.masks.find(m=>m.id===id),data),group)
}
function removeVertex(id,i){
  if(!id||i==null)return
  const open=selected().openPath&&id.startsWith('sv')
  if(selected()[id+'_path']?.length<=(open?12:18)){toast(open?'开放路径至少需要两个顶点':'闭合路径至少需要三个顶点');return}
  update(l=>changeTopology(l,id,i,true),'',{maskVertex:null})
}
function toggleCorner(id,i){
  const s=get(),path=value(selected(),id+'_path',s.frame)
  const flat=path.slice(i*6+2,i*6+6).some(x=>Math.abs(x)>.0001)
  update(l=>setValue(l,id+'_path',s.frame,smoothVertex(path,i,flat),s.auto))
}
export function MaskPanel({s,l}){
  const m=current(l,s)
  if(!canMask(l))return <div className="emptyHint"><PenTool size={23}/>请选择画面图层或调整图层。</div>
  const suffix=k=>m.id+'_'+k
  const point=m&&s.maskVertex!=null&&s.maskId===m.id&&s.maskVertex<l[suffix('path')].length/6?s.maskVertex:null
  return <div className="maskPanel">
    <QuickMasks key={l.id} l={l} s={s} m={m}/>
    {!m&&<MattePanel l={l} s={s}/>}
    {!maskActive(s)&&<div className="maskStart">
      <Button icon={PenTool} onClick={()=>maskTool('maskPen')}>钢笔</Button>
      <Button icon={SquareDashed} onClick={()=>maskTool('maskRect')}>矩形</Button>
      <Button icon={CircleDashed} onClick={()=>maskTool('maskOval')}>椭圆</Button>
    </div>}
    <p className="hint">{s.tool==='maskBox'?'拖动手柄调整大小，拖中心移动。Shift 临时锁定比例，Alt 固定对角。':s.tool==='maskPen'?'单击添加顶点，拖动拉出曲柄。点回起点或按 Enter 闭合，退格撤回上个点。':s.tool==='maskRect'||s.tool==='maskOval'?'在预览中拖出蒙版。按住 Shift 等比，Alt 从中心绘制。':s.tool==='maskEdit'?'拖动顶点或边线。双击边线加点，右键顶点删点，Alt 拖动可拆分曲柄。':'选一个工具在合成画面上绘制。G 使用钢笔，Q 切换矩形和椭圆。'}</p>
    {l.masks.length>0&&<div className="maskList">{l.masks.map((item,i)=>
      <div key={item.id} className={'maskRow '+(m===item?'on':'')}>
        <Button size={13} icon={item.enabled?Eye:EyeOff} tip={item.enabled?'隐藏蒙版':'启用蒙版'} onClick={()=>changeMask(item.id,{enabled:!item.enabled})}/>
        <button translate="no" className="maskName" onClick={()=>{maskTool('maskEdit');patch({maskId:item.id,maskVertex:null})}} title={item.name}><i style={{background:palette[i%palette.length]}}/>{item.name}</button>
        <span>{maskModes[item.mode]}</span>
        <Button size={12} icon={ChevronUp} tip="蒙版上移" disabled={!i} onClick={()=>moveMask(item.id,-1)}/>
        <Button size={12} icon={ChevronDown} tip="蒙版下移" disabled={i===l.masks.length-1} onClick={()=>moveMask(item.id,1)}/>
      </div>)}</div>}
    {m&&<Section name="蒙版属性" right={<div className="flex tight">
      <Button icon={Copy} tip="复制蒙版" size={13} onClick={()=>cloneMask(m.id)}/>
      <Button icon={Trash2} tip="删除蒙版" size={13} onClick={()=>update(l=>removeMask(l,m.id),'',{maskId:null,maskVertex:null,keySel:null})}/>
    </div>}>
      <MaskDimensions l={l} s={s} m={m} tool={maskTool}/>
      <Row title="名称"><input className="textInput" aria-label="蒙版名称" value={m.name} onChange={e=>changeMask(m.id,{name:e.target.value},'maskName')} onBlur={breakGroup} maxLength={32}/></Row>
      <Row title="混合方式"><Drop tip="蒙版混合方式" value={m.mode} options={maskModes} onChange={mode=>changeMask(m.id,{mode})}/></Row>
      <Row title="反转"><Switch checked={m.invert} onChange={invert=>changeMask(m.id,{invert})} label="反转路径"/></Row>
      <Row title="路径"><Button kind="soft" tip="编辑蒙版路径" size={12} icon={PenTool} onClick={()=>maskTool('maskEdit')}>{l[suffix('path')].length/6} 个顶点</Button><div className="spacer"/><KeyButton l={l} prop={suffix('path')} label="蒙版路径"/></Row>
      {point!=null&&<div className="vertexTools"><span>顶点 {point+1}</span><Button tip="切换平滑与折角" icon={Spline} size={13} onClick={()=>toggleCorner(m.id,point)}>平滑 / 折角</Button><Button tip="删除顶点" size={13} icon={Minus} onClick={()=>removeVertex(m.id,point)}/></div>}
      <Field l={l} prop={suffix('feather')} label="蒙版羽化" unit="px" min={0} max={600} step={.5}/>
      <Field l={l} prop={suffix('opacity')} label="蒙版不透明度" unit="%" min={0} max={100}/>
      <Field l={l} prop={suffix('expand')} label="蒙版扩展" unit="px" min={-1000} max={1000} step={.5}/>
      <Field l={l} prop={suffix('x')} label="偏移 X" unit="px"/>
      <Field l={l} prop={suffix('y')} label="偏移 Y" unit="px"/>
    </Section>}
    {m&&<MattePanel l={l} s={s}/>}
    {!m&&<div className="emptyHint"><SquareDashed size={24}/>还没有蒙版</div>}
  </div>
}


const fmt=a=>a.slice(0,2).map(v=>round(v,3)).join(',')
function pathD(path,project,close=true){
  if(!path.length)return ''
  let d='M'+fmt(project(path[0],path[1]))
  for(const seg of segments(path,close)){
    for(let i=1;i<=22;i++)d+='L'+fmt(project(...cubicPoint(seg,i/22)))
  }
  return d+(close?'Z':'')
}
export function MaskOverlay({s,l,scene,scale}){
  const [draft,setDraft]=useState([]),[cursor,setCursor]=useState(null),svg=useRef(),lastClick=useRef()
  const nodes=s.tool==='maskNodes',drawing=s.tool==='maskDrawShape'
  const p=s.p,adj=l.type==='adjust'||drawing||l.type==='model',info=adj?null:scene.info(l)
  if(nodes||drawing)l={...l,masks:nodes&&l[s.maskId+'_path']?[{id:s.maskId,enabled:true}]:[]}
  const m=current(l,s)
  const project=(x,y)=>adj?[x+p.width/2,y+p.height/2]:info.project(x,y)
  const unproject=(x,y)=>adj?[x-p.width/2,y-p.height/2]:localFromScreen(info.mat,p,info.zoom,x,y)
  function xy(ev,rect=svg.current.getBoundingClientRect()){
    return [(ev.clientX-rect.left)*p.width/rect.width,(ev.clientY-rect.top)*p.height/rect.height]
  }
  function coords(item){
    const t=maskTransform(l,item),frame=frameMask(l,item)
    const toScreen=frame?(x,y)=>[x+p.width/2,y+p.height/2]:project
    const fromScreen=frame?(x,y)=>[x-p.width/2,y-p.height/2]:unproject
    const at=(ev,r)=>fromScreen(...xy(ev,r))
    return {display:(u,v)=>toScreen(...t.forward(u,v)),local:(ev,r)=>t.inverse(...at(ev,r)),at,toScreen,t}
  }
  function close(path=draft,open=false){
    if(drawing&&open&&path.length>=12){closeVector(path,true);return}
    if(path.length<18){toast('至少需要三个顶点');return}
    if(drawing){closeVector(path);return}
    const extra={tool:'maskEdit',inspect:'蒙版',maskVertex:null,keySel:null}
    update(target=>{extra.maskId=newMask(target,path)},'',extra)
    setDraft([]);setCursor(null)
  }
  useEffect(()=>{
    function key(e){
      if(get().modal||get().working||e.target.closest('input,textarea,select,[contenteditable=true]'))return
      if(e.key==='Escape'){
        if(draft.length){setDraft([]);setCursor(null)}
        else exitMask()
      }else if(e.key==='Enter'&&draft.length)close(draft,e.shiftKey)
      else if(e.key==='Enter'&&(nodes||s.tool==='maskBox'))exitMask()
      else if((e.key==='Backspace'||e.key==='Delete')&&draft.length)setDraft(path=>path.slice(0,-6))
      else if((e.key==='Backspace'||e.key==='Delete')&&s.maskVertex!=null&&m&&!s.keySelection.length)removeVertex(m.id,s.maskVertex)
      else if((e.key==='Backspace'||e.key==='Delete')&&!s.keySelection.length){toast('选中路径顶点删除，或在右侧删除整个蒙版')}
      else return
      e.preventDefault();e.stopPropagation()
    }
    function finish(e){
      if((s.tool==='maskPen'||drawing)&&draft.length){
        if(draft.length<18)e.preventDefault()
        close()
        if(drawing)e.preventDefault()
      }
    }
    window.addEventListener('maskfinish',finish)
    window.addEventListener('keydown',key,true)
    return()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('maskfinish',finish)}
  })
  function create(e){
    if(e.button!==0)return
    e.stopPropagation()
    if(s.tool==='maskEdit'||s.tool==='maskBox'||nodes){patch({maskVertex:null});return}
    const rect=svg.current.getBoundingClientRect(),pt=unproject(...xy(e,rect))
    const from=project(...pt)
    if(from[2]!=null&&from[2]<=.01){toast('图层在镜头后方，无法绘制蒙版');return}
    if(s.tool==='maskPen'||drawing){
      const first=draft.length&&project(draft[0],draft[1])
      if(draft.length>=18&&Math.hypot(from[0]-first[0],from[1]-first[1])*scale<9){close();return}
      if(draft.length>=18&&lastClick.current&&performance.now()-lastClick.current.time<340&&Math.hypot(e.clientX-lastClick.current.x,e.clientY-lastClick.current.y)<5){close();return}
      lastClick.current={time:performance.now(),x:e.clientX,y:e.clientY}
      const path=[...draft,...pt,0,0,0,0]
      setDraft(path);setCursor(null)
      drag(e,(dx,dy,ev)=>{
        if(Math.hypot(dx,dy)<2)return
        const p=unproject(...xy(ev,rect))
        setDraft(setVertex(path,draft.length/6,4,p,ev.altKey))
      },null,'crosshair')
    }else{
      let path
      drag(e,(dx,dy,ev)=>{
        let [x,y]=unproject(...xy(ev,rect))
        if(ev.shiftKey){
          const r=Math.max(Math.abs(x-pt[0]),Math.abs(y-pt[1]))
          x=pt[0]+Math.sign(x-pt[0]||1)*r;y=pt[1]+Math.sign(y-pt[1]||1)*r
        }
        const a=ev.altKey?[pt[0]*2-x,pt[1]*2-y]:pt
        path=Math.min(Math.abs(x-a[0]),Math.abs(y-a[1]))*scale>=1.5?makePath(a,[x,y],s.tool==='maskOval'):[]
        setDraft(path)
      },ev=>{
        if(path?.length&&ev.type==='pointerup')close(path)
        else setDraft([])
      },'crosshair')
    }
  }
  function editPath(e,item,i,side=0){
    if(e.button!==0||s.tool!=='maskEdit'&&!nodes)return
    const rect=svg.current.getBoundingClientRect(),{local,t}=coords(item),start=local(e,rect)
    const prop=item.id+'_path',base=l[prop]
    patch({maskId:item.id,maskVertex:i,inspect:nodes?'属性':'蒙版',keySel:null})
    if(i!=null&&e.altKey&&!side){e.stopPropagation();toggleCorner(item.id,i);return}
    drag(e,(dx,dy,ev)=>{
      const end=local(ev,rect)
      let a=end[0]-start[0],b=end[1]-start[1]
      if(ev.shiftKey){if(Math.abs(a)>Math.abs(b))b=0;else a=0}
      const path=i==null?shortPath(base.map((v,j)=>v+(j%6===0?a:j%6===1?b:0))):
        setVertex(base,i,side,[base[i*6]+(side?base[i*6+side]:0)+a,base[i*6+1]+(side?base[i*6+side+1]:0)+b],ev.altKey)
      update(target=>setValue(target,prop,s.frame,compensatePath(t,path),s.auto),'maskPath')
    },null,'move')
  }
  function addPoint(e,item){
    e.preventDefault();e.stopPropagation()
    const {display}=coords(item),pt=xy(e)
    let choice,min=Infinity
    for(const [i,seg] of segments(l[item.id+'_path'],!nodes||!l.openPath).entries()){
      const t=nearestParameter(seg,display,pt),u=display(...cubicPoint(seg,t))
      const dist=Math.hypot(u[0]-pt[0],u[1]-pt[1])
      if(dist<min){choice={i,t};min=dist}
    }
    if(choice)update(target=>changeTopology(target,item.id,choice.i,false,choice.t),'',{maskId:item.id,maskVertex:choice.i+1})
  }

  function vertices(item,path,display){
    const active=item&&(s.tool==='maskEdit'||nodes)
    const r=4.1/scale
    return Array.from({length:path.length/6},(_,i)=>{
      const [x,y]=path.slice(i*6),pt=display(x,y),focus=active&&s.maskVertex===i
      return <g key={i}>
        {(focus||!item&&i===path.length/6-1)&&[2,4].map(side=>{
          const dx=path[6*i+side],dy=path[6*i+side+1]
          if(Math.hypot(dx,dy)<.01)return null
          const p=display(x+dx,y+dy)
          return <g key={side}>
            <line x1={pt[0]} y1={pt[1]} x2={p[0]} y2={p[1]} className="maskArm"/>
            <circle cx={p[0]} cy={p[1]} r={r*.81} className="maskKnob"/>
            {active&&<circle cx={p[0]} cy={p[1]} r={2*r} fill="transparent" className="maskTouch" onPointerDown={e=>editPath(e,item,i,side)}/>}
          </g>
        })}
        <rect className={'maskCorner'+(focus?' picked':'')} x={pt[0]-r} y={pt[1]-r} width={2*r} height={2*r} rx={1/scale}/>
        {active&&<circle data-vertex={i} className="maskTouch" cx={pt[0]} cy={pt[1]} r={2.1*r} fill="transparent" onPointerDown={e=>editPath(e,item,i)}
          onContextMenu={e=>{e.preventDefault();e.stopPropagation();removeVertex(item.id,i)}} onDoubleClick={e=>{e.stopPropagation();toggleCorner(item.id,i)}}/>}
      </g>
    })
  }
  function handles(item,d){
    const {t,at,toScreen,display}=coords(item)
    const {b,cx,cy,sx,sy,c,s:sine,angle}=t
    const pos=(i,j)=>display(b.x+b.w*i*.5,b.y+b.h*j*.5)
    const r=4/scale,center=pos(0,0)
    const grips=[[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]]
    const corners=grips.map(q=>pos(...q))
    const top=corners[1],dist=Math.max(.001,Math.hypot(top[0]-center[0],top[1]-center[1]))
    const arm=top.slice(0,2).map((u,i)=>u+(u-center[i])*23/scale/dist)
    function begin(e,i,j,mode){
      if(e.button!==0)return
      const rect=svg.current.getBoundingClientRect(),start=at(e,rect)
      const first=Math.atan2(start[1]-cy,start[0]-cx)
      const prop=k=>item.id+'_'+k
      drag(e,(dx,dy,ev)=>{
        const [u,v]=at(ev,rect)
        if(![u,v].every(Number.isFinite))return
        let da=u-start[0],db=v-start[1],next={}
        if(mode==='move'){
          if(ev.shiftKey){if(Math.abs(da)>Math.abs(db))db=0;else da=0}
          let px=cx+da,py=cy+db
          if(!ev.ctrlKey&&frameMask(l,item)){
            if(Math.abs(px)*scale<5)px=0
            if(Math.abs(py)*scale<5)py=0
          }
          next={x:px-b.x,y:py-b.y}
        }else if(mode==='rotate'){
          const phase=Math.atan2(v-cy,u-cx)-first
          const deg=angle+Math.atan2(Math.sin(phase),Math.cos(phase))*180/Math.PI
          next={angle:ev.shiftKey?Math.round(deg/15)*15:deg}
        }else{
          const k=ev.altKey?1:2
          let mx=sx+((da*c+db*sine)*i*k/b.w),my=sy+((db*c-da*sine)*j*k/b.h)
          if(ev.shiftKey||item.linked){
            const factor=!i?my/sy:!j?mx/sx:Math.abs(mx/sx-1)>Math.abs(my/sy-1)?mx/sx:my/sy
            mx=sx*factor;my=sy*factor
          }
          mx=clamp(mx,.0001,1000);my=clamp(my,.0001,1000)
          next={mx:100*mx,my:100*my}
          if(ev.altKey){
            const a=(mx-sx)*b.w*i*.5,v=(my-sy)*b.h*j*.5
            next.x=t.x+a*c-v*sine;next.y=t.y+a*sine+v*c
          }
        }
        update(target=>{for(const [k,v] of Object.entries(next))setValue(target,prop(k),s.frame,round(v,6),s.auto)},'maskBox'+item.id)
      },null,mode==='move'?'move':mode==='rotate'?'grabbing':'crosshair')
    }
    return <g className="mvBounds">
      <path d={d} className="mvPlate" onPointerDown={e=>begin(e,0,0,'move')}/>
      <polygon points={corners.map(fmt).join(' ')} className="mvFrame"/>
      <line x1={top[0]} y1={top[1]} x2={arm[0]} y2={arm[1]} className="mvFrame"/>
      <circle cx={arm[0]} cy={arm[1]} r={r} className="mvDot"/>
      <circle data-spin="mask" cx={arm[0]} cy={arm[1]} r={r*2.4} className="maskTouch" fill="transparent" onPointerDown={e=>begin(e,0,0,'rotate')}><title>旋转蒙版　Shift 每 15° 吸附</title></circle>
      <path d={'M'+(center[0]-2*r)+','+center[1]+'h'+4*r+'M'+center[0]+','+(center[1]-2*r)+'v'+4*r} className="mvCross"/>
      <circle className="maskTouch" data-move="mask" cx={center[0]} cy={center[1]} r={r*3} fill="transparent" onPointerDown={e=>begin(e,0,0,'move')}><title>移动蒙版</title></circle>
      {grips.map(([i,j],n)=>{
        const [x,y]=corners[n],cursor=['nwse','ns','nesw','ew'][n%4]+'-resize'
        return <g key={n}>
          <rect x={x-r} y={y-r} width={2*r} height={2*r} rx={1.3/scale} className="mvDot"/>
          <circle data-grip={n} className="maskTouch" cx={x} cy={y} r={r*2.3} fill="transparent" style={{cursor}} onPointerDown={e=>begin(e,i,j,'scale')}><title>调整蒙版尺寸</title></circle>
        </g>
      })}
    </g>
  }
  const pen=s.tool==='maskPen'||drawing,draftD=pathD(draft,project,!pen)
  return <svg className={'maskOverlay '+(s.tool==='maskEdit'||nodes||s.tool==='maskBox'?'selectPath':'drawPath')} ref={svg}
    viewBox={'0 0 '+p.width+' '+p.height} preserveAspectRatio="none" onPointerDown={create}
    onPointerMove={e=>{if(pen&&draft.length&&!e.buttons)setCursor(xy(e))}} onPointerLeave={()=>setCursor(null)}
    onContextMenu={e=>{e.preventDefault();if(pen&&draft.length)setDraft(draft.slice(0,-6))}}>
    {l.masks.map((item,i)=>{
      const path=l[item.id+'_path'],{display}=coords(item)
      const active=item===m,edit=s.tool==='maskEdit'||nodes
      const d=pathD(path,display,!nodes||!l.openPath)
      return <g key={item.id} style={{'--lineColor':palette[i%palette.length],opacity:item.enabled?(active?1:.6):.3}}>
        <path className="pathShadow" d={d}/>
        <path className="maskEdge" d={d}/>
        {edit&&<path className="maskHit" d={d} onPointerDown={e=>editPath(e,item,null)} onDoubleClick={e=>addPoint(e,item)}/>}
        {active&&edit&&vertices(item,path,display)}
        {s.tool==='maskBox'&&!active&&<path className="maskHit" d={d} onPointerDown={e=>{e.stopPropagation();patch({maskId:item.id,maskVertex:null})}}/>}
        {active&&s.tool==='maskBox'&&handles(item,d)}
      </g>
    })}
    {draft.length>0&&<g style={{'--lineColor':palette[l.masks.length%palette.length]}} pointerEvents="none">
      <path className="pathShadow" d={draftD}/>
      <path className="maskEdge" d={draftD}/>
      {pen&&cursor&&<path className="maskRubber" d={'M'+fmt(project(...draft.slice(-6,-4)))+'L'+fmt(cursor)}/>}
      {vertices(null,draft,project)}
    </g>}
  </svg>
}
