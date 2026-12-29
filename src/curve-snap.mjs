// Scale a snap in rendered pixels but never let one reference cover the other.
// A remote spike can compress zero and the local linear slope into a single pixel.
export function curveMagnet(unitsPerPx,plotHeight){
  const step=Math.max(1e-12,Math.abs(unitsPerPx))
  const reach=plotHeight<130?3.5:6
  let held=''
  return (v,flat,line,{enabled=true,forceFlat=false,keep=false}={})=>{
    if(forceFlat){held='flat';return {value:flat,kind:held}}
    if(!enabled||!Number.isFinite(v)||!Number.isFinite(flat)||!Number.isFinite(line)){
      held='';return {value:v,kind:held}
    }
    const d0=Math.abs(v-flat)/step,d1=Math.abs(v-line)/step,gap=Math.abs(line-flat)/step
    const target=d0<=d1?'flat':'line',distance=Math.min(d0,d1)
    // Preserve the exact original speed on purely horizontal drags. In
    // particular, never substitute an almost coincident average for zero.
    const radius=keep?1e-7:gap<1e-7?2:Math.min(reach,Math.max(.54,gap*.29))
    const limit=held===target&&!keep?(gap<1e-7?2.7:Math.min(radius*1.32,Math.max(.54,gap*.44))):radius
    held=distance<=limit?target:''
    return {value:held?(held==='flat'?flat:line):v,kind:held}
  }
}

// Accumulate deltas instead of rescaling the complete gesture on Alt down/up.
export function curveDistance(){
  let last=0,total=0
  return (y,fine)=>{
    total+=(y-last)*(fine?.1:1)
    last=y
    return total
  }
}

// Transparent SVG hit areas overlap on crowded tracks. Resolve a click
// against the visible centers, not the paint order of 16 px hit circles.
export function nearestControl(dots,arms,x,y,sy,context=false){
  let best=8.01,target
  for(const d of dots){
    const dx=x-d.x
    if(Math.abs(dx)>best)continue
    const dist=Math.hypot(dx,y-sy(d.v))
    if(dist>(d.dim?5:8)||dist>best)continue
    best=dist;target={dot:d}
  }
  if(!context)for(const a of arms){
    const dx=x-a.x
    if(Math.abs(dx)>best)continue
    const dist=Math.hypot(dx,y-sy(a.v))
    if(dist>8||dist>=best)continue
    best=dist;target={arm:a}
  }
  return target
}
