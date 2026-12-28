import React,{useLayoutEffect,useRef} from 'react'
import {primitiveMesh} from './models.mjs'
import {dimensionsFor} from './model-primitives.mjs'
import {pos,rotate,unit,dot,clamp} from './math.mjs'
import {faceIds,vertex} from './mesh-pick.mjs'

const swatches=new Map()
function miniature(kind){
  const s=dimensionsFor(kind)
  const model=primitiveMesh(kind,{w:420,h:420,d:420,...s,seg:kind==='star'?5:kind==='diamond'?9:24,rings:12,bevelSteps:2})
  const part=model.parts[0],tilt=['star','torus','plane'].includes(kind)?[17,-21,-8]:[19,31,0],m=rotate(...tilt)
  const tris=[],key=unit([-.6,-.85,-.53])
  let loX=Infinity,loY=Infinity,hiX=-Infinity,hiY=-Infinity
  for(let i=0;i<part.indices.length/3;i++){
    const ids=faceIds(part,i)
    const points=ids.map(v=>pos(m,...vertex(part,v)))
    const normals=ids.map(v=>pos(m,...part.normals.subarray(v*3,v*3+3),0))
    const n=unit([0,1,2].map(j=>normals[0][j]+normals[1][j]+normals[2][j]))
    if(n[2]>.07)continue
    for(const [x,y] of points){
      loX=Math.min(loX,x);loY=Math.min(loY,y);hiX=Math.max(hiX,x);hiY=Math.max(hiY,y)
    }
    const value=clamp(Math.round(115+dot(key,n)*118+Math.pow(1-Math.abs(n[2]),3)*65),48,245)
    tris.push({points,value,z:points.reduce((s,p)=>s+p[2],0)})
  }
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=112
  const g=canvas.getContext('2d'),k=99/Math.max(1,hiX-loX,hiY-loY)
  g.translate(56,56);g.scale(k,k);g.translate(-(loX+hiX)*.5,-(loY+hiY)*.5)
  g.lineJoin='round';g.lineWidth=.95/k
  for(const {points,value:v} of tris.sort((a,b)=>b.z-a.z)){
    g.fillStyle=g.strokeStyle='rgb('+v+','+v+','+Math.min(255,v+2)+')'
    g.beginPath();g.moveTo(points[0][0],points[0][1]);g.lineTo(points[1][0],points[1][1]);g.lineTo(points[2][0],points[2][1]);g.closePath();g.stroke();g.fill()
  }
  swatches.set(kind,canvas)
  return canvas
}
export function ShapeSwatch({kind}){
  const ref=useRef()
  useLayoutEffect(()=>{
    const g=ref.current.getContext('2d')
    g.clearRect(0,0,112,112)
    g.drawImage(swatches.get(kind)||miniature(kind),0,0)
  },[kind])
  return <canvas width="112" height="112" ref={ref} aria-hidden="true"/>
}
