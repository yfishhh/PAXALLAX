import {clamp} from './math.mjs'
import {checkCube} from './grade-lut.mjs'

export const tonalNames=['阴影','中间调','高光','全局']
export const bandNames=['红','橙','黄','绿','青','蓝','紫','洋红']
export const hueDegrees=[0,30,60,120,180,225,270,320]
export const curveNames=['总曲线','红通道','绿通道','蓝通道']
export const gradeSections=['基础','色轮','曲线','选色','质感','LUT','混色','局部']
export const relationNames=['色相 → 色相','色相 → 饱和度','色相 → 亮度','亮度 → 饱和度','饱和度 → 饱和度']
export const windowModes=['off','ellipse','box','linear']
export const channelDefaults=()=>[[100,0,0,0],[0,100,0,0],[0,0,100,0]]
export const flatCurve=()=>[[0,.5],[1,.5]]
// key, label, minimum, maximum, neutral, increment, suffix
export const gradeRanges={
  exposure:['曝光',-5,5,0,.01,' EV'],warmth:['色温',-100,100],tint:['色调',-100,100],
  contrast:['对比度',-100,100],pivot:['对比中点',5,95,46],highlights:['高光',-100,100],
  shadows:['阴影',-100,100],whites:['白色',-100,100],blacks:['黑色',-100,100],
  vibrance:['自然饱和度',-100,100],saturation:['饱和度',-100,100],fade:['褪色',0,100],
  balance:['明暗平衡',-100,100],overlap:['色区融合',0,100,55],
  detail:['清晰度',-100,100],diffusion:['柔光',0,100],bloom:['高光晕染',0,100],
  threshold:['晕染阈值',0,100,65],radius:['扩散半径',1,80,18,1,' px'],
  grain:['颗粒',0,100],grainSize:['颗粒尺寸',.5,6,1.2,.1,' px'],grainColor:['彩色颗粒',0,100,15],
  vignette:['暗角',-100,100],reach:['暗角范围',5,95,54],feather:['羽化',1,100,66],
  lutMix:['LUT 强度',0,100,100,1,'%'],
  keyHue:['中心色相',0,360,25,1,'°'],keyWidth:['选区宽度',1,180,28,1,'°'],keySoft:['过渡柔度',1,100,42],
  satMin:['最低饱和度',0,100,8],lumMin:['最低亮度',0,100],lumMax:['最高亮度',0,100,100],
  mapMix:['映射强度',0,100,0,1,'%'],mapMid:['中间色位置',2,98,50,1,'%'],mapLuma:['保留明暗',0,100,0,1,'%'],
  winX:['区域中心 X',-100,200,50,.1,'%'],winY:['区域中心 Y',-100,200,50,.1,'%'],
  winW:['区域宽度',1,300,62,.1,'%'],winH:['区域高度',1,300,74,.1,'%'],
  winTurn:['区域旋转',-180,180,0,.1,'°'],winSoft:['区域羽化',0,100,42,.1,'%'],
  halation:['胶片红晕',0,100],halationHue:['光晕色相',0,360,14,1,'°']
}
export const groups=[
  ['exposure','warmth','tint','contrast','pivot','highlights','shadows','whites','blacks','vibrance','saturation','fade'],
  ['wheels','balance','overlap'],['curves','relations'],
  ['bands','isolate','keyHue','keyWidth','keySoft','satMin','lumMin','lumMax','invertKey'],
  ['detail','diffusion','bloom','threshold','radius','grain','grainSize','grainColor','vignette','reach','feather','halation','halationHue'],
  ['lut','lutMix'],
  ['channels','keepLuma','mapMix','mapMid','mapLuma','mapColors'],
  ['windowMode','winX','winY','winW','winH','winTurn','winSoft','invertWindow']
]
const neutralFields=Object.fromEntries(Object.entries(gradeRanges).map(([key,row])=>[key,row[3]??0]))
export const linear=()=>[[0,0],[1,1]]
export function neutralGrade(){
  return {name:'自定义',enabled:true,...neutralFields,wheels:tonalNames.map(()=>[0,0,0]),curves:curveNames.map(linear),
    bands:bandNames.map(()=>[0,0,0]),lut:null,isolate:false,invertKey:false,relations:relationNames.map(flatCurve),
    channels:channelDefaults(),keepLuma:false,mapColors:['#121631','#c94d6b','#fff2cc'],windowMode:'off',invertWindow:false}
}
export const hasGrade=l=>!!l.grade&&l.grade.enabled!==false&&(l.gradeMix??100)>0
const clean=(v,min,max,fallback=0)=>Number.isFinite(v)?clamp(v,min,max):fallback
function cleanCurve(input,fallback=linear){
  if(!Array.isArray(input)||input.length<2||input.length>24)return fallback()
  const out=[]
  for(let i=0;i<input.length;i++){
    const pair=input[i]
    if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isFinite))return fallback()
    const x=i===0?0:i===input.length-1?1:clamp(pair[0],0,1)
    if(i&&x-out[i-1][0]<1/4096)return fallback()
    out.push([x,clamp(pair[1],0,1)])
  }
  return out
}
export function cleanGrade(g){
  if(!g||typeof g!=='object'||Array.isArray(g))throw Error('调色参数有误')
  const out=neutralGrade()
  out.name=String(g.name||out.name).slice(0,70)
  out.enabled=g.enabled!==false
  for(const flag of ['isolate','invertKey','keepLuma','invertWindow'])out[flag]=g[flag]===true
  if(windowModes.includes(g.windowMode))out.windowMode=g.windowMode
  out.channels=out.channels.map((row,i)=>row.map((v,j)=>clean(g.channels?.[i]?.[j],j===3?-100:-200,j===3?100:200,v)))
  out.mapColors=out.mapColors.map((v,i)=>{
    const color=g.mapColors?.[i]
    return typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)?color:v
  })
  for(const [k,[,min,max]] of Object.entries(gradeRanges))out[k]=clean(g[k],min,max,out[k])
  if(out.lumMax<out.lumMin)out.lumMax=out.lumMin
  out.wheels=out.wheels.map((_,i)=>{
    const [x,y,l]=[0,1,2].map(c=>clean(g.wheels?.[i]?.[c],-100,100))
    const r=Math.max(1,Math.hypot(x,y)/100)
    return [x/r,y/r,l]
  })
  out.bands=out.bands.map((row,i)=>row.map((_,j)=>clean(g.bands?.[i]?.[j],j?-100:-180,j?100:180)))
  out.curves=out.curves.map((_,i)=>cleanCurve(g.curves?.[i]))
  out.relations=out.relations.map((_,i)=>{
    const points=cleanCurve(g.relations?.[i],flatCurve)
    if(i<3)points.at(-1)[1]=points[0][1]
    return points
  })
  if(g.lut)out.lut=checkCube(g.lut)
  return out
}

