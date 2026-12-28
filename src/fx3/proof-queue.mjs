import {builtInProof} from './proof-archive.mjs'

// One bounded renderer for the effects, single-frame and transition tabs.
// A hidden or scrolled-out tile never waits behind its own stale requests.
const queue=[]
let worker,job,seq=0,retire,deadline,disabled=false
const totals={sent:0,archived:0,drawn:0,discarded:0,fallback:0}
export const proofStats=()=>({...totals,queued:queue.length,running:!!job})
function close(){
  clearTimeout(retire)
  worker?.terminate()
  worker=null
}
function fail(){
  disabled=true
  close()
  if(job)finish(null)
}
function finish(value){
  clearTimeout(deadline)
  const item=job
  job=null
  if(!item||!item.active()){
    value?.close?.()
    totals.discarded++
    item?.resolve(null)
  }else if(value){
    totals.drawn++
    item.resolve(value)
  }else{
    totals.fallback++
    try{item.resolve(item.fallback())}catch(e){item.reject(e)}
  }
  if(disabled&&queue.length)requestIdleCallback(next,{timeout:600})
  else next()
}
function setup(){
  worker=new Worker(new URL('./tile-worker.js',document.baseURI),{name:'PAXALLAX Library'})
  worker.onmessage=({data})=>{
    if(data.seq!==job?.seq){data.bitmap?.close();return}
    if(data.error){
      if(typeof TESTING!=='undefined'&&TESTING)totals.error=data.error
      finish(null)
    }else finish(data.bitmap||data.url)
  }
  worker.onerror=e=>{
    e.preventDefault()
    if(typeof TESTING!=='undefined'&&TESTING)totals.error=e.message
    fail()
  }
  worker.onmessageerror=fail
}
async function next(){
  if(job)return
  clearTimeout(retire)
  while(queue.length&&!queue[0].active()){
    totals.discarded++
    queue.shift().resolve(null)
  }
  if(!queue.length){
    if(worker)retire=setTimeout(close,45000)
    return
  }
  const item=job=queue.shift()
  // Do not start either miniature WebGL renderer for a static catalogue
  // card. A sampled frame, hover animation or personal preset is dynamic.
  const lookup=builtInProof(item.params,item.active)
  if(lookup){
    const value=await lookup
    if(job!==item){value?.close?.();return}
    if(value||!item.active()){
      if(value)totals.archived++
      finish(value)
      return
    }
    // Missing, old or unreadable archive. Fall back to live rendering.
  }
  if(disabled||typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'){
    disabled=true
    finish(null)
    return
  }
  let source
  try{
    if(!worker)setup()
    if(item.params.source)source=await createImageBitmap(item.params.source)
    if(job!==item||!item.active()){
      source?.close()
      if(job===item)finish(null)
      return
    }
    worker.postMessage({...item.params,seq:item.seq,source},source?[source]:[])
    totals.sent++
    deadline=setTimeout(fail,18000)
  }catch{
    source?.close()
    if(job===item)fail()
  }
}
export function queueProof(params,active,fallback){
  return new Promise((resolve,reject)=>{
    const item={seq:++seq,params,active,fallback,resolve,reject}
    if(params.time!=null)queue.unshift(item)
    else queue.push(item)
    next()
  })
}
