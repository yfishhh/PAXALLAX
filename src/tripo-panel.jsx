import React,{useState,useEffect,useRef} from 'react'
import {Box,Bone,Play,KeyRound,Check,ChevronRight,RefreshCw,Copy,Pause,FolderOpen,Download,Trash2,ArrowLeft,Cloud,Upload,Search} from 'lucide-react'
import {tr} from './locale/i18n.mjs'
import {Button,Drop,Switch} from './ui.jsx'
import {get,projectToken,selected,useStudio,toast,patch} from './state.mjs'
import {tripo,showTripo,useTripo,pickTripoSource} from './tripo.mjs'
import {tripoActions,tripoModels,rigKinds,rigSpecs,motionKinds,materials,validUpload,tripoInProgress} from './tripo-contract.mjs'
import {tripoError} from './tripo-errors.mjs'
import './tripo.css'

const stateNames={submitting:'正在提交',queued:'排队中',running:'处理中',unknown:'查询中',success:'已完成',failed:'未成功',expired:'文件已过期',banned:'未通过审核',cancelled:'已取消',declined:'已放弃'}
const regions={global:'国际站',cn:'中国大陆'}
const groups=[['generate','建模',Box],['skeleton','骨骼绑定',Bone],['animate','动作',Play]]
const groupsFor={text:'generate',image:'generate',check:'skeleton',rig:'skeleton',import:'animate',animate:'animate'}
const draftDefaults={action:'text',prompt:'',taskId:'',model:'v3.5-20261108',faceLimit:60000,material:'pbr',rigType:'biped',spec:'tripo',motion:'walk',inPlace:true,source:'asset',image:'',mesh:''}
let localDraft=null
function defaults(){
  const epoch=projectToken(),comp=get().trail.at(-1)?.id||'',asset=selected()?.asset||''
  if(localDraft?.epoch===epoch&&localDraft.comp===comp)return localDraft.form
  return {...draftDefaults,image:asset,mesh:asset}
}
function field(name,el){return <div className="trField"><span>{name}</span>{el}</div>}
function Flag({error}){
  return error?<p role="alert" className="trError">{tripoError(error)}</p>:null
}
function line(label,text,raw=false){
  return <div><dt>{label}</dt><dd translate={raw?'no':undefined}>{text}</dd></div>
}
export function TripoLauncher({compact=false}){
  const q=useTripo(),busy=q.jobs.filter(j=>j.region===q.region&&(j.busy||tripoInProgress(j.status)&&!j.paused)).length
  return <button type="button" className={'trLauncher'+(compact?' compact':'')} onClick={showTripo} aria-label="Tripo 3D" title="Tripo 3D">
    <Box size={15}/><b translate="no">Tripo 3D</b>{!compact&&<span>{q.pending?'待确认':busy?'处理中':'生成与绑定'}</span>}
    {busy>0?<small>{busy}</small>:<ChevronRight size={13}/>}
  </button>
}
function Connection({q,back,action}){
  const input=useRef(),[asking,ask]=useState(false)
  const address=q.region==='cn'?'https://developers.tripo3d.com':'https://developers.tripo3d.ai'
  const save=()=>action(async()=>{
    await tripo.account('configure',input.current.value)
    if(input.current)input.current.value=''
    ask(false)
    await tripo.account('balance')
  })
  function change(site){
    action(async()=>{
      tripo.region(site)
      input.current.value=''
      ask(false)
      await tripo.account()
    })
  }
  return <div className="trForm trAccount">
    <h3><KeyRound size={17}/>连接 Tripo OpenAPI</h3>
    {field('服务区域',<Drop value={q.region} options={regions} disabled={!!q.pending||q.accountBusy} tip="Tripo 服务区域" onChange={change}/>)}
    <div className="trKey">
      <label htmlFor="tripoSecret">OpenAPI Key</label>
      <input type="password" aria-label="Tripo API Key" id="tripoSecret" ref={input} maxLength={512} placeholder={q.configured?'已保存，输入新密钥可更新':'粘贴密钥'} spellCheck={false} autoComplete="new-password" onKeyDown={e=>{if(e.key==='Enter'&&!q.accountBusy){e.preventDefault();save()}}}/>
    </div>
    <p>使用 Tripo 开发者控制台的密钥。由 Windows 当前用户加密保存，不会写入工程或提供给 MCP。</p>
    <div className="trControls"><code translate="no">{address}</code><Button tip="复制控制台地址" icon={Copy} onClick={()=>action(async()=>{await navigator.clipboard.writeText(address);toast('已复制控制台地址')})}/></div>
    <div className="trControls">
      <Button kind="solid" icon={KeyRound} tip="保存并验证密钥" disabled={q.accountBusy} onClick={save}>保存并验证</Button>
      <Button kind="soft" icon={RefreshCw} tip="查询可用点数" disabled={!q.configured||q.accountBusy} onClick={()=>action(()=>tripo.account('balance'))}>查询点数</Button>
      {q.configured&&<Button tip="移除本机密钥" icon={Trash2} disabled={q.accountBusy} onClick={()=>ask(!asking)}/>}
    </div>
    {asking&&<div className="trControls"><span>移除此区域的本机密钥？</span><Button kind="soft" onClick={()=>ask(false)}>取消</Button>
      <Button kind="solid" tip="确认移除密钥" onClick={()=>action(async()=>{await tripo.account('forget');ask(false)})}>移除</Button></div>}
    {q.connected&&<div className="trControls trBalance" role="status"><Check size={15}/><span>可用点数</span><b>{q.balance}</b><span>冻结点数</span><b>{q.frozen}</b></div>}
    <div className="trControls trFoot"><Button icon={ArrowLeft} tip="返回 Tripo 任务" onClick={back}>返回任务</Button></div>
  </div>
}
function RequestSummary({q,action,connect}){
  const request=q.pending,p=request.plan
  return <div className="trForm trReview">
    <h3><Cloud size={17}/>{request.origin==='assistant'?'助手请求确认':'确认提交'}</h3>
    <dl className="trSummary">
      {line('服务区域',regions[q.region])}
      {line('操作',tripoActions[p.action])}
      {p.prompt&&line('描述',p.prompt,true)}
      {p.assetId&&line('上传原文件',request.file,true)}
      {p.taskId&&line('源任务',p.taskId,true)}
      {p.model&&line('模型版本',tripoModels[p.model],true)}
      {p.material&&line('材质',materials[p.material])}
      {p.faceLimit&&line('三角面上限',p.faceLimit,true)}
      {p.rigType&&line('骨骼类型',rigKinds[p.rigType])}
      {p.spec&&line('骨架规范',rigSpecs[p.spec],true)}
      {p.motion&&line('预设动作',motionKinds[p.motion])}
      {p.motion&&line('原地播放',p.inPlace?'开启':'关闭')}
    </dl>
    <p>确认后会发送以上内容到 Tripo，可能消耗账号点数。云端提交无法用撤销取消。</p>
    {!q.configured&&<Button icon={KeyRound} kind="soft" tip="设置 Tripo 密钥" onClick={connect}>设置连接</Button>}
    <div className="trControls trFoot">
      <Button tip="取消本次提交" kind="soft" onClick={()=>action(()=>tripo.reject(request.id))}>取消</Button>
      <Button tip="确认提交到 Tripo" icon={Upload} kind="solid" disabled={!q.configured||q.accountBusy} onClick={()=>action(()=>tripo.confirm(request.id))}>确认提交到 Tripo</Button>
    </div>
  </div>
}
function TaskForm({q,form:f,set,connect,action}){
  const s=useStudio(),group=groupsFor[f.action],image=f.action==='image',binding=group==='skeleton'
  const file=image||f.action==='import'||binding&&f.source==='asset'
  const assets=s.p.assets.filter(a=>validUpload(a,image)),fieldName=image?'image':'mesh'
  const src=assets.find(a=>a.id===f[fieldName])||assets[0]
  const ready=q.jobs.filter(j=>j.region===q.region&&j.status==='success'&&j.downloadable)
  const option=(title,key,options,asNumber=false)=>field(title,<Drop value={f[key]} options={options} tip={title} onChange={v=>set({[key]:asNumber?+v:v})}/>)
  const browse=()=>action(async()=>{const id=await pickTripoSource(image);if(id)set({[fieldName]:id})})
  function next(){
    const {action:name,prompt,model,faceLimit,material,rigType,spec,motion,inPlace,taskId}=f
    const source=file?{assetId:src?.id}:{taskId:taskId.trim()}
    const params=group==='generate'?{model,faceLimit,material,...(image?source:{prompt})}:
      name==='rig'?{...source,rigType,spec}:name==='animate'?{...source,motion,inPlace}:source
    action(()=>tripo.propose({action:name,...params}))
  }
  const modes=group==='generate'?['text','image']:binding?['check','rig']:['animate','import']
  return <div className="trForm">
    <div className="trGroups" role="group" aria-label="Tripo 工作流程">{groups.map(([id,name,Icon])=>
      <button type="button" key={id} aria-pressed={group===id} onClick={()=>set({action:id==='generate'?'text':id==='skeleton'?'check':'animate'})}><Icon size={16}/>{name}</button>)}</div>
    <div className="trMode">{modes.map(name=><button type="button" key={name} aria-pressed={f.action===name} onClick={()=>set({action:name})}>{tripoActions[name]}</button>)}</div>
    {f.action==='text'&&<label className="trPrompt"><textarea aria-label="模型描述" value={f.prompt} onChange={e=>set({prompt:e.target.value})} maxLength={1024} placeholder="描述主体、外形、材质和风格"/><small>{f.prompt.length} / 1024</small></label>}
    {binding&&option('模型来源','source',{asset:'工程素材',task:'任务编号'})}
    {file&&<>
      {field(image?'参考图':'模型文件',<div className="trSource">
        <Drop tip={image?'参考图':'模型文件'} rawLabels={!!src} disabled={!src} value={src?.id||''} options={src?assets.map(a=>[a.id,a.name,true]):[['','选择本地文件']]} onChange={v=>set({[fieldName]:v})}/>
        <Button icon={FolderOpen} kind="soft" tip={image?'选择本地参考图':'选择本地模型'} onClick={browse}/>
      </div>)}
      <p>{image?'PNG 或 JPEG，最大 20 MB。':'GLB、FBX 或 OBJ，最大 150 MB。绑定时不超过 10 万个三角面。'}</p>
    </>}
    {!file&&group!=='generate'&&<>
      {ready.length>0&&field('已完成任务',<Drop tip="选择源任务" value={ready.some(j=>j.taskId===f.taskId)?f.taskId:''} options={[['','输入任务编号'],...ready.map(j=>[j.taskId,tr(tripoActions[j.action]||'查询任务')+' · '+j.taskId.slice(0,9),true])]} onChange={v=>set({taskId:v})}/>)}
      {field('源任务',<input placeholder="Tripo OpenAPI task ID" spellCheck={false} autoComplete="off" aria-label="源任务编号" value={f.taskId} maxLength={96} onChange={e=>set({taskId:e.target.value})}/>)}
    </>}
    {group==='generate'&&<>
      {option('模型版本','model',tripoModels)}
      {option('三角面上限','faceLimit',[20000,40000,60000,80000,100000].map(n=>[n,n.toLocaleString('en-US')]),true)}
      {option('材质输出','material',materials)}
    </>}
    {f.action==='check'&&<p>先检查模型能否绑定，再按建议的骨骼类型创建骨架。</p>}
    {f.action==='rig'&&<>
      {option('骨骼类型','rigType',rigKinds)}
      {f.rigType==='biped'&&option('骨架规范','spec',rigSpecs)}
      <p>输出带骨骼的 GLB。导入后可直接在时间轴上编辑骨骼。</p>
    </>}
    {f.action==='animate'&&<>
      {option('预设动作','motion',motionKinds)}
      {field('原地播放',<Switch label="原地播放" checked={f.inPlace} onChange={v=>set({inPlace:v})}/>)}
      <p>使用已绑定的任务编号。双足动作需要兼容的 V3 骨架。若只有本地文件，请先上传模型。</p>
    </>}
    {f.action==='import'&&<p>上传已有骨架的模型，取得可用于动作迁移的新任务编号。推荐使用自带贴图的 GLB。</p>}
    <div className="trControls trFoot">
      <Button icon={KeyRound} tip="Tripo 连接设置" onClick={connect}>{q.configured?'连接设置':'设置连接'}</Button>
      <Button kind="solid" icon={ChevronRight} tip="核对提交内容" onClick={next}>核对提交内容</Button>
    </div>
  </div>
}
function History({q,action,load,set,connect}){
  const [lookup,change]=useState(''),[forget,ask]=useState('')
  const jobs=q.jobs.filter(j=>j.region===q.region)
  const query=()=>action(async()=>{await tripo.lookup(lookup.trim());change('')})
  return <aside className="trHistory" aria-label="Tripo 任务">
    <h3>任务记录<small>{regions[q.region]}</small></h3>
    <div className="trSource"><input aria-label="查询任务编号" placeholder="粘贴任务编号" spellCheck={false} value={lookup} maxLength={96} onChange={e=>change(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&lookup.trim()){e.preventDefault();if(q.configured)query();else connect()}}}/>
      <Button icon={Search} tip="查询任务" kind="soft" disabled={!lookup.trim()||q.accountBusy} onClick={q.configured?query:connect}/></div>
    {q.historyError&&<p className="trError">本机记录未保存，请复制任务编号。</p>}
    {!jobs.length&&<div className="trZero"><Cloud size={28} strokeWidth={1.25}/><b>暂无任务</b><p>提交后可关闭面板继续编辑。也可以查询已有的 OpenAPI 任务。</p></div>}
    {!!jobs.length&&<div className="trList">{jobs.map(j=>{
      const active=tripoInProgress(j.status),busy=j.busy||!!q.pending
      const task=j.taskId,src=j.checked
      const next=change=>{ask('');set(change)}
      return <article key={j.id} className="trJob">
        <div className="trControls"><strong>{tripoActions[j.action]||'查询任务'}</strong>
          <span>{j.importing?'正在导入':j.paused&&active?'暂停查询':stateNames[j.status]||j.status}</span>
          {active&&<small>{j.progress||0}%</small>}
        </div>
        {active&&<progress aria-label="任务进度" max={100} value={j.progress||0}/>}
        {task&&<div className="trControls trID">
          <code title={task} translate="no">{task}</code>
          <Button icon={Copy} size={13} tip="复制任务编号" onClick={()=>action(async()=>{await navigator.clipboard.writeText(task);toast('已复制任务编号')})}/>
        </div>}
        {j.credits!=null&&<p><span>{active?'预留点数':'任务点数'}</span>　{j.credits}</p>}
        {j.riggable!=null&&<p>{j.riggable?'可绑定':'不建议绑定'}　{rigKinds[j.rigType]}</p>}
        <Flag error={j.error||(j.errorCode?'TRIPO_API_'+j.errorCode:j.status==='failed'?'TRIPO_FAILED':'')}/>
        <div className="trControls trActions">
          {j.downloadable&&<Button size={13} icon={Download} kind="solid" tip="导入为新模型图层" disabled={busy} onClick={()=>load(j.id)}>导入</Button>}
          {j.downloadable&&<Button size={13} icon={Bone} kind="soft" disabled={busy} onClick={()=>next({action:'rig',source:'task',taskId:task})}>绑定骨骼</Button>}
          {j.downloadable&&<Button size={13} icon={Play} kind="soft" disabled={busy} onClick={()=>next({action:'animate',taskId:task})}>动作</Button>}
          {j.riggable&&src&&src.epoch===projectToken()&&<Button size={13} icon={Bone} kind="soft" disabled={busy} onClick={()=>next({action:'rig',mesh:src.assetId,source:src.assetId?'asset':'task',taskId:src.taskId||'',rigType:j.rigType||'biped'})}>按建议绑定</Button>}
          {active&&!j.paused&&<Button size={13} icon={Pause} tip="暂停查询" onClick={()=>tripo.pauseJob(j.id)}>暂停查询</Button>}
          {task&&<Button size={13} icon={RefreshCw} tip="刷新任务" disabled={j.busy||q.accountBusy} onClick={()=>action(()=>tripo.poll(j.id))}/>}
          {(!active||j.paused)&&!j.busy&&<Button icon={Trash2} size={13} tip="移除本机记录" onClick={()=>ask(forget===j.id?'':j.id)}/>}
        </div>
        {forget===j.id&&<div className="trControls"><span>仅移除本机记录？</span><Button onClick={()=>ask('')}>取消</Button>
           <Button kind="soft" onClick={()=>action(()=>tripo.clear(j.id))}>移除</Button></div>}
      </article>
    })}</div>}
    <p>暂停查询不会取消云端任务。请及时导入结果，以免云端文件过期。</p>
  </aside>
}
export function TripoPanel({close}){
  const q=useTripo()
  const [account,configure]=useState(false),[error,warn]=useState(''),[form,update]=useState(defaults)
  const alive=useRef(true)
  useEffect(()=>{
    alive.current=true
    if(!tripo.get().accountBusy)tripo.account().catch(()=>{})
    return()=>{alive.current=false;const pending=tripo.get().pending;if(pending)tripo.reject(pending.id)}
  },[])
  useEffect(()=>{if(q.pending&&!q.accountBusy)configure(false)},[q.pending?.id])
  function set(next){
    warn('');configure(false)
    const value={...form,...next}
    update(value);localDraft={form:value,epoch:projectToken(),comp:get().trail.at(-1)?.id||''}
  }
  async function action(fn){
    warn('')
    try{await fn()}catch(e){if(alive.current)warn(e.message||'TRIPO_LOCAL')}
  }
  const connect=()=>{warn('');configure(true)}
  function load(jobId){
    action(async()=>{
      const result=await tripo.importJob(jobId)
      if(alive.current&&get().modal?.type==='tripo')close()
      if(result.bones&&get().modeling)patch({openRig:result.layerId,modelScene:false})
      toast('已加入模型图层')
    })
  }
  return <div className="trWorkspace">
    <div className="trMain">
      <div className="trControls trBar">
        <span>{q.configured?'已保存密钥':q.accountBusy?'正在检查连接':'尚未设置密钥'}</span>
        <Button size={13} tip="打开 Tripo 连接" onClick={connect} icon={KeyRound}>{regions[q.region]}</Button>
      </div>
      <Flag error={error||q.accountError}/>
      {account?<Connection {...{q,action}} back={()=>{warn('');configure(false)}}/>:
        q.pending?<RequestSummary {...{q,action,connect}}/>:<TaskForm {...{q,form,set,connect,action}}/>}
    </div>
    <History {...{q,action,load,set,connect}}/>
  </div>
}
