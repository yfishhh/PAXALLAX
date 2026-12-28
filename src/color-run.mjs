// Point operations do not spread coverage beyond the projected image quad.
// Blur, displacement, masks with filters, unknown and custom effects are
// deliberately left on the ordinary full-frame path.
export const pointColor=new Set([
  'color','tint','mono','invert','fill','threshold','vignette','scan','chroma','poster',
  'curves','exposure','hsl','splitTone','levels','vibrance','liftGain','colorBalance',
  'channelShift','filmic','falseColor','posterizeChannel','whiteBalance'
])
export function colorRegion(fx,info,box,w,h){
  if(fx.length<3||!fx.every(e=>pointColor.has(e.type)))return null
  const x=box.width/2,y=box.height/2
  let x0=w,y0=h,x1=0,y1=0
  for(const u of [-x,x])for(const v of [-y,y]){
    const [a,b,d]=info.project(u,v)
    if(d<1||!Number.isFinite(a+b+d)||Math.abs(a)+Math.abs(b)>1e6)return null
    x0=Math.min(x0,a);x1=Math.max(x1,a)
    y0=Math.min(y0,b);y1=Math.max(y1,b)
  }
  // Cover rasterization rounding and the texture clamp at each border.
  const margin=Math.ceil(Math.max(w,h)*.0002)+3
  x0=Math.max(0,Math.floor(x0)-margin);x1=Math.min(w,Math.ceil(x1)+margin)
  y0=Math.max(0,Math.floor(y0)-margin);y1=Math.min(h,Math.ceil(y1)+margin)
  if(x1<=x0||y1<=y0||(x1-x0)*(y1-y0)>w*h*.87)return null
  return [x0,y0,x1-x0,y1-y0]
}

// A program depends on the order of operations only. Color values, keyframes,
// masks, layer identity and the image size stay outside the shader source.
// At most 144 vec4s, below WebGL 2's 224 fragment uniform vector minimum.
export const maxColors=36
export function colorEnd(fx,start){
  if(start+1>=fx.length||!pointColor.has(fx[start].type)||!pointColor.has(fx[start+1].type))return start+1
  let end=start+2
  const limit=Math.min(fx.length,start+maxColors)
  while(end<limit&&pointColor.has(fx[end].type))end++
  // Do not strand a lone operation on the old, edge-clamped sampler.
  if(end===limit&&end<fx.length&&pointColor.has(fx[end].type)&&!pointColor.has(fx[end+1]?.type))end--
  return end
}
export function colorOrder(fx,start,end){
  let key=fx[start].type
  for(let i=start+1;i<end;i++)key+=','+fx[i].type
  return key
}
