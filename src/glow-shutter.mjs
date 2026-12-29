import {clamp} from './math.mjs'
import {specs,fxKey} from './catalog.mjs'
import {hasGrade} from './grade.mjs'

// An untinted white vector is premultiplied (a,a,a,a) at every sample,
// including its antialiased edges. The non-dispersive glow below is a
// sequence of independent per-channel kernels. Four poses can therefore
// use RGBA as four independent 8-bit lanes. No reduced-size blur, change
// to shutter positions, weights, intermediate rounding or layer order.
export function glowLane(l){
  if(l.type!=='shape'||l.fx?.length!==1||!l.fx[0].enabled||l.fx[0].type!=='deepGlow'||
    !/^#ffffff$/i.test(l.fill)||l.fillMode!=='solid'||l.stroke>0||l.board||l.shadowOnly||
    l.depthMap?.enabled||hasGrade(l)||l.masks?.length||l.matteSource||l.planePin?.enabled)return
  const fx=l.fx[0]
  const args=specs.deepGlow[2].map(([,v,min,max],i)=>clamp(l[fxKey(fx,i)]??v,min,max))
  // Below the threshold limit, the knee has finished before white.
  if(args[2]>89||args[4]||args[6])return
  return args
}

export function glowCandidate(p,scene,opts,w,h,n){
  if(n%4||opts.referencePath||opts.plate||opts.observerScene||scene.aperture||
    w*h>8388608||p.layers.some(l=>l.type==='light'))return
  const ids=scene.order.filter(l=>glowLane(l)).slice(0,w*h>4194304?1:3).map(l=>l.id)
  return ids.length?ids:null
}

export function drawGlowGroup(renderer,poses,id,slot){
  const gl=renderer.gl,items=[]
  let args
  for(const scene of poses){
    if(scene.aperture)return
    const l=scene.order.find(x=>x.id===id)
    if(!l)return
    const params=glowLane(l)
    if(!params||args&&args.some((x,i)=>x!==params[i]))return
    args=params
    items.push(l)
  }
  if(items.length!==4)return
  gl.disable(gl.DEPTH_TEST)
  gl.disable(gl.BLEND)
  if(renderer.lighting.lights?.length)renderer.lighting.overlays(poses[0])
  // All four poses target the same empty stage. Clear all four lanes
  // once, before enabling the individual channel write masks.
  renderer.target(2,true)
  try{
    for(let k=0;k<4;k++){
      gl.colorMask(k===0,k===1,k===2,k===3)
      if(renderer.renderLayerToStage(poses[k],{...items[k],fx:[]},2,3,true)!==2)return
    }
  }finally{gl.colorMask(true,true,true,true)}
  // The packed stage is retained only until four taps are composited.
  renderer.deepGlow(2,args,null,slot,true)
  return slot
}
