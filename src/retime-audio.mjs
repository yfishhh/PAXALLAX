import {mappedSoundPlans} from './retime-plans.mjs'
import {retimed} from './retime.mjs'
import {call,native} from './bridge.mjs'

let jobs=new WeakMap()
const memo=new Map(),playing=new Map()
function prepare(p){
  let job=jobs.get(p)
  if(job)return job
  job={done:null,error:null}
  job.promise=Promise.resolve().then(async()=>{
    const entries=[]
    for(const plan of mappedSoundPlans(p)){
      if(!plan.path)throw Error('变速音频缺少本机原始文件，请重新链接')
      const {id,start,end,...payload}=plan
      const signature=JSON.stringify(payload)
      let promise=memo.get(signature)
      if(!promise){
        promise=call('renderMappedAudio',payload)
        memo.set(signature,promise)
        promise.catch(()=>memo.delete(signature))
        if(memo.size>12)memo.delete(memo.keys().next().value)
      }
      entries.push({id,start,end,...await promise})
    }
    job.done=entries
    return entries
  }).catch(e=>{job.error=e;return []})
  jobs.set(p,job);return job
}
export async function mappedMix(p,start,end){
  if(!native||!mayRetime(p))return []
  const job=prepare(p)
  const list=await job.promise
  if(job.error)throw job.error
  return list.filter(l=>l.end>start&&l.start<end).map(l=>({path:l.path,from:0,duration:(l.end-l.start)/p.fps,speed:1,volume:1,fadeIn:0,fadeOut:0,
    delay:Math.max(0,l.start-start)/p.fps,skip:Math.max(0,start-l.start)/p.fps,until:(Math.min(end,l.end)-l.start)/p.fps}))
}
const mayRetime=p=>[p,...Object.values(p.comps||{})].some(c=>c.layers.some(l=>['video','audio','comp'].includes(l.type)&&retimed(l)))
// A play command can start the usual audio transformation immediately
// while the cold renderer is opening. No audio element advances yet.
export function prepareMappedAudio(p){
  if(native&&mayRetime(p))prepare(p)
}
export function syncMapped(p,f,play,notice){
  if(!native||!play||!mayRetime(p)){stopMapped();return}
  const job=prepare(p)
  if(job.error&&!job.shown){job.shown=true;notice('变速音频暂不可用，'+job.error.message)}
  const live=new Set()
  for(const track of job.done||[]){
    if(f<track.start||f>=track.end)continue
    let el=playing.get(track.id)
    if(el?.src!==track.url){
      el?.pause()
      el=new Audio(track.url);el.preload='auto'
      playing.set(track.id,el)
    }
    live.add(track.id)
    const target=(f-track.start)/p.fps
    if(el.paused||Math.abs(el.currentTime-target)>.085){el.currentTime=target;if(el.paused)el.play().catch(()=>{})}
  }
  for(const [id,el] of playing)if(!live.has(id)){el.pause();playing.delete(id)}
}
export function stopMapped(){
  for(const el of playing.values())el.pause()
  playing.clear()
}
export function discardMapped(){
  stopMapped();memo.clear();jobs=new WeakMap()
}

