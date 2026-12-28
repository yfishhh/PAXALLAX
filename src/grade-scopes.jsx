import React,{useRef,useLayoutEffect,useState} from 'react'
import {clamp} from './math.mjs'

const inks=['#f77979','#83dcab','#7ca6ff','#cdd3dc']
export function measureGrade(source){
  const scratch=document.createElement('canvas')
  scratch.width=Math.max(1,Math.round(source.width*324/Math.max(source.width,source.height)))
  scratch.height=Math.max(1,Math.round(source.height*324/Math.max(source.width,source.height)))
  const c=scratch.getContext('2d',{willReadFrequently:true})
  c.drawImage(source,0,0,scratch.width,scratch.height)
  const frame=c.getImageData(0,0,scratch.width,scratch.height)
  const hist=Array.from({length:4},()=>new Uint32Array(256)),d=frame.data
  let blacks=0,whites=0,total=0
  for(let i=0;i<d.length;i+=4){
    if(d[i+3]<4)continue
    total++
    const y=Math.round(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])
    for(let j=0;j<3;j++)hist[j][d[i+j]]++
    hist[3][y]++
    if(y<2)blacks++
    if(y>253)whites++
  }
  return {frame,hist,low:blacks/Math.max(total,1),high:whites/Math.max(total,1),thumbnail:scratch}
}
export function histogramShape(values,w,h){
  const peak=Math.max(1,...values)
  return Array.from(values,(n,i)=>(i?'L':'M')+(i*w/255).toFixed(2)+' '+(h-h*Math.pow(n/peak,.38)).toFixed(2)).join('')
}
function draw(canvas,stats,mode){
  const g=canvas.getContext('2d',{willReadFrequently:true})
  const w=canvas.width=Math.max(380,Math.round(canvas.clientWidth*1.5)),h=canvas.height=Math.max(90,Math.round(canvas.clientHeight*1.5))
  g.fillStyle='#101114';g.fillRect(0,0,w,h)
  const line=(x0,y0,x1,y1)=>{g.beginPath();g.moveTo(x0,y0);g.lineTo(x1,y1);g.stroke()}
  g.strokeStyle='#34383f';g.lineWidth=1
  g.font='14px Consolas, monospace'
  g.textBaseline='middle'
  const pad=mode===3?0:41
  const iw=w-pad
  if(mode===3){
    const x=w/2,y=h/2,r=h*.47
    g.translate(x,y)
    for(const k of [.25,.5,.75,1]){g.beginPath();g.arc(0,0,r*k,0,Math.PI*2);g.stroke()}
    line(-r,0,r,0);line(0,-r,0,r)
    g.strokeStyle='#69473d';line(0,0,-.42*r,-.9*r)
    g.textAlign='center'
    for(const [label,u,v,color] of [['R',-.115,.5,0],['G',-.385,-.454,1],['B',.5,-.046,2],['C',.115,-.5,0],['M',.385,.454,1],['Y',-.5,.046,2]]){
      g.fillStyle=inks[color];g.fillText(label,u*r*1.69,-v*r*1.69)
    }
    g.resetTransform()
  }else{
    g.fillStyle='#9096a4';g.textAlign='right'
    for(let i=0;i<=4;i++){
      const y=Math.round(6+(h-12)*i/4)
      g.fillText(String(100-i*25),pad-10,clamp(y,8,h-8))
      line(pad,y+.5,w,y+.5)
    }
    const divisions=mode===2?3:8
    for(let i=0;i<divisions;i++)line(pad+iw*i/divisions,0,pad+iw*i/divisions,h)
  }
  if(!stats)return
  if(mode===0){
    g.translate(pad,6);g.globalCompositeOperation='lighter'
    for(let j=0;j<3;j++){
      const path=new Path2D(histogramShape(stats.hist[j],iw,h-12)+'L'+iw+' '+(h-12)+'L0 '+(h-12)+'Z')
      g.strokeStyle=inks[j];g.fillStyle=inks[j]+'43'
      g.fill(path);g.stroke(path)
    }
    return
  }
  const {width,height,data}=stats.frame,pixels=g.getImageData(0,0,w,h),buf=pixels.data
  function put(x,y,r,g,b){
    const i=(clamp(Math.floor(y),0,h-1)*w+clamp(Math.floor(x),0,w-1))*4
    buf[i]+=r;buf[i+1]+=g;buf[i+2]+=b
  }
  const k=clamp(w*h/(width*height),.4,2)
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]<4)continue
    const r=data[i],g=data[i+1],b=data[i+2],y=.2126*r+.7152*g+.0722*b,x=(i/4%width)/width
    if(mode===3)put(w/2+(b-y)*h/600,h/2-(r-y)*h/512,9+r/10,9+g/10,9+b/10)
    else if(mode===1)put(pad+x*iw,6+(1-y/255)*(h-12),32*k,39*k,46*k)
    else for(let j=0;j<3;j++)put(pad+(x+j)*iw/3,6+(1-data[i+j]/255)*(h-12),j===0?48*k:5,j===1?42*k:5,j===2?51*k:5)
  }
  g.putImageData(pixels,0,0)
}
const scopes=['直方图','波形','RGB 分量','矢量']
export function Scopes({stats}){
  const [mode,setMode]=useState(1),ref=useRef(null)
  useLayoutEffect(()=>{
    const el=ref.current,paint=()=>draw(el,stats,mode)
    paint()
    const observer=new ResizeObserver(paint);observer.observe(el)
    return()=>observer.disconnect()
  },[stats,mode])
  return <section className="ccScope">
    <div className="ccScopeBar"><div className="ccSeg">{scopes.map((name,i)=><button key={i} aria-pressed={mode===i} onClick={()=>setMode(i)}>{name}</button>)}</div>
      {stats&&<span title="预览中亮度接近纯黑、纯白的像素比例">黑 {(stats.low*100).toFixed(1)}%　白 {(stats.high*100).toFixed(1)}%</span>}
    </div>
    <canvas aria-label={scopes[mode]+'示波器'} ref={ref}/>
  </section>
}
