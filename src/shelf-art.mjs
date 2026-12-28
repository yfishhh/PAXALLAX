// Original alpha overlays. Generate thumbnails on demand, then render at
// composition aspect on placement. Saved projects store the design ID and
// size, so there is no sample project, linked file or network dependency.
const groups=[
  ['光效',[
    ['prism','棱镜横光'],['straylight','掠影'],['ember','暖光漏入'],['aura','雾蓝光晕'],
    ['halo','衍射环'],['star','十字星芒'],['crown','放射闪光'],['beam','窗隙光束']
  ]],
  ['质感',[
    ['grain','银盐颗粒'],['scratch','胶片划痕'],['scan','细扫描线'],['paper','纸张纤维'],
    ['halftone','网点渐隐'],['hatch','斜纹'],['vignette','边缘压暗'],['dirt','镜头尘屑']
  ]],
  ['图形',[
    ['orbit','双轨圆环'],['dash','刻度盘'],['cross','对位十字'],['diamond','交错菱形'],
    ['grid','细线网格'],['pulse','脉冲线'],['rays','集中线'],['speed','横向速度线']
  ]],
  ['画框',[
    ['wide','宽银幕黑边'],['corners','取景角标'],['reel','胶片齿孔'],['double','双线细框'],
    ['split','三联画分隔'],['safe','安全框'],['subtitle','字幕底影'],['border','白色留边']
  ]],
  ['背景',[
    ['black','纯黑'],['white','纯白'],['grey','中性灰'],['fade','黑白渐变'],
    ['dusk','暮蓝'],['rose','落日余温'],['eclipse','暗月'],['pearl','珍珠灰']
  ]]
]
export const basisGroups=groups.map(g=>g[0])
export const basisItems=groups.flatMap(([group,list])=>list.map(([basis,name])=>({key:'art:'+basis,basis,name,type:'image',group})))
export const basisIndex=new Map(basisItems.map(item=>[item.basis,item]))
const pi=Math.PI,tau=pi*2
const randomSource=seed=>()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
export function artSize(w,h){
  const scale=2560/Math.max(1,w,h)
  return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))]
}
export function paintBasis(ctx,id,width,height){
  if(!basisIndex.has(id))throw Error('找不到这项基础素材，请更新编辑器。')
  const scale=Math.max(Math.min(width,height)/1000,Math.max(width,height)/6000)
  const W=width/scale,H=height/scale,x=W/2,y=H/2
  const random=randomSource(3471+id.charCodeAt(0))
  ctx.save()
  ctx.clearRect(0,0,width,height)
  ctx.translate(width/2,height/2);ctx.scale(scale,scale)
  const line=(a,b,c,d,size=3,color='#fff')=>{
    ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.strokeStyle=color;ctx.lineWidth=size;ctx.stroke()
  }
  const box=(a,b,w,h,color='#fff')=>{ctx.fillStyle=color;ctx.fillRect(a,b,w,h)}
  const full=color=>box(-x,-y,W,H,color)
  const stroke=(a,b,w,h,size=2,color='#fff')=>{ctx.strokeStyle=color;ctx.lineWidth=size;ctx.strokeRect(a,b,w,h)}
  const circle=(a,b,r,color='#fff')=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(a,b,r,0,tau);ctx.fill()}
  const ring=(a,b,r,t,color='#fff',start=0,end=tau)=>{
    ctx.beginPath();ctx.arc(a,b,r,start,end);ctx.lineWidth=t;ctx.strokeStyle=color;ctx.stroke()
  }
  const stops=(g,colors)=>{
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c))
    return g
  }
  const ramp=(a,b,c,d,...colors)=>stops(ctx.createLinearGradient(a,b,c,d),colors)
  const glow=(a,b,rx,ry,tint,alpha=1,angle=0)=>{
    ctx.save();ctx.translate(a,b);ctx.rotate(angle);ctx.scale(rx,ry)
    const g=ctx.createRadialGradient(0,0,0,0,0,1)
    g.addColorStop(0,tint);g.addColorStop(.18,tint+'b2');g.addColorStop(.55,tint+'43');g.addColorStop(1,tint+'00')
    ctx.globalAlpha*=alpha;box(-1,-1,2,2,g);ctx.restore()
  }
  const shine=(a,b,r,rot=0)=>{
    for(let i=0;i<2;i++){
      const angle=rot+i*pi/2
      glow(a,b,r,i?9:12,'#b0c8ff',.65,angle)
      glow(a,b,r*.9,2.8,'#ffffff',.94,angle)
    }
    glow(a,b,r*.23,r*.23,'#b8d9ff',.85);glow(a,b,r*.07,r*.07,'#ffffff')
  }
  if(id==='prism'){
    ctx.globalCompositeOperation='lighter'
    glow(-x*.14,0,W*.72,80,'#376fff',.60);glow(0,0,W*.86,8,'#548aff',.96)
    glow(0,0,W*.7,2.8,'#fafcff');shine(-x*.14,0,160)
    for(let i=0;i<12;i++)glow((random()-.5)*W,0,random()*110+4,random()*5+1,'#84b0ff',.7)
  }
  if(id==='straylight'){
    for(let i=0;i<30;i++)glow(-x*.26+random()*120,-y*.36+random()*122,W*1.5,random()*24+3,i%3?'#cadfff':'#fff0d1',.09+random()*.26,-.46)
    glow(-x*.3,-y*.27,213,179,'#d9e8ff',.52)
  }
  if(id==='ember'){
    glow(-x,-y*.4,W*.56,H*1.5,'#ef3727',.86)
    glow(-x,-y*.78,W*.25,H*1.3,'#ff8d37',.9)
    glow(-x*.98,-y,W*.18,H*.9,'#fff5c2',.9)
    glow(x*.85,y,W*.47,H*.37,'#ff5151',.40)
  }
  if(id==='aura'){
    glow(0,0,x,y,'#658bff',.43);glow(0,0,x*.62,y*.68,'#c0d6ff',.53);glow(0,0,x*.22,y*.19,'#ffffff',.83)
  }
  if(id==='halo'){
    const g=ctx.createRadialGradient(0,0,120,0,0,452)
    ;[[0,'#6688ff00'],[.40,'#578bff17'],[.65,'#97baff38'],[.705,'#f1f6ff96'],[.72,'#ec998b88'],[.8,'#b47fff16'],[1,'#9956ff00']].forEach(v=>g.addColorStop(...v))
    full(g);ring(0,0,352,2,'#fff9',.8,3.9);shine(247,-247,80,-.8)
  }
  if(id==='star'){shine(0,0,470);glow(0,0,123,4,'#ffffff',.63,pi/4);glow(0,0,123,4,'#ffffff',.63,-pi/4)}
  if(id==='crown'){
    for(let i=0;i<52;i++)glow(0,0,random()*395+90,random()*6+2,'#ffe6c9',.3+random()*.6,random()*pi)
    glow(0,0,160,160,'#fff8e6')
  }
  if(id==='beam'){
    ctx.rotate(.37)
    for(let i=0;i<14;i++){
      const a=-x*.57+random()*x*.85
      glow(a,-y,random()*80+12,H*1.65,'#ffe3b8',.08+random()*.2)
    }
    glow(-.27*x,-y,x*.7,y*.68,'#fff0d6',.65)
  }
  if(['grain','paper','dirt'].includes(id)){
    const n=id==='grain'?88000:id==='paper'?18000:1400
    for(let i=0;i<n;i++){
      const a=(random()-.5)*W,b=(random()-.5)*H,r=random()
      ctx.globalAlpha=.06+random()*.3
      const tint=id==='dirt'||random()>.46?'#fff':'#000'
      if(id==='paper')line(a,b,a+random()*20-10,b+random()*10-5,.3+r*.94,tint)
      else if(id==='grain')box(a,b,1+r,1+r,tint)
      else if(r>.964)glow(a,b,r*22,r*22,'#ffffff',.85)
      else circle(a,b,r*2.3)
    }
  }
  if(id==='scratch'){
    for(let i=0;i<38;i++){
      const a=(random()-.5)*W,b=(random()-.5)*H
      ctx.globalAlpha=.08+random()*.35
      line(a,b,a+random()*5-2,b+(random()-.5)*H*1.8,random()*1.7+.31)
    }
    for(let i=0;i<620;i++)circle((random()-.5)*W,(random()-.5)*H,random()*1.6)
  }
  if(id==='scan')for(let j=-y;j<y;j+=6)box(-x,j,W,2,'#0009')
  if(id==='halftone')for(let i=-x;i<x;i+=21)for(let j=-y;j<y;j+=21)circle(i,j,Math.max(.1,(j+y)/H*9),'#fff9')
  if(id==='hatch')for(let i=-x-H;i<x;i+=15)line(i,y,i+H,-y,2,'#fff7')
  if(id==='vignette'){
    ctx.scale(x,y);full(stops(ctx.createRadialGradient(0,0,.45,0,0,1.35),['#0000','#0001','#0007','#000e']))
  }
  if(id==='orbit'){
    for(const k of [-1,1]){
      ctx.save();ctx.rotate(k*.46)
      ctx.scale(1,.412)
      ring(0,0,430,4);ring(0,0,400,2,'#fff9',k+1,k+3.9)
      ctx.restore()
    }
    for(const k of [-1,1])circle(385*k,191*k,10)
  }
  if(id==='dash'){
    for(let i=0;i<120;i++){
      line(0,-371,0,i%10?i%5?-358:-345:-314,i%10?2:5)
      ctx.rotate(tau/120)
    }
    ring(0,0,389,2,'#fff9');ring(0,0,288,2,'#fffb',.3,2.2);ring(0,0,288,2,'#fffb',3.44,5.34)
  }
  if(id==='cross'){
    for(let i=0;i<4;i++){
      line(34,0,433,0,3);line(122,-15,122,15,3);line(250,-15,250,15,3);ctx.rotate(pi/2)
    }
    ring(0,0,104,3);circle(0,0,8)
  }
  if(id==='diamond'){
    ctx.rotate(pi/4)
    for(let j=230;j<=300;j+=35)stroke(-j,-j,j*2,j*2,j===265?6:2)
    for(let i=0;i<4;i++){box(254,254,22,22);ctx.rotate(pi/2)}
  }
  if(id==='grid'){
    for(let i=-Math.floor(x/100);i<=x/100;i++)line(i*100,-y,i*100,y,i?1:2,'#fffa')
    for(let j=-Math.floor(y/100);j<=y/100;j++)line(-x,j*100,x,j*100,j?1:2,'#fffa')
  }
  if(id==='pulse'){
    for(let i=0;i<180;i++){
      const t=i/179,r=Math.pow(Math.sin(t*pi),1.2)*(35+random()*198)*(.7+.3*Math.sin(t*57))+2
      line(-x*.86+t*W*.86,-r,-x*.86+t*W*.86,r,Math.max(1,W/380))
    }
  }
  if(id==='rays'||id==='speed'){
    for(let i=0;i<215;i++){
      const a=random()*tau,k=random(),r=random()
      const h=id==='rays'
      const j=h?Math.cos(a)*x*1.5:(random()>.5?x:-x),b=h?Math.sin(a)*y*1.5:(random()-.5)*H
      const z=h?.21+k*.53:.17+k*.75,t=h?b*z:b
      line(j,b,j*z,t,r*r*5+.85,ramp(j,b,j*z,t,'#fffe','#fff0'))
    }
  }
  if(id==='wide'){
    const d=Math.max(.084*H,(H-W/2.39)/2)
    const bar=Math.min(d,H*.135)
    box(-x,-y,W,bar,'#000');box(-x,y-bar,W,bar,'#000')
  }
  if(id==='corners'||id==='safe'){
    if(id==='safe'){
      ctx.setLineDash([10,9]);stroke(-x*.8,-y*.8,W*.8,H*.8,1.5,'#fffb')
      ctx.setLineDash([]);stroke(-x*.9,-y*.9,W*.9,H*.9,2,'#fffd')
      line(-34,0,34,0,2);line(0,-34,0,34,2)
    }else for(let i of [-1,1])for(let j of [-1,1]){
      const a=x*.89*i,b=y*.84*j
      line(a,b,a,b-j*80,5);line(a+i*2.5,b,a-i*116,b,5)
    }
  }
  if(id==='reel'){
    for(let side of [-1,1]){
      const start=side===1?y-66:-y
      box(-x,start,W,66,'#111')
      const count=Math.max(1,Math.floor(W/90))
      for(let i=0;i<count;i++){
        ctx.fillStyle='#f4f1e9';ctx.beginPath()
        ctx.roundRect(-x+(i+.5)*W/count-24,start+16,48,34,7);ctx.fill()
      }
    }
  }
  if(id==='double'){
    stroke(-x+51,-y+51,W-102,H-102,2);stroke(-x+37,-y+37,W-74,H-74,5)
  }
  if(id==='split')for(const i of [-1,1])box(i*W/6-7,-y,14,H,'#000')
  if(id==='subtitle')full(ramp(0,y*.19,0,y,'#0000','#0004','#000e'))
  if(id==='border')stroke(-x,-y,W,H,84)
  if(id==='black')full('#000')
  if(id==='white')full('#fff')
  if(id==='grey')full('#808080')
  if(id==='fade')full(ramp(-x,0,x,0,'#050505','#f9f9f9'))
  if(id==='dusk'){
    full(ramp(0,-y,0,y,'#0d101b','#27365b','#a6b9dd'));glow(0,y,x*1.3,y*.3,'#e4edff',.52)
  }
  if(id==='rose'){
    full('#351927');glow(x,-y,W*1.15,H*1.5,'#ff8765');glow(x*.6,-y,W*.68,y*.79,'#fff0ae');glow(-x,y,x,y,'#602f69')
  }
  if(id==='eclipse'){
    full('#08080f');glow(0,-45,526,472,'#b1bfff')
    circle(0,22,337,'#090a12');ring(0,22,337,3,'#c9d9ff',3.6,5.75)
  }
  if(id==='pearl'){
    full(ramp(-x,y,x,-y,'#a09da7','#eeeae6','#cac8cd'));glow(-x*.3,-y*.55,x,y,'#ffffff',.77)
  }
  ctx.restore()
}
export function basisFile(basis,name,width=1920,height=1080){
  const entry=basisIndex.get(basis)
  if(!entry||![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=2560))throw Error('基础素材尺寸或编号有误')
  const c=document.createElement('canvas')
  c.width=width;c.height=height
  paintBasis(c.getContext('2d'),basis,width,height)
  // The recipe is the portable source. Keep its pixels only in the live
  // resource table. Encoding and decoding a PNG here delayed insertion
  // until after subsequent clicks and made a stack of art open out of order.
  return {artCanvas:c,basis,type:'image',name:name||entry.name,hasAudio:false}
}
