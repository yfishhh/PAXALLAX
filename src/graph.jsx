import {curveTracks,linkedArms,applyArms,linkedPoints,movePoints} from './curve-links.mjs'
import {curveMagnet,curveDistance,nearestControl} from './curve-snap.mjs'
import {Link2,Unlink2,Library} from 'lucide-react'
import './curves.css'
import {labelColor} from './project.mjs'
import React,{useMemo,useState,useLayoutEffect,useRef} from 'react'
import {ChartSpline,Gauge,ChevronLeft,ChevronRight,MoveHorizontal,Maximize2,Diamond,SlidersHorizontal,MousePointer2} from 'lucide-react'
import {patch,get,selected,editTracks,update,seek,pause,toast} from './state.mjs'
import {channelNames} from './detail-tracks.mjs'
import {isPath,axesFor,activeTrack,channelsFor,part,setPart,handles,sample,speedAt,setSpeed,indexAt,refFor,sameKey,modeOf,modes,keyId,formatValue} from './keyframes.mjs'
import {clamp,round,timecode} from './math.mjs'
import {propName} from './inspector.jsx'
import {Button,Drop,NumberField,drag} from './ui.jsx'
import {keyMenu,graphFor,marquee,startKeyDrag,chooseKeys,includesKey,changeMode} from './key-actions.mjs'

