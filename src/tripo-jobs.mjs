import {recordedJobs,tripoInProgress,tripoPlan,publicJob,taskSummary,taskIdOk} from './tripo-contract.mjs'
const fail=code=>{throw Error('TRIPO_'+code)}
const codeOf=e=>/^TRIPO_[A-Z0-9_]{1,48}$/.test(e?.message)?e.message:'TRIPO_LOCAL'
const historyKey='paxallax.tripo.v3.jobs',regionKey='paxallax.tripo.v3.region'
const persisted=(storage,k,d)=>{try{return JSON.parse(storage.getItem(k))??d}catch{return d}}
const readRegion=storage=>persisted(storage,regionKey,'global')==='cn'?'cn':'global'
const inputFor=(ctx,assetId)=>assetId?ctx.assets.find(a=>a.id===assetId):null
const live=(a,b)=>a.epoch===b.epoch&&a.comp===b.comp&&b.ready
const running=job=>job.busy||tripoInProgress(job.status)&&!job.paused
function errorCodeForSubmit(e){
  const code=codeOf(e)
  // A missing receipt after a POST is ambiguous. Never blindly repeat it.
  return ['TRIPO_NETWORK','TRIPO_RESPONSE','TRIPO_LOCAL','TRIPO_TASK_ID'].includes(code)?'TRIPO_SUBMIT_UNKNOWN':code
}
export function createTripoQueue({storage,call,id,context,importGlb,now=Date.now,timer=setTimeout,cancel=clearTimeout,notify=()=>{}}){
  const listeners=new Set(),timers=new Map()
  let state={region:readRegion(storage),jobs:recordedJobs(persisted(storage,historyKey,[])).map(j=>({...j,paused:tripoInProgress(j.status)})),
    configured:null,connected:false,accountBusy:false,historyError:false,pending:null}
  const emit=patch=>{
    state={...state,...patch}
    for(const fn of listeners)fn()
  }
  function persist(jobs){
    try{storage.setItem(historyKey,JSON.stringify(recordedJobs(jobs)));return false}catch{return true}
  }
  const update=(jobId,patch,save=true)=>{
    const next=state.jobs.map(j=>j.id===jobId?{...j,...patch}:j)
    emit({jobs:next,...(save?{historyError:persist(next)}:{})})
    return next.find(j=>j.id===jobId)
  }
  function add(job){
    if(state.jobs.length>=32&&state.jobs.filter(running).length>=32)fail('BUSY')
    const list=[job,...state.jobs.filter(j=>j.id!==job.id)]
    if(list.length>32){
      const last=list.findLastIndex(j=>!running(j)&&j.id!==job.id)
      if(last<1)fail('BUSY')
      list.splice(last,1)
    }
    emit({jobs:list,historyError:persist(list)})
  }
  const find=id=>state.jobs.find(j=>j.id===id)
  const job=id=>find(id)||fail('JOB')
  const request=(region,op,data={})=>call({op,region,...data})
  const stopTimer=id=>{cancel(timers.get(id));timers.delete(id)}
  const pauseJob=id=>{
    const j=job(id)
    stopTimer(id)
    if(tripoInProgress(j.status))update(id,{paused:true},false)
  }
  async function account(op='info',value=''){
    if(state.accountBusy)fail('BUSY')
    if(!['info','configure','forget','balance'].includes(op))fail('PARAMETERS')
    const region=state.region
    if(op==='configure'&&(!value.trim()||value.length>512))fail('KEY_INVALID')
    if(['forget','configure'].includes(op)&&state.jobs.some(j=>j.region===region&&j.busy))fail('BUSY')
    emit({accountBusy:true,accountError:''})
    try{
      const info=await request(region,op,op==='configure'?{key:value.trim()}:{})
      if(op==='balance')emit({balance:info.balance,frozen:info.frozen,configured:true,connected:true})
      else{
        if(op!=='info')for(const j of state.jobs)if(j.region===region)pauseJob(j.id)
        emit({configured:!!info.configured,...(op==='info'?{}:{balance:null,frozen:null,connected:false})})
      }
      return info
    }catch(e){emit({accountError:codeOf(e),connected:false});throw e}
    finally{emit({accountBusy:false})}
  }
  function region(site){
    if(!['global','cn'].includes(site))fail('REGION')
    if(state.accountBusy||state.pending||state.jobs.some(j=>j.busy))fail('BUSY')
    for(const j of state.jobs)pauseJob(j.id)
    try{storage.setItem(regionKey,JSON.stringify(site))}catch{}
    emit({region:site,configured:null,accountError:'',connected:false,balance:null,frozen:null})
  }
  function propose(input,origin='ui'){
    if(state.pending)fail('PENDING')
    const ctx=context()
    if(!ctx.ready)fail('PROJECT')
    const plan=tripoPlan(input,ctx.assets),asset=inputFor(ctx,plan.assetId)
    const pending={id:id(),created:now(),action:plan.action,region:state.region,status:'awaiting_confirmation',
      origin,plan,name:asset?.name||'',file:asset?.path||'',epoch:ctx.epoch,comp:ctx.comp}
    emit({pending})
    return publicJob(pending)
  }
  function reject(jobId){
    const j=state.pending
    if(!j||j.id!==jobId)return false
    emit({pending:null})
    add({id:j.id,region:j.region,action:j.action,created:j.created,status:'declined'})
    return true
  }
  async function confirm(jobId){
    const intent=state.pending
    if(!intent||intent.id!==jobId)fail('JOB')
    if(state.accountBusy||state.jobs.some(j=>j.status==='submitting'))fail('BUSY')
    if(!state.configured)fail('KEY_MISSING')
    const ctx=context()
    if(!live(intent,ctx)||intent.region!==state.region)fail('PROJECT')
    const plan=tripoPlan(intent.plan,ctx.assets),src=inputFor(ctx,plan.assetId)
    if(src&&(src.path!==intent.file||src.name!==intent.name))fail('PROJECT')
    const {assetId,...params}=plan
    if(src)params.path=src.path
    // Consume the intent before starting IO so a double click cannot submit twice.
    const started={id:jobId,action:plan.action,region:state.region,status:'submitting',created:now(),busy:true}
    if(plan.action==='check')started.checked={epoch:ctx.epoch,assetId,taskId:params.taskId}
    add(started);emit({pending:null})
    let taskId
    try{
      const receipt=await request(intent.region,'submit',{...params,confirmed:true})
      if(!taskIdOk(receipt.taskId))fail('RESPONSE')
      taskId=receipt.taskId
    }catch(e){
      return publicJob(update(jobId,{status:'failed',error:errorCodeForSubmit(e),busy:false}))
    }
    const queued=update(jobId,{taskId,status:'queued',progress:0,busy:false})
    schedule(queued,1500)
    return publicJob(queued)
  }
  function schedule(j,delay){
    stopTimer(j.id)
    timers.set(j.id,timer(()=>{timers.delete(j.id);poll(j.id,false).catch(()=>{})},delay))
  }
  async function poll(jobId,manual=true){
    const j=job(jobId)
    if(j.busy||!j.taskId||!manual&&j.paused)return publicJob(j)
    if(j.region!==state.region)fail('REGION')
    if(!manual&&state.accountBusy){schedule(j,3000);return publicJob(j)}
    if(manual&&state.accountBusy)fail('BUSY')
    stopTimer(jobId)
    const start=manual?now():j.watchStart??now()
    update(jobId,{busy:true,paused:false,watchStart:start,error:''},false)
    let result
    try{
      const data=await request(j.region,'status',{taskId:j.taskId})
      if(data.taskId!==j.taskId)fail('RESPONSE')
      result=taskSummary(data)
    }catch(e){
      const code=codeOf(e),count=manual?1:(j.retries||0)+1
      const retry=/^TRIPO_(NETWORK|API_100[178]|HTTP_(429|5\d\d))$/.test(code)&&count<=4&&!job(jobId).paused
      const item=update(jobId,{busy:false,retries:count,error:code,paused:!retry},false)
      if(retry)schedule(item,3000*2**(count-1))
      return publicJob(item)
    }
    const waiting=tripoInProgress(result.status),timedOut=now()-start>=45*60*1000
    const paused=waiting&&(job(jobId).paused||timedOut)
    const item=update(jobId,{...result,busy:false,retries:0,paused,error:waiting&&timedOut?'TRIPO_TIMEOUT':''})
    if(waiting&&!paused)schedule(item,now()-start<90000?3000:10000)
    if(!waiting&&tripoInProgress(j.status))notify(publicJob(item))
    return publicJob(item)
  }
  async function lookup(taskId){
    if(!taskIdOk(taskId))fail('TASK_ID')
    if(state.accountBusy)fail('BUSY')
    const found=state.jobs.find(j=>j.region===state.region&&j.taskId===taskId)
    if(found)return poll(found.id)
    const jobId=id()
    add({id:jobId,taskId,region:state.region,action:'lookup',created:now(),status:'unknown',paused:true})
    return poll(jobId)
  }
  async function importJob(jobId){
    const j=job(jobId),ctx={...context()}
    if(!ctx.ready)fail('PROJECT')
    if(j.region!==state.region)fail('REGION')
    if(j.busy||state.accountBusy)fail('BUSY')
    if(j.status!=='success'||!j.downloadable||!j.taskId)fail('NO_MODEL')
    update(jobId,{busy:true,importing:true,error:''},false)
    try{
      const file=await request(j.region,'download',{taskId:j.taskId})
      if(!live(ctx,context()))fail('PROJECT')
      const added=await importGlb(file,ctx,()=>live(ctx,context()))
      if(!added?.layerId)fail('PROJECT')
      update(jobId,{busy:false,importing:false,placed:{epoch:ctx.epoch,comp:ctx.comp,layerId:added.layerId,assetId:added.assetId,bones:added.bones||0,clips:added.clips||0}},false)
      // Deliberately do not return a path or file URL to an MCP client.
      return {jobId,assetId:added.assetId,layerId:added.layerId,bones:added.bones||0,clips:added.clips||0}
    }catch(e){
      const error=codeOf(e)
      update(jobId,{busy:false,importing:false,error,...(error==='TRIPO_EXPIRED'?{status:'expired',expired:true,downloadable:false}:{})})
      throw Error(error)
    }
  }
  function list(jobId){
    if(jobId){
      const row=state.pending?.id===jobId?state.pending:job(jobId),summary=publicJob(row)
      if(row.importing)return {...summary,importing:true,next:'The model is downloading. Wait for tripo_status to include layerId.'}
      if(row.placed&&live(row.placed,context())){
        const {layerId,assetId,bones,clips}=row.placed
        if(context().layers?.some(l=>l.id===layerId&&l.asset===assetId))
          return {...summary,layerId,assetId,bones,clips,next:'Use model_inspect to read the imported model.'}
      }
      return summary
    }
    const available=state.pending?[state.pending,...state.jobs]:state.jobs
    return {region:state.region,jobs:available.filter(j=>j.region===state.region).map(publicJob)}
  }
  function clear(jobId){
    const j=job(jobId)
    if(running(j))fail('BUSY')
    stopTimer(jobId)
    const jobs=state.jobs.filter(j=>j.id!==jobId)
    emit({jobs,historyError:persist(jobs)})
  }
  return {get:()=>state,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},
    region,account,propose,reject,confirm,poll,lookup,pauseJob,importJob,list,clear}
}
