import {clamp} from './math.mjs'

// Stable parameter order is part of PVX. Even the layout switches travel with
// user presets. Existing shape-style "repeater" values remain independent.
const controls={
  copies:['副本数',5,0,256],offset:['副本偏移',0,-10000,10000],
  x:['位置 X',100,-32768,32768,'px'],y:['位置 Y',0,-32768,32768,'px'],
  sx:['缩放 X',100,0,500,'%'],sy:['缩放 Y',100,0,500,'%'],
  angle:['每份旋转',0,-36000,36000,'°'],
  ax:['锚点 X',0,-32768,32768,'px'],ay:['锚点 Y',0,-32768,32768,'px'],
  start:['起始不透明度',100,0,100,'%'],end:['结束不透明度',100,0,100,'%'],
  mode:['排列方式',0,0,2],above:['叠放次序',0,0,1],
  radius:['环绕半径',200,0,32768,'px'],arc:['圆弧角度',360,-360,360,'°'],
  phase:['起始角度',0,-36000,36000,'°'],orient:['沿圆周旋转',1,0,1],
  columns:['列数',4,1,256],gapX:['列间距',120,-32768,32768,'px'],gapY:['行间距',120,-32768,32768,'px'],
  size:['单份大小',100,0,2000,'%'],center:['居中排列',0,0,1],
  growth:['半径增量',0,-32768,32768,'px'],stagger:['隔行错位',0,-32768,32768,'px'],split:['独立缩放',0,0,1]
}
export const repeatFields=Object.keys(controls)
export const repeatSpec=['中继器','构图',Object.values(controls)]
export const repeatIndex=Object.fromEntries(repeatFields.map((k,i)=>[k,i]))
export const repeatValues=(overrides={})=>repeatFields.map(k=>overrides[k]??controls[k][1])
export const readRepeat=(layer,item)=>Object.fromEntries(repeatFields.map((k,i)=>{
  const [,v,lo,hi]=controls[k],x=layer[item.id+'_'+i]
  return [k,Number.isFinite(x)?clamp(x,lo,hi):v]
}))
export const repeatRecipes=[['line','横排'],['orbit','环形'],['grid','阵列'],['spiral','螺旋'],['echo','渐隐']]
const neat=v=>Math.round(v*100)/100
export function repeatRecipe(name,p,l,box,screen=false){
  // Measure once, when the recipe is chosen. Changing the source never
  // silently overwrites the user's spacing or animation.
  const plane=!screen&&!['adjust','model','particles'].includes(l.type)
  const scale=plane?Math.max(.001,l.scale/100):1
  const w=p.width/(scale*(plane?Math.max(.01,(l.scaleX??100)*l.stretch/1e4):1))
  const h=p.height/(scale*(plane?Math.max(.01,(l.scaleY??100)/100):1))
  const bw=plane?Math.max(1,box.w):p.width,bh=plane?Math.max(1,box.h):p.height
  const size=(x,y)=>neat(clamp(Math.min(1,w*x/bw,h*y/bh)*100,.01,100))
  const short=Math.min(w,h),r=neat(short*.35),d=neat(w*.19)
  const values={center:1,x:d,radius:r,gapX:neat(w*.215),gapY:neat(h*.28),size:size(.16,.78)}
  switch(name){
    case 'orbit':Object.assign(values,{copies:12,mode:1,size:size(.14*short/w,.14*short/h)});break
    case 'grid':Object.assign(values,{copies:12,mode:2,columns:4,size:size(.194,.238)});break
    case 'spiral':Object.assign(values,{copies:25,mode:1,radius:neat(.09*short),growth:neat(.013*short),
      phase:-42,angle:14.4,sx:104,sy:104,start:28,size:size(.047*short/w,.047*short/h)});break
    case 'echo':Object.assign(values,{copies:9,x:neat(w*.075),y:neat(h*.046),sx:91,sy:91,angle:-3,end:8,size:size(.35,.54)});break
  }
  const out=repeatValues(values)
  return out.map((v,i)=>clamp(v,repeatSpec[2][i][2],repeatSpec[2][i][3]))
}

const rad=Math.PI/180
function power(scale,t){
  if(t===0||scale===100)return 1
  if(!scale)return t>0?0:1
  // Keep exponential scales finite at large positive and negative offsets.
  return Math.exp(clamp(Math.log(scale*.01)*t,-18,Math.log(256)))
}
// Two vec4 attributes per instance. Project-local coordinates have +Y down.
// Alpha goes in the first row's W. The second W carries the logical ordinal.
export function repeatInstances(q,baseX=0,baseY=0){
  const count=Math.ceil(q.copies),tail=q.copies-count+1
  const data=new Float32Array(count*8)
  if(!q.size||!count)return data.subarray(0,0)
  const ax=baseX+q.ax,ay=baseY+q.ay,cols=Math.round(q.columns)
  const mode=Math.round(q.mode),center=q.center>=.5
  const arc=q.arc*rad/(Math.abs(q.arc)>=359.999?Math.max(1,q.copies):Math.max(1,q.copies-1))
  let ptr=0
  for(let order=0;order<count;order++){
    const i=q.above>=.5?order:count-order-1,t=i+q.offset
    const alpha=(q.start+(q.end-q.start)*Math.min(1,i/Math.max(1,q.copies-1)))*.01*(i===count-1?tail:1)
    const sx=power(q.sx,t)*q.size*.01,sy=q.split>=.5?power(q.sy,t)*q.size*.01:sx
    if(alpha<.00001||Math.max(sx,sy)<1e-6)continue
    let x=0,y=0,angle=q.angle*t*rad
    if(mode===1){
      const a=q.phase*rad+t*arc,r=q.radius+t*q.growth
      x=r*Math.sin(a);y=-r*Math.cos(a)
      if(q.orient>=.5)angle+=a
    }else if(mode===2){
      const row=Math.floor(i/cols),col=i%cols
      const rows=Math.ceil(count/cols)
      x=(col+q.offset-(center?(Math.min(count,cols)-1)/2:0))*q.gapX+(row%2)*q.stagger
      y=(row-(center?(rows-1)/2:0))*q.gapY
    }else{
      const step=t-(center?Math.max(0,q.copies-1)/2:0)
      x=q.x*step;y=q.y*step
    }
    const s=Math.sin(angle),c=Math.cos(angle),a=c*sx,b=-s*sy,d=s*sx,e=c*sy
    data[ptr++]=a;data[ptr++]=b;data[ptr++]=ax+x-a*ax-b*ay;data[ptr++]=alpha
    data[ptr++]=d;data[ptr++]=e;data[ptr++]=ay+y-d*ax-e*ay;data[ptr++]=i
  }
  return ptr===data.length?data:data.subarray(0,ptr)
}
