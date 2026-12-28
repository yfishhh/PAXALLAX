import React,{useRef,useState,useLayoutEffect} from 'react'
import {drag} from './ui.jsx'
import {rad,clamp,round} from './math.mjs'

export function poseAt(body,i,n,frames,options){
  const k=(i*options.frames+n)*3
  return frames&&k+2<frames.length?{x:frames[k],y:frames[k+1],a:frames[k+2]}:{x:body.x,y:body.y,a:body.angle}
}
function arrow(c,x,y,u,v,k,head=7){
  c.beginPath();c.moveTo(x,y);c.lineTo(u,v)
  const a=Math.atan2(v-y,u-x)
  for(const t of [-.48,.48]){c.moveTo(u,v);c.lineTo(u-Math.cos(a+t)*head*k,v-Math.sin(a+t)*head*k)}
  c.stroke()
}
function dot(c,x,y,r,fill){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2)
  if(fill){c.fillStyle=fill;c.fill()}else c.stroke()
}
function jointSegment(c,j,a,b,k){
  c.beginPath();c.moveTo(a.x,a.y)
  const dx=b.x-a.x,dy=b.y-a.y,d=Math.max(.1,Math.hypot(dx,dy))
  if(j.type==='spring')for(let q=0;q<18;q++){
    const f=.1+q*.8/17,amp=(q%2?1:-1)*Math.min(4*k,d*.055)
    c.lineTo(a.x+f*dx-amp*dy/d,a.y+f*dy+amp*dx/d)
  }
  if(j.type==='rope'){
    const slack=(j.length||0)-d
    if(slack>0)c.quadraticCurveTo(a.x+dx*.5,a.y+dy*.5+Math.sqrt(slack*d),b.x,b.y)
  }
  c.lineTo(b.x,b.y);c.stroke()
}
function outline(c,b){
  c.beginPath()
  if(b.shape==='circle')c.arc(0,0,Math.min(b.w,b.h)*.5,0,Math.PI*2)
  else if(b.polys?.length)for(const pts of b.polys){pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath()}
  else c.rect(-b.w*.5,-b.h*.5,b.w,b.h)
}
function draw(canvas,size,args){
  const {p,snaps,options,bodies,frames,breaks,focus,n,tool,fieldId,jointId,wire,path,view,line}=args
  const {width:w,height:h}=p
  const W=size[0],H=size[1],r=Math.min(2,devicePixelRatio||1),c=canvas.getContext('2d')
  if(canvas.width!==Math.round(W*r)||canvas.height!==Math.round(H*r)){canvas.width=Math.round(W*r);canvas.height=Math.round(H*r)}
  const fit=Math.min((W-38)/w,(H-42)/h),z=Math.max(.002,fit*view.zoom),k=1/z
  const x=(W-w*z)/2+view.dx,y=(H-h*z)/2+view.dy
  c.setTransform(r,0,0,r,0,0);c.fillStyle='#0b0b0c';c.fillRect(0,0,W,H)
  c.translate(x,y);c.scale(z,z)
  c.fillStyle=p.bg||'#151515';c.fillRect(0,0,w,h)
  if(wire){
    const grid=2**Math.ceil(Math.log2(24*k)),x0=Math.floor(-x*k/grid)*grid,y0=Math.floor(-y*k/grid)*grid
    c.fillStyle='#acacbc37'
    for(let a=x0;a<(W-x)*k;a+=grid)for(let b=y0;b<(H-y)*k;b+=grid)c.fillRect(a,b,1.15*k,1.15*k)
  }
  c.lineWidth=k;c.strokeStyle='#606064';c.strokeRect(0,0,w,h)
  if(wire){
    c.lineWidth=2*k;c.strokeStyle='#b0b0b8';c.beginPath()
    if(options.ceiling){c.moveTo(0,0);c.lineTo(w,0)}
    if(options.walls){c.moveTo(0,0);c.lineTo(0,h);c.moveTo(w,0);c.lineTo(w,h)}
    c.stroke()
    if(options.ground){
      c.strokeStyle='#e6e6ea';c.beginPath();c.moveTo(0,options.groundY);c.lineTo(w,options.groundY);c.stroke()
      for(let j=0;j<w;j+=12*k){c.beginPath();c.moveTo(j,options.groundY);c.lineTo(j-7*k,options.groundY+7*k);c.strokeStyle='#67676c';c.stroke()}
    }
  }
  const locations=new Map(),targets=[]
  if(wire||tool==='field')for(const f of options.fields){
    c.save();c.globalAlpha=n<(f.start||0)||f.end!=null&&n>=f.end ? .24 : .93
    const color=f.id===fieldId?'#ffd599':'#a3a1d0'
    c.strokeStyle=color;c.lineWidth=k
    if(f.radius){c.setLineDash([6*k,4*k]);dot(c,f.x,f.y,f.radius);c.setLineDash([])}
    const limit=Math.min(f.radius||h*.3,h*.36)
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,u=f.x+Math.cos(a)*limit*.67,v=f.y+Math.sin(a)*limit*.67
      const phi=f.type==='wind'?(f.angle||0)*rad:f.type==='vortex'?a+Math.PI/2:f.type==='pull'?a+Math.PI:a
      arrow(c,u,v,u+Math.cos(phi)*12*k,v+Math.sin(phi)*12*k,k,5)
    }
    dot(c,f.x,f.y,7*k);dot(c,f.x,f.y,2*k,color);c.restore()
  }
  const sprites=new Map(snaps.map(s=>[s.l.id,s]))
  for(let i=bodies.length-1;i>=0;i--){
    const b=bodies[i],id=b.id,pose=poseAt(b,i,n,frames,options)
    if(n>=b.stop)continue
    const s=sprites.get(id),selected=id===focus
    locations.set(id,pose)
    const {x,y,a}=pose
    if(path&&selected&&frames&&b.kind==='dynamic'){
      c.save();c.lineWidth=k;c.strokeStyle='#bedaffab';c.setLineDash([3*k,4*k]);c.beginPath()
      for(let t=0;t<b.stop;t++){const q=poseAt(b,i,t,frames,options);if(!t)c.moveTo(q.x,q.y);else c.lineTo(q.x,q.y)}
      c.stroke();c.restore()
    }
    c.save();c.translate(x,y);c.rotate(a*rad)
    c.globalAlpha=clamp(s.l.opacity/100,0,1)
    if(s.bitmap){
      const W=s.drawW*s.pose.sx,H=s.drawH*s.pose.sy
      c.drawImage(s.bitmap,-W/2,-H/2,W,H)
    }else{
      c.fillStyle='#404044';c.fillRect(-b.w/2,-b.h/2,b.w,b.h)
      c.fillStyle='#fafafa';c.font=12*k+'px "Microsoft YaHei UI"';c.textAlign='center';c.textBaseline='middle';c.fillText(s.l.name,0,0,b.w*.9)
    }
    c.globalAlpha=1
    if(wire||tool==='link'){
      outline(c,b)
      c.lineWidth=(selected?2:1)*k
      c.strokeStyle=selected?'#79baff':b.kind==='dynamic'?'#acbdda':'#ffd293'
      if(b.kind!=='dynamic')c.setLineDash([5*k,3*k])
      c.stroke();c.setLineDash([])
      if(selected){
        c.fillStyle='#65adff29';c.fill();dot(c,0,0,4*k,'#77bcff');dot(c,0,0,2*k,'#131315')
      }
    }
    c.restore()
    if(wire&&b.kind==='dynamic'&&!n){
      const vx=b.vx??options.vx,vy=b.vy??options.vy
      if(vx||vy){c.lineWidth=1.6*k;c.strokeStyle='#ffbc7c';arrow(c,x,y,x+vx*.25,y+vy*.25,k)}
    }
    targets.unshift({b,...pose})
  }
  const pivots=[]
  if(wire||tool==='link')for(const j of options.joints){
    const a=locations.get(j.a),b=j.b?locations.get(j.b):{x:j.x,y:j.y}
    if(!a||!b||breaks?.some(q=>q.id===j.id&&q.frame<=n))continue
    const shared=['pin','weld','slide'].includes(j.type)
    let knot=b
    if(shared&&j.b){
      const source=bodies.find(t=>t.id===j.a),u=j.x-source.x,v=j.y-source.y,phi=(a.a-source.angle)*rad
      knot={x:a.x+u*Math.cos(phi)-v*Math.sin(phi),y:a.y+u*Math.sin(phi)+v*Math.cos(phi)}
    }
    c.strokeStyle=jointId===j.id?'#fbc573':'#e0dfeb';c.lineWidth=1.6*k
    if(shared&&j.b)jointSegment(c,j,b,knot,k)
    jointSegment(c,j,a,knot,k)
    dot(c,a.x,a.y,3.5*k,c.strokeStyle);dot(c,knot.x,knot.y,4.5*k,c.strokeStyle)
    if(!j.b||shared){dot(c,knot.x,knot.y,7*k);pivots.push({id:j.id,...knot})}
  }
  if(line){c.strokeStyle='#ffd38a';c.lineWidth=2*k;arrow(c,line.from.x,line.from.y,line.to.x,line.to.y,k)}
  return {k,x,y,targets,pivots}
}
export const fitView=()=>({zoom:1,dx:0,dy:0})
export function PhysicsCanvas(props){
  const {n,select,view,setView,tool,setTool,setN,setPlaying,bodyEdit,options,addJoint,editJoint,setJoint,editField,setField,setTab,addField}=props
  const canvas=useRef(null),metrics=useRef(null)
  const [size,resize]=useState([680,390]),[line,setLine]=useState(null)
  useLayoutEffect(()=>{
    const c=canvas.current,observer=new ResizeObserver(([r])=>resize([Math.max(1,r.contentRect.width),Math.max(1,r.contentRect.height)]))
    observer.observe(c);return()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{metrics.current=draw(canvas.current,size,{...props,line})})
  function world(e,m){
    const box=canvas.current.getBoundingClientRect()
    return {x:(e.clientX-box.left-m.x)*m.k,y:(e.clientY-box.top-m.y)*m.k}
  }
  function wheel(e){
    const v=view.zoom,next=clamp(v*Math.exp(-e.deltaY*.0014),.25,8),b=canvas.current.getBoundingClientRect()
    const x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2
    setView({zoom:next,dx:x-(x-view.dx)*next/v,dy:y-(y-view.dy)*next/v})
  }
  function down(e){
    const m=metrics.current,{k}=m,start=world(e,m)
    if(e.button===1||e.altKey||tool==='hand')return drag(e,(dx,dy)=>setView({...view,dx:view.dx+dx,dy:view.dy+dy}),null,'grabbing')
    if(e.button!==0)return
    setPlaying(false)
    const near=q=>Math.hypot(start.x-q.x,start.y-q.y)<12*k
    const bodyAt=({x,y})=>m.targets.find(t=>{
      const dx=x-t.x,dy=y-t.y,c=Math.cos(t.a*rad),s=Math.sin(t.a*rad)
      return Math.abs(c*dx+s*dy)<t.b.w/2+3*k&&Math.abs(c*dy-s*dx)<t.b.h/2+3*k
    })
    const field=options.fields.find(near)
    if(field&&tool!=='link'&&(props.wire||tool==='field')){
      setField(field.id);setTab('力场')
      return drag(e,(dx,dy)=>editField(field.id,{x:round(field.x+dx*k,1),y:round(field.y+dy*k,1)}),null,'move')
    }
    if(tool==='field'){addField('pull',start);return}
    const pivot=props.wire&&tool!=='link'&&!n&&m.pivots.find(near)
    if(pivot){setJoint(pivot.id);setTab('关节');return drag(e,(dx,dy)=>editJoint(pivot.id,{x:round(pivot.x+dx*k,1),y:round(pivot.y+dy*k,1)}),null,'move')}
    const hit=bodyAt(start)
    if(!hit&&props.wire&&options.ground&&Math.abs(options.groundY-start.y)<8*k){
      setTab('场景');return drag(e,(_,dy)=>props.change({groundY:round(options.groundY+dy*k,1)}),null,'ns-resize')
    }
    if(!hit)return
    const {b}=hit
    select(b.id)
    if(tool==='link'){
      let moved=false
      const from={x:hit.x,y:hit.y}
      return drag(e,(dx,dy,ev)=>{moved=true;setLine({from,to:world(ev,m)})},ev=>{
        setLine(null)
        if(!moved||!Number.isFinite(ev.clientX))return
        const end=world(ev,m),target=bodyAt(end)
        if(target?.b.id===b.id)return
        addJoint(b.id,target?.b.id||'',target?null:end)
        setTool('select')
      },'crosshair')
    }
    setTab('物体')
    if(b.kind!=='dynamic')return
    const throwIt=tool==='velocity'||e.shiftKey
    const spec=options.bodies[b.id]||{}
    drag(e,(dx,dy)=>{
      if(Math.abs(dx)+Math.abs(dy)<2)return
      if(n)setN(0)
      bodyEdit(b.id,throwIt?{vx:clamp(round(dx*k*4,0),-20000,20000),vy:clamp(round(dy*k*4,0),-20000,20000)}:{ox:round((spec.ox||0)+dx*k,1),oy:round((spec.oy||0)+dy*k,1)})
    },null,throwIt?'crosshair':'move')
  }
  return <canvas aria-label="物理模拟预览" className={'physicsCanvas '+tool} ref={canvas} onPointerDown={down} onWheel={wheel} onDoubleClick={()=>setView(fitView())}/>
}

