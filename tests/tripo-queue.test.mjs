import test from 'node:test'
import assert from 'node:assert/strict'
import {createTripoQueue} from '../src/tripo-jobs.mjs'
import {tripoPlan} from '../src/tripo-contract.mjs'

function harness(){
  const out=[],timers=new Map(),data=new Map(),events=[]
  const ctx={frame:24,ready:true,epoch:7,comp:'comp1',assets:[
    {id:'model',name:'Test.glb',path:'D:/temp/Test.glb',type:'model'},
    {id:'image',name:'Test.png',path:'D:/temp/Test.png',type:'image'}
  ]}
  let n=0,now=100,respond,seq=0
  const call=async args=>{
    out.push(args)
    if(respond)return respond(args)
    if(args.op==='info')return {configured:true}
    if(args.op==='submit')return {taskId:'remote-'+(++seq)}
    if(args.op==='status')return {taskId:args.taskId,status:'success',downloadable:true,model_url:'private',credits:2.07}
    if(args.op==='download')return {path:'not shared',name:'model.glb'}
    throw Error('unexpected op')
  }
  const deps={storage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},call,context:()=>ctx,
    id:()=>('local-'+ ++n),timer:(f,d)=>{timers.set(++n,{f,d});return n},cancel:x=>timers.delete(x),now:()=>now,notify:j=>events.push(j),
    importGlb:async(file,c,valid)=>{assert.equal(valid(),true);return {layerId:'layer',assetId:'asset',path:file.path,bones:5,clips:2}}}
  const runTimer=async()=>{
    const [token,{f,d}]=timers.entries().next().value
    timers.delete(token);now+=d;f()
    await new Promise(r=>setImmediate(r))
    return d
  }
  return {q:createTripoQueue(deps),deps,out,timers,data,events,ctx,runTimer,respond:f=>respond=f,advance:n=>now+=n}
}
test('assistant proposes only, user confirmation submits once and strips names, credentials and paths from MCP and history',async()=>{
  const {q,out,timers,events,runTimer,data}=harness()
  await q.account()
  const plan=q.propose({action:'text',prompt:'A private design'},'assistant')
  assert.equal(out.length,1)
  assert.equal(plan.status,'awaiting_confirmation')
  assert.equal(JSON.stringify(q.list()).includes('private'),false)
  assert.throws(()=>q.propose({action:'text',prompt:'x'}),/PENDING/)
  const a=q.confirm(plan.jobId)
  await assert.rejects(q.confirm(plan.jobId),/JOB/)
  const queued=await a
  assert.equal(queued.status,'queued')
  assert.equal(out.filter(v=>v.op==='submit').length,1)
  assert.equal(out[1].prompt,'A private design')
  assert.equal(out[1].confirmed,true)
  assert.equal(timers.size,1);await runTimer()
  assert.equal(events.length,1)
  assert.equal(timers.size,0)
  assert.equal(q.list(plan.jobId).status,'success')
  const placed=await q.importJob(plan.jobId)
  assert.equal(placed.layerId,'layer')
  assert.equal(placed.clips,2)
  assert.doesNotMatch(JSON.stringify([q.list(),placed,...data.values()]),/private|shared|Test.glb|credentials|prompt/)
})
test('only current assets, task IDs and known arguments are accepted',async()=>{
  const {q,ctx,out}=harness()
  await q.account()
  for(const arg of [
    {action:'image',assetId:'model'},{action:'image',path:'D:/file.png'},
    {action:'animate',taskId:'https://example.com'},{action:'animate',taskId:'tid-001',assetId:'model'},
    {action:'rig',taskId:'tid-001',spec:'unknown'},{action:'text',prompt:'A',key:'bad'},
    {action:'text',prompt:'A',faceLimit:1000000},{action:'text',prompt:'A',confirmed:true},
    {action:'import',assetId:'no'},{action:'text',prompt:'   '}])assert.throws(()=>tripoPlan(arg,ctx.assets))
  const proposed=q.propose({action:'rig',assetId:'model'})
  assert.equal(JSON.stringify(proposed).includes('Test.glb'),false)
  ctx.assets[0].path='D:/moved.glb'
  await assert.rejects(q.confirm(proposed.jobId),/PROJECT/)
  assert.equal(out.length,1)
  assert.equal(q.reject(proposed.jobId),true)
  assert.equal(q.list(proposed.jobId).status,'declined')
  const next=q.propose({action:'image',assetId:'image'})
  ctx.epoch++;await assert.rejects(q.confirm(next.jobId),/PROJECT/)
  assert.equal(out.length,1)
})
test('restore pending remote tasks paused, recover by ID, retry GET with backoff, never replay a POST',async()=>{
  const h=harness(),{q,runTimer,respond,out,events,timers}=h
  await q.account()
  const {jobId}=q.propose({action:'check',assetId:'model'})
  const submit=await q.confirm(jobId)
  const reopened=createTripoQueue(h.deps)
  assert.equal(reopened.list(jobId).polling,'paused')
  let attempts=0
  respond(async req=>{
    attempts++
    if(attempts<3)throw Error('TRIPO_API_1007')
    return {taskId:submit.taskId,status:'success',riggable:true,rigType:'biped'}
  })
  await runTimer()
  assert.equal(await runTimer(),3000);assert.equal(await runTimer(),6000)
  assert.equal(q.list(jobId).riggable,true)
  assert.equal(events.length,1)
  assert.equal(out.filter(v=>v.op==='submit').length,1)
  const recovered=await reopened.lookup(submit.taskId)
  assert.equal(recovered.rigType,'biped')
  assert.equal(reopened.get().jobs.length,1)
  respond(()=>{throw Error('TRIPO_NETWORK')})
  const failed=await q.confirm(q.propose({action:'text',prompt:'ring'}).jobId)
  assert.equal(failed.error,'TRIPO_SUBMIT_UNKNOWN')
  assert.equal(timers.size,0)
  assert.equal(out.filter(v=>v.op==='submit').length,2)
})
test('pause while polling, expire results and bound unknown responses',async()=>{
  const {q,timers,respond,advance,runTimer}=harness()
  await q.account()
  const j=await q.confirm(q.propose({action:'animate',taskId:'remote-a',motion:'walk'}).jobId)
  respond(({taskId})=>({taskId,status:'running',progress:35}))
  await runTimer();q.pauseJob(j.jobId)
  assert.equal(timers.size,0)
  assert.equal(q.list(j.jobId).progress,35)
  respond(({taskId})=>({taskId,status:'unlisted'}))
  await q.poll(j.jobId)
  advance(60*60*1000);await runTimer()
  assert.equal(q.list(j.jobId).error,'TRIPO_TIMEOUT')
  assert.equal(timers.size,0)
  respond(({taskId})=>({taskId,status:'success',expired:true,downloadable:true}))
  const result=await q.poll(j.jobId)
  assert.equal(result.status,'expired')
  assert.equal(result.downloadable,false)
  await assert.rejects(q.importJob(j.jobId),/NO_MODEL/)
})
test('a delayed download never places media into a different composition',async()=>{
  const {q,ctx,respond}=harness()
  const j=await q.lookup('remote-1')
  respond(async()=>{ctx.comp='other';return {name:'test.glb'}})
  await assert.rejects(q.importJob(j.jobId),/PROJECT/)
  assert.equal(q.get().jobs[0].busy,false)
})
