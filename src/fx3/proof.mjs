import {drawCanvas} from '../draw-canvas.mjs'

import {Renderer} from '../renderer.mjs'
import {empty,layer} from '../project.mjs'
import {addFx,fxKey} from '../catalog.mjs'
import {repeatRecipe,repeatIndex} from '../repeater.mjs'
import {fxMeta} from './index.mjs'

// A small, self-contained chart with fine diagonals, metal, paper, dark and light patches.
export function proofCanvas(){
  const c=drawCanvas();c.width=960;c.height=540
  const g=c.getContext('2d')
  const stops=(q,t)=>{t.forEach(([s,v])=>q.addColorStop(s,v));return q}
  g.fillStyle=stops(g.createLinearGradient(90,470,810,0),[[0,'#19161c'],[.44,'#444352'],[1,'#aaaeb9']])
  g.fillRect(0,0,960,540)
  g.save()
  g.translate(480,270);g.rotate(-.46)
  g.strokeStyle='#ffffff48';g.lineWidth=2
  for(let i=-5;i<=5;i++){
    g.beginPath();g.moveTo(-630,44*i);g.lineTo(630,44*i);g.stroke()
  }
  g.beginPath();g.ellipse(0,0,408,136,0,0,Math.PI*2)
  g.lineWidth=13;g.strokeStyle='#faf7f2';g.stroke()
  const band=stops(g.createLinearGradient(0,-50,0,53),[[0,'#903426'],[.12,'#fe4b32'],[.76,'#ff8763'],[1,'#f8ad98']])
  g.fillStyle=band;g.fillRect(-660,-50,1320,100)
  g.fillStyle='#f3f0ee';g.fillRect(-658,80,1316,6)
  g.rotate(.46)
  g.fillStyle=stops(g.createRadialGradient(-85,-134,6,8,12,231),[[0,'#fff'],[.18,'#f7f3e9'],[.53,'#b1adba'],[.76,'#2a2d46'],[.87,'#161626'],[.97,'#4560a7'],[1,'#a5c3ff']])
  g.beginPath();g.arc(0,0,214,0,Math.PI*2);g.fill()
  g.rotate(-.46)
  g.beginPath();g.ellipse(0,0,408,136,0,0,Math.PI)
  g.lineWidth=14;g.strokeStyle='#fefcf9';g.stroke()
  g.restore()
  g.fillStyle='#fff';g.fillRect(60,74,90,6);g.fillRect(102,32,6,90)
  g.fillStyle='#ff6547';g.beginPath();g.arc(834,432,52,0,Math.PI*2);g.fill()
  return c
}
export function takeFrame(){
  const src=document.querySelector('#composition')
  if(!src?.width||!src?.height||src.getAttribute('aria-busy')==='true')return
  const c=drawCanvas(),scale=Math.min(1,640/Math.max(src.width,src.height))
  c.width=Math.max(2,Math.round(scale*src.width));c.height=Math.max(2,Math.round(scale*src.height))
  c.getContext('2d').drawImage(src,0,0,c.width,c.height)
  return c
}
let renderer,subject,chart
function temporalProof(id,t){
  const c=drawCanvas();c.width=224;c.height=126
  const g=c.getContext('2d'),blur=id==='flowBlur',u=t??.56
  g.fillStyle='#202027';g.fillRect(0,0,224,126)
  for(let i=0;i<12;i++){
    g.fillStyle='#555663';g.fillRect(11+i*18,20,1,85)
  }
  const ball=(x,y,b,s)=>{
    g.fillStyle=b?'#ff745a':'#efeded'
    g.globalAlpha=s;g.beginPath();g.arc(x,y,17,0,Math.PI*2);g.fill()
  }
  const x=22+180*(1-Math.abs(1-(u%2)))
  ball(x,34,false,1)
  if(id==='stepTime'){
    const stop=Math.floor(u*4)/4
    for(let j=0;j<5;j++){g.fillStyle='#9a9aa3';g.fillRect(21+j*45,109,2,5)}
    ball(22+180*(1-Math.abs(1-(stop%2))),91,true,1)
  }else if(blur){for(let j=-12;j<=12;j++)ball(x+j*2.2,91,true,.12)}
  else{
    ball(22+180*(1-Math.abs(1-(u*.5%2))),91,true,1)
  }
  g.globalAlpha=1;g.fillStyle='#c6c5cc';g.fillRect(12,62,200,1)
  return c
}
// These are display examples. Neutral corrections and gated effects keep
// their original defaults on the timeline and in existing projects.
export const exampleSettings={
  levels:[12,86,1.17,0,100],liftGain:[7,.78,23,-8],channelShift:[124,88,70,-6,12],
  whiteBalance:[-54,14,.06,100],posterizeChannel:[9,6,4,18],squeeze:[74,112,50,1],
  twitch:[64,55,28,11,100,1],twitchLight:[95,36,15,100],twitchColor:[42,65,14,100],
  twitchSlide:[74,11,100,14,1],twitchScale:[28,18,100,1],shadow:[29,33,14,96],
  innerShadow:[23,135,19,92],chroma:[24,8]
}
export function renderProof(id,image,elapsed,width=224,illustrate=!image){
  if(id==='flowBlur'||id==='flowSlow'||id==='stepTime')return temporalProof(id,elapsed)
  subject=image||(chart??=proofCanvas())
  if(!renderer||renderer.gl.isContextLost())renderer=new Renderer(drawCanvas(),()=>subject)
  const p={...empty(),width:960,height:540,fps:30,bg:'#131318'}
  const ratio=Math.min(p.width/subject.width,p.height/subject.height)
  const src=layer(p,'image',0,{asset:'source',w:subject.width*ratio,h:subject.height*ratio,three:false})
  const edge=['chroma','shadow','tile','innerShadow','dropShadow','longShadow','glowEdge'].includes(id)
  if(edge&&illustrate&&id!=='chroma')src.scale=id==='tile'?51:77
  if(illustrate&&['shadow','dropShadow','longShadow'].includes(id))p.bg='#8c8b96'
  const values=id==='repeater'?repeatRecipe('orbit',p,src,src):illustrate?exampleSettings[id]:undefined
  const fx=addFx(src,id,values),meta=fxMeta[id]
  if((id==='chroma'||id==='screenKey')&&illustrate)fx.colors=[image?'#57346c':'#fe4b32']
  const t=elapsed??.62
  if(elapsed!=null&&meta?.animated==='progress')src[fxKey(fx,0)]=50-49*Math.cos(t*2.72)
  if(elapsed!=null&&!meta?.animated&&meta)src[fxKey(fx,0)]*=.5+.48*Math.cos(t*3.04)
  if(elapsed!=null&&id==='repeater')src[fxKey(fx,repeatIndex.phase)]=elapsed*55
  else if(elapsed!=null&&!meta&&id!=='stabilizer')src.x+=Math.sin(t*4.)*45
  p.layers=[src]
  renderer.render(p,t*30,{width,height:Math.round(width*9/16),transparent:false})
  return renderer.canvas
}

