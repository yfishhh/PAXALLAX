import {matteAt,stamp} from './board/data.mjs'
import {renderInk,fromAlpha} from './board/ink.mjs'
import {finishMatte} from './board/mask.mjs'
import {sceneAt} from './project.mjs'
import {resources} from './media.mjs'
import {drawSource,dimensions} from './sources.mjs'
import {labelComponents} from './glyph-path.mjs'
import {bodyPose,bodyKind,eligible} from './newton-bake.mjs'

// A convex support polygon bounds each connected area of the alpha silhouette.
// The sampling budget is fixed independently of source resolution.
const dirs=Array.from({length:10},(_,i)=>[Math.cos(i*Math.PI/5+.08),Math.sin(i*Math.PI/5+.08)])
function support(points){
  const seen=new Set(),out=[]
  for(const [dx,dy] of dirs){
    let best=-Infinity,p
    for(const q of points){
      const proj=q[0]*dx+q[1]*dy
      if(proj>best){best=proj;p=q}
    }
    if(p&&!seen.has(p)){seen.add(p);out.push(p)}
  }
  return out
}
function contours(canvas,d){
  const {width:w,height:h}=canvas,kx=d.width/w,ky=d.height/h
  const raw=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h)
  const alpha=new Uint8Array(w*h)
  for(let i=0;i<alpha.length;i++)alpha[i]=raw.data[i*4+3]
  const {labels,sizes}=labelComponents(alpha,w,h,68)
  const largest=sizes.map((size,i)=>({size,i})).filter(a=>a.size>=4).sort((a,b)=>b.size-a.size).slice(0,22)
  const parts=new Map(largest.map(a=>[a.i,[]]))
  const all=[]
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const n=y*w+x,idx=labels[n]
    if(idx<0||x>0&&x+1<w&&y>0&&y+1<h&&[n-1,n+1,n-w,n+w].every(i=>labels[i]===idx))continue
    const q=[(x+.5-w/2)*kx,(y+.5-h/2)*ky]
    all.push(q);parts.get(idx)?.push(q)
  }
  return {hull:[support(all)],compound:[...parts.values()].map(support)}
}
export function snapshots(p,frame){
  const scene=sceneAt(p,frame)
  return eligible(p,frame).map(base=>{
    const l=scene.map.get(base.id),pose=bodyPose(scene,l),dims=dimensions(l)
    let w=Math.max(2,dims.w||8),h=Math.max(2,dims.h||8),bitmap=null,drawW=w,drawH=h
    let outlines={}
    const img=resources.get(l.asset)?.el
    if(['shape','text'].includes(l.type)||img&&['video','image'].includes(l.type)){
      try{
        const canvas=document.createElement('canvas')
        const ratio=Math.min(2,320/Math.max(w,h,l.type==='text'?l.size*2:1))
        if((l.type==='shape'&&!l.board?.blank)||l.type==='text'){
          const d=drawSource(canvas,{...l,physics:'off',anim:'none',out:'none',reveal:100},1,1,ratio)
          drawW=d.width;drawH=d.height
          if(l.shape==='path'){w=d.width;h=d.height}
        }else{
          canvas.width=Math.max(2,Math.round(w*ratio));canvas.height=Math.max(2,Math.round(h*ratio))
          if(img)canvas.getContext('2d',{willReadFrequently:true}).drawImage(img,0,0,canvas.width,canvas.height)
        }
        // Use the visible artwork at the start of this rigid-body simulation.
        // Collision shapes stay fixed as the subject moves through the shot.
        const b=l.board
        if(b?.enabled){
          const g=canvas.getContext('2d',{willReadFrequently:true})
          const matte=matteAt(b.cut,stamp(p,l,frame,true))
          if(matte){
            const mask=fromAlpha(finishMatte(b.cut,matte,b.cut.w/b.w),b.cut.w,b.cut.h)
            g.globalCompositeOperation='destination-in'
            g.drawImage(mask,0,0,canvas.width,canvas.height)
            g.globalCompositeOperation='source-over'
            mask.width=mask.height=1
          }
          if(b.inkOn){
            const ink=renderInk(b,stamp(p,l,frame),canvas.width,canvas.height)
            g.drawImage(ink,0,0);ink.width=ink.height=1
          }
        }
        bitmap=canvas
        outlines=contours(canvas,{width:drawW,height:drawH})
      }catch{bitmap=null}
    }
    return {base,l,pose,w,h,bitmap,drawW,drawH,outlines}
  })
}
function collider(s,raw){
  const {l,pose,w,h,outlines}=s
  const k=1+(raw.padding||0)/100,sx=pose.sx*k,sy=pose.sy*k,W=Math.max(2,w*sx),H=Math.max(2,h*sy)
  let shape=raw.shape||'auto',polys
  if(shape==='auto'){
    if(l.board?.enabled||l.type==='shape'&&l.repeater&&l.repeater!=='none')shape='hull'
    else if(l.type==='shape'&&l.shape==='ellipse'){
      if(Math.abs(W-H)<Math.max(W,H)*.025)shape='circle'
      else shape='hull'
    }else if(l.type==='shape'&&l.shape==='star'&&(l.sides??5)===5&&(l.innerRadius??43)===43&&!l.radius){
      const pts=Array.from({length:10},(_,i)=>{
        const a=i*Math.PI/5,r=i%2?.43:1
        return [Math.sin(a)*w/2*r,-Math.cos(a)*h/2*r]
      })
      polys=Array.from({length:5},(_,i)=>[[0,0],pts[(i*2+9)%10],pts[i*2],pts[i*2+1]])
      shape='compound'
    }else if(l.type==='shape'&&(l.shape!=='rect'||l.radius>0)||l.type==='text'||l.type==='image')shape='hull'
    else shape='box'
  }
  if(!polys&&['hull','compound'].includes(shape))polys=outlines[shape]
  if(polys){
    polys=polys.map(vertices=>vertices.map(([x,y])=>[x*sx,y*sy])).filter(vertices=>vertices.length>=3&&Math.abs(vertices.reduce((acc,[x,y],i)=>{
      const [u,v]=vertices[(i+1)%vertices.length];return acc+x*v-y*u
    },0))>3)
    if(!polys.length){polys=null;shape='box'}
  }else if(shape!=='circle')shape='box'
  return {shape,polys,w:W,h:H}
}
export function buildBodies(p,snaps,options){
  const list=[]
  let index=0
  for(const s of snaps){
    const {base,pose}=s,kind=bodyKind(base,options)
    if(kind==='off')continue
    const spec=options.bodies[base.id]||{},delay=kind==='dynamic'?Math.round((spec.delay??0)+options.stagger*index++):0
    list.push({...spec,id:base.id,x:pose.x+(kind==='dynamic'?spec.ox||0:0),y:pose.y+(kind==='dynamic'?spec.oy||0:0),angle:pose.angle,kind,...collider(s,spec),delay,stop:Math.min(base.end-options.frame,options.frames)})
  }
  return list
}
export function workerScene(p){
  return {width:p.width,height:p.height,fps:p.fps,bpm:p.bpm,beatOffset:p.beatOffset,frames:p.frames,layers:p.layers.map(l=>{
    if(l.type!=='model'&&l.type!=='shape'&&!l.board)return l
    const {path,sculpt,paint,meshData,board,...rest}=l
    return rest
  })}
}

