import React from 'react'
import {mul,pos,inverse,localFromScreen,round,clamp,timecode} from './math.mjs'
import {refFor,sameKey,modeOf,evaluateTrack} from './keyframes.mjs'
import {patch,pause,update} from './state.mjs'
import {chooseKeys,keyMenu} from './key-actions.mjs'
import {drag} from './ui.jsx'

// Local animation is viewed in the current parent and camera space. Moving
// another parent later does not rewrite any of the child's position keys.
export function MotionPath({s,scene,l,scale,top=false}){
  const keys=l?.k.position
  if(!s.pathView||!keys?.length||s.playing||l.locked||s.tool!=='select'||top&&!l.three||!top&&l.type==='camera')return null
  const parent=scene.parentMatrix(l),inverseParent=inverse(parent)
  const mat=mul(l.three?scene.view:scene.flat,parent),zoom=l.three?scene.focal:s.p.width*35/36
  function toScreen(v){
    if(top){const [x,,z]=pos(parent,...v);return [x,z]}
    const [x,y,z]=pos(mat,v[0],v[1],l.three?v[2]:0)
    return z<.05?null:[x*zoom/z+s.p.width*.5,y*zoom/z+s.p.height*.5]
  }
  let d='',move=true
  const dots=[]
  const pts=keys.map(k=>toScreen(k.v))
  function emit(point){
    if(!point){move=true;return}
    d+=(move?'M':'L')+round(point[0],2)+' '+round(point[1],2)
    move=false
  }
  const stride=Math.max(1,Math.ceil(keys.length/500))
  for(let i=0;i<keys.length;i++){
    const a=keys[i],b=keys[i+1]
    emit(pts[i])
    if(!b)continue
    if(modeOf(a)==='hold'&&!a.h){move=true;continue}
    const n=Math.max(1,Math.min(b.f-a.f,Math.ceil(50/stride)))
    for(let j=1;j<n;j++){
      const t=a.f+(b.f-a.f)*j/n,pt=toScreen(evaluateTrack(keys,t))
      emit(pt)
      if(pt&&keys.length<48&&j%4===0)dots.push(pt)
    }
  }
  function nearest(e,def){
    const matrix=e.currentTarget.parentNode.getScreenCTM()
    if(!matrix)return def
    const xy=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
    let distance=Infinity,index=def
    for(const [j,pt] of pts.entries()){
      if(!pt||j%stride&&keys[j].f!==s.frame&&j!==keys.length-1)continue
      const d=Math.hypot(pt[0]-xy.x,pt[1]-xy.y)*scale
      if(d<distance-.5||Math.abs(d-distance)<=.5&&keys[j].f===s.frame){distance=d;index=j}
    }
    return index
  }
  function movePoint(e,index){
    if(e.button!==0)return
    pause();index=nearest(e,index)
    const k=keys[index],ref=refFor(l,'position',k.f)
    chooseKeys([ref],{frame:clamp(k.f,0,s.p.frames-1),expanded:{...s.expanded,[l.id]:true}})
    drag(e,(dx,dy,ev)=>{
      if(ev.shiftKey){if(Math.abs(dx)>Math.abs(dy))dy=0;else dx=0}
      let next
      if(top){
        const delta=pos(inverseParent,dx/scale,0,dy/scale,0)
        next=k.v.map((v,i)=>v+delta[i])
      }else if(ev.altKey&&l.three){
        next=[k.v[0],k.v[1],k.v[2]+dy/scale]
      }else{
        const [x,y]=pts[index]
        next=[...localFromScreen(mat,s.p,zoom,x+dx/scale,y+dy/scale,l.three?k.v[2]:0),k.v[2]]
      }
      update(target=>{target.k.position[index].v=next.map((v,i)=>i===2&&!l.three?k.v[i]:round(v,4))},'motionPath')
    },null,'move')
  }
  const path=<g className="motionTrace">
    <path className="motionShade" d={d}/>
    <path className="motionEdge" d={d}/>
    {dots.map(([x,y],j)=><circle key={j} cx={x} cy={y} r={1.7/scale} fill="var(--accent)"/>)}
    {[...keys.keys()].sort((a,b)=>Number(keys[a].f===s.frame)-Number(keys[b].f===s.frame)).map(i=>{
      const k=keys[i],pt=pts[i],ref=refFor(l,'position',k.f)
      if(!pt||i%stride&&k.f!==s.frame&&i!==keys.length-1)return null
      const hot=s.keySelection.some(a=>sameKey(a,ref))||k.f===s.frame
      return <g key={k.f} transform={'translate('+pt.join(' ')+') scale('+1/scale+')'} className={'motionNode '+(hot?'hot':'')} data-motion-key={k.f}
        onPointerDown={e=>movePoint(e,i)} onContextMenu={e=>keyMenu(e,refFor(l,'position',keys[nearest(e,i)].f))}>
        <title>{timecode(k.f,s.p.fps)+'　拖动编辑位置'+(l.three&&!top?'，Alt 拖动 Z':'')}</title>
        <circle r="8" fill="transparent"/>
        <rect x="-4" y="-4" width="8" height="8" rx="1.5" transform="rotate(45)"/>
      </g>
    })}
  </g>
  return top?path:<svg viewBox={'0 0 '+s.p.width+' '+s.p.height} className="overlay pathOverlay">{path}</svg>
}
