import {MatteTracker} from './tracker.mjs'
import {chooseCandidates} from './edge.mjs'
import {pack,unpack} from './data.mjs'
let tracker=null
self.onmessage=({data:d})=>{
  try{
    let result=null
    if(d.kind==='segment'){
      const ranked=chooseCandidates(d.masks,d.scores,d.rgba,d.w,d.h,d.ew,d.eh,d.cues,d.previous,d.detail)
      result=ranked.slice(0,d.previous?1:3).map(({mask,index,score})=>({map:pack(mask),index,score}))
    }
    if(d.kind==='seed'){
      if(!tracker||d.reset)tracker=new MatteTracker(d.w,d.h,d.level,d.detail)
      tracker.seed(d.rgba,unpack(d.map,d.w,d.h),d.reset);result=true
    }
    if(d.kind==='step'){
      if(!tracker)throw Error('请先选择起始帧。')
      const {mask,stop,confidence,occluded,boundary,motion}=tracker.step(d.rgba)
      result={map:mask&&pack(mask),stop,confidence,occluded,boundary,motion}
    }
    self.postMessage({id:d.id,result})
  }catch(e){self.postMessage({id:d.id,error:e?.message||'轮廓分析失败，请在当前帧重新描画。'})}
}

