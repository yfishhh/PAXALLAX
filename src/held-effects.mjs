// These passes use only the current input, constants, composition coordinates
// and the parameters on the layer. Unknown and time-dependent passes must
// render normally even if their parameter tracks appear static.
const constant=new Set([
  'color','tint','mono','invert','fill','threshold','edge','zoom','blur','glow',
  'shadow','vignette','scan','pixel','halftone','mirror','chroma','streak','poster',
  'lens','curves','exposure','hsl','splitTone','prism','bloom','spinBlur','sharpen',
  'deepGlow','levels','vibrance','liftGain','colorBalance','channelShift','filmic',
  'falseColor','posterizeChannel','whiteBalance','opticalComp','screenKey'
])
export function stillCost(l){
  if(l.three||l.parent||l.motionBlur||l.board||l.depthMap||l.planePin?.enabled||l.surfaceTrack||
    l.matteSource||l.masks?.length||l.mask&&l.mask!=='none'||l.grade?.grain>0||
    l.puppet||l.physics&&l.physics!=='off'||l.musicDrive||l.reactive&&l.reactive!=='none'||
    Object.keys(l.k||{}).length||Object.values(l.expr||{}).some(Boolean))return -1
  if(l.type==='text'){
    if(l.anim!=='none'||l.out!=='none'||l.lyricTime?.length)return -1
  }else if(!['shape','adjust','image'].includes(l.type))return -1
  let passes=0
  for(const fx of l.fx||[]){
    if(!fx.enabled)continue
    if(!constant.has(fx.type)||fx.field)return -1
    passes+=fx.type==='deepGlow'?8:['blur','glow','bloom','spinBlur'].includes(fx.type)?3:1
  }
  return passes
}

// One GPU surface, never a cache of timestamps. A bottom run includes its
// own blending and adjustment layers. A single upper layer is saved before
// blending so footage moving underneath it is still composited every frame.
export function stillPlan(stack,input){
  let from=stack.length,cost=0,single=null,best=0
  const sources=[]
  for(let i=stack.length-1;i>=0;i--){
    const l=stack[i]
    let passes=stillCost(l),source
    if(passes>=0&&l.type==='image'){
      source=input?.(l)
      if(!source)passes=-1
    }
    if(passes<0)continue
    if(from===i+1){
      from=i
      cost+=passes
      if(source)sources.push(source)
    }else if(l.type!=='adjust'&&passes>best){
      best=passes;single={layer:l,source}
    }
  }
  if(best>cost&&best>=3)return {one:single.layer,items:[single.layer],sources:[single.source]}
  return cost>=3?{from,items:stack.slice(from),sources}:null
}
export function sameStill(a,b){
  return !!a&&!!b&&a.one===b.one&&a.items.length===b.items.length&&a.items.every((v,i)=>v===b.items[i])&&
    a.sources.length===b.sources.length&&a.sources.every((v,i)=>v===b.sources[i])
}
