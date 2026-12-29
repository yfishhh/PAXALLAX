import React,{useEffect,useState,useSyncExternalStore,useCallback} from 'react'
import {ArrowUpToLine,Check,ChevronRight,FolderOpen,ListVideo,Pause,Play,RefreshCcw,Square,Trash2} from 'lucide-react'
import {call,on,native} from './bridge.mjs'
import {encodeProject} from './project-encode.mjs'
import {renderSnapshot} from './shot.mjs'
import {missingSource} from './asset-readiness.mjs'
import {modal} from './state.mjs'
import {tr} from './locale/i18n.mjs'
import {Button} from './ui.jsx'

// Updates to a background job never invalidate the preview, timeline, undo
// history or dirty flag. Only these two components subscribe to them.
const watchers=new Set()
let snapshot={items:[],stopped:false},error=''
const publish=value=>{
  if(value)snapshot=value
  for(const cb of watchers)cb()
}
const subscribe=cb=>{watchers.add(cb);return ()=>watchers.delete(cb)}
const useQueue=()=>useSyncExternalStore(subscribe,()=>snapshot)
let failedJob='',complete=false,timer
// Progress messages stay O(number of jobs). Only a state transition needs
// to notify someone who is editing with the queue panel closed.
function status(data){
  if(failedJob&&!data.items.some(r=>r.key===failedJob&&r.state==='failed'))failedJob=''
  const states=new Map(snapshot.items.map(r=>[r.key,r.state]))
  for(const row of data.items){
    const prev=states.get(row.key)
    if(!prev||prev===row.state)continue
    if(row.state==='failed')failedJob=row.key
    if(row.state==='done'){
      complete=true
      clearTimeout(timer)
      timer=setTimeout(()=>{complete=false;publish({...snapshot})},8000)
    }else if(row.state==='rendering')complete=false
  }
  publish(data)
}
const update=data=>{error='';publish(data)}
const problem=message=>{error=String(message);publish({...snapshot})}
if(native&&!window.__paxRenderJob){
  on('queueStatus',status)
  on('queueProgress',({key,done,total,finishing})=>{
    const index=snapshot.items.findIndex(r=>r.key===key)
    if(index<0)return
    const items=snapshot.items.slice(),row=items[index]
    items[index]={...row,done,total,state:finishing?'finishing':row.state}
    publish({...snapshot,items})
  })
  on('queueError',problem)
}
const live=new Set(['rendering','paused','finishing','cancelling'])
const label={rendering:'渲染中',queued:'排队中',paused:'已暂停',finishing:'正在封装文件',done:'已完成',held:'暂缓',failed:'失败',cancelled:'已取消',interrupted:'已中断',cancelling:'正在取消导出'}
const formats={mp4:'H.264',mov:'ProRes 4444',prores:'ProRes 422 HQ',png:'PNG',pngseq:'PNG 序列'}
const percent=row=>row.total?Math.min(100,Math.floor(row.done*100/row.total)):0
export function QueueIndicator({home=false}){
  const {items,stopped}=useQueue()
  const run=items.find(r=>live.has(r.state)),count=items.filter(r=>r.state==='queued'||r.state==='held').length
  const result=failedJob?tr('失败'):complete?tr('已完成'):''
  if(!native||(!home&&!run&&!count&&!error&&!result))return null
  const text=error?'!':run?run.state==='paused'?tr('已暂停'):percent(run)+'%':failedJob?result:count?String(count):result
  return <Button className={home?'homeTextBtn':'p32JobStatus'} size={14} tip="渲染队列" icon={stopped?Pause:ListVideo}
    onClick={()=>modal('renderQueue32')}>{home?tr('渲染队列')+(text?' · '+text:''):text}</Button>
}

