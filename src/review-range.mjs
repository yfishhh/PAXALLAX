import {beatIndex} from './beat-marks.mjs'
import {rangesOf,previousContains} from './preview-impact.mjs'

const clamp=(v,a,b)=>Math.max(a,Math.min(v,b))
const sorted=values=>[...new Set(values)].sort((a,b)=>a-b)
const distance=(a,b,x)=>Math.abs(x-clamp(x,a,b-1))
const nearest=(values,x)=>values.reduce((best,k)=>best==null||Math.abs(k-x)<Math.abs(best-x)?k:best,null)
const valid=(v,fps)=>v>=Math.max(1,fps*.14)&&v<=fps*1.65
const lower=(v,x)=>{let i=0,j=v.length;while(i<j){const m=(i+j)>>1;if(v[m]<x)i=m+1;else j=m}return i}
export const reviewModes={auto:'自动',two:'两拍',four:'四拍',keys:'相邻关键帧',fixed:'固定时长',manual:'手动范围'}
export const compareModes={before:'修改前',current:'当前',split:'分屏',alternate:'前后交替'}
export function reviewBounds(s){
  const a=clamp(s.workStart||0,0,s.p.frames-1)
  return [a,clamp(s.workEnd??s.p.frames,a+1,s.p.frames)]
}
function rhythm(p,track,at,explicit){
  const fps=p.fps,owners=beatIndex(p)
  const hand=(p.markers||[]).filter(f=>!owners?.has(f))
  const tracks=(p.beatTracks||[]).filter(t=>!track||t.id===track)
  const accents=sorted(tracks.flatMap(t=>t.accents))
  const handSorted=sorted(hand)
  const automatic=sorted([...tracks.flatMap(t=>t.beats),...accents]).filter(f=>{
    const i=lower(handSorted,f)
    return ![handSorted[i-1],handSorted[i]].some(k=>Math.abs(k-f)<Math.max(1,fps*.14))
  })
  const points=sorted([...automatic,...handSorted])
  const audio=p.layers.some(l=>(l.type==='audio'||l.type==='video'&&p.assets?.find(a=>a.id===l.asset)?.hasAudio)&&(!track||l.id===track)&&!l.muted&&l.start<=at&&at<l.end)
  const bpmStep=fps*60/p.bpm
  const base=valid(bpmStep,fps)?bpmStep:fps*.5
  const pos=lower(points,at)
  const local=points.slice(Math.max(0,pos-5),pos+6)
  const deltas=local.slice(1).map((v,i)=>v-local[i]).filter(n=>valid(n,fps)).sort((a,b)=>a-b)
  const median=deltas.length?deltas[Math.floor(deltas.length/2)]:base
  const near=nearest(local,at)
  const close=near!=null&&Math.abs(near-at)<=median*1.55
  if(!explicit&&!audio&&!(close&&(tracks.length||deltas.length)))return null
  if(!close){
    if(!valid(bpmStep,fps))return null
    const center=(p.beatOffset||0)+Math.round((at-(p.beatOffset||0))/base)*base
    return {center,point:n=>Math.round(center+n*base),pad:()=>Math.round(base),source:'节拍网格'}
  }
  const manual=nearest(handSorted,at),strong=nearest(accents.filter(x=>local.includes(x)),at)
  const center=manual!=null&&Math.abs(manual-at)<=median*.52?manual:strong!=null&&Math.abs(strong-at)<=median*.75?strong:near
  // Walk real beat positions rather than multiplying the latest interval.
  // Fill only clearly missing beats, never flatten a changing tempo.
  const step=(x,dir)=>{
    const i=dir===1?lower(points,x+1):lower(points,x)-1
    const d=dir*(points[i]-x)
    return valid(d,fps)&&d<=1.8*median?points[i]:x+dir*median
  }
  const point=n=>{
    let result=center
    for(let i=0;i<Math.abs(n);i++)result=step(result,Math.sign(n))
    return Math.round(result)
  }
  const pad=(edge,dir)=>{
    const k=nearest(points,edge)
    return k==null||Math.abs(edge-k)>median*1.6?Math.round(median):Math.round(Math.abs(k-step(k,dir)))
  }
  return {point,pad,center,source:center===manual?'手动标记':center===strong?'重拍':'鼓点'}
}
function keysOrCuts(p,at,selected,ids,onlyKeys){
  const active=p.layers.filter(l=>l.type!=='audio'&&!l.hidden)
  const preferred=active.filter(l=>ids?.length?ids.includes(l.id):l.id===selected)
  const around=values=>{
    let left=-Infinity,right=Infinity
    for(const f of values){
      if(f<at&&f>left)left=f
      if(f>at&&f<right)right=f
    }
    if(Number.isFinite(left)&&Number.isFinite(right))return [Math.max(left,at-p.fps),Math.min(right,at+p.fps)]
  }
  for(const layers of preferred.length?[preferred,active]:[active]){
    const keys=around(layers.flatMap(l=>Object.values(l.k||{}).flatMap(t=>t.map(k=>k.f))))
    if(keys)return {span:keys,reason:'相邻关键帧'}
  }
  if(!onlyKeys)for(const layers of preferred.length?[preferred,active]:[active]){
    const cuts=around(layers.flatMap(l=>[l.start,l.end]))
    if(cuts)return {span:cuts,reason:'相邻剪点'}
  }
  return {span:[at-p.fps/2,at+p.fps/2],reason:'附近 1 秒'}
}
// Pure transport plan. Work area, project markers and undo snapshots are never mutated.
export function planReview(request){
  const {p,frame=0,ranges=[],changed=[],mode='auto',manual,selected,track='',seconds=1,expanded=false}=request
  const [a,b]=reviewBounds(request)
  const outside=frame<a||frame>=b
  const head=outside?a:frame
  const edits=rangesOf(ranges.map(([x,y])=>[Math.max(a,x),Math.min(y,b)]),b)
  const queue=edits.map((_,i)=>i).sort((i,j)=>distance(...edits[i],head)-distance(...edits[j],head))
  const index=queue.length?clamp(request.index??0,0,queue.length-1):0
  const region=edits[queue[index]]
  const at=outside&&!index?a:region?clamp(head,region[0],region[1]-1):head
  const beat=rhythm(p,track,at,mode==='two'||mode==='four')
  let span,reason
  if(expanded&&region){
    const [x,y]=region
    span=[x-(beat?.pad(x,-1)??p.fps/2),y+(beat?.pad(y,1)??p.fps/2)]
    reason='完整改动'
  }else if(mode==='manual'&&manual?.length===2&&manual.every(Number.isFinite)){
    span=manual;reason='手动范围'
  }else if(mode==='fixed'){
    const n=Math.max(1,Math.round(p.fps*clamp(+seconds||1,1/p.fps,600)))
    span=[at-Math.floor(n/2),at+Math.ceil(n/2)]
    reason='固定时长'
  }else if(beat&&mode!=='keys'){
    const n=mode==='four'?2:1
    span=[beat.point(-n),beat.point(n)]
    reason=beat.source+' · '+(n*2)+' 拍'
  }else ({span,reason}=keysOrCuts(p,at,selected,changed,mode==='keys'))
  const start=clamp(Math.round(span[0]),a,b-1)
  const end=clamp(Math.round(span[1]),start+1,b)
  return {start,end,at:mode==='manual'&&!expanded?clamp(at,start,end-1):at,index,total:queue.length,region,reason,outside:outside&&mode!=='manual',expanded:!!(expanded&&region),mode}
}
export function continuousWindow(s,cache){
  const [a,b]=s.review?[s.review.start,s.review.end]:reviewBounds(s)
  const f=s.frame<a||s.frame>=b?a:s.frame,loop=!!s.review||s.loop
  let count=cache.ready(s.p,f,a,b,loop)
  if(s.review?.mode&&s.review.mode!=='current')count=Math.min(count,cache.beforeReady(f,a,b,loop))
  const gap=count>=(loop?b-a:b-f)?null:a+(f-a+count)%(b-a)
  return {a,b,f,count,gap,seconds:count/s.p.fps}
}

