import {requestMotion} from './motion-fields.mjs'
import {native} from './bridge.mjs'
import {evaluate,value} from './keyframes.mjs'
import {flowActive,slowOf,sourcePick} from './retime.mjs'
import {videoStamp,matchesStamp} from './plate-clock.mjs'
import {clamp} from './math.mjs'

// A paused second decoder supplies the real adjacent video sample. Never read
// the last displayed composition frame: scrubs, reverse and export must agree.
const pairs=new WeakMap()
function decoder(source,notify){
  const v=document.createElement('video')
  v.preload='metadata';v.muted=true;v.playsInline=true;v.crossOrigin='anonymous'
  v.addEventListener('loadeddata',notify)
  v.addEventListener('seeked',notify)
  v.addEventListener('error',notify)
  v.src=source
  return {el:v,notify,source}
}
function close(reader){
  const {el:v,notify}=reader
  for(const e of ['loadeddata','seeked','error'])v.removeEventListener(e,notify)
  v.pause();v.removeAttribute('src');v.load()
}
function dropOuter(pair){
  for(const reader of pair.outer||[])if(reader)close(reader)
  pair.outer=null
}
export function releasePair(el){
  const pair=pairs.get(el)
  if(!pair)return
  dropOuter(pair);close(pair);pairs.delete(el)
}
function targetOf(el,seconds,fps){
  const stamp=videoStamp(el),step=stamp?.[1]?stamp[1]/1e6:1/(fps||30)
  const pts=stamp?stamp[0]/1e6:Math.floor((seconds+.0005)/step)*step
  const reverse=pts+step>=el.duration-.0007
  const aim=reverse?Math.max(0,pts-Math.min(.001,step*.15)):pts+step+.00035
  return {step,pts,reverse,aim:Math.min(aim,el.duration-.0002),seconds}
}
// Interpolation strength, quality, contour protection and subject protection
// are animated in the SOURCE composition, even on a time-remapped instance.
export function flowOptions(l,at,p,interval=0){
  const slow=slowOf(l)
  if(!slow?.enabled||sourcePick(l,l.sampleLocalFrame??at))return {quality:0,extended:false}
  let evaluated
  if(at!=null&&l.expr&&[1,4,5,6].some(i=>l.expr[slow.id+'_'+i])){
    let doc=p
    const path=l.id.split('/'),id=path.pop()
    for(const key of path){
      const ref=doc?.layers.find(o=>o.id===key)
      const child=p?.comps?.[ref?.compId]
      if(child)doc={...child,assets:p.assets,comps:p.comps}
    }
    const index=doc?.layers.findIndex(o=>o.id===id)??-1
    evaluated=evaluate(doc?.layers[index]||l,at,at,doc,index+1)
  }
  const parameter=(i,fallback)=>{
    const key=slow.id+'_'+i
    return (evaluated?evaluated[key]:at!=null&&l.k?.[key]?.length?value(l,key,at):l[key])??fallback
  }
  const q=parameter(4,100)>0?Math.round(parameter(5,2)):0
  const quality=q>=2&&parameter(6,100)>0?q:0
  // At lower source rates the displacement between exposures can hide a
  // subject completely. Look to both sides even on the normal desktop preset.
  const context=q>=3||native&&quality>=2&&interval>=.01999
  return {quality,extended:context&&parameter(1,82)>0}
}
export function schedulePair(el,l,seconds,fps,notify,at,p){
  if(!flowActive(l)){releasePair(el);return}
  let pair=pairs.get(el)
  if(pair&&pair.source!==el.src){releasePair(el);pair=null}
  if(!pair){
    pair=decoder(el.src,notify)
    pairs.set(el,pair)
  }
  if(el.seeking||el.readyState<2){pair.detail=null;pair.quality=0;return pair}
  const sample=targetOf(el,seconds,fps),{quality:enhance,extended}=flowOptions(l,at,p,sample.step)
  if(pair.seconds!==seconds||pair.pts!==sample.pts||pair.quality!==enhance)pair.detail=null
  Object.assign(pair,sample,{quality:enhance})
  position(pair)
  if(!extended){if(pair.outer)dropOuter(pair);return pair}
  const {pts,step,reverse}=pair
  pair.outer??=[null,null]
  const active=!reverse&&seconds>pts+step*.0001&&seconds<pts+step*.9999
  const next=pts+2*step+.00035
  const times=[pts>.0007?pts-Math.min(.001,step*.15):null,next<el.duration-.0002?next:null]
  for(let i=0;i<2;i++){
    const aim=active?times[i]:null
    if(aim==null){if(pair.outer[i])pair.outer[i].aim=null;continue}
    const reader=pair.outer[i]??=decoder(el.src,notify)
    reader.aim=aim;position(reader)
  }
  return pair
}
function position(reader){
  const v=reader.el
  if(reader.aim!=null&&!reader.disabled&&!v.error&&v.readyState>=1&&!v.seeking&&Math.abs(v.currentTime-reader.aim)>.0001&&!matchesStamp(videoStamp(v),reader.aim))v.currentTime=reader.aim
}
function ready(reader){
  const v=reader.el
  return v.readyState>=2&&!v.seeking&&(Math.abs(v.currentTime-reader.aim)<.00015||matchesStamp(videoStamp(v),reader.aim))
}
async function decode(reader,wait,signal,optional){
  if(!reader||reader.aim==null||reader.disabled)return
  const v=reader.el,timeout=optional?4500:18000
  if(optional&&v.error)return
  try{
    if(v.readyState<1)await wait(v,'loadedmetadata',timeout,signal)
    if(v.seeking)await wait(v,'seeked',timeout,signal)
    position(reader)
    if(v.seeking)await wait(v,'seeked',timeout,signal)
    if(v.readyState<2)await wait(v,'loadeddata',timeout,signal)
    if(optional&&!ready(reader))reader.disabled=true
  }catch(err){
    if(!optional||signal?.aborted||err.name==='AbortError')throw err
    reader.disabled=true
  }
}
export async function seekPair(el,l,seconds,fps,notify,wait,signal,at,p){
  const pair=schedulePair(el,l,seconds,fps,notify,at,p)
  if(!pair)return
  await Promise.all([decode(pair,wait,signal,false),...(pair.outer||[]).map(r=>decode(r,wait,signal,true))])
  if(!decoded(el,pair))throw Error('无法解码相邻运动帧，检查源视频或关闭光流效果后重试')
  const view=flowPair(el,false)
  const work=pair.detail?.pending
  if(view&&work){
    if(!signal)await work
    else{
      signal.throwIfAborted()
      let cancel
      const abort=new Promise((_,reject)=>{cancel=()=>reject(signal.reason);signal.addEventListener('abort',cancel,{once:true})})
      try{await Promise.race([work,abort])}finally{signal.removeEventListener('abort',cancel)}
    }
  }
}
function decoded(el,pair){
  return !el.seeking&&el.readyState>=2&&Number.isFinite(pair.pts)&&ready(pair)&&(!pair.outer||pair.outer.every(r=>!r||r.disabled||r.aim==null||r.el.error||ready(r)))
}
export function pairReady(el){
  const pair=pairs.get(el)
  if(!pair)return true
  if(!decoded(el,pair))return false
  flowPair(el)
  return !pair.detail?.pending
}
export function flowPair(el,repaint=true){
  if(el?._frame)return el._pair
  const pair=pairs.get(el)
  if(!pair||!decoded(el,pair))return
  const {pts,seconds,step,reverse,el:v}=pair
  const stamp=videoStamp(v)
  const t=stamp?stamp[0]/1e6:pts+(reverse?-step:step)
  if(!(Math.abs(t-pts)>.00005))return
  const lo=Math.min(pts,t),hi=Math.max(pts,t)
  const outer=pair.outer?.map((r,i)=>{
    if(!r||r.aim==null||r.disabled||r.el.error||!ready(r))return null
    const actual=videoStamp(r.el)?.[0]/1e6
    const expected=i===0?lo-(hi-lo):hi+(hi-lo)
    return Math.abs(actual-expected)<.18*(hi-lo)?r.el:null
  })
  const view={a:reverse?v:el,b:reverse?el:v,outer,lo,hi,fraction:reverse?1:clamp((seconds-lo)/(hi-lo),0,1),reverse}
  if(!pair.quality||view.fraction<=.0001||view.fraction>=.9999)return view
  if(!pair.detail||pair.detail.hi!==hi||pair.detail.lo!==lo){
    const detail=pair.detail={lo,hi}
    const current=()=>pairs.get(el)===pair&&pair.detail===detail&&decoded(el,pair)&&el._nextTime==null
    const work=requestMotion(view,pair.quality,current)
    if(work?.field)detail.field=work.field
    else if(work?.promise)detail.pending=work.promise.then(field=>{
      detail.pending=null
      if(!current())return
      detail.field=field
      if(repaint)pair.notify()
    })
  }
  view.field=pair.detail.field
  return view
}
