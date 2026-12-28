import React,{useId} from 'react'
import {Eye,EyeOff,Move3d,Scaling,Rotate3D,Diamond} from 'lucide-react'
import {Button,drag} from './ui.jsx'
import {pos,mul,scale,inverse,unit,clamp,rad,sub,round} from './math.mjs'
import {rotateEuler} from './transform.mjs'
import {get,pause} from './state.mjs'
import {value} from './keyframes.mjs'
import {boneTrack} from './rig.mjs'
import {pickBone,editJoint,keyBone} from './rig-actions.mjs'

const axisColors=['#ff7973','#ffcb70','#72b9ff']
const dims=['X','Y','Z']
import {modelTip} from './model-keymap.mjs'
const kinds={R:'boneRotate',T:'boneMove',S:'boneScale'}
const tools=[['R','旋转 (R)',Rotate3D],['T','移动 (G)',Move3d],['S','缩放 (S)',Scaling]]
const dir=(m,i)=>unit(m.slice(4*i,4*i+3))
const offset=(a,b,k=1)=>a.map((v,i)=>v+k*b[i])
const path=points=>points.map(([x,y],i)=>(i?'L':'M')+round(x,2)+','+round(y,2)).join(' ')
function boneShape(a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],r=Math.hypot(dx,dy)
  if(r<5)return ''
  const radius=clamp(r*.077,1.7,5.2),nx=-dy/r*radius,ny=dx/r*radius
  const x=a[0]+dx*.22,y=a[1]+dy*.22
  return path([a,[x+nx,y+ny],b,[x-nx,y-ny]])+'Z'
}
export function PoseToolbar({l,index,s,showBones,toggleBones}){
  const kind=s.boneTool||'R'
  return <div className="meshToolDock poseTools" onPointerDown={e=>e.stopPropagation()} role="toolbar" aria-label="骨骼工具">
    {tools.map(([k,label,I])=><Button key={k} tip={modelTip(kinds[k],'骨骼'+label.slice(0,2))} icon={I} active={kind===k} onClick={()=>pickBone(l,index,k)}>{label.slice(0,2)}</Button>)}
    <i/><Button tip={modelTip('keyBone')} icon={Diamond} onClick={()=>keyBone(l,index,kind)}>打帧</Button>
    <Button tip={showBones?'隐藏骨架':'显示骨架'} title={modelTip('showBones')} icon={showBones?Eye:EyeOff} active={showBones} onClick={toggleBones}/>
  </div>
}
export function PoseOverlay({data,info,box,index,s,l}){
  const id=useId().replace(/[^a-zA-Z0-9]/g,'')
  if(!data?.pose||l.locked)return null
  const {pose,poseScale,source:{rig}}=data
  const {matrices:m}=pose
  const kind=s.boneTool||'R',prop=boneTrack(index,kind)
  const n=rig.nodes[index],project=pt=>info.project(...pt.map((v,j)=>v*poseScale[j]))
  const pts=pose.joints.map(project),center=pts[index],origin=pose.joints[index]
  const parent=n.parent>=0?m[n.parent]:rig.space
  const handle=(p)=>info.project(...p)
  const local=mul(scale(...poseScale),m[index])
  const axes=[0,1,2].map(i=>dir(local,i))
  const tAxes=[0,1,2].map(i=>dir(parent,i).map((v,j)=>v*poseScale[j]))
  const size=clamp(Math.min(...box)*.099,37,67),unitPx=Math.max(.0001,center[2]/info.zoom)
  const start=origin.map((x,i)=>x*poseScale[i])
  const active=(e,i)=>{if(e.button!==0||e.altKey)return; e.preventDefault();e.stopPropagation();pickBone(l,i)}
  function begin(e,indexAxis,delta,screen){
    if(e.button!==0||e.altKey)return
    pause()
    const base=value(l,prop,s.frame),u=screen||[1,0]
    const len=Math.hypot(u[0],u[1]),den=Math.max(.021,len*len)
    let last=base
    const viewInv=inverse(mul(info.mat,scale(...poseScale)))
    const axisInv=inverse([...dir(parent,0),0,...dir(parent,1),0,...dir(parent,2),0,0,0,0,1])
    drag(e,(dx,dy,ev)=>{
      if(get().selected!==l.id||get().frame!==s.frame)return
      const fine=ev.shiftKey?.18:1
      let v=base.slice()
      if(indexAxis<0){
        if(kind==='R'){
          const first=rotateEuler(...base,1,-dx*.65*fine,'local',null,last)
          v=rotateEuler(...first,0,dy*.65*fine,'local',null,last)
        }else if(kind==='S')v=base.map(a=>a*Math.exp((dx-dy)*.009*fine))
        else{
          const raw=pos(viewInv,dx*unitPx,dy*unitPx,0,0)
          v=offset(base,pos(axisInv,...raw,0),fine)
        }
      }else{
        const amount=(len<.12?(dx-dy):(u[0]*dx+u[1]*dy)/den)*fine
        if(kind==='R'){
          let degrees=amount*delta
          if(ev.ctrlKey)degrees=Math.round(degrees/15)*15
          v=rotateEuler(...base,indexAxis,degrees,'local',null,last)
        }else if(kind==='S')v[indexAxis]=base[indexAxis]*Math.exp(amount*.01)
        else v[indexAxis]+=amount*delta
      }
      last=v;editJoint(l,index,kind,v,'poseDrag')
    },null,kind==='R'?'grabbing':'move')
  }
  function ring(i){
    const a=axes[(i+1)%3],b=axes[(i+2)%3],col=axisColors[i]
    const r=(size+1.3*i)*unitPx
    const pts=Array.from({length:81},(_,k)=>{
      const v=k*Math.PI/40
      return handle(offset(offset(start,a,r*Math.cos(v)),b,r*Math.sin(v)))
    })
    const d=path(pts)
    const press=e=>{
      const rect=e.currentTarget.ownerSVGElement.getBoundingClientRect()
      const px=e.clientX-rect.left,py=e.clientY-rect.top
      let nearest=0,best=Infinity
      for(let i=0;i<80;i++){
        const dist=(pts[i][0]-px)**2+(pts[i][1]-py)**2
        if(dist<best){nearest=i;best=dist}
      }
      const tangent=sub(pts[(nearest+1)%80],pts[(nearest+79)%80])
      const norm=Math.hypot(tangent[0],tangent[1])
      begin(e,i,1/(rad*size),norm>1e-5?tangent.map(x=>x/norm):[1,0])
    }
    const dirAt=pts.reduce((best,pt)=>pt[2]<best[2]?pt:best,pts[i*14])
    return <g key={i} className="jointRing" data-joint-axis={dims[i]} stroke={col} onPointerDown={press}>
      <title>{'沿局部 '+dims[i]+' 轴旋转，Ctrl 每 15° 吸附'}</title>
      <path className="ringShade" d={d} fill="none" stroke="#090909" strokeOpacity=".74" strokeWidth="3.6"/>
      <path d={d} fill="none" strokeWidth="1.25" opacity=".49"/>
      {Array.from({length:8},(_,k)=>pts[10*k+5][2]<=center[2]&&<path d={path(pts.slice(k*10,k*10+11))} key={k} fill="none" strokeWidth="2.25"/>)}
      <path className="poseHit" d={d} fill="none" stroke="transparent" strokeWidth="11"/>
      <circle className="jointNub" cx={dirAt[0]} cy={dirAt[1]} r="3.2" fill={col} stroke="#171717"/>
    </g>
  }
  const arrow=i=>{
    const v=kind==='T'?tAxes[i]:axes[i],c=axisColors[i]
    const b=handle(offset(start,v,size*unitPx*1.13)),d=sub(b,center)
    const len=Math.hypot(d[0],d[1])
    const dir=len>3?[d[0]/len,d[1]/len]:[.707,-.707]
    const x=center[0]+dir[0]*Math.max(len,28),y=center[1]+dir[1]*Math.max(len,28)
    const angle=Math.atan2(dir[1],dir[0])/rad
    const u=sub(handle(offset(start,v,unitPx)),center)
    return <g key={i} className="jointAxis" data-joint-axis={dims[i]} onPointerDown={e=>begin(e,i,unitPx,kind==='T'?u:dir)}>
      <title>{dims[i]+(kind==='T'?' 轴位移':' 轴缩放')}</title>
      <path d={path([center,[x,y]])} stroke="#0009" strokeWidth="4"/>
      <path d={path([center,[x,y]])} stroke={c} strokeWidth="2.2"/>
      <path className="poseHit" d={path([center,[x,y]])} stroke="transparent" strokeWidth="14"/>
      <g transform={'translate('+x+','+y+')'}>
        {kind==='S'?<rect x="-5" y="-5" width="10" height="10" fill={c} stroke="#111" rx="1.4"/>:<path d="M10,0 L-5,-5 L-5,5 Z" transform={'rotate('+angle+')'} fill={c} stroke="#101010"/>}
        <text x={dir[0]*19} y={dir[1]*19+3} textAnchor="middle" fill={c} stroke="#131313" strokeWidth="3" paintOrder="stroke">{dims[i]}</text>
      </g>
    </g>
  }
  return <svg className="poseOverlay" viewBox={'0 0 '+box.join(' ')} aria-label="可编辑角色骨架">
    <defs><radialGradient id={id+'core'} cx=".3" cy=".22" r=".77"><stop offset="0" stopColor="white"/><stop offset="1" stopColor="#b6b8c0"/></radialGradient></defs>
    {rig.bones.map(i=>{
      const j=rig.nodes[i].up
      if(j===-1||pts[i][2]<=0||pts[j][2]<=0)return null
      const d=boneShape(pts[j],pts[i])
      return d&&<g key={i} className={'jointBody'+(index===j?' selected':'')} onPointerDown={e=>active(e,j)}>
        <title translate="no">{rig.nodes[j].name}</title>
        <path d={d} stroke="#000a" strokeWidth="2.5" fill="#0005"/>
        <path d={d} stroke={index===j?'#ffc06d':'#f1f1f1'} strokeWidth="1.1" fill={index===j?'#ffc06dbb':'#ddd7'}/>
        <path className="poseHit" d={path([pts[j],pts[i]])} stroke="transparent" strokeWidth="9"/>
      </g>
    })}
    {[...rig.bones].sort((a,b)=>pts[b][2]-pts[a][2]).map(i=>pts[i][2]>.01&&<g key={i} className="jointNode" data-joint={rig.nodes[i].name}
      transform={'translate('+pts[i][0]+','+pts[i][1]+')'} onPointerDown={e=>active(e,i)}>
      <title translate="no">{rig.nodes[i].name}</title>
      <circle className="poseHit" r="7.4" fill="transparent"/><circle r={index===i?5:3.4} fill={index===i?'#ffc068':'url(#'+id+'core)'} stroke="#1b1b1b" strokeWidth="1.3"/>
    </g>)}
    {!s.playing&&center[2]>.1&&<>
      {[0,1,2].map(kind==='R'?ring:arrow)}
      <g className="poseOrigin" onPointerDown={e=>begin(e,-1,1)}>
        <circle cx={center[0]} cy={center[1]} r="7" fill="#fcb75b" stroke="#191919" strokeWidth="1.45"/>
        <circle cx={center[0]} cy={center[1]} r="2.6" fill="#fff"/>
        <title>{kind==='T'?'在视图平面移动':kind==='S'?'等比缩放':'拖动微调 X / Y 旋转'}</title>
      </g>
    </>}
  </svg>
}
