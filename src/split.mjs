// Splitting text and path shapes into one shape layer per glyph or per part.
// Each new layer keeps the source transform and animation, but its own origin
// sits on the part centre so it can be animated on its own.
import {textLayout,font,tracePath,pathBounds} from './sources.mjs'
import {analyzeField,contoursToPath} from './glyph-path.mjs'
import {id,layer,sceneAt,value} from './project.mjs'
import {unifyVectors} from './keyframes.mjs'
import {inverse,pos,round,clamp} from './math.mjs'

const RASTER=1400,PAD=32,THRESHOLD=128,MAX_LAYERS=1500
// Tracks worth keeping on a split part: the whole-layer motion, not the text.
const KEEP=new Set(['position','scale','scaleX','scaleY','stretch','rx','ry','rz','opacity'])
let scratch

function field(hw,hh,size,draw){
  const s=Math.min(clamp(420/Math.max(1,size),.5,12),(RASTER-2*PAD)/(2*hw),(RASTER-2*PAD)/(2*hh))
  const W=Math.max(8,Math.ceil(2*hw*s)+2*PAD),H=Math.max(8,Math.ceil(2*hh*s)+2*PAD)
  const cv=scratch??=document.createElement('canvas')
  cv.width=W;cv.height=H
  const ctx=cv.getContext('2d',{willReadFrequently:true})
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,W,H)
  ctx.setTransform(s,0,0,s,W/2,H/2)
  draw(ctx)
  const data=ctx.getImageData(0,0,W,H).data,alpha=new Uint8Array(W*H)
  for(let i=0;i<W*H;i++)alpha[i]=data[i*4+3]
  return {alpha,W,H,s}
}
function groupsOf(fld,parts){
  return analyzeField(fld.alpha,fld.W,fld.H,{T:THRESHOLD,parts}).map(g=>({
    paths:contoursToPath(g,{eps:.6,scale:fld.s}),
    x:(g.cx-fld.W/2)/fld.s,y:(g.cy-fld.H/2)/fld.s,w:g.w/fld.s,h:g.h/fld.s
  })).filter(g=>g.paths.length&&g.paths[0].length>=18)
}
function copyFx(src,dst){
  for(const fx of src.fx){
    const copy={...fx,id:'fx'+id()}
    dst.fx.push(copy)
    for(const key of Object.keys(src))if(key.startsWith(fx.id+'_'))dst[copy.id+key.slice(fx.id.length)]=src[key]
    for(const [prop,keys] of Object.entries(src.k))if(prop.startsWith(fx.id+'_'))dst.k[copy.id+prop.slice(fx.id.length)]=structuredClone(keys)
  }
}
function makeShape(p,src,{name,group,delta}){
  const n=layer(p,'shape',src.start,{
    name,shape:'path',path:group.paths,w:round(Math.max(1,group.w),2),h:round(Math.max(1,group.h),2),
    x:round(src.x+delta[0],3),y:round(src.y+delta[1],3),z:round(src.z+delta[2],3),
    fill:src.fill,outline:src.outline,stroke:src.stroke,hollow:false,
    three:src.three,parent:src.parent,bind:src.bind.slice(),blend:src.blend,opacity:src.opacity,
    scale:src.scale,scaleX:src.scaleX,scaleY:src.scaleY,scaleLink:src.scaleLink,stretch:src.stretch,
    rx:src.rx,ry:src.ry,rz:src.rz,ax:0,ay:0,motionBlur:src.motionBlur,end:src.end,origin:src.origin
  })
  unifyVectors(src)
  for(const [prop,keys] of Object.entries(src.k)){
    if(!KEEP.has(prop))continue
    n.k[prop]=structuredClone(keys)
  }
  for(const k of n.k.position||[])k.v=[round(k.v[0]+delta[0],3),round(k.v[1]+delta[1],3),round(k.v[2]+delta[2],3)]
  copyFx(src,n)
  return n
}
function placement(p,l,f){
  const scene=sceneAt(p,f),ev=scene.map.get(l.id)||l
  const world=scene.world(l.id),toParent=inverse(scene.parentMatrix(ev)),base=value(l,'position',f)
  return (lx,ly)=>{
    const at=pos(toParent,...pos(world,lx-ev.ax,ly-ev.ay,0))
    return [at[0]-base[0],at[1]-base[1],at[2]-base[2]]
  }
}
const baseName=l=>(l.name||'文字').slice(0,16)

export function splitText(p,l,f,{parts=false}={}){
  const place=placement(p,l,f),size=Math.max(1,l.size),made=[]
  for(const g of textLayout(l).glyphs){
    if(!g.ch.trim())continue
    const hw=Math.max(4,g.w/2+size*.45),hh=Math.max(4,size*.8)
    const found=groupsOf(field(hw,hh,size,ctx=>{
      ctx.font=font(l);ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#000'
      ctx.fillText(g.ch,0,0)
    }),parts)
    found.forEach((group,i)=>{
      if(made.length>=MAX_LAYERS)return
      made.push(makeShape(p,l,{name:baseName(l)+' · '+g.ch+(parts?' '+(i+1):''),group,delta:place(g.x+group.x,g.y+group.y)}))
    })
    if(made.length>=MAX_LAYERS)break
  }
  return made
}

import {shapePaths} from './shape-style.mjs'
export function splitPath(p,l,f){
  const place=placement(p,l,f)
  l={...l,path:shapePaths(sceneAt(p,f).map.get(l.id))}
  const [x0,y0,x1,y1]=pathBounds(l.path)
  if(!Number.isFinite(x0))return []
  const hw=Math.max(4,Math.max(Math.abs(x0),Math.abs(x1))+2),hh=Math.max(4,Math.max(Math.abs(y0),Math.abs(y1))+2)
  const found=groupsOf(field(hw,hh,Math.max(2*hw,2*hh),ctx=>{
    ctx.beginPath()
    for(const a of l.path)tracePath(ctx,a)
    ctx.fill(l.winding==='evenodd'?'evenodd':'nonzero')
  }),true)
  return found.slice(0,MAX_LAYERS).map((group,i)=>makeShape(p,l,{name:baseName(l)+' · 部件 '+(i+1),group,delta:place(group.x,group.y)}))
}
