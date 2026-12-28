// Preserve measurements separately from editable correction keys. One float32
// row stores the camera motion, homography and local displacement grid, never
// video frames. A changed clip, transform, time range or solve invalidates reuse.
import {clamp} from './math.mjs'
const stride=90,maxFrames=1801
const names=['f','tx','ty','rot','s','gx','gy','sh','sw','rms']
const pick=(value,values,base=values[0])=>values.includes(value)?value:base
const finite=(v,fallback,low,high)=>Number.isFinite(v)?clamp(v,low,high):fallback
export function stabOptions(source){
  const r=source||{}
  return {
    result:pick(r.result,['smooth','noMotion']),method:pick(r.method,['position','psr','perspective','subspace'],'psr'),
    strength:finite(r.strength,60,0,200),framing:pick(r.framing,['autoScale','synthesize','crop','stabilizeOnly']),
    cropBalance:finite(r.cropBalance,100,0,100),maxScale:finite(r.maxScale,180,100,300),
    additionalScale:finite(r.additionalScale,100,50,200),rollingShutter:finite(r.rollingShutter,0,0,100),
    envelopeCrop:r.envelopeCrop===true,invert:r.invert===true,detailed:r.detailed===true,
    refIndex:Math.round(finite(r.refIndex,0,0,1800)),
    shotType:pick(r.shotType,['fixed','custom','estimate','variable']),focalMm:finite(r.focalMm,35,10,300),
    exclude:Array.isArray(r.exclude)?r.exclude.slice(0,24).filter(a=>Array.isArray(a)&&a.length===4&&a.every(n=>Number.isFinite(n)&&n>=0&&n<=1)):[]
  }
}
function pack(samples){
  const data=new Float32Array(samples.length*stride)
  samples.forEach((s,i)=>{
    const base=i*stride
    names.forEach((key,k)=>data[base+k]=s[key]||0)
    data[base+10]=(s.valid?1:0)|(s.cut?2:0)|(s.H?.length===9?4:0)|(s.field?.length===70?8:0)
    if(data[base+10]&4)data.set(s.H,base+11)
    if(data[base+10]&8)data.set(s.field,base+20)
  })
  const bytes=new Uint8Array(data.buffer)
  let encoded=''
  for(let i=0;i<bytes.length;i+=8192)encoded+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(encoded)
}
export function motionRecipe(analysis,options,source,origin){
  const {samples,cacheKey,stats,analysisSize,start,end}=analysis
  const settings=stabOptions(options)
  const result={version:1,sourceId:source.id,origin,start,end,method:settings.method,settings}
  if(!cacheKey||cacheKey.length>100000||!samples?.length||samples.length>maxFrames)return result
  return {...result,signature:cacheKey,stats,w:analysisSize.w,h:analysisSize.h,series:pack(samples)}
}
export function savedMotion(recipe,cacheKey,p,start,end){
  try{
    const {version,signature,w,h,series,stats}=recipe||{}
    if(version!==1||!cacheKey||signature!==cacheKey||typeof series!=='string'||!series||series.length>maxFrames*stride*4/3*4)return null
    if(![w,h].every(n=>Number.isInteger(n)&&n>=24&&n<=1024)||!stats)return null
    if(!['avgPoints','avgInliers','solveError','step'].every(k=>Number.isFinite(stats[k])))return null
    const bytes=Uint8Array.from(atob(series),ch=>ch.charCodeAt(0))
    const values=new Float32Array(bytes.buffer),n=values.length/stride
    if(!Number.isInteger(n)||n<2||n>maxFrames||!values.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e8))return null
    const samples=[],cuts=[]
    for(let i=0;i<n;i++){
      const base=i*stride,flags=values[base+10],s={valid:!!(flags&1),cut:!!(flags&2)}
      names.forEach((k,j)=>s[k]=values[base+j])
      if(!Number.isInteger(s.f)||s.f<start||s.f>end||(i&&s.f<=samples[i-1].f)||s.s<=0)return null
      if(flags&4)s.H=Array.from(values.subarray(base+11,base+20))
      if(flags&8)s.field=Array.from(values.subarray(base+20,base+90))
      if(s.cut)cuts.push(i)
      samples.push(s)
    }
    if(samples[0].f!==start||samples.at(-1).f!==end)return null
    return {saved:true,cacheKey,start,end,stats:{...stats,frames:end-start+1,samples:n},cuts,samples,
      frameNumbers:samples.map(s=>s.f),analysisSize:{w,h,scaleX:w/p.width,scaleY:h/p.height}}
  }catch{return null}
}
export function editStabilizer(p,host,fx){
  if(fx.type!=='stabilizer'||!fx.analysis)return null
  const recipe=fx.analysis
  const source=host.type==='video'?host:p.layers.find(l=>l.type==='video'&&l.id===recipe.sourceId)
  if(!source)return null
  const offset=Number.isFinite(recipe.origin)?host.origin-recipe.origin:0
  const start=Math.max(0,host.start,source.start),end=Math.min(p.frames,host.end,source.end)-1
  if(end<=start)return null
  const from=clamp(Number.isInteger(recipe.start)?recipe.start+offset:start,start,end-1)
  const to=clamp(Number.isInteger(recipe.end)?recipe.end+offset:end,from+1,end)
  return {layerId:source.id,hostId:host.id,fxId:fx.id,mode:'stabilize',recipe,from,to,low:start,high:end}
}

