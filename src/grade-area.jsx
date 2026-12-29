import React,{useRef} from 'react'
import {clamp,round} from './math.mjs'
import {Button,Drop} from './ui.jsx'
import {Eye,Crosshair,Scan} from 'lucide-react'

const shapes=[['off','关闭'],['ellipse','椭圆'],['box','矩形'],['linear','线性渐变']]
export function AreaControls({g,set,sl,mask,showMask,outline,toggleOutline}){
  const active=g.windowMode!=='off',linear=g.windowMode==='linear'
  return <>
    <h4>空间选区</h4>
    <Drop tip="区域形状" value={g.windowMode} options={shapes} onChange={windowMode=>{
      set({windowMode})
      toggleOutline(true)
      if(windowMode==='off')showMask(false)
    }}/>
    {active?<><div className="ccPair">
      <Button kind="soft" icon={Eye} size={14} active={mask} onClick={()=>showMask(!mask)}>{mask?'返回画面':'查看选区'}</Button>
      <Button kind="soft" active={g.invertWindow} onClick={()=>set({invertWindow:!g.invertWindow})}>反转区域</Button>
    </div>
    <div className="ccPair">
      <Button icon={Scan} size={14} active={outline} onClick={()=>toggleOutline(!outline)}>显示控制框</Button>
      <Button icon={Crosshair} size={14} onClick={()=>set({winX:50,winY:50})}>区域居中</Button>
    </div>
    <h4>区域与羽化</h4>
    {['winX','winY','winW',...linear?[]:['winH'],'winTurn','winSoft'].map(sl)}
    <p className="hint">{linear?'拖动中点平移渐变，左右端点调节范围。白色端应用调色，羽化改变渐变的过渡。':'拖动控制框移动选区，方点调整宽高，圆点旋转。虚线内为完整强度。'}</p>
    {g.isolate&&<p className="hint">已与「选色」中的颜色选区相交。</p>}
    </>:<p className="hint">选择形状后，调色只作用在指定区域。可叠加「选色」限制颜色。查看选区时，白色表示生效范围。</p>}
  </>
}

function normalize(x){return round(clamp(x,-100,200),1)}
// The editor uses top-left origin and composition-relative dimensions. Apply
// rotation after aspect correction, exactly like the shader in grade-shader.
export function AreaOverlay({g,set,width:w,height:h}){
  const drag=useRef(null)
  const cx=w*g.winX/100,cy=h*g.winY/100,rx=g.winW*w/200,ry=g.winH*h/200
  const box=g.windowMode==='box',line=g.windowMode==='linear'
  const rad=g.winTurn*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad)
  function start(e){
    if(e.button!==0)return
    e.stopPropagation()
    const rect=e.currentTarget.getBoundingClientRect(),role=e.target.dataset.handle||'move'
    drag.current={x:e.clientX,y:e.clientY,x0:rect.left+cx,y0:rect.top+cy,g,role,c,s,w,h}
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e){
    const d=drag.current
    if(!d||!e.currentTarget.hasPointerCapture(e.pointerId))return
    e.stopPropagation()
    const x=e.clientX-d.x0,y=e.clientY-d.y0
    const span=n=>round(clamp(n*200,1,300),1)
    if(d.role==='turn'){
      let a=Math.atan2(x,-y)*180/Math.PI
      if(e.shiftKey)a=Math.round(a/15)*15
      set({winTurn:round(a,1)},'areaTurn')
    }else if(d.role==='w')set({winW:span(Math.abs(x*d.c+y*d.s)/d.w)},'areaWidth')
    else if(d.role==='h')set({winH:span(Math.abs(y*d.c-x*d.s)/d.h)},'areaHeight')
    else set({winX:normalize(d.g.winX+(e.clientX-d.x)*100/d.w),winY:normalize(d.g.winY+(e.clientY-d.y)*100/d.h)},'areaMove')
  }
  const ring=(scale,inside)=>box?
    <rect x={-rx*scale} y={-ry*scale} width={2*rx*scale} height={2*ry*scale} className={inside?'ccFadeRing':''}/>:
    <ellipse cx={0} cy={0} rx={rx*scale} ry={ry*scale} className={inside?'ccFadeRing':''}/>
  const yTop=line?0:-ry,turnY=yTop-24
  return <svg className="ccArea" width={w} height={h} tabIndex={0} aria-label="局部调色控制框"
    onPointerDown={start} onPointerMove={move} onLostPointerCapture={()=>{drag.current=null}}
    onDoubleClick={()=>set({winX:50,winY:50})} onKeyDown={e=>{
      const a={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
      if(!a)return
      e.preventDefault();e.stopPropagation()
      const n=e.shiftKey?1:.1
      set({winX:normalize(g.winX+n*a[0]),winY:normalize(g.winY+n*a[1])},'areaMove')
    }}>
    <g transform={'translate('+cx+' '+cy+') rotate('+g.winTurn+')'}>
      {line?<><path d={'M'+(-rx)+' 0H'+rx} strokeWidth="2"/>
        {[-rx,rx].map(x=><path className="ccFadeRing" key={x} d={'M'+x+' '+(-h*2)+'v'+h*4}/>)}</>:
        <>{ring(1,false)}{g.winSoft>0&&g.winSoft<100&&ring(1-g.winSoft/100,true)}</>}
      <path d={'M0 '+yTop+'V'+turnY+'M-7 0H7M0 -7V7'}/>
      <circle r={5} cy={turnY} data-handle="turn"/>
      {[-1,1].map(k=><rect width={10} height={10} x={k*rx-5} y={-5} rx={1} key={k} data-handle="w" fill={line&&(k<0)!==g.invertWindow?'#111':'white'}/>)}
      {!line&&[-1,1].map(k=><rect width={10} height={10} x={-5} y={k*ry-5} rx={1} key={k} fill="white" data-handle="h"/>)}
    </g>
  </svg>
}
