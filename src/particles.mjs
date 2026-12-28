import {clamp,pos} from './math.mjs'

import {particlesAt,spreadOf,measure} from './particle-field.mjs'
export {particlesAt,spreadOf}
export const volume=l=>l.type==='particles'&&l.three&&!(l.legacyPlane&&l.spreadZ===0&&!l.k.spread&&l.w===l.spreadX&&l.h===l.spreadY)

export function projectParticles(scene,l){
  const {p,f}=scene,{mat,zoom}=scene.info(l)
  const scale=Math.sqrt(Math.hypot(...mat.slice(0,3))*Math.hypot(...mat.slice(4,7)))
  const dots=[]
  for(const point of particlesAt(l,((l._pictureFrame??f)-l.origin)/p.fps,p,l._pictureFrame??f)){
    const [x,y,z]=pos(mat,point.x,point.y,point.z)
    if(z<=.5||point.r<=0)continue
    const factor=zoom/(scene.ortho||z),cx=p.width*.5+x*factor,cy=p.height*.5+y*factor
    const radius=point.r*scale*factor
    const blur=Math.min(200,Math.abs(1-scene.focus/z)*scene.aperture*.5)
    const extent=radius*(measure[point.shape]+clamp(l.pGlow||0,0,100)*.027)+blur+3
    let tailX=0,tailY=0
    if(point.dx||point.dy||point.dz){
      const [tx,ty,tz]=pos(mat,point.x-point.dx,point.y-point.dy,point.z-point.dz)
      const k=zoom/(scene.ortho||Math.max(tz,.5))
      tailX=clamp(tx*k-x*factor,-p.width,p.width)
      tailY=clamp(ty*k-y*factor,-p.height,p.height)
    }
    if(cx+extent+Math.max(0,tailX)<0||cy+extent+Math.max(0,tailY)<0||cx-extent+Math.min(0,tailX)>p.width||cy-extent+Math.min(0,tailY)>p.height)continue
    dots.push({...point,cx,cy,depth:z,radius,blur,tailX,tailY})
  }
  return dots.sort((a,b)=>b.depth-a.depth)
}
export function particleHit(scene,l,x,y,tolerance=2){
  const dots=projectParticles(scene,l)
  for(let i=dots.length-1;i>=0;i--){
    const q=dots[i]
    const dx=x-q.cx,dy=y-q.cy,t=clamp((dx*q.tailX+dy*q.tailY)/(q.tailX**2+q.tailY**2||1),0,1)
    if(q.alpha>.001&&Math.hypot(dx-t*q.tailX,dy-t*q.tailY)<q.radius*(q.shape===1?1.2:measure[q.shape])+tolerance)return q
  }
}

// Split clouds at ordinary 3D surfaces. Compare each sprite with the
// surface depth on its own viewing ray, including tilted planes. A 2D
// layer or adjustment remains a deliberate compositing boundary.
export function renderStack(scene){
  const {order,p}=scene
  if(!order.some(volume))return order
  const out=[]
  for(let i=0;i<order.length;){
    if(!order[i].three){out.push(order[i++]);continue}
    const planes=[],clouds=[]
    while(i<order.length&&order[i].three){
      const l=order[i++]
      if(volume(l))clouds.push(l)
      else planes.push({l,iz:scene.info(l).inverseDepth})
    }
    const gaps=Array.from({length:planes.length+1},()=>[])
    for(const l of clouds){
      const batches=new Map()
      for(const dot of projectParticles(l.motionBlur!==true&&scene.reference||scene,l)){
        const x=dot.cx/p.width-.5,y=dot.cy/p.height-.5
        let j=0
        for(const {iz} of planes){
          if(iz[0]*x+iz[1]*y+iz[2]<=1/dot.depth)break
          j++
        }
        if(!batches.has(j))batches.set(j,[])
        batches.get(j).push(dot)
      }
      for(const [j,dots] of batches)gaps[j].push({...l,dots})
    }
    for(let j=0;j<gaps.length;j++){
      out.push(...gaps[j])
      if(planes[j])out.push(planes[j].l)
    }
  }
  return out
}
