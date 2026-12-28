// Allow odd and very narrow compositions. Codec padding belongs to output only.
export const MAX_EDGE=8192, MAX_PIXELS=33554432
export function sizeError(w,h){
  if(![w,h].every(x=>Number.isInteger(x)&&x>=1&&x<=MAX_EDGE))return '宽高可分别输入 1 到 8192 的整数。'
  if(w*h>MAX_PIXELS)return '总像素超过 3355 万，请缩小一边。支持 7680 × 4320。'
  return ''
}
export function aspect(w,h){
  if(!w||!h||sizeError(w,h))return ''
  let a=w,b=h
  while(b){[a,b]=[b,a%b]}
  return w/a+'∶'+h/a
}
export const builtInSizes=[
  [1920,1080,'横屏'],[1080,1920,'竖屏'],[1080,1080,'方形'],[1280,720,'高清'],[1080,1350,'人像'],
  [1920,800,'宽银幕'],[2560,1440,'QHD'],[3840,2160,'UHD'],[4096,2160,'DCI 4K'],[7680,4320,'8K']
]
const db='pax-resolution-presets-v1'
function clean(value){
  if(!Array.isArray(value))return []
  const out=[],seen=new Set()
  for(const v of value){
    if(!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>42||sizeError(v.w,v.h))continue
    const key=v.name.trim().toLowerCase()
    if(seen.has(key))continue
    out.push({w:v.w,h:v.h,name:v.name.trim()});seen.add(key)
  }
  return out
}
export function loadSizes(){
  try{return clean(JSON.parse(localStorage.getItem(db)||'[]'))}catch{return []}
}
export function writeSizes(items){
  const out=clean(items)
  localStorage.setItem(db,JSON.stringify(out))
  return out
}
export function pixelsAt(p,q,format){
  const step=format==='mp4'?2:1
  const round=v=>Math.max(step,Math.round(v*q/step)*step)
  return [round(p.width),round(p.height)]
}
// One physical image rectangle for both WebGL presentation (flipped Y) and
// native RGBA readback. Keep coordinates integral for crisp 1:1 edges.
export function outputRect(p,w,h,fit){
  if(!fit||fit==='stretch'||p.width*h===p.height*w)return null
  const k=(fit==='fill'?Math.max:Math.min)(w/p.width,h/p.height)
  const a=Math.max(1,Math.round(p.width*k)),b=Math.max(1,Math.round(p.height*k))
  if(w===a&&h===b)return null
  const x=Math.floor((w-a)/2),y=Math.floor((h-b)/2)
  return {x,y,w:a,h:b}
}

// A cover crop must retain the pixels that would have been visible had the
// entire (wider/taller) image been rendered. Bound that scratch surface for
// thin banners and oversampled frames without changing the destination.
export function outputGeometry(p,w,h,fit,aa=false){
  const rect=outputRect(p,w,h,fit),ss=aa?2:1
  let width=(rect?.w??w)*ss,height=(rect?.h??h)*ss
  if(rect&&fit==='fill'){
    const cap=aa?4096:MAX_EDGE,budget=aa?8388608:MAX_PIXELS
    const scale=Math.min(1,cap/Math.max(width,height),Math.sqrt(budget/(width*height)))
    if(scale<1){
      width=Math.max(1,Math.floor(width*scale))
      height=Math.max(1,Math.floor(height*scale))
    }
  }
  return {outputRect:rect,width,height,displayWidth:w,displayHeight:h}
}
