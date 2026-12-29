import React,{useState} from 'react'
import {Pin,PersonStanding,Trash2,Plus,Grid3X3,RotateCcw} from 'lucide-react'
import {clamp,round,localFromScreen} from './math.mjs'
import {Button,NumberField,KeyButton,Field,Row,Drop,Switch,drag} from './ui.jsx'
import {get,patch,pause,update,toast,selected,seek} from './state.mjs'
import {id,key,setValue,value,live} from './project.mjs'
import {maxPins,pinTypes,puppetPoses,removePin,addPin,warpPoint,unwarp,canPuppet} from './puppet.mjs'

import {FigurePanel} from './figure-panel.jsx'
import {FigureOverlay} from './figure-overlay.jsx'
import {characterTool} from './figure-tools.mjs'

const token=()=>('pp'+id())
function freePins(l){
  const rig=l?.puppet
  if(!rig?.actor)return rig?.pins||[]
  const body=new Set(Object.values(rig.actor.ids))
  return rig.pins.filter(pin=>!body.has(pin.id))
}
const activePin=(s,l)=>{const pins=freePins(l);return pins.find(a=>a.id===s.pinId)||pins.at(-1)}
export function puppetTool(layerId){
  const s=get(),l=s.p.layers.find(a=>a.id===layerId)
  if(!canPuppet(l)||l.locked)return
  pause()
  const next=s.tool!=='puppet'||s.figure||s.selected!==layerId
  patch({selected:layerId,figure:false,figBox:'',figSavedView:null,keySel:null,layerMenu:null,tool:next?'puppet':'select',inspect:'属性',pathView:false,focus:false,
    ...(next?{view:'camera',viewLayout:'1',graph:null,showHandles:true,pinKind:'move'}:{})})
  if(next&&!live(l,s.frame)&&!l.hidden)seek(l.start)
  if(next&&l.hidden)toast('请先显示图层，再放置控制钉')
}
function createPin(l,x,y,kind){
  if(!Number.isFinite(x+y)||Math.abs(x)>l.w/2+.5||Math.abs(y)>l.h/2+.5)return toast('请把控制钉放在图层内')
  if(l.puppet?.pins.length>=maxPins)return toast('已使用 48 个控制钉，请移除不需要的钉')
  const near=l.puppet?.pins.find(p=>Math.hypot(p.x-x,p.y-y)<.5)
  if(near){patch({pinId:near.id});return toast('此处已有控制钉，请换个位置')}
  const pinId=token()
  update(t=>{addPin(t,round(x),round(y),kind,pinId)},'',{pinId,keySel:null})
}
export function deleteActivePin(){
  const s=get(),l=selected(),a=activePin(s,l)
  if(s.figure)return toast('人物关节随整套布控移除')
  if(a&&!l.locked)update(t=>removePin(t,a.id),'',{pinId:null,keySel:null,graph:null})
}
function reposition(pinId,target){
  const {frame,pinKeys,selected:id,auto}=get()
  pause()
  update(t=>{
    const prop=pinId+'_pos'
    if(t.id!==id||!t[prop])return false
    if(pinKeys!==false&&!t.k[prop]?.length&&frame>t.start)key(t,prop,t.start,t[prop].slice())
    setValue(t,prop,frame,target.map(x=>round(clamp(x,-32768,32768))),pinKeys!==false||auto)
  },'puppet:'+pinId)
}
export function PuppetPanel({l,s}){
  const rig=l.puppet,edit=s.tool==='puppet',pin=activePin(s,l),pos=pin&&value(l,pin.id+'_pos',s.frame)
  const [x,setX]=useState(50),[y,setY]=useState(50)
  if(edit&&s.figure)return <FigurePanel s={s} l={l}/>
  const change=data=>update(t=>Object.assign(t.puppet,data))
  const setPin=data=>update(t=>Object.assign(t.puppet.pins.find(a=>a.id===pin.id),data))
  const field=(k,label,opts)=>pin&&<Field l={l} prop={pin.id+'_'+k} label={label} {...opts}/>
  return <section className="v31 pinPanel">
    <div className="v31Bar">
      <Button className="puppetTool" icon={Pin} size={14} active={edit} tip={edit?'结束木偶编辑':'木偶变形'} onClick={()=>puppetTool(l.id)}>{edit?'结束木偶编辑':'木偶变形'}</Button>
      {!edit&&<Button className="figureEnter" icon={PersonStanding} size={15} tip="人物布控" active={!!rig?.actor} onClick={()=>characterTool(l.id)}>人物布控</Button>}
      <span className="spacer"/>
      {rig&&<>{edit&&<span>{freePins(l).length}</span>}<Switch checked={rig.enabled} label="启用木偶变形" onChange={enabled=>change({enabled})}/></>}
    </div>
    {edit&&<>
      <p className="hint">点击画面放钉，拖动调整。按住 Shift 放固定钉。</p>
      <Row title="新钉"><Drop tip="新控制钉类型" value={s.pinKind||'move'} options={pinTypes} onChange={pinKind=>patch({pinKind})}/>
        <Button icon={Grid3X3} size={14} active={s.showMesh} tip="显示变形网格" onClick={()=>patch({showMesh:!s.showMesh})}/></Row>
      <Row title="拖动打帧"><Switch label="拖动打帧" checked={s.pinKeys!==false} onChange={pinKeys=>patch({pinKeys})}/></Row>
      <details className="v31Fold">
        <summary>按坐标放钉</summary>
        <Row title="画面比例">
          <NumberField tip="放钉 X" label="X" n={x} min={0} max={100} unit="%" onChange={setX}/>
          <NumberField tip="放钉 Y" label="Y" n={y} min={0} max={100} unit="%" onChange={setY}/>
        </Row>
        <Button kind="soft" icon={Plus} size={14} onClick={()=>createPin(l,(x/100-.5)*l.w,(y/100-.5)*l.h,s.pinKind||'move')}>放置控制钉</Button>
      </details>
      {rig&&pin&&<>
        <Row title="当前钉"><Drop tip="选择控制钉" value={pin.id} options={freePins(l).map(a=>[a.id,a.name+' · '+pinTypes[a.kind]])} onChange={pinId=>patch({pinId})}/>
          <Button icon={Trash2} tip="移除控制钉" size={14} onClick={deleteActivePin}/></Row>
        <Row title="类型"><Drop tip="控制钉类型" value={pin.kind} options={pinTypes} onChange={kind=>setPin({kind})}/></Row>
        {pin.kind!=='hold'&&<Row title="偏移" className="letterField">
          {pos.map((v,i)=><NumberField key={i} label={'XY'[i]} tip={'控制钉偏移 '+'XY'[i]} n={v} min={-32768} max={32768}
            onChange={n=>reposition(pin.id,pos.map((q,j)=>j===i?n:q))}/>)}
          <KeyButton l={l} prop={pin.id+'_pos'} label="控制钉位置"/>
        </Row>}
        {field('size','影响半径',{min:2,max:32768,unit:'px'})}
        {pin.kind!=='hold'&&field('turn','扭转',{min:-3600,max:3600,unit:'°'})}
        {['hair','breath','cloth'].includes(pin.kind)&&<>
          {field('sway','摆幅',{min:0,max:4096,unit:'px',step:.2})}
          {field('speed','频率',{min:0,max:30,step:.01,unit:'Hz'})}
          {field('phase','相位',{min:-3600,max:3600,unit:'°'})}
        </>}
        <details className="v31Fold">
          <summary>网格设置</summary>
          <Row title="刚性"><NumberField tip="保持形状的强度" n={rig.stiff} min={0} max={100} unit="%" onChange={stiff=>update(t=>{t.puppet.stiff=stiff},'pin-stiff')}/></Row>
          <Row title="网格密度"><Drop tip="网格密度" value={rig.mesh} options={{32:'疏 · 32',56:'均衡 · 56',88:'精细 · 88',128:'高密 · 128'}} onChange={v=>change({mesh:+v})}/></Row>
          <Button icon={RotateCcw} size={14} kind="soft" onClick={()=>update(t=>{for(const a of freePins(t))removePin(t,a.id)},'',{keySel:null,pinId:null})}>{rig.actor?'移除所有自由钉':'移除所有控制钉'}</Button>
        </details>
      </>}
    </>}
  </section>
}

