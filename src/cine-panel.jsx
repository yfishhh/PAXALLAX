import React,{useState} from 'react'
import {Spline,Trash2,Plus,ChevronsUpDown,Focus,RotateCcw,Video,ChevronRight,ChevronLeft,Check,SlidersHorizontal} from 'lucide-react'
import {Button,Drop,Field,Switch,Section,Row,NumberField,drag} from './ui.jsx'
import {pause,play,seek,select,assign,patch,edit,update,get,toast,breakGroup} from './state.mjs'
import {arms,frameRail,railAt,railTable,moveKnot,splitRail,intersectRail,railTiming,activeCamera,switchCamera,cutAt,cleanCuts} from './cine.mjs'
import {clamp,round,sub,inverse,translate,pos,mul} from './math.mjs'
import {timecode} from './math.mjs'
import {sceneAt,live,value} from './project.mjs'
import {defaultObserver} from './views.mjs'
import {tr} from './locale/i18n.mjs'

export function finishRail(){
  const s=get()
  if(!s.railEdit)return
  patch({...s.railEdit.save,railEdit:null,tool:'select'})
}
function enterRail(l,s,mode='curve'){
  pause()
  if(l.locked||l.type!=='camera')return
  const save=Object.fromEntries(['viewLayout','view','views','activeSlot','customCam','maxPane','showHandles','observers'].map(k=>[k,s[k]]))
  const ev=sceneAt(s.p,s.frame)
  const scale=s.p.width,points=[{p:[0,0,0]}]
  if(mode==='curve')points.push({p:[scale*.12,-scale*.04,scale*.085]},{p:[scale*.23,0,scale*.21]})
  const cc=frameRail(ev,l.id,l.rail?.points||points,{...defaultObserver('custom1'),yaw:-32,pitch:27})
  const extra={railEdit:{id:l.id,save,axis:1,part:'p',index:0,draw:mode==='draw'},tool:'select',showHandles:true,
    customCam:cc,viewLayout:'2h',views:['camera','custom1','front','right'],view:'custom1',activeSlot:1,maxPane:false,keySel:null}
  if(l.rail)return patch(extra)
  update(t=>{
    t.rail={points,orient:'manual',enabled:true}
    const from=clamp(s.frame,t.start,Math.max(t.start,t.end-2)),to=Math.min(t.end-1,from+Math.round(2*s.p.fps))
    if(to>from&&!t.k.travel?.length)railTiming(t,from,to)
  },'',extra)
}
const offsets=['X','Y','Z']
function editRailState(data){const {railEdit}=get();if(railEdit)patch({railEdit:{...railEdit,...data}})}
function nodeIndex(re,points){return clamp(re.index,0,points.length-1)}
function pointSet(points,index,key,v,free){
  moveKnot(points,index,key,v.map(n=>clamp(round(n,3),-1e6,1e6)),free)
}
function addPoint(v){
  const s=get(),l=s.p.layers.find(a=>a.id===s.selected)
  if(!s.railEdit||s.railEdit.id!==l?.id||!l.rail)return
  if(l.rail.points.length>=256)return toast('轨道最多容纳 256 个点')
  const pts=l.rail.points
  if(!v)v=pts.at(-1).p.map((c,i)=>c+(pts.length>1?c-pts.at(-2).p[i]:i===2?150:0))
  update(t=>{t.rail.points.push({p:v})},'',{railEdit:{...s.railEdit,index:pts.length}})
}
export function RailOverlay({s,scene,scale,project}){
  const re=s.railEdit,l=scene.map.get(s.selected)
  if(!re||l?.id!==re.id||!l.rail||s.playing)return null
  const pts=l.rail.points,idx=nodeIndex(re,pts),knot=pts[idx],u=1/scale
  const delta=railAt(pts,l._travel??l.travel)
  const origin=sub([l.x,l.y,l.z],l.rail.enabled===false?[0,0,0]:delta)
  const mat=mul(scene.parentMatrix(l),translate(...origin)),back=inverse(mat)
  const screen=v=>project(scene,...pos(mat,...v))
  const over=(ev,rect,depth)=>intersectRail(scene,back,[(ev.clientX-rect.left)*scene.p.width/rect.width,(ev.clientY-rect.top)*scene.p.height/rect.height],re.axis,depth)
  function move(ev,i,key,v){
    if(ev.button!==0||ev.altKey&&key==='p'||l.locked)return
    ev.stopPropagation()
    editRailState({index:i})
    const rect=ev.currentTarget.ownerSVGElement.getBoundingClientRect()
    const anchor=over(ev,rect,v[re.axis])
    if(!anchor)return toast('绘制平面与视线平行，请换一个平面或旋转视图')
    const original=structuredClone(pts)
    drag(ev,(dx,dy,e)=>{
      if(get().selected!==l.id||!get().railEdit)return
      const hit=over(e,rect,v[re.axis]);if(!hit)return
      const next=v.map((n,j)=>n+(hit[j]-anchor[j])*(e.shiftKey?.1:1))
      update(t=>{t.rail.points=structuredClone(original);pointSet(t.rail.points,i,key,next,e.altKey)},'railDrag')
    },null,'move',true)
  }
  const base=screen(knot.p),lines=railTable(pts).samples
  let started=false
  const path=lines.map(({p})=>{const q=screen(p);if(!q){started=false;return ''}
    const part=(started?'L':'M')+round(q[0],3)+' '+round(q[1],3);started=true;return part}).join(' ')
  const px=screen(delta),handles=arms(pts,idx)
  return <svg className="overlay railOverlay" viewBox={'0 0 '+scene.p.width+' '+scene.p.height} onDoubleClick={e=>e.stopPropagation()}>
    {re.draw&&<rect width="100%" height="100%" fill="transparent" pointerEvents="all" cursor="crosshair"
      onPointerDown={e=>{if(e.button!==0||e.altKey)return;e.stopPropagation()
        const v=over(e,e.currentTarget.getBoundingClientRect(),knot.p[re.axis])
        if(v)addPoint(v);else toast('绘制平面与视线平行，请换一个平面或旋转视图')
      }}/>}
    <path d={path} fill="none" stroke="#000" strokeWidth={4*u} opacity=".7"/>
    <path d={path} fill="none" stroke="#fff" strokeWidth={1.6*u}/>
    {base&&['in','out'].map(key=>{
      if(key==='in'?!idx:idx===pts.length-1)return null
      const v=handles[key],q=screen(v);if(!q)return null
      return <g key={key}>
        <line x1={base[0]} y1={base[1]} x2={q[0]} y2={q[1]} stroke="#eee" strokeWidth={u} strokeDasharray={4*u+' '+3*u}/>
        <circle data-arm={key} cx={q[0]} cy={q[1]} r={5*u} fill="#191919" stroke="#eee" strokeWidth={1.5*u} cursor="move" pointerEvents="all" onPointerDown={e=>move(e,idx,key,v)}><title>拖动切线，Alt 单独调节一侧</title></circle>
      </g>
    })}
    {pts.map(({p},i)=>{
      const q=screen(p);if(!q)return null
      return <g key={i} transform={'translate('+q[0]+' '+q[1]+') scale('+u+')'} data-knot={i} pointerEvents="all" cursor="move" onPointerDown={e=>move(e,i,'p',p)}>
        <rect x="-5" y="-5" width="10" height="10" rx="2" fill={idx===i?'white':'#131313'} stroke={idx===i?'#171717':'white'} strokeWidth="1.6"/>
        <text y="-11" textAnchor="middle" fill="white" stroke="#131313" strokeWidth="3" paintOrder="stroke" fontSize="11">{i+1}</text></g>
    })}
    {px&&<circle cx={px[0]} cy={px[1]} r={9*u} fill="none" strokeWidth={2*u} stroke="#fff" pointerEvents="none"/>}
  </svg>
}
export function RailBar({s,l}){
  const re=s.railEdit,pts=l.rail.points
  return <div className="p32RailBar" role="group" aria-label="运镜轨道">
      <b>运镜轨道</b><span className="p32RailName" translate="no">{l.name}</span>
      <span className="spacer"/>
      <Button active={re.draw} kind="soft" icon={Spline} onClick={()=>editRailState({draw:!re.draw})}>连续落点</Button>
      <Drop tip="绘制平面" value={re.axis} options={[[1,'XZ'],[2,'XY'],[0,'YZ']]} onChange={axis=>editRailState({axis:+axis})}/>
      <Button icon={Focus} tip="完整显示轨道" onClick={()=>patch({customCam:frameRail(sceneAt(s.p,s.frame),l.id,pts,s.customCam)})}/>
      <Button kind="solid" icon={Check} tip="结束轨道编辑" onClick={finishRail}>完成</Button>
    </div>
}
function RailDetails({l,s}){
  const re=s.railEdit,pts=l.rail.points,i=nodeIndex(re,pts),last=pts.length-1
  const [part,setPart]=useState('p')
  const key=part==='in'&&!i||part==='out'&&i===last?'p':part
  const knot=key==='p'?pts[i].p:arms(pts,i)[key]
  const change=(v,axis)=>update(t=>{
    const vec=knot.slice();vec[axis]=v
    pointSet(t.rail.points,i,key,vec,true)
  },'rail'+key+axis)
  const jump=n=>editRailState({index:clamp(n,0,last)})
  return <div className="p32Parts">
    <p className="hint">{re.draw?'单击空白处落点。Alt 拖动环绕视图。':'拖方点改路径，拖圆点改切线。按住 Alt 单独调一侧。'}</p>
    <div className="p32Bar">
      <Button icon={ChevronLeft} tip="上一个轨道点" disabled={!i} onClick={()=>jump(i-1)}/>
      <span className="p32Stat">{i+1} / {pts.length}</span>
      <Button icon={ChevronRight} tip="下一个轨道点" disabled={i===last} onClick={()=>jump(i+1)}/>
      <Button icon={Plus} tip="在末尾追加轨道点" onClick={()=>addPoint()}/>
      <Button tip="在此段中点插入轨道点" disabled={i===last||pts.length>=256} onClick={()=>{update(t=>splitRail(t.rail.points,i));jump(i+1)}}>细分</Button>
      <Button icon={Trash2} tip="删除轨道点" disabled={!last} onClick={()=>{update(t=>{t.rail.points.splice(i,1)});jump(Math.min(i,last-1))}}/>
    </div>
    <Row title="点位偏移">
      <Drop tip="编辑轨道位置或切线" value={key} options={{p:'位置',...(i?{in:'入切线'}:{}),...(i<last?{out:'出切线'}:{})}} onChange={setPart}/>
      <Button icon={RotateCcw} tip="恢复自动切线" onClick={()=>update(t=>{const a=t.rail.points[i];delete a.in;delete a.out})}/>
    </Row>
    <div className="p32Bar">{offsets.map((label,axis)=><NumberField key={label} tip={'轨道 '+label} n={knot[axis]} label={label} min={-1e6} max={1e6} onChange={v=>change(v,axis)}/>)}</div>
  </div>
}
function retime(l,s,smooth){
  if(l.locked)return
  const from=Math.max(l.start,s.workStart??0,0),to=Math.min(l.end,s.workEnd||s.p.frames,s.p.frames)-1
  if(to<=from)return toast('请先设置与摄像机重叠的工作区')
  pause()
  update(t=>railTiming(t,from,to,smooth),'',{keySel:{id:l.id,prop:'travel',f:from}})
}
function chooseCut(id,f=get().frame){
  const s=get()
  pause()
  try{edit(p=>switchCamera(p,f,id))}
  catch(e){toast(e.message)}
}
export function CutMarks({p,px,left,right}){
  const [dragging,set]=useState(null)
  if(!p.cameraCuts?.length)return null
  const cams=new Map(p.layers.filter(l=>l.type==='camera').map(l=>[l.id,l.name]))
  let prev=-1e9
  return <>{p.cameraCuts.map(({f,id})=>{
    if(f<left||f>right||px*(f-prev)<9)return null
    prev=f
    const go=()=>{seek(f);if(cams.has(id))select(id,{inspect:'属性'})}
    const label=(cams.get(id)||tr('自动机位'))+' · '+timecode(f,p.fps)
    return <button className="p32Cut" key={f} title={label+' · '+tr('拖动切镜点，右键删除')} aria-label={label} style={{left:(dragging?.f===f?dragging.to:f)*px}}
      onClick={e=>{if(!e.detail)go()}} onContextMenu={e=>{e.stopPropagation();e.preventDefault();chooseCut(null,f)}}
      onPointerDown={e=>{
        e.stopPropagation();if(e.button!==0)return
        pause();let to=f
        drag(e,dx=>{to=clamp(f+Math.round(dx/px),0,p.frames-1);set({f,to})},ev=>{
          set(null)
          if(get().p!==p||ev?.type!=='pointerup')return
          if(to===f)return go()
          if(p.cameraCuts.some(c=>c.f===to))return toast('目标帧已有切镜点')
          try{edit(p=>{switchCamera(p,f,null);switchCamera(p,to,id)});seek(to)}catch(e){toast(e.message)}
        })
      }}><Video size={10}/></button>
  })}</>
}
export function CinePanel({s,l}){
  const {p,frame}=s,editing=s.railEdit?.id===l.id,rail=l.rail
  const list=p.layers.filter(a=>a.type==='camera')
  const now=activeCamera(p,frame),mark=cutAt(p.cameraCuts,frame),at=mark?.f===frame
  return <div className="p32">
    {(list.length>1||p.cameraCuts?.length>0)&&<Section name="机位切换" icon={Video}>
      <Row title="当前机位"><Drop tip="当前帧切换机位" options={list.map(a=>[a.id,a.name,true]).concat(!now?[['','默认摄像机']]:[])} value={now?.id||''} onChange={id=>chooseCut(id)}/></Row>
      <div className="p32Bar"><Button kind="soft" disabled={!live(l,frame)} onClick={()=>chooseCut(l.id)}>切到此机位</Button>
      {at?<Button tip="移除当前切镜点" icon={Trash2} onClick={()=>chooseCut(null)}/>:<Button tip="从当前帧恢复按图层顺序切换" onClick={()=>chooseCut('')}>自动机位</Button>}</div>
      {!!p.cameraCuts?.length&&<details><summary>切镜列表 · {p.cameraCuts.length}</summary>
        <div className="p32Scroll">{p.cameraCuts.map(c=><div className="p32Bar" key={c.f}><Button active={mark===c} onClick={()=>seek(c.f)}>{timecode(c.f,p.fps)} <span translate="no">{list.find(a=>a.id===c.id)?.name||tr('自动机位')}</span></Button><Button tip="删除切镜点" icon={Trash2} size={13} onClick={()=>chooseCut(null,c.f)}/></div>)}</div>
      </details>}
    </Section>}
    <Section name="运镜轨道" icon={Spline} right={rail&&<Switch label="启用运镜轨道" checked={rail.enabled!==false} onChange={v=>update(t=>{t.rail.enabled=v})}/>}>
      {!rail?<div className="p32Bar">
        <Button kind="soft" icon={Spline} onClick={()=>enterRail(l,s,'draw')}>绘制轨道</Button>
        <Button kind="soft" onClick={()=>enterRail(l,s)}>三点弧线</Button>
      </div>:<>
        {editing?<RailDetails l={l} s={s}/>:<div className="p32Bar">
          <Button kind="soft" icon={Spline} onClick={()=>enterRail(l,s)}>编辑轨道</Button>
          <span className="p32Stat">{rail.points.length} 点 · {round(railTable(rail.points).length,0)} px</span>
          <Button tip="删除轨道和进度关键帧，可撤销" icon={Trash2} onClick={()=>update(t=>{delete t.rail;delete t.k.travel;delete t.expr.travel;t.travel=0})}/>
        </div>}
        <Field {...{l}} prop="travel" min={0} max={100} step={.2} unit="%"/>
        <div className="p32Bar">
          <Button tip="用工作区覆盖进度关键帧，沿路径匀速" onClick={()=>retime(l,s,false)}>匀速</Button>
          <Button tip="用工作区覆盖进度关键帧，两端缓动" onClick={()=>retime(l,s,true)}>缓入缓出</Button>
          <Button disabled={!(l.k.travel?.length>=2)} onClick={()=>patch({graph:'speed',graphProp:'travel',graphAxis:0,keySel:{id:l.id,prop:'travel',f:l.k.travel[0].f}})}>速度曲线</Button>
        </div>
        <Row title="镜头朝向"><Drop value={rail.orient||'manual'} options={{manual:'跟随摄像机设置',travel:'沿轨道前进方向'}} tip="镜头朝向" onChange={v=>update(t=>{t.rail.orient=v})}/></Row>
        <Field l={l} prop="railEase" unit="ms" min={0} max={2000} step={5}/>
      </>}
      <details><summary>手持与震动</summary><div className="p32Parts">
        <Field l={l} prop="handheld" min={0} max={100} unit="%"/>
        <Field l={l} prop="breathing" min={0} max={100} unit="%"/>
        <Field l={l} prop="shakeAmount" min={0} max={1000} step={.25} unit="px"/>
        <Field l={l} prop="shakeHz" min={.1} max={60} step={.1} unit="Hz"/>
        <Row title="随机种子"><NumberField tip="震动种子" n={l.shakeSeed} min={1} max={10000} precision={0} onChange={shakeSeed=>assign({shakeSeed},'shakeSeed')}/></Row>
      </div></details>
    </Section>
  </div>
}