export function transportBounds(s){
  return s.review?[s.review.start,s.review.end]:reviewBounds(s)
}
export const compareActive=s=>!!s.review&&s.review.mode!=='current'
export const hasPicture=p=>p.layers.some(l=>!l.hidden&&!['audio','null','camera','light'].includes(l.type))
export function comparisonLimit(cache,plan){
  const a=cache.previous
  if(!cache.compare)return {disabled:'请先在预览缓存中开启修改前画面'}
  if(!a)return {disabled:'还没有可比较的视觉修改'}
  if(a.diff.unavailable||a.diff.format)return {disabled:'修改前画面不可用，原素材或规格已改变'}
  if(a.diff.unstable&&!cache.beforeAt(plan.at))return {disabled:'修改前的模拟帧未保留'}
  if(!previousContains(a,plan.at??plan.start))return {disabled:'修改前画面不包含这个时间码'}
  const bytes=cache.w*cache.h*4
  const cap=Math.floor(cache.limit*.2/Math.max(1,bytes))
  let diff=0
  for(const [x,y] of a.diff.ranges)diff+=Math.max(0,Math.min(plan.end,y)-Math.max(plan.start,x))
  if(!cap&&diff)return {disabled:'修改前画面容量不足，请降低预览精度'}
  if(a.diff.audio||a.diff.retimed||plan.end>a.doc.frames)return {still:'声音或时间映射已改变，仅比较同时间码的静帧'}
  if(diff>cap||plan.end-plan.start+diff>cache.capacity()){
    return {still:'当前容量仅适合静帧比较，可缩短范围或降低预览精度',cap}
  }
  return {cap}
}
