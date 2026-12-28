import React from 'react'
import {spreadOf,particlesAt} from './particles.mjs'
import {pos,round,clamp} from './math.mjs'
import {pause,update} from './state.mjs'
import {setValue} from './project.mjs'
import {drag} from './ui.jsx'

const axisColor=['var(--c-danger)','var(--n23)','var(--c-link)']
export function ParticleGuide({scene,l,unit,top=false,selected=true,editable=false,auto=false}){
  const {p,f}=scene,mat=scene.world(l.id),{project}=scene.info(l)
  const extent=spreadOf(l)
  function projectPoint(x,y,z){
    if(!top)return project(x,y,z)
    const v=pos(mat,x-l.ax,y-l.ay,z)
    return [v[0],v[2],1]
  }
  const corners=Array.from({length:8},(_,i)=>projectPoint(...extent.map((v,j)=>(i&(1<<j)?1:-1)*v/2)))
  const line=(a,b)=>a[2]>.5&&b[2]>.5?'M'+a[0]+' '+a[1]+'L'+b[0]+' '+b[1]:''
  const segments=[]
  for(let i=0;i<8;i++)for(const side of [1,2,4])if(!(i&side))segments.push(line(corners[i],corners[i|side]))
  const paths=[],r=(l.pRadius??100)/200,frame=l._pictureFrame??f
  function curve(fn){
    let a
    for(let i=0;i<=64;i++){
      const point=fn(i/64,Math.PI*i/32)
      const b=projectPoint(...point.map((n,j)=>n*extent[j]*r))
      if(a)paths.push(line(a,b))
      a=b
    }
  }
  if(l.emitter==='sphere'||l.emitter==='shell'){
    for(let i=0;i<3;i++)curve((t,a)=>[Math.sin(a),Math.cos(a),0,Math.sin(a),Math.cos(a)].slice(i,i+3))
  }else if(l.emitter==='ring'||l.emitter==='tunnel'){
    for(const z of l.emitter==='ring'?[0]:[-1,1])curve((t,a)=>[Math.cos(a),Math.sin(a),z])
  }else if(l.emitter==='spiral'){
    for(const k of [-1,1])curve((t,a)=>[Math.cos(a*l.pTurns)*k,2*t-1,Math.sin(a*l.pTurns)*k])
  }else if(l.emitter==='cone'){
    curve((t,a)=>[Math.cos(a),-1,Math.sin(a)])
    for(let i=0;i<4;i++)paths.push(line(projectPoint(0,extent[1]*r,0),projectPoint(Math.cos(i*Math.PI/2)*extent[0]*r,-extent[1]*r,Math.sin(i*Math.PI/2)*extent[2]*r)))
  }
  const dots=top&&particlesAt(l,(frame-l.origin)/p.fps,p,frame).map(q=>{
    const [x,y]=projectPoint(q.x,q.y,q.z)
    return 'M'+round(x,1)+' '+round(y,1)+'h.01'
  }).join('')
  const origin=projectPoint(0,0,0)
  function resize(e,i,dir){
    if(e.button!==0)return
    const norm=dir[0]**2+dir[1]**2
    pause()
    drag(e,(dx,dy,ev)=>{
      const d=2*unit*(dx*dir[0]+dy*dir[1])/norm
      const next=clamp(extent[i]+d*(ev.altKey?.1:1),0,100000)
      update(layer=>setValue(layer,'spread'+'XYZ'[i],f,round(next,1),auto),'volume'+i)
    },null,'move')
  }
  const [x,y,z]=extent
  return <g className="volumeGuide" pointerEvents="none">
    <path d={segments.join('')} fill="none" style={{stroke:selected?'var(--n18)':'var(--n14)'}} strokeOpacity={selected?(top?.84:.48):.4} strokeWidth={unit} strokeDasharray={5*unit+' '+4*unit}/>
    {selected&&paths.length>0&&<path d={paths.join('')} style={{stroke:'var(--n20)'}} strokeOpacity=".65" strokeWidth={unit} fill="none"/>}
    {top&&<path className="particleMap" d={dots} strokeLinecap="round" style={{stroke:selected?'var(--n20)':'var(--n15)'}} opacity={selected?.9:.52} strokeWidth={unit*(selected?2.8:2)} fill="none"/>}
    {origin[2]>.5&&selected&&<circle cx={origin[0]} cy={origin[1]} r={5*unit} fill="none" style={{stroke:'var(--n20)'}} strokeWidth={unit}/>}
    {selected&&editable&&!l.locked&&(top?[0,2]:[0,1]).map(i=>{
      // Keep the distribution grips away from the three translation shafts.
      const v=[0,0,0],cross=i===0?(top?2:1):0
      v[i]=extent[i]/2;v[cross]=-extent[cross]/4
      const a=projectPoint(...v)
      if(a[2]<.5)return null
      v[i]+=1
      const b=projectPoint(...v),dir=[b[0]-a[0],b[1]-a[1]]
      if(Math.hypot(...dir)<.04)return null
      const axis='XYZ'[i],label=axis+' '+round([x,y,z][i],1)
      return <g key={i} transform={'translate('+a[0]+' '+a[1]+') scale('+unit+')'}>
        <rect data-volume-axis={axis} x="-6" y="-6" width="12" height="12" rx="3" style={{fill:axisColor[i],stroke:'var(--n6)',cursor:'move',pointerEvents:'all'}} onPointerDown={ev=>resize(ev,i,dir)}>
          <title>拖动调整分布范围 {axis}</title>
        </rect>
        {top&&<text x={i===2?-11:11} textAnchor={i===2?'end':'start'} y="4" fontSize="12" style={{fill:axisColor[i],stroke:'var(--n4)'}} strokeWidth="3" paintOrder="stroke">{label}</text>}
      </g>
    })}
  </g>
}