const colors=['var(--gx)','var(--gy)','var(--gz)']
const unitFor=p=>p==='breakCenter'?' px':p==='breakSpin'?'°':p.startsWith('break')?'%':p==='timeRemap'?' s':['rx','ry','rz'].includes(p)?'°':p==='focal'?' mm':['opacity','scale','scaleX','scaleY','stretch','blurLevel','reveal'].includes(p)||p.endsWith('_opacity')?'%':/^(position|poi|spread|particleSize|ax|ay|size|tracking|w|h|radius|focus|aperture|stroke|maskX|maskY)$|_(x|y|feather|expand)$/.test(p)?' px':''
const show=n=>Math.abs(n)>=100000?(n/1000).toFixed(1)+'k':String(round(n,Math.abs(n)<5?3:1))
const linearSpeed=(a,b,c,axes,fps)=>(c<0?Math.hypot(...axes.map(i=>part(b.v,i)-part(a.v,i))):part(b.v,c)-part(a.v,c))*fps/Math.max(1,b.f-a.f)
const inRange=(x,lo,hi)=>x>=lo&&x<=hi
const yRange=(a,b,speed,axis)=>{
  if(!Number.isFinite(a)||!Number.isFinite(b))return [-1,1]
  if(speed){b=Math.max(0,b);a=Math.min(0,a)}
  if(b-a<1e-6){const d=Math.max(1,Math.abs(a)*.1);a-=d;b+=d}
  const gap=(b-a)*.12
  return [axis===-1&&speed?0:a-gap,b+gap]
}
function pointValue(keys,i,axis,speed,fps,axes,end=false){
  const k=keys[i]
  if(!speed)return part(k.v,axis)
  if(end&&i>0||i===keys.length-1&&i>0)return speedAt(keys[i-1],k,axis,1,fps,axes)
  return keys[i+1]?speedAt(k,keys[i+1],axis,0,fps,axes):0
}
function tangent(a,b,axis,end,speed,fps,axes){
  const channel=Math.max(0,axis),h=handles(a,b,channel)
  if(h==='hold'&&!(axis===-1&&axes.some(i=>handles(a,b,i)!=='hold')))return null
  const t=h==='hold'?(end?2/3:1/3):h[end?2:0]
  const v=speed?speedAt(a,b,axis,end?1:0,fps,axes):part((end?b:a).v,axis)+h[end?3:1]
  return {t,f:a.f+(b.f-a.f)*t,v,end}
}
export function GraphSwitch({s}){
  const first=s.keySelection[0],more=first&&s.keySelection.some(t=>t.id!==first.id||t.prop!==first.prop)
  const linked=s.graphLinked!==false
  return <div className="graphSwitch">
    <Button active={s.graph==='value'} tip="值曲线" size={14} icon={ChartSpline} onClick={()=>graphFor('value')}>值曲线</Button>
    <Button active={s.graph==='speed'} tip="速度曲线" size={14} icon={Gauge} onClick={()=>graphFor('speed')}>速度曲线</Button>
    {more&&<Button active={linked} icon={linked?Link2:Unlink2} size={15} tip="联动编辑曲线" title="按各段的时间和变化幅度同步手柄，单击可独立调整" onClick={()=>patch({graphLinked:!linked})}/>}
    <Button icon={Library} className="curveLibrary" active={!!s.curvePanel} tip="曲线预设" title="自定义曲线" command="curvePanel" size={14} onClick={()=>patch({curvePanel:!s.curvePanel})}>曲线预设</Button>
  </div>
}
export const Graph=React.memo(function Graph({s,px,offset,visible,height,onSeek}){
  const prior=useRef(null)
  const group=useMemo(()=>curveTracks(s.p,s.keySelection),[s.p,s.keySelection])
  if(!s.boxing||!prior.current)prior.current=group
  const tracks=prior.current
  if(tracks.length>1)return <GroupGraph {...{s,tracks,px,offset,visible,height,onSeek}}/>
  const l=selected(s),props=Object.keys(l?.k||{}).filter(p=>activeTrack(l,p)&&!isPath(p)&&l.k[p]?.length)
  const prop=props.includes(s.graphProp)?s.graphProp:props[0]
  if(!prop)return <div className="graphEmpty" style={{height}}>
    <ChartSpline size={24}/><span>选择一个有关键帧的数值属性。</span>
    <Button kind="soft" onClick={()=>patch({graph:null,inspect:'属性'})}>返回图层</Button>
  </div>
  return <Plot key={l.id+'-'+prop+'-'+s.graph} {...{s,l,prop,props,px,offset,visible,height,onSeek}}/>
},(a,b)=>{
  if(a.px!==b.px||a.offset!==b.offset||a.visible!==b.visible||a.height!==b.height)return false
  const p=a.s,q=b.s
  return p.p===q.p&&p.selected===q.selected&&p.keySelection===q.keySelection&&p.keySel===q.keySel&&
    p.graph===q.graph&&p.graphProp===q.graphProp&&p.graphLinked===q.graphLinked&&p.graphAxis===q.graphAxis&&
    p.boxing===q.boxing&&p.uiLanguage===q.uiLanguage&&p.revision===q.revision&&(!!q.keySel||p.frame===q.frame)
})
function GroupGraph({s,tracks,px,offset,visible,height,onSeek}){
  const anchor=useRef(null),[start,setStart]=useState(0)
  const H=Math.max(84,Math.floor(height/Math.min(height<260?2:3,tracks.length)))
  const n=tracks.length,windowed=n>12
  useLayoutEffect(()=>{
    if(!windowed){setStart(0);return}
    const el=anchor.current.closest('.tlScroll')
    const scroll=()=>setStart(Math.max(0,Math.floor(el.scrollTop/H)-2))
    el.addEventListener('scroll',scroll,{passive:true});scroll()
    return ()=>el.removeEventListener('scroll',scroll)
  },[windowed,H,n])
  const first=windowed?clamp(start,0,Math.max(0,n-3)):0
  const last=windowed?Math.min(n,first+Math.ceil(height/H)+5):n
  return <>
    <div ref={anchor} style={{height:first*H,flex:'none'}}/>
    {tracks.slice(first,last).map(({l,prop,selected,indices})=><Plot key={JSON.stringify([l.id,prop,s.graph])}
      {...{s,l,prop,px,offset,visible,onSeek,tracks}} height={H} picked={s.boxing?null:selected} baseIndex={indices[0]}/>)}
    {last<n&&<div style={{height:(n-last)*H,flex:'none'}}/>}
  </>
}
function Plot({s,l,prop,props,px,offset,visible,height,onSeek,tracks,picked,baseIndex}){
  const linked=tracks&&s.graphLinked!==false,guide=useRef(null)
  const [side,setSide]=useState('out'),[lock,setLock]=useState(null),[single,setSingle]=useState(false),hover=useRef(null)
  const {fps,frames}=s.p,keys=l.k[prop],vec=!!axesFor(prop),speed=s.graph==='speed'
  const axes=channelsFor(l,prop)
  const axis=!vec?0:clamp(s.graphAxis,speed?-1:0,axes.length-1)
  const color=i=>!vec||i<0?'var(--accent)':colors[i]
  const channels=!vec||axis===-1||single?[axis]:axes.filter(i=>i!==axis).concat([axis])
  const width=visible+18,H=height-1,T=tracks&&H<130?11:17,B=H-T
  const sx=f=>9+f*px-offset,units=unitFor(prop)+(speed?'/s':'')
  const pick=s.keySel?.id===l.id&&s.keySel?.prop===prop?s.keySel:null
  const activeIndex=pick||baseIndex==null?clamp(indexAt(keys,pick?.f??s.frame),0,keys.length-1):baseIndex,active=keys[activeIndex]
  const visibleLeft=Math.max(0,indexAt(keys,offset/px)),visibleRight=Math.min(keys.length-1,indexAt(keys,(offset+width)/px)+1)
  const activeSet=picked||new Set(s.keySelection.filter(a=>a.id===l.id&&a.prop===prop).map(a=>a.f))
  const arms=[],dots=[],grid=[],lines=[]
  let low=Infinity,high=-Infinity
  const fit=n=>{if(Number.isFinite(n)){low=Math.min(low,n);high=Math.max(high,n)}}
  const at=(a,b,i,t)=>speed?speedAt(a,b,i,t,fps,axes):sample(a,b,i,t)
  const isHeld=(a,b,i)=>i<0?axes.every(j=>handles(a,b,j)==='hold'):handles(a,b,i)==='hold'
  for(const channel of channels){
    const dim=channel!==axis
    const pts=[]
    for(let i=visibleLeft;i<=visibleRight;i++){
      const k=keys[i],b=keys[i+1],x=sx(k.f)
      const v=pointValue(keys,i,channel,speed,fps,axes)
      const incoming=pointValue(keys,i,channel,speed,fps,axes,true)
      if(inRange(x,-10,width+10)){
        fit(v);fit(incoming)
        dots.push({k,x,v,channel,i,dim,end:i===keys.length-1&&i>0})
        if(speed&&i>0&&i<keys.length-1&&Math.abs(incoming-v)>.0001)dots.push({k,x,v:incoming,channel,i,dim,end:true})
      }
      if(!b||i===visibleRight)break
      const span=(b.f-k.f)*px,left=Math.max(0,(-x-8)/span),right=Math.min(1,(width+8-x)/span)
      if(!dim&&(activeSet.size?activeSet.has(k.f)||activeSet.has(b.f):i===Math.min(keys.length-2,activeIndex))){
        for(const end of [false,true]){
          const arm=tangent(k,b,channel,end,speed,fps,axes)
          if(!arm)continue
          const knob=sx(arm.f),base=end?b:k
          if(!inRange(knob,-10,width+10))continue
          const start=at(k,b,channel,end?1:0)
          fit(arm.v);fit(start)
          arms.push({...arm,i,x:knob,baseX:sx(base.f),baseY:start})
        }
      }
      if(isHeld(k,b,channel)){
        const n=speed?0:part(k.v,channel)
        pts.push([x+span*left,n],[x+span*right,n]);fit(n)
        if(!speed&&right===1)pts.push([x+span,part(b.v,channel)])
      }else{
        const N=Math.max(3,Math.min(480,Math.ceil(span*(right-left)/3)))
        for(let m=0;m<=N;m++){
          const t=left+(right-left)*m/N,v=at(k,b,channel,t)
          fit(v);pts.push([x+t*span,v])
        }
      }
    }
    if(keys.length===1||sx(keys[0].f)>width||sx(keys.at(-1).f)<0){
      const n=speed?0:part((sx(keys[0].f)>width?keys[0]:keys.at(-1)).v,channel)
      pts.push([0,n],[width,n]);fit(n)
    }
    lines.push({pts,dim,channel})
  }
  const extent=lock||yRange(low,high,speed,axis)
  const [lo,hi]=extent,ratio=(hi-lo)/(B-T),sy=value=>clamp(B-(value-lo)/ratio,-10000,10000)
  function hideHover(){if(hover.current)hover.current.style.display='none'}
  function readHover(e){
    if(e.buttons||lock||!hover.current)return
    const bounds=e.currentTarget.getBoundingClientRect(),x=e.clientX-bounds.left,y=e.clientY-bounds.top
    const el=hover.current,line=el.firstElementChild,label=el.lastElementChild
    line.setAttribute('x1',x);line.setAttribute('x2',x)
    label.setAttribute('transform','translate('+clamp(x+9,0,width-137)+' '+clamp(y-30,0,H-24)+')')
    label.lastElementChild.textContent=Math.round((x-9+offset)/px)+' f　 '+show(lo+(B-y)*ratio)+units
    el.style.display=''
  }
  function showSnap(kind,value,x,base){
    const el=guide.current
    if(!el)return
    if(!kind){el.style.display='none';return}
    const y=sy(value),line=el.firstElementChild,tag=el.lastElementChild
    const diagonal=!speed&&kind==='line'&&base
    line.setAttribute('x1',diagonal?sx(base[0].f):0)
    line.setAttribute('x2',diagonal?sx(base[1].f):width)
    line.setAttribute('y1',diagonal?sy(part(base[0].v,axis)):y)
    line.setAttribute('y2',diagonal?sy(part(base[1].v,axis)):y)
    tag.setAttribute('transform','translate('+clamp(x+13>width-118?x-128:x+13,0,width-118)+' '+clamp(y<30?y+9:y-30,0,H-22)+')')
    tag.lastElementChild.textContent=show(value)+units
    el.dataset.snap=kind
    el.style.display=''
  }
  const freeze=()=>{hideHover();setLock(extent)},release=()=>{showSnap(null);setLock(null)}
  const step=[1,2,5,10,15,30,60,120,300,600,1200,1800,3600,7200,14400,28800,57600,115200,230400,460800].find(f=>f*px>50)||frames
  for(let t=Math.floor(offset/px/step)*step;t<(offset+width)/px;t+=step)grid.push(sx(t))
  const spacing=(hi-lo)/Math.max(2,(B-T)/35),pow=10**Math.floor(Math.log10(spacing))
  const dy=pow*([1,2,2.5,5,10].find(v=>v*pow>=spacing)||10)
  const ticks=[]
  for(let j=Math.ceil(lo/dy);j<=Math.floor(hi/dy)&&ticks.length<15;j++)ticks.push(j*dy)
  function editArm(ev,a){
    if(l.locked||ev.button!==0)return
    pause();freeze();setSide(a.end?'in':'out')
    const left=keys[a.i],right=keys[a.i+1]
    const ref=refFor(l,prop,a.end?right.f:left.f)
    const selection=s.keySelection.filter(r=>!sameKey(r,ref))
    const batch=tracks?linkedArms(tracks,ref,a.i,vec?axis:s.graphAxis,a.end,speed).filter(v=>linked||v.primary):[]
    if(!batch.length)chooseKeys(includesKey(s.keySelection,ref)?[...selection,ref]:[ref],{graphAxis:axis})
    else if(includesKey(s.keySelection,ref))chooseKeys([...selection,ref],{graphAxis:vec?axis:s.graphAxis})
    const channel=Math.max(0,axis),span=Math.max(1,right.f-left.f)
    const delta=part(right.v,channel)-part(left.v,channel)
    const speedBase=linearSpeed(left,right,axis,axes,fps)
    const magnet=curveMagnet(ratio,H),distance=curveDistance()
    const originals=new Map(s.p.layers.map(layer=>[layer.id,layer]))
    const affected=batch.length?batch:[{id:l.id,prop,i:a.i,axis,primary:true}]
    drag(ev,(dx,y,e)=>{
      const tc=clamp(a.t+dx/(span*px),.001,.999),dy=distance(y,e.altKey)
      const raw=a.v-dy*ratio,line=speed?speedBase:a.baseY+delta*(a.end?tc-1:tc)
      const result=magnet(axis<0?Math.max(0,raw):raw,speed?0:a.baseY,line,{
        enabled:get().snap&&!e.altKey,forceFlat:e.shiftKey,keep:speed&&Math.abs(dy)<1e-8
      })
      showSnap(result.kind,result.value,sx(left.f+span*tc),[left,right])
      editTracks(affected,p=>applyArms(p,affected,a.end,tc,speed?result.value:result.value-a.baseY,speed),'graphHandle',{},originals)
    },release,'grabbing',true)
  }
  const boundValue=n=>prop==='spread'?clamp(n,0,100000):n
  function dragPoint(e,d){
    const {k,i,channel,end}=d
    if(e.button===0)setSide(end?'in':'out')
    const ref=refFor(l,prop,k.f),magnet=curveMagnet(ratio,H),distance=curveDistance()
    const transfer=linked&&includesKey(s.keySelection,ref)?linkedPoints(tracks,ref,vec?channel:s.graphAxis,speed,end):[]
    startKeyDrag(e,ref,px,{begin:freeze,end:release,isolated:tracks&&!linked,extra:{graphAxis:vec||!tracks?channel:s.graphAxis},adjust:(p,delta,y,ev,refs)=>{
      const dy=distance(y,ev.altKey)
      if(ev.shiftKey||Math.abs(dy)<1e-8){showSnap(null);return}
      let change=-dy*ratio
      const dest=p.layers.find(a=>a.id===l.id).k[prop]
      // The grabbed key drives the entire selection. Other selected keys
      // must not be independently pulled toward unrelated local slopes.
      if(speed){
        const dir=i===keys.length-1||end&&i>0
        const idx=indexAt(dest,k.f+delta)-(dir?1:0),a=dest[idx],b=dest[idx+1]
        if(a&&b){
          const original=pointValue(keys,i,channel,true,fps,axes,dir)
          const raw=original+change
          const result=magnet(channel<0?Math.max(0,raw):raw,0,linearSpeed(a,b,channel,axes,fps),{enabled:get().snap&&!ev.altKey})
          showSnap(result.kind,result.value,sx(k.f+delta))
          change=result.value-original
        }
      }
      if(transfer.length)return movePoints(p,transfer,delta,change)
      for(const r of refs)if(r.id===l.id&&r.prop===prop){
        const index=indexAt(dest,r.f+delta),out=dest[index],j=indexAt(keys,r.f)
        if(speed){
          const dir=j===keys.length-1||end&&j>0
          const a=dest[dir?index-1:index],b=dest[dir?index:index+1]
          if(!a||!b)continue
          const original=pointValue(keys,j,channel,true,fps,axes,dir),h=handles(a,b,Math.max(0,channel))
          if(h!=='hold')setSpeed(a,b,channel,dir,dir?1-h[2]:h[0],original+change,fps,axes)
        }else setPart(out,channel,boundValue(round(part(keys[j].v,channel)+change,5)))
      }
    }})
  }
  function hit(e,context=false){
    if(!e.target.closest('.armKnob,.graphKey'))return
    const r=e.currentTarget.getBoundingClientRect()
    const near=nearestControl(dots,arms,e.clientX-r.left,e.clientY-r.top,sy,context)
    if(context){
      if(near?.dot)keyMenu(e,refFor(l,prop,near.dot.k.f))
    }else if(near?.dot)dragPoint(e,near.dot)
    else if(near?.arm)editArm(e,near.arm)
  }
  function chooseKey(i){
    const f=keys[clamp(i,0,keys.length-1)].f
    seek(f);chooseKeys([refFor(l,prop,f)],{graphAxis:axis})
    const node=document.querySelector('.tlScroll')
    if(node&&!inRange(f*px-node.scrollLeft,0,visible))node.scrollLeft=f*px-visible*.5
  }
  const isLast=activeIndex===keys.length-1
  const entering=isLast||side==='in'&&activeIndex>0
  const activeVal=pointValue(keys,activeIndex,axis,speed,fps,axes,entering)
  const left=entering?activeIndex-1:activeIndex,right=left+1
  const h=keys[left]&&keys[right]?handles(keys[left],keys[right],Math.max(0,axis)):null
  const influence=h&&h!=='hold'?(entering?1-h[2]:h[0])*100:33.33
  function setNumeric(n,percentage=false){
    pause()
    if(tracks){
      const ref=refFor(l,prop,active.f),component=vec?axis:s.graphAxis
      if(speed){
        const batch=linkedArms(tracks,ref,left,component,entering,true).filter(v=>linked||v.primary)
        const t=(percentage?n:influence)*.01
        if(batch.length)return editTracks(batch,p=>applyArms(p,batch,entering,entering?1-t:t,n,true,percentage),percentage?'graphInfluence':'graphNumeric')
      }else{
        const list=linkedPoints(tracks,ref,component,false,entering).filter(v=>linked||v.primary)
        if(list.length)return editTracks(list,p=>movePoints(p,list,0,n-activeVal),'graphNumeric')
      }
      return
    }
    update(target=>{
      const track=target.k[prop],k=track[activeIndex]
      if(!speed)setPart(k,axis,boundValue(n))
      else if(track[left]&&track[right]){
        setSpeed(track[left],track[right],axis,entering,(percentage?n:influence)*.01,percentage?activeVal:n,fps,axes)
      }
    },percentage?'graphInfluence':'graphNumeric')
  }
  function pickProp(prop){
    const k=l.k[prop][0]
    chooseKeys([refFor(l,prop,k.f)],{graphProp:prop,graphAxis:speed&&axesFor(prop)?-1:0,frame:clamp(k.f,0,frames-1)})
  }
  const interp=modeOf(active)
  const style={height,'--plotColor':color(axis)}
  return <div className={'trackRow graphRow'+(tracks?' groupedPlot'+(height<145?' compactPlot':''):'')} data-curve-mode={s.graph} data-curve-layer={l.id} data-curve-property={prop} style={style}>
    <div className="trackLabel graphControls">
      <div className="graphBody">
        <div className="graphLayer" translate="no" title={l.name}><span style={{background:labelColor(l)}}/>{l.name}{vec&&tracks&&height<145&&<small translate="yes"> · {propName(l,prop)}</small>}</div>
        {tracks?<div className="groupCurveTitle"><span>{propName(l,prop)}</span><small>{activeSet.size} 帧</small></div>:
          <Drop tip="曲线属性" options={props.map(k=>[k,propName(l,k)])} value={prop} onChange={pickProp}/>}

        {vec&&tracks&&height<145?<div className="compactAxes">
          <Drop tip="曲线分量" value={axis} options={(speed?[-1,...axes]:axes).map(i=>[i,i<0?'合速度':channelNames(prop)[i]])} onChange={v=>patch({graphAxis:+v})}/>
          {axis>=0&&<button className="axisSolo" aria-label="仅显示当前轴" title="仅显示当前轴" aria-pressed={single} onClick={()=>setSingle(!single)}>独显</button>}
        </div>:vec&&<div className="axisTabs">
          {(speed?[-1,...axes]:axes).map(i=><button key={i} aria-label={i<0?'合速度':'曲线 '+channelNames(prop)[i]} aria-pressed={i===axis} style={{'--axis':color(i)}} onClick={()=>patch({graphAxis:i})}>{i<0?'合速度':channelNames(prop)[i]}</button>)}
          {axis>=0&&<button className="axisSolo" aria-label="仅显示当前轴" title="仅显示当前轴" aria-pressed={single} onClick={()=>setSingle(!single)}>独显</button>}
        </div>}
        {!tracks&&<div className="graphNav">
          <Button icon={ChevronLeft} tip="选中前一帧" size={14} disabled={!activeIndex} onClick={()=>chooseKey(activeIndex-1)}/>
          <button title="定位该关键帧" onClick={()=>chooseKey(activeIndex)}>{timecode(active.f,fps)}</button>
          <Button icon={ChevronRight} tip="选中后一帧" size={14} disabled={isLast} onClick={()=>chooseKey(activeIndex+1)}/>
        </div>}
        <div className="graphParam">{speed?<div className="twoSides">
          <button title="编辑入速度" aria-label="入速度" disabled={!activeIndex} aria-pressed={entering} onClick={()=>setSide('in')}>入</button>
          <button title="编辑出速度" aria-label="出速度" disabled={isLast} aria-pressed={!entering} onClick={()=>setSide('out')}>出</button>
        </div>:<span>关键帧值</span>}
          <NumberField n={activeVal} tip={speed?'关键帧速度':'关键帧值'} unit={units} disabled={l.locked||speed&&keys.length<2} step={.5} min={speed&&axis===-1?0:-1e6} max={1e6} onChange={setNumeric}/>
        </div>
        {speed&&<div className="graphParam"><span>影响范围</span>
          <NumberField n={influence} tip="速度影响范围" unit="%" min={.1} max={99.9} step={.25} disabled={l.locked||!h} onChange={n=>setNumeric(n,true)}/>
        </div>}
        <div className="axisTabs modes">{Object.entries(modes).map(([k,v])=>
          <button key={k} disabled={l.locked} style={{'--axis':'var(--accent)'}} aria-pressed={k===interp} onClick={()=>{if(!pick&&!tracks)chooseKey(activeIndex);changeMode(k,tracks&&!linked?s.keySelection.filter(r=>r.id===l.id&&r.prop===prop):undefined)}}>{v}</button>)}</div>
        {!tracks&&<p className="graphHint">{keys.length<2?'再添加一个关键帧即可绘制曲线。':interp==='hold'?'定格会保持当前值直至下一帧。':speed?'横拖手柄调影响范围，纵拖调速度。':'拖动关键帧改时间和值，拖圆点调曲率。'}<br/>按住 Alt 微调并暂时关闭吸附，Shift 拉平手柄。</p>}
      </div>
      <div className="yScale">{ticks.map(t=><span key={t} style={{top:sy(t)}}>{show(t)}</span>)}<small>{units||'值'}</small></div>
    </div>
    <div className="graphLane">
      <svg className="curvePlot" width={width} height={H} style={{left:offset}} aria-label={speed?'速度曲线编辑区':'值曲线编辑区'}
        onPointerMove={readHover} onPointerLeave={hideHover} onPointerDownCapture={e=>hit(e)} onContextMenuCapture={e=>hit(e,true)}
        onPointerDown={e=>marquee(e,px,onSeek)}>
        {grid.map(x=><line className="gridX" key={x} x1={x} x2={x} y2={H}/>)}
        {ticks.map(t=><line className={t===0?'gridZero':'gridY'} key={t} x2={width} y1={sy(t)} y2={sy(t)}/>)}
        {lines.map(({pts,dim,channel})=><polyline className={'curvePath '+(dim?'mutedCurve':'')} key={channel} fill="none" strokeDasharray={dim?(channel===1?"7 4":channel===2?"2 3":undefined):undefined}
          points={pts.map(([x,v])=>round(x,2)+','+round(sy(v),2)).join(' ')} stroke={color(channel)} />)}
        {arms.map(a=><line key={a.i+':'+a.end} className="armLine" x1={a.baseX} x2={a.x} y1={sy(a.baseY)} y2={sy(a.v)}/>)}
        {dots.map(d=>{
          const r=refFor(l,prop,d.k.f),chosen=activeSet.has(r.f),y=sy(d.v)
          const title=timecode(r.f,fps)+'　'+formatValue(d.v)+units+'　'+modes[modeOf(d.k)]
          return <g key={[d.channel,d.i,d.end].join('/')} className={'graphKey '+(chosen?'chosen ':'')+(d.dim?'mutedDot':'')} transform={'translate('+d.x+' '+y+')'} data-selected={chosen}
            style={{'--dot':color(d.channel)}} data-key-ref={JSON.stringify(r)} data-curve-point={d.channel+':'+(d.end?'in':'out')} data-locked={l.locked?'1':undefined}
            onPointerDown={e=>dragPoint(e,d)} onContextMenu={e=>keyMenu(e,r)}>
            <title>{title}</title>
            <circle r={d.dim?5:8} fill="transparent"/>
            <rect x="-4" y="-4" width="8" height="8" rx={modeOf(d.k)==='ease'?3:1} transform={modeOf(d.k)==='linear'?'rotate(45)':undefined}/>
          </g>
        })}
        {arms.map(a=><g key={a.i+':'+a.end} className="armKnob" transform={'translate('+a.x+' '+sy(a.v)+')'} onPointerDown={ev=>editArm(ev,a)} data-end={a.end?'in':'out'}>
          <title>{(a.end?'入':'出')+'手柄　'+(speed?show((a.end?1-a.t:a.t)*100)+'%　':'')+show(a.v)+units}</title>
          <circle r="8" fill="transparent"/><circle className="armTip" r="3.75"/>
        </g>)}
        <g ref={guide} pointerEvents="none" className="hoverRead snapRead" style={{display:'none'}}>
          <line/><g><rect rx="5" width="114" height="21"/><text x="7" y="14"/></g>
        </g>
        <g ref={hover} pointerEvents="none" className="hoverRead" style={{display:'none'}}>
          <line y1="0" y2={H}/>
          <g><rect rx="5" width="134" height="22"/><text x="7" y="15"/></g>
        </g>
      </svg>
    </div>
  </div>
}
