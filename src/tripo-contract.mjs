// Deliberately narrow subset of Tripo OpenAPI v3 used by the editor.
// Never pass an assistant-provided request object through to the network.
export const tripoActions={text:'文字建模',image:'图片建模',check:'骨骼检查',rig:'自动绑定',animate:'动作迁移',import:'上传模型'}
export const tripoModels={'v3.5-20261108':'H3.5','v3.1-20260211':'H3.1'}
export const rigKinds={biped:'双足',quadruped:'四足',hexapod:'六足',octopod:'八足',avian:'鸟类',serpentine:'蛇形',aquatic:'水生',others:'其他'}
export const rigSpecs={tripo:'Tripo',mixamo:'Mixamo',actorcore:'ActorCore',unity:'Unity',unreal:'Unreal',vrm:'VRM'}
export const materials={plain:'白模',texture:'彩色贴图',pbr:'PBR 材质'}
export const motionKinds={idle:'待机',walk:'行走',run:'跑步',dive:'跳水',climb:'攀爬',jump:'跳跃',slash:'挥砍',shoot:'射击',hurt:'受击',fall:'倒下',turn:'转身',
  'quadruped:walk':'四足行走','hexapod:walk':'六足行走','octopod:walk':'八足行走','serpentine:march':'蛇形前进','aquatic:march':'水中前进'}
export const taskIdOk=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{5,95}$/.test(id)
export const validUpload=(a,image=false)=>!!a&&typeof a.path==='string'&&a.type===(image?'image':'model')&&
  (image?/\.(png|jpe?g)$/i:/\.(glb|fbx|obj)$/i).test(a.path)
const err=code=>{throw Error('TRIPO_'+code)}
const value=(set,v)=>typeof v==='string'&&Object.hasOwn(set,v)?v:err('PARAMETERS')
export function tripoPlan(input,assets){
  const action=value(tripoActions,input?.action)
  const params={action}
  if(action==='text'||action==='image'){
    params.model=value(tripoModels,input.model??'v3.5-20261108')
    params.material=value(materials,input.material??'pbr')
    params.faceLimit=input.faceLimit??60000
    if(!Number.isInteger(params.faceLimit)||params.faceLimit<20000||params.faceLimit>100000)err('PARAMETERS')
  }
  const allowed=['action',...Object.keys(params)]
  if(action==='text'){
    allowed.push('prompt')
    if(typeof input.prompt!=='string'||!input.prompt.trim()||input.prompt.trim().length>1024)err('PROMPT')
    params.prompt=input.prompt.trim()
  }else if(action==='image'||action==='import'||(action!=='animate'&&input.assetId)){
    allowed.push('assetId')
    const src=assets.find(a=>a.id===input.assetId)
    if(!validUpload(src,action==='image'))err('FILE_TYPE')
    params.assetId=src.id
  }else{
    allowed.push('taskId')
    if(!taskIdOk(input.taskId))err('TASK_ID')
    params.taskId=input.taskId
  }
  if(action==='rig'){
    allowed.push('rigType','spec')
    params.rigType=value(rigKinds,input.rigType??'biped')
    if(params.rigType==='biped')params.spec=value(rigSpecs,input.spec??'tripo')
  }else if(action==='animate'){
    allowed.push('motion','inPlace')
    params.motion=value(motionKinds,input.motion??'walk')
    if(input.inPlace!==undefined&&typeof input.inPlace!=='boolean')err('PARAMETERS')
    params.inPlace=input.inPlace??true
  }
  if(Object.keys(input).some(key=>!allowed.includes(key)))err('PARAMETERS')
  return Object.freeze(params)
}

// No URL, prompt, file name, account data or provider error text in history.
const jobFields=['id','region','action','created','taskId','type','progress','status','expired','downloadable','credits','riggable','rigType','errorCode']
const possibleStates=['queued','running','unknown','success','failed','cancelled','banned','expired']
export const tripoInProgress=status=>['queued','running','unknown'].includes(status)
export function taskSummary(data){
  if(!taskIdOk(data?.taskId))err('RESPONSE')
  const s={taskId:data.taskId,status:possibleStates.includes(data.status)?data.status:'unknown',
    progress:Number.isFinite(data.progress)?Math.max(0,Math.min(100,data.progress)):0,
    expired:data.expired===true,downloadable:data.downloadable===true&&data.status==='success'&&!data.expired}
  if(typeof data.type==='string'&&/^[a-z0-9_-]{1,64}$/.test(data.type))s.type=data.type
  if(Number.isFinite(data.credits))s.credits=data.credits
  if(Number.isFinite(data.errorCode))s.errorCode=data.errorCode
  if(typeof data.riggable==='boolean')s.riggable=data.riggable
  if(Object.hasOwn(rigKinds,data.rigType))s.rigType=data.rigType
  if(s.expired)s.status='expired'
  if(s.status==='success')s.progress=100
  return s
}
export function recordedJobs(list){
  if(!Array.isArray(list))return []
  const out=[],seen=new Set()
  for(const row of list){
    if(out.length>=32)break
    if(!row||!['cn','global'].includes(row.region)||!taskIdOk(row.id)||!taskIdOk(row.taskId)||!Number.isFinite(row.created))continue
    const key=row.region+'-'+row.taskId
    if(seen.has(key))continue
    seen.add(key)
    const action=Object.hasOwn(tripoActions,row.action)?row.action:'lookup'
    const job={id:row.id,region:row.region,action,created:row.created,...taskSummary(row)}
    out.push(Object.fromEntries(jobFields.filter(k=>Object.hasOwn(job,k)).map(k=>[k,job[k]])))
  }
  return out
}
export function publicJob(job){
  const entry={jobId:job.id,action:job.action,status:job.status,region:job.region}
  if(job.taskId)Object.assign(entry,taskSummary(job))
  if(job.paused)entry.polling='paused'
  if(job.error&&/^TRIPO_[A-Z0-9_]{1,48}$/.test(job.error))entry.error=job.error
  if(job.status==='awaiting_confirmation')entry.next='Await confirmation in PAXALLAX. No upload or charge yet. Do not submit again.'
  if(job.status==='success'&&job.downloadable)entry.next='Use tripo_import with this jobId to add a new GLB layer.'
  return entry
}
