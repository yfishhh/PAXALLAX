import {frameCache as cache} from './frame-cache.mjs'
import {get,patch,pause,seek,play,toast,breakGroup} from './state.mjs'
import {planReview,comparisonLimit,compareModes,continuousWindow,reviewBounds,hasPicture,compareActive} from './review-range.mjs'

export function reviewPlan(s=get(),options={}){
  const r=s.review
  const selection=s.reviewSelection?{rangeMode:'manual',manual:s.reviewSelection}:null
  const data={...s.reviewPrefs,...selection,...options}
  const mode=data.rangeMode||'auto'
  const delta=cache.comp===s.p?cache.change:null
  return planReview({...s,frame:r?.savedFrame??s.frame,ranges:delta?.ranges||[],changed:delta?.changed||[],
    selected:r?.selected??s.selected,track:data.track,seconds:data.seconds,mode,manual:data.manual,
    expanded:options.expanded??r?.expanded,index:options.index??r?.index})
}
export function exitReview(restore=true){
  const s=get(),r=s.review
  if(!r)return
  pause()
  patch({review:null,loop:r.savedLoop,frame:restore?r.savedFrame:s.frame,menu:null,reviewPopup:false,
    revealFrame:(s.revealFrame||0)+1})
}
function canReview(s){
  if(s.loading||s.home||s.working||s.modal)return false
  if(s.modeling||s.viewLayout!=='1'||s.view!=='camera'){
    toast('请切换到单视图的合成画面后回看')
    return false
  }
  return true
}
function activate(plan,mode='current',start=true,original=get().review){
  const s=get()
  if(!canReview(s))return
  const limit=mode!=='current'?comparisonLimit(cache,plan):{}
  if(limit.disabled){toast(limit.disabled);return}
  const isSingle=plan.end-plan.start<=1
  const anchor=original&&s.frame>=plan.start&&s.frame<plan.end?s.frame:plan.at
  const still=limit.still||''
  const frame=still?Math.max(plan.start,Math.min(anchor,plan.end-1)):start?plan.start:Math.max(plan.start,Math.min(s.frame,plan.end-1))
  const r={...plan,rangeMode:plan.mode,mode,savedFrame:original?.savedFrame??s.frame,savedLoop:original?.savedLoop??s.loop,
    selected:original?.selected??s.selected,pass:0,split:original?.split??.5,still,pending:null}
  pause();breakGroup()
  patch({review:r,frame,loop:true,keySel:null,menu:null,tool:'select',revealFrame:(s.revealFrame||0)+1})
  if(still)toast(still)
  else if(plan.outside&&!original)toast('在工作区开头回看')
  else if(hasPicture(s.p)&&cache.comp===s.p&&cache.capacity()<plan.end-plan.start)toast('当前容量可放 '+(cache.capacity()/s.p.fps).toFixed(2)+' 秒，可分段回看或降低预览精度')
  if(start&&!isSingle&&!still)play()
}
export function toggleReview(){
  if(get().review)return exitReview()
  activate(reviewPlan())
}
export function updateReviewPrefs(updates){
  const s=get()
  if(s.reviewSelection&&updates.rangeMode==='manual')patch({reviewSelection:updates.manual})
  else patch({reviewSelection:null,reviewPrefs:{...s.reviewPrefs,...updates}})
  if(s.review)activate(reviewPlan(get(),{expanded:false}),s.review.mode,false)
}
export function expandReview(){
  const s=get(),r=s.review
  const plan=reviewPlan(s,{expanded:!r?.expanded})
  if(!plan.total)return toast('本段没有可扩展的改动')
  if(r&&s.playing){
    const limit=r.mode!=='current'?comparisonLimit(cache,plan):{}
    if(limit.still||limit.disabled)return toast(limit.still||limit.disabled)
    patch({review:{...r,pending:r.pending?null:plan}})
    return
  }
  activate(plan,r?.mode,!r)
}
export function moveReview(step=1){
  const s=get(),r=s.review,plan=reviewPlan(s)
  if(plan.total<2)return toast('工作区内没有其他改动')
  const index=(plan.index+step+plan.total)%plan.total
  if(s.reviewSelection)patch({reviewSelection:null})
  const next=reviewPlan(s,{index,rangeMode:plan.mode==='manual'?'auto':plan.mode})
  activate(next,r?.mode,!r||s.playing)
  if(r&&!s.playing)seek(next.start,true,true)
}
export function chooseComparison(mode){
  const s=get(),r=s.review
  if(!(mode in compareModes))return
  const plan=r?{...r,mode:r.rangeMode}:reviewPlan(s)
  const start=mode==='alternate'||s.playing
  if(r&&mode===r.mode&&!r.still)return
  activate(plan,mode,start)
}
export function cycleComparison(){
  const mode=get().review?.mode??'current'
  const choices=['current','before','split','alternate']
  chooseComparison(choices[(choices.indexOf(mode)+1)%choices.length])
}
export function adjustReview(a,b){
  const s=get(),[lo,hi]=reviewBounds(s)
  const start=Math.min(hi-1,Math.max(lo,Math.round(a)))
  const end=Math.min(hi,Math.max(start+1,Math.round(b)))
  if(!Number.isFinite(start)||!Number.isFinite(end))return
  updateReviewPrefs({rangeMode:'manual',manual:[start,end]})
}
export function jumpGap(){
  const s=get(),{gap}=continuousWindow(s,cache)
  if(!hasPicture(s.p)&&!compareActive(s))return toast('没有需要等待的画面')
  pause()
  if(gap==null){toast('本段已可连播');return}
  seek(gap,true,true)
  retryPreview()
}
export function retryPreview(){
  const s=get(),resume=!!s.previewIssue
  cache.generation++
  cache.cancelLive()
  patch({revision:s.revision+1,reviewPopup:false})
  if(resume&&!s.playing)play()
}
export function retryLower(){
  const s=get()
  pause()
  if(s.nativeLive&&s.review)patch({review:{...s.review,previewScale:Math.max(.25,(s.review.previewScale??1)/2)}})
  else patch({quality:Math.max(.25,s.quality/2)})
  retryPreview()
}
export function skipBlocked(){
  const s=get(),f=s.previewIssue?.blocked??cache.horizon?.blocked
  if(f==null)return
  const [a,b]=s.review?[s.review.start,s.review.end]:reviewBounds(s)
  seek(f+1<b?f+1:a,true,true)
  retryPreview()
}