export async function enqueue(p,settings,valid=()=>true){
  const missing=missingSource(p,settings.start,settings.end,settings.sound)
  if(missing)throw Error(missing.reason)
  const doc=renderSnapshot(p)
  const json=await encodeProject(doc)
  if(!valid())return
  const value=await call('queueAdd',{title:doc.title,settings,json})
  if(!value)return
  update(value)
  return true
}
const RenderRow=React.memo(function RenderRow({row,act,busy,first}){
  const {title,state,settings,output,key}=row
  const active=live.has(state),waiting=state==='queued'||state==='held'
  const retry=['failed','cancelled','interrupted'].includes(state)
  const pause=state==='queued'||state==='rendering',resume=state==='held'||state==='paused'
  const fraction=percent(row)
  const name=output?.split(/[\\/]/).at(-1)
  return <li className="p32Job" data-state={state} data-job={key}>
    <div className="p32WorkInfo">
      <div className="p32JobTitle"><b title={title} translate="no">{title}</b>
        <span>{tr(label[state])}{active&&!!row.total?' · '+fraction+'%':''}</span>
      </div>
      <small>{tr(formats[settings.format])}{settings.transparent?' + α':''} · {settings.width} × {settings.height}{settings.format!=='png'?' · '+settings.fps+' fps':''}
        {row.actualEncoder?' · '+row.actualEncoder.toUpperCase():''}
        {row.total>0&&<span>{row.done} / {row.total}</span>}
      </small>
      {active&&<progress aria-label="导出进度" max={row.total||1} value={row.done}/>}
      <details><summary title={output}><ChevronRight size={12}/><span translate="no">{name}</span></summary>
        <div className="p32JobPath" translate="no">{output}</div>
      </details>
      {row.error&&<div className="p32JobError" role="alert">{row.error}</div>}
    </div>
    <fieldset className="p32Commands" disabled={busy}>
      {state==='queued'&&!first&&<Button icon={ArrowUpToLine} tip="移到待渲染首位" onClick={()=>act('up',key)}/>}
      {pause&&<Button icon={Pause} tip={waiting?'暂缓任务':'暂停任务'} onClick={()=>act('pause',key)}/>}
      {resume&&<Button icon={Play} tip={waiting?'返回队列':'继续任务'} onClick={()=>act('resume',key)}/>}
      {(pause||resume)&&<Button icon={Square} tip="取消任务" onClick={()=>act('cancel',key)}/>}
      {state==='done'&&<Button icon={FolderOpen} tip="查看输出文件" onClick={()=>act('show',key)}>查看</Button>}
      {retry&&<Button icon={RefreshCcw} tip="从头重试" onClick={()=>act('retry',key)}>重试</Button>}
      {state==='failed'&&settings.format==='mp4'&&settings.encoder==='nvenc'&&<Button tip="改用软件编码重试" onClick={()=>act('retry',key,'yes')}>x264</Button>}
      {!active&&!waiting&&<Button icon={Trash2} tip="移除记录，保留输出文件" onClick={()=>act('remove',key)}/>}
    </fieldset>
  </li>
})
export function QueuePanel({s,close}){
  const {items,stopped}=useQueue()
  const [busy,block]=useState(true)
  const act=useCallback(async(action,key,cpu)=>{
    block(true)
    try{update(await (action?call('queueAction',{action,key,cpu}):call('queueList')))}
    catch(e){problem(e.message)}
    finally{block(false)}
  },[])
  useEffect(()=>{failedJob='';complete=false;act()},[act])
  const jobs=items.filter(r=>live.has(r.state)||['held','queued'].includes(r.state))
  const ordered=[...jobs.filter(r=>live.has(r.state)),...jobs.filter(r=>!live.has(r.state)),
    ...items.filter(r=>!jobs.includes(r)).reverse()]
  const first=jobs.find(r=>r.state==='queued')
  return <>
    <div className="p32JobBar">
      <b>{stopped?'队列已暂停':jobs.length?tr('待完成')+' · '+jobs.length:tr('渲染记录')}</b>
      <span className="spacer"/>
      {error&&<Button disabled={busy} icon={RefreshCcw} onClick={()=>act()}>刷新</Button>}
      <Button disabled={busy} icon={stopped?Play:Pause} onClick={()=>act(stopped?'start':'stop')}>{stopped?'启动队列':'暂停队列'}</Button>
    </div>
    {error&&<p className="p32JobError" role="alert">{error}</p>}
    {items.length?<ol className="p32JobList">{ordered.map(r=><RenderRow key={r.key} row={r} act={act} busy={busy} first={r===first}/>)}</ol>:
      <div className="p32JobEmpty"><ListVideo size={26}/><b>{busy?'正在读取队列':'队列为空'}</b>
        <span>{s.home?'打开工程后，用 Ctrl+M 添加渲染任务。':'在导出设置中选择「加入渲染队列」。'}</span></div>}
    <p className="hint">入队时保存合成快照。渲染期间请保留源文件并保持软件运行，关闭面板后可以继续编辑。</p>
    <div className="modalFoot">
      {!s.home&&<Button onClick={()=>modal('export')} icon={ListVideo}>导出当前合成</Button>}
      <span className="spacer"/>
      <Button kind="solid" icon={Check} onClick={close}>{s.home?'返回主页':'继续编辑'}</Button>
    </div>
  </>
}
