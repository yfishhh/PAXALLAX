// Deadline planning only considers the first hole in each ordered run.
// Pending work is not a hit. It can suppress a duplicate request but never
// advance a completion interval or the display clock.
import {previousContains} from './preview-impact.mjs'
import {nextCold} from './ahead-plan.mjs'

export function next(requests,stats,budget={}){
  const slots=(budget.limit||3)-(budget.pending||0)
  if(slots<1)return null
  if(!requests.length)return null
  const fps=budget.fps||30
  const expected=(requests.length>1?stats?.estimate?.('complete',.75):null)??1000/fps
  const queue=expected*(budget.pending||0)
  const guard=Math.max(4,Math.min(20,1000/fps*.6))
  const unique=new Map()
  for(const r of requests){
    if(r.f==null||r.busy||r.priority>=3&&budget.interacting)continue
    const cost=r.ms??expected
    const delay=r.deadline??Math.max(0,r.distance||0)*1000/fps
    const slack=delay-queue-cost-guard
    const item={...r,slack,eta:cost+queue}
    const key=(r.branch||'current')+'/'+r.f
    const prior=unique.get(key)
    if(!prior||r.priority<prior.priority||r.priority===prior.priority&&slack<prior.slack)unique.set(key,item)
  }
  return [...unique.values()].sort((a,b)=>a.priority-b.priority||a.slack-b.slack||a.distance-b.distance)[0]||null
}

// Do not queue long batches while the playhead moves. Short stationary
// jobs can fill the GPU pipeline, bounded by the reserved 15% and six
// fences. For slow scenes let the browser process input between draws.
export function pipelineLimit(cache,s){
  const cap=cache.capacity()
  if(s.playing&&!s.priming)return cap<4?1:2
  if(!s.priming&&!s.ramBuilding)return cap<6?1:3
  const reserve=Math.max(1,Math.floor(cap*.15)-1)
  const last=cache.stats.samples.get('submit')?.at(-1)||0
  return Math.min(reserve,last>4?2:6)
}
export function scheduledFrame({cache,s,h,pending,hints=[],limit=3}){
  if(!h)return null
  const requests=[],p=s.p,r=s.review,loop=!s.ramBuilding&&s.loop
  const busy=(f,branch)=>branch==='current'&&cache.live.has(f)||pending.some(q=>q.f===f&&q.ticket.branch===branch)
  const add=(branch,f,priority,zone=h)=>{
    if(f==null||busy(f,branch))return
    requests.push({f,priority,branch,h:zone,distance:(f-zone.head+zone.b-zone.a)%(zone.b-zone.a)})
  }
  const f=nextCold(h,i=>busy(i,'current'),(i,n)=>cache.ready(p,i,h.a,h.b,loop,n))
  if(f!=null)add('current',f,f===s.frame?0:f===h.head||s.ramBuilding||s.playing&&!s.priming?1:2)
  if(r&&r.mode!=='current'&&cache.previous&&!cache.previous.diff.unavailable){
    const a=cache.previous
    const prior=r.still?{...h,head:s.frame,n:0,include:true}:h
    const af=nextCold(prior,i=>busy(i,'before')||!previousContains(a,i),
      (i,n)=>cache.beforeReady(i,h.a,h.b,loop,n))
    // A frame outside the actual differences will be linked by the B
    // publisher. Do not render an identical A while B is pending.
    if(af!=null&&(cache.has(p,af)||!busy(af,'current')))
      add('before',af,af===s.frame?0:2,prior)
  }
  for(const hint of hints){
    if(hint.deferred&&f!=null)continue
    const j=nextCold(hint,i=>busy(i,'current'),(i,n)=>cache.ready(p,i,hint.a,hint.b,false,n))
    if(j!=null)add('current',j,hint.priority??3,hint)
  }
  return next(requests,cache.stats,{limit,pending:pending.length,fps:p.fps})
}