// Cubic Hermite tangents with local monotonicity. User points are sampled
// exactly and changing a distant point does not bend the entire curve.
export function evaluator(points,wrap=false){
  const slope=[]
  for(let i=1;i<points.length;i++)slope.push((points[i][1]-points[i-1][1])/(points[i][0]-points[i-1][0]))
  const tangent=points.map((_,i)=>{
    if(!wrap&&!i)return slope[0]
    if(!wrap&&i===slope.length)return slope[i-1]
    const a=slope[i-1]??slope.at(-1),b=slope[i]??slope[0]
    return a*b<=0?0:2*a*b/(a+b)
  })
  return x=>{
    if(x<=0)return points[0][1]
    if(x>=1)return points.at(-1)[1]
    let i=0
    while(i+2<points.length&&points[i+1][0]<x)i++
    const dx=points[i+1][0]-points[i][0],t=(x-points[i][0])/dx,q=1-t
    return clamp(q*q*((1+2*t)*points[i][1]+t*dx*tangent[i])+t*t*((1+2*q)*points[i+1][1]-q*dx*tangent[i+1]),0,1)
  }
}
export const curveWidth=1024
export function curveSamples(curves){
  const table=new Float32Array(curveWidth*4)
  const f=curves.map(evaluator)
  for(let i=0;i<curveWidth;i++){
    const t=f[0](i/(curveWidth-1))
    for(let k=0;k<3;k++)table[i*4+k]=f[k+1](t)
    table[i*4+3]=1
  }
  return table
}

// Use the spare alpha channel of the RGB table so all five secondary
// controls fit into one two-row texture. Hue curves wrap at red.
export function gradeCurveTable(curves,relations){
  const table=new Float32Array(curveWidth*8)
  table.set(curveSamples(curves))
  const fs=relations.map((points,i)=>evaluator(points,i<3))
  for(let i=0;i<curveWidth;i++){
    const x=i/(curveWidth-1)
    table[4*i+3]=fs[4](x)
    for(let k=0;k<4;k++)table[4*(curveWidth+i)+k]=fs[k](x)
  }
  return table
}

export function insertRangePoint(points,center,wrap){
  const x=clamp(center,0,1),sample=evaluator(points,wrap),out=points.map(p=>p.slice())
  const nearest=q=>out.reduce((k,[u],i)=>Math.abs(q-u)<Math.abs(q-out[k][0])?i:k,0)
  function insert(q,tolerance){
    if(out.length>=24||Math.abs(q-out[nearest(q)][0])<tolerance)return
    out.splice(out.findIndex(([u])=>u>q),0,[q,sample(q)])
  }
  insert(x,.005)
  for(let q of [x-.11,x+.11]){
    if(wrap)q=(q+1)%1
    if(q>0&&q<1)insert(q,.032)
  }
  return [out,nearest(x)]
}

export function sampledTone(rgb){
  const [r,g,b]=rgb.map(v=>v/255),hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo
  const h=!d?0:hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4
  return {hue:Math.round(((h+6)%6)*60)%360,sat:hi?d/hi:0,y:r*.2126+g*.7152+b*.0722}
}
export function whitePoint(rgb){
  const [r,g,b]=rgb.map(v=>Math.max(.01,v/255))
  return {warmth:clamp(Math.round(Math.log2(b/r)*100/1.14),-100,100),tint:clamp(Math.round(Math.log2(g/Math.sqrt(r*b))*100/.9),-100,100)}
}
export function autoGrade(hist){
  const total=hist.reduce((a,b)=>a+b,0)
  if(!total)return {}
  function pct(n){
    let weight=0
    for(let i=0;i<256;i++){weight+=hist[i];if(weight>=n*total)return i/255}
    return 1
  }
  const low=pct(.015),mid=pct(.5),hi=pct(.985)
  return {exposure:Math.round(clamp(Math.log2(.45/Math.max(.02,mid))*1.5,-1.4,1.4)*100)/100,
    contrast:Math.round(clamp((.85-hi+low)*75,-12,26)),shadows:Math.round(clamp((.14-low)*110,-9,18)),
    highlights:Math.round(clamp((.93-hi)*140,-25,8)),vibrance:10}
}
