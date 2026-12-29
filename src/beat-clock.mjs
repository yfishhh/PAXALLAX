import {clamp} from './math.mjs'
import {rate} from './retime.mjs'
import {warpTrack} from './retime-plans.mjs'

// Tracks use the same slash-delimited instance ID as the audio mixer. We
// include muted layers for reference, without ever turning their mute off.
export function musicTracks(p){
  const out=[],assets=new Map(p.assets.map(a=>[a.id,a]))
  function visit(c,path,names){
    for(const l of c.layers){
      if(!['video','comp','audio'].includes(l.type))continue
      const route=[...path,{p:c,l}]
      const labels=[...names,l.name]
      if(l.type==='comp'){
        const child=p.comps?.[l.compId]
        if(child)visit({...child,comps:p.comps,assets:p.assets},route,labels)
        continue
      }
      const asset=assets.get(l.asset)
      if(!asset||asset.type!=='audio'&&asset.hasAudio===false)continue
      const muted=route.some(b=>b.l.muted||b.l.hidden||b.l.volume===0)
      out.push({id:route.map(t=>t.l.id).join('/'),route,asset,muted,name:labels.join(' / ')})
    }
  }
  visit(p,[],[])
  return out
}
export function defaultMusicTrack(tracks,selected){
  return tracks.find(t=>t.route[0].l.id===selected)||tracks.find(t=>!t.muted&&t.asset.type==='audio')||
    tracks.find(t=>!t.muted)||tracks[0]
}
// A section maps absolute composition seconds [start,end) to the source
// audio [a,b). Picture-only effects, including 抽帧, never affect this clock.
export function musicPlan(p,track,from=0,to=p.frames){
  if(!track||!(to>from))return null
  const {route,asset}=track
  const fps=p.fps
  let sections=[]
  if(route.some(x=>x.l.remapOn)){
    const plan=warpTrack(p,route,from,to)
    if(!plan)return null
    const t=plan.start/fps
    sections=plan.pieces.map(q=>({start:t+q.at,end:t+q.stop,a:q.a,b:q.b}))
  }else{
    // Compose affine maps directly for arbitrarily long ordinary edits.
    let start=Math.max(0,from/fps),end=Math.min(p.frames,to)/fps,m=1,z=0
    const restrict=(a,b)=>{
      const x=(a-z)/m,y=(b-z)/m
      start=Math.max(start,Math.min(x,y))
      end=Math.min(end,Math.max(x,y))
    }
    for(const {p:c,l} of route){
      restrict(Math.max(0,l.start)/c.fps,Math.min(l.end,c.frames)/c.fps)
      const k=rate(l)
      z=l.source+((l.reversed?(l.start+l.end)/c.fps-z:z)-l.origin/c.fps)*k
      m*=l.reversed?-k:k
    }
    restrict(0,asset.duration)
    if(!(end>start))return null
    sections=[{start,end,a:clamp(z+start*m,0,asset.duration),b:clamp(z+end*m,0,asset.duration)}]
  }
  const start=sections[0].start,end=sections.at(-1).end
  const first=Math.max(from,Math.floor(start*fps+1e-6)),last=Math.min(to,Math.ceil(end*fps-1e-6))
  if(last<=first||!Number.isFinite(end-start))return null
  const spans=sections.map(q=>[Math.min(q.a,q.b),Math.max(q.a,q.b)]).sort((a,b)=>a[0]-b[0])
  const intervals=[]
  for(const [a,b] of spans){
    const prev=intervals.at(-1)
    if(prev&&a-prev[1]<3)prev[1]=Math.max(prev[1],b)
    else intervals.push([a,b])
  }
  return {id:track.id,first,last,start,end,fps,sections,intervals,seconds:end-start}
}
export function sectionAt(sections,t){
  let lo=0,hi=sections.length
  while(lo<hi){
    const i=(lo+hi)>>>1
    if(sections[i].end<=t)lo=i+1
    else hi=i
  }
  return sections[lo]?.start<=t?sections[lo]:null
}
export const sourceAt=(q,t)=>q.a+(q.b-q.a)*(t-q.start)/(q.end-q.start)
export function musicEvents(plan,events){
  const out=[]
  for(const q of plan.sections){
    const dt=q.b-q.a
    if(Math.abs(dt)<1e-9)continue
    const min=Math.min(q.a,q.b),max=Math.max(q.a,q.b)
    let lo=0,hi=events.length
    while(lo<hi){const i=(lo+hi)>>>1;if(events[i].t<min-1e-7)lo=i+1;else hi=i}
    for(let i=lo;i<events.length&&events[i].t<max-1e-7;i++){
      const e=events[i],u=(e.t-q.a)/dt
      // A reversed clip includes the source's first sample at the end
      // of its final frame and excludes the first sample after the cut.
      const t=Math.min(q.end-1e-8,q.start+clamp(u,0,1)*(q.end-q.start))
      out.push({...e,t})
    }
  }
  return out.sort((a,b)=>a.t-b.t)
}
// Project the per-source peak envelope onto the edit, including negative
// playback rates and repeats. Silence and hard cuts leave gaps in the trace.
export function musicWave(plan,blocks,spectrum=false){
  const hz=Math.min(100,300000/plan.seconds)
  const wave=new Float32Array(Math.ceil(plan.seconds*hz))
  const energy=spectrum?new Float32Array(wave.length*3):null
  let j=0,block
  for(let i=0;i<wave.length;i++){
    const t=plan.start+i/hz
    while(j<plan.sections.length&&plan.sections[j].end<=t)j++
    const q=plan.sections[j]
    if(!q||q.start>t)continue
    const source=sourceAt(q,t)-(q.a>q.b?1e-6:0)
    if(!block||source<block.start||source>=block.end){
      let lo=0,hi=blocks.length
      while(lo<hi){const k=(lo+hi)>>>1;if(blocks[k].end<=source)lo=k+1;else hi=k}
      block=blocks[lo]
    }
    if(!block||source<block.start)continue
    const k=Math.floor((source-block.start)*100+1e-6)
    let peak=block.peaks[k]||0
    const stride=Math.min(40,Math.ceil(Math.abs(q.b-q.a)/(q.end-q.start)*100/hz))
    for(let s=1;s<stride;s++)peak=Math.max(peak,block.peaks[k+(q.a>q.b?-s:s)]||0)
    if(energy&&block.energy){
      const step=q.a>q.b?-3:3
      for(let band=0;band<3;band++){
        let v=0
        for(let b=0;b<stride;b++)v=Math.max(v,block.energy[k*3+band+b*step]||0)
        energy[i*3+band]=v
      }
    }
    wave[i]=peak
  }
  return energy?{wave,hz,energy}:{wave,hz}
}