export function PuppetOverlay({l,s,scene,scale}){
  if(s.figure)return <FigureOverlay {...{l,s,scene,scale}}/>
  const p=s.p,info=scene.info(l),rig=l.puppet,enabled=rig?.enabled!==false
  const current=activePin(s,l),unit=1/scale
  const time=((l._poseFrame??scene.f)-l.origin)/p.fps
  const pins=rig?.pins||[]
  const pose=rig?puppetPoses(l,time):[]
  const fixed=new Set(Object.values(rig?.actor?.ids||{}))
  const project=(x,y)=>info.project(x,y).slice(0,2)
  const point=(x,y)=>project(...(enabled&&rig?warpPoint(pose,x,y,rig.stiff):[x,y]))
  const local=(cx,cy,r)=>localFromScreen(info.mat,p,info.zoom,(cx-r.left)*p.width/r.width,(cy-r.top)*p.height/r.height)
  const add=e=>{
    if(e.button!==0)return
    e.stopPropagation();e.preventDefault()
    const xy=local(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect())
    const [x,y]=enabled&&rig?unwarp(pose,...xy,rig.stiff):xy
    createPin(l,x,y,e.shiftKey?'hold':s.pinKind||'move')
  }
  const start=(e,pin)=>{
    if(e.button!==0)return
    e.preventDefault();e.stopPropagation()
    patch({pinId:pin.id,keySel:null})
    if(pin.kind==='hold'||!enabled)return
    const r=e.currentTarget.ownerSVGElement.getBoundingClientRect(),[x,y]=local(e.clientX,e.clientY,r)
    const before=l[pin.id+'_pos'],cx=e.clientX,cy=e.clientY
    drag(e,(dx,dy)=>{
      const [a,b]=local(cx+dx,cy+dy,r)
      if(get().selected===l.id&&Number.isFinite(a+b))reposition(pin.id,[before[0]+a-x,before[1]+b-y])
    },null,'grabbing',true)
  }
  const path=(count,xy)=>Array.from({length:count+1},(_,i)=>(i?'L':'M')+xy(i/count).map(n=>round(n,2)).join(' ')).join('')
  const lines=[]
  const n=s.showMesh?14:1
  for(let i=0;i<=n;i++){
    const z=i/n-.5
    lines.push(path(24,t=>point((t-.5)*l.w,z*l.h)),path(24,t=>point(z*l.w,(t-.5)*l.h)))
  }
  const a=pose[pins.indexOf(current)]
  return <svg className="pinOverlay" viewBox={'0 0 '+p.width+' '+p.height} preserveAspectRatio="none" aria-label="木偶控制钉" onPointerDown={add}>
    <path d={lines.join('')} fill="none" stroke="white" strokeOpacity=".42" strokeWidth={unit} pointerEvents="none"/>
    {a&&<g pointerEvents="none" strokeWidth={unit}>
      <path fill="none" stroke="white" strokeOpacity=".68" strokeDasharray={4*unit+' '+4*unit}
        d={path(60,t=>project(a.x+a.size*Math.cos(t*Math.PI*2),a.y+a.size*Math.sin(t*Math.PI*2)))}/>
      <path fill="none" stroke="#ccc" d={'M'+project(a.x,a.y).join(' ')+'L'+project(a.x+a.dx,a.y+a.dy).join(' ')}/>
    </g>}
    {pins.map((pin,i)=>{
      if(fixed.has(pin.id))return null
      const z=pose[i],xy=project(z.x+(enabled?z.dx:0),z.y+(enabled?z.dy:0))
      const active=pin.id===current?.id
      return <g key={pin.id} data-pin={pin.id} transform={'translate('+xy.join(' ')+') scale('+unit+')'} onPointerDown={e=>start(e,pin)}
        style={{cursor:z.hold?'pointer':'grab'}}>
        <title>{pin.name} · {pinTypes[pin.kind]}</title>
        <circle r="13" fill="transparent"/>
        {active&&<circle r="10" fill="none" stroke="white" strokeWidth="1.5"/>}
        {z.hold?<rect x="-5" y="-5" width="10" height="10" fill="#151515" stroke="white" strokeWidth="2"/>:
          <circle r="6.5" fill={active?'white':'#171717'} stroke={active?'#111':'white'} strokeWidth="1.8"/>}
        <circle r="1.8" fill={active&&!z.hold?'#111':'white'}/>
      </g>
    })}
  </svg>
}
