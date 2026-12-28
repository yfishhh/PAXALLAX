import {boundaryTime,retimed} from './retime.mjs'
import {clamp} from './math.mjs'

// Render sound against the exact same source clock as the picture, including
// nested compositions. Store only continuous pieces, never interpolate a cut.
export function mappedSoundPlans(p){
  const plans=[],assets=new Map(p.assets.map(a=>[a.id,a]))
  function walk(c,path,prefix){
    for(const l of c.layers){
      if(l.hidden||l.muted||l.volume===0||!['comp','audio','video'].includes(l.type))continue
      const route=[...path,{p:c,l}]
      if(l.type==='comp'){
        walk({...p.comps[l.compId],assets:p.assets,comps:p.comps},route,prefix+l.id+'/')
        continue
      }
      if(!assets.get(l.asset)?.hasAudio||!route.some(t=>retimed(t.l)))continue
      const track=warpTrack(p,route)
      if(track)plans.push({...track,id:prefix+l.id,path:assets.get(l.asset).path})
    }
  }
  walk(p,[],'')
  return plans
}
export function warpTrack(p,route,from=0,to=p.frames){
  function point(frame,inside){
    let t=frame/p.fps,gain=1
    for(const {p:c,l} of route){
      const q=t*c.fps
      if(inside&&(q<l.start||q>=l.end))return null
      if(l.fadeIn>0)gain*=clamp((q-l.start)/(l.fadeIn*c.fps),0,1)
      if(l.fadeOut>0)gain*=clamp((l.end-q)/(l.fadeOut*c.fps),0,1)
      gain*=l.volume/100
      t=boundaryTime(c,l,q)
    }
    return {t,gain:clamp(gain,0,1)}
  }
  const outer=route[0].l,lo=Math.max(0,outer.start,from),hi=Math.min(outer.end,p.frames,to)
  const pieces=[]
  for(let n=lo;n<hi;n++){
    const mid=point(n+.5,true)
    if(!mid)continue
    let a=point(n,false),b=point(n+1,false)
    // A hold or a hard edit has no audible sweep to the next source time.
    if(Math.abs(a.t-mid.t)<1e-9||Math.abs(b.t-mid.t)<1e-9)continue
    const last=pieces.at(-1),rate=b.t-a.t,vol=b.gain-a.gain
    if(last&&last.stop===n&&Math.abs(last.b-a.t)<1e-7&&Math.abs(last.vb-a.gain)<1e-6&&Math.abs((last.b-last.a)/(last.stop-last.at)-rate)<1e-8&&Math.abs((last.vb-last.va)/(last.stop-last.at)-vol)<1e-7){
      last.b=b.t;last.vb=b.gain;last.stop=n+1
    }else pieces.push({at:n,stop:n+1,a:a.t,b:b.t,va:a.gain,vb:b.gain})
  }
  if(!pieces.length)return null
  const start=pieces[0].at,end=pieces.at(-1).stop
  for(const q of pieces){q.at=(q.at-start)/p.fps;q.stop=(q.stop-start)/p.fps}
  return {start,end,seconds:(end-start)/p.fps,pieces}
}

