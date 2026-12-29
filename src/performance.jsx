import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Activity,ChevronDown,ChevronRight,CornerDownRight,Snowflake,Trash2} from 'lucide-react'
import {get,patch,range,select,modal} from './state.mjs'
import {Button,Row,NumberField,Drop,CheckBox} from './ui.jsx'
import {timecode,clamp} from './math.mjs'
import {inspectFrame,freezeComp,workInside} from './render-jobs.mjs'
import {frozen,freezeLimit} from './frozen-frames.mjs'
import {frameCache} from './frame-cache.mjs'

const mb=1048576
const memory=bytes=>bytes>=1024*mb?(bytes/(1024*mb)).toFixed(2)+' GB':Math.ceil(bytes/mb)+' MB'
const ms=n=>n<.01?'<0.01':n.toFixed(n>=100?0:2)
const number=n=>(n*100).toFixed(n<.01?1:0)+'%'
export function FreezeEntry({l}){
  const active=!!frozen.get(get().p,l.compId)
  return <Button icon={Snowflake} size={14} active={active} kind="soft" tip="智能冻结" onClick={()=>modal('performancePanel',{page:'freeze',layer:l.id,comp:l.compId})}>{active?'已冻结 · 管理':'智能冻结'}</Button>
}
function Breakdown({rows,total,depth=0,go}){
  const [n,show]=useState(48)
  return <>{rows.slice(0,n).map(row=><Measure key={row.id} {...{row,total,depth,go}}/>)}
    {rows.length>n&&<Button kind="soft" onClick={()=>show(n+48)}>显示更多</Button>}</>
}
function Measure({row,total,depth,go}){
  const [open,toggle]=useState(depth===0&&row.children.length>0)
  const sub=row.children.length>0,Icon=sub?(open?ChevronDown:ChevronRight):CornerDownRight
  const ratio=clamp(row.ms/Math.max(1e-8,total),0,1)
  const name=row.kind==='effect'?row.name:literal(row.name)
  const jump=()=>select(row.id,{modal:null,inspect:'属性'})
  return <>
    <div className={'measureRow '+row.kind} style={{'--indent':Math.min(depth,4)*12+'px'}}>
      <div className="measureName">
        {sub?<button className="measureToggle" type="button" aria-expanded={open} title={open?'收起明细':'展开明细'} onClick={()=>toggle(!open)}><Icon size={14}/></button>
          :depth>0?<Icon size={13}/>:<span/>}
        {depth===0?<button className="measureJump" type="button" onClick={jump} title={row.name}>{name}</button>:<span title={row.name}>{name}</span>}
        {row.calls>1&&<small>×{row.calls}</small>}
      </div>
      <div className="measureActions">
        {row.compId&&<Button icon={Snowflake} active={!!row.frozen} size={14} tip={row.frozen?'管理冻结':'冻结此预合成'} onClick={()=>go(row.compId,row.id)}/>}
      </div>
      <div className="measureMeter" title={number(ratio)}><i style={{width:number(ratio)}}/></div>
      <span className="measureTime">{ms(row.ms)}</span>
    </div>
    {sub&&open&&<Breakdown rows={row.children} total={total} depth={depth+1} go={go}/>}
  </>
}
function Report({sample,go}){
  const {report,wall,dispatch,mediaMs}=sample
  return <>
    <div className="measureTotal">
      <div><span>单帧重绘</span><strong>{ms(wall)}<small> ms</small></strong></div>
      <div><span>CPU 提交</span><b>{ms(dispatch)} ms</b></div>
      <div><span>素材准备</span><b>{ms(mediaMs)} ms</b></div>
      <div><span>目标帧耗时</span><b>{ms(1000/sample.fps)} ms</b></div>
    </div>
    <div className="measureHead"><span>图层与效果</span><span>{report.timer==='GPU'?'GPU 用时':'CPU 提交用时'} · ms</span></div>
    <div className="measureList">
      <Breakdown rows={report.children} total={report.ms} go={go}/>
      {!report.children.length&&<p className="hint">当前帧没有可见图层。</p>}
    </div>
    <p className="hint">独立 WebGL 2 测量。单帧重绘包含等待显卡完成的时间。分项单独采样，父级已包含子项，合并执行的效果一起计时。</p>
  </>
}
function initial(s,m,entries){
  const l=s.p.layers.find(l=>l.id===(m.layer||s.selected)&&l.type==='comp')
  return {id:m.comp||l?.compId||entries[0]?.[0]||'',layer:l?.id}
}
export function PerformancePanel({s,m,close}){
  const {p}=s
  const list=useMemo(()=>{
    const ids=new Set(p.layers.filter(l=>l.type==='comp').map(l=>l.compId))
    return Object.entries(p.comps||{}).sort(([a],[b])=>+ids.has(b)-+ids.has(a))
  },[p])
  const [where,locate]=useState(()=>initial(s,m,list))
  const [page,view]=useState(m.page||'profile'),[span,setSpan]=useState('whole')
  const [first,start]=useState(0),[last,end]=useState(1)
  const [error,report]=useState(''),[job,show]=useState(null),[sample,result]=useState(null)
  const [useFrozen,allow]=useState(true),[notice,note]=useState('')
  const task=useRef(null)
  useEffect(()=>()=>{task.current?.abort();task.current=null},[])
  const tab=page=>{view(page);report('');note('')}
  const {id,layer}=where
  const go=(id,layer)=>{locate({id,layer});setSpan('whole');tab('freeze')}
  const c=p.comps?.[id],current=frozen.get(p,id),book=current?.book
  const source=p.layers.find(l=>l.id===layer&&l.compId===id)||p.layers.find(l=>l.compId===id)
  const work=useMemo(()=>source&&workInside(p,source,range()),[source,s.workStart,s.workEnd,p])
  const interval=c?(span==='work'&&work?work:span==='custom'?[first,last+1]:[0,c.frames]):null
  const bytes=c?c.width*c.height*4:0,free=freezeLimit(frameCache.limitMB)-frozen.bytes
  const change=()=>{
    result(null)
    patch({revision:get().revision+1})
  }
  const remove=all=>{
    if(all)frozen.clear()
    else frozen.drop(id)
    report('');note('已释放冻结缓存');change()
  }
  async function run(){
    if(task.current)return
    const controller=task.current=new AbortController(),signal=controller.signal
    const progress=data=>{if(!signal.aborted)show(data)}
    report('');note('')
    progress({phase:'准备中…'})
    try{
      if(page==='profile'){
        const r=await inspectFrame(p,s.frame,signal,progress,useFrozen)
        signal.throwIfAborted()
        if(get().doc!==s.doc)throw Error('工程已变化，请重新分析。')
        result(r)
      }else{
        const generated=await freezeComp(p,id,...interval,signal,progress)
        signal.throwIfAborted()
        if(get().doc!==s.doc)throw Error('工程已变化，请重新冻结。')
        frozen.commit(p,id,generated)
        change();note('冻结完成，仅用于本次预览。')
      }
    }catch(e){
      if(!signal.aborted)report(e?.message||'处理失败，请重试。')
      else if(task.current===controller)note('已停止，原有画面保持不变。')
    }finally{
      if(task.current===controller){task.current=null;show(null)}
    }
  }
  const profile=page==='profile'
  return <div className="v31 measure">
    <div className="v31Modes" role="group" aria-label="性能工具">
      <button type="button" aria-pressed={profile} disabled={!!job} onClick={()=>tab('profile')}>当前帧</button>
      <button type="button" aria-pressed={!profile} disabled={!!job} onClick={()=>tab('freeze')}>智能冻结</button>
    </div>
    {profile?<>
      <div className="measureTitle"><b>{timecode(s.frame,p.fps)}</b><span>{p.width} × {p.height} · {p.fps} fps</span></div>
      {sample?<Report sample={sample} go={go}/>:<p className="hint">测量播放头所在帧。展开图层查看特效和子合成，点击顶层名称可定位图层。</p>}
      {frozen.entries.size>0&&<CheckBox disabled={!!job} checked={useFrozen} onChange={v=>{allow(v);result(null)}}>分析时使用已冻结画面</CheckBox>}
    </>:!c?<p className="hint">合成中还没有预合成。选中图层并预合成后，可以冻结内部画面。</p>:<>
      <Row title="预合成"><Drop rawLabels tip="选择预合成" options={list.map(([key,c])=>[key,c.title])} value={id} onChange={id=>go(id)} disabled={!!job}/></Row>
      <div className="measureTitle"><b>{c.width} × {c.height} · {c.fps} fps</b><span>{c.frames} 帧</span></div>
      {book?<div className="freezeStatus">
        <Snowflake size={17}/><div><b>已冻结</b>　{book.from} – {book.end-1} 帧</div>
        <span className="spacer"/><b>{memory(book.bytes)}</b>
      </div>:<>
        <Row title="冻结范围"><Drop value={span} tip="冻结范围" options={{whole:'整段预合成',...(work?{work:'当前工作区'}:{}),custom:'自定义帧范围'}} disabled={!!job} onChange={v=>{setSpan(v);start(0);end(c.frames-1);report('')}}/></Row>
        {span==='custom'&&<Row title="起止帧">
          <NumberField n={first} tip="冻结开始帧" min={0} max={last} precision={0} disabled={!!job} onChange={start}/>
          <NumberField n={last} tip="冻结结束帧" min={first} max={c.frames-1} precision={0} disabled={!!job} onChange={end}/>
        </Row>}
        <div className="measureTitle"><span>{interval[1]-interval[0]} 帧 · 未复用前 {memory(bytes*(interval[1]-interval[0]))}</span>
          <span>冻结可用 {memory(free)}</span></div>
      </>}
      <p className="hint">原尺寸、透明通道与音频保持不变。外层可以继续编辑，内部内容变化会自动解冻。临时缓存随工程关闭释放，导出使用原图层。</p>
      {!book&&free<bytes&&<p role="alert">可用空间不足一帧，请释放其他冻结或提高缓存上限。</p>}
      {frozen.entries.size>0&&<div className="v31Bar">
        <span>冻结已用 {memory(frozen.bytes)} · {frozen.entries.size} 个预合成</span>
        <span className="spacer"/>
        <Button icon={Trash2} size={14} disabled={!!job} onClick={()=>remove(true)}>全部解冻</Button>
      </div>}
      {!job&&<Button kind="soft" size={14} onClick={()=>modal('cache')}>预览缓存设置</Button>}
    </>}
    {!!error&&<div role="alert" className="v31Error">{error}</div>}
    {job?<div className="v31Progress" role="status"><progress max={job.total||1} value={job.frames}/>
      <span>{job.phase||<>{job.frames} / {job.total} 帧 · {memory(job.bytes)}</>}</span></div>:
      (notice||!profile&&frozen.issue)&&<div role="status">{notice||frozen.issue}</div>}
    <div className="modalFoot">
      <span className="spacer"/>
      <Button kind="soft" onClick={close}>关闭</Button>
      {job?<Button kind="solid" onClick={()=>task.current?.abort()}>停止</Button>:profile?<Button icon={Activity} kind="solid" onClick={run}>{sample?'重新分析':'分析当前帧'}</Button>:
        c&&(book?<Button icon={Snowflake} kind="solid" onClick={()=>remove(false)}>解冻</Button>:<Button icon={Snowflake} kind="solid" onClick={run} disabled={free<bytes}>开始冻结</Button>)}
    </div>
  </div>
}
