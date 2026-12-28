// Generate a four-second title study with the editor's own layer and keyframe API.
// Everything in the project is editable. No media, fonts or binaries are embedded.
import fs from 'node:fs'
import path from 'node:path'
import {empty,layer,key} from '../src/project.mjs'
import {addFx} from '../src/catalog.mjs'

const p={...empty(),title:'ORBIT',width:1920,height:1080,fps:24,frames:96,bg:'#090c1a',bpm:120,markers:[0,12,24,36,48,60,72,84]}
const white='#f9f7f0',ice='#a3c4ff',warm='#ffc478'
const linear=[0,0,1,1],ease=[.18,.85,.28,1],end=[.65,0,.9,.52]
function place(type,name,options){
  const l=layer(p,type,0,options)
  l.name=name
  p.layers.push(l)
  return l
}
function text(value,x,y,size,tracking=3,style={}){
  return place('text',value,{text:value,x,y,size,tracking,font:'Arial',weight:600,fill:white,...style})
}
function disc(name,x,y,w,h,fill,style={}){
  return place('shape',name,{shape:'ellipse',x,y,w,h,fill,...style})
}
function ring(name,w,h,angle,color,stroke=2,opacity=100,style={}){
  return disc(name,960,540,w,h,white,{rz:angle,hollow:true,fillAlpha:0,outline:color,stroke,opacity,...style})
}
function animate(l,prop,points){
  for(const [f,v,curve=linear] of points)key(l,prop,f,v,curve)
}

const title=text('ORBIT',960,548,308,8,{font:'Arial Black',weight:900,stroke:3.5,outline:'#111634'})
animate(title,'tracking',[[0,80,ease],[24,5],[72,12,end],[95,72]])
animate(title,'opacity',[[0,0,ease],[18,100],[75,100,end],[95,0]])
animate(title,'scale',[[0,84,ease],[24,100],[72,103,end],[95,117]])
const caption=text('M O T I O N    S T U D Y',960,744,23,5)
animate(caption,'opacity',[[0,0],[8,0,ease],[24,100],[72,100,end],[88,0]])
animate(caption,'position',[[0,[960,796,0],ease],[24,[960,744,0]],[72,[960,751,0],end],[95,[960,797,0]]])
const star=disc('Signal',960,540,44,44,'#fff4db')
ring('Elliptic path',1740,660,-18,'#f9f0d2',2.4,88)
addFx(star,'deepGlow',[170,66,17,30,88,0,0],[warm])
for(let f=0;f<96;f++){
  const angle=f/96*2*Math.PI+0.94,tilt=-18*Math.PI/180
  const x=870*Math.cos(angle),y=330*Math.sin(angle)
  key(star,'position',f,[960+x*Math.cos(tilt)-y*Math.sin(tilt),540+x*Math.sin(tilt)+y*Math.cos(tilt),0],linear)
}
animate(star,'scale',[[0,88],[12,108],[24,60],[36,46],[48,55],[60,70],[72,110],[84,124],[95,91]])
text('PAXALLAX    /    03',208,85,24,3)
text('MOTION   STUDIES',1705,85,22,3)
text('01   —   04',155,993,22,3)
text('24 FPS    /    120 BPM',1682,993,20,3)
const ticks=place('shape','Dial marks',{x:960,y:540,w:2,h:13,fill:ice,repeater:'radial',copyRadius:462,copies:120,opacity:78})
animate(ticks,'rz',[[0,0],[95,360/120*15*95/96]])
ring('Instrument',864,864,0,ice,1.6,66)
const arc=ring('Light arc',887,887,-80,warm,5,97,{trimB:18})
animate(arc,'rz',[[0,-80],[95,276.25]])
const moon=disc('Eclipse',960,540,804,804,'#081021',{fillMode:'radial',fillB:'#19193b',fillAngle:25,fillShift:-65})
animate(moon,'position',[[0,[1040,535,0]],[24,[982,566,0]],[48,[920,566,0]],[72,[977,500,0]],[95,[1038,534,0]]])
const sun=disc('Corona',960,540,834,834,'#fff4bd',{fillMode:'linear',fillAngle:118,fillB:'#ed6538'})
animate(sun,'rz',[[0,0],[95,356.25]])
addFx(sun,'deepGlow',[118,183,18,46,55,0,0],['#ff9d5b'])
const pathA=ring('Orbital plane',2120,754,34,'#92baff',2,59)
const pathB=ring('Inclination',1810,880,68,'#90b2ff',2,54,{dash:4,gap:12})
animate(pathA,'rz',[[0,19],[95,19+180*95/96]])
animate(pathB,'rz',[[0,110],[95,110-180*95/96]])
const bands=ring('Contours',1530,1090,-12,'#80a3ff',1.15,42,{repeater:'linear',copies:14,copyX:0,copyY:0,copyAngle:1.4,copyScale:162,copyOpacity:14})
animate(bands,'rz',[[0,-38,ease],[48,-14,end],[95,-38]])
disc('Azure atmosphere',960,540,2360,2260,'#315ae1',{fillMode:'radial',fillAngle:155,fillShift:18,fillB:'#090c1a'})
const out=path.resolve(process.argv[2]||'build/ORBIT.pvx')
fs.mkdirSync(path.dirname(out),{recursive:true})
fs.writeFileSync(out,JSON.stringify(p),{flag:'wx'})
console.log('ORBIT',p.layers.length,'layers',p.frames,'frames',out)
