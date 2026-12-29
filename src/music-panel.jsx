import React,{useState,useMemo,useEffect,useRef} from 'react'
import {Activity,Link2,RotateCcw,Music2,ArrowRight,Unlink2} from 'lucide-react'
import {NumberField,Row,Button,Drop,Switch,CheckBox} from './ui.jsx'
import {edit,modal,toast,seek} from './state.mjs'
import {resources} from './media.mjs'
import {id} from './project.mjs'
import {BeatScan} from './beat-scan.mjs'
import {musicTracks,defaultMusicTrack,musicPlan} from './beat-clock.mjs'
import {arrangeLayers,linkKeys,targetMarks} from './music-links.mjs'
import {musicEnvelope,sheetStart,level,applyDrive,songParts,driveBand,driveTargets,driveUnit,driveAmounts} from './music-envelope.mjs'
import {clamp,timecode} from './math.mjs'

function Signal({sheet,index}){
  const line=useMemo(()=>{
    let d=''
    const n=184,count=sheet.bytes.length/4
    for(let i=0;i<n;i++){
      let peak=0
      for(let j=Math.floor(count*i/n);j<Math.ceil(count*(i+1)/n);j+=Math.max(1,Math.floor(count/n/32)))peak=Math.max(peak,level(sheet,j/sheet.hz,index))
      d+='M'+i+' 18v-'+Math.max(1,Math.round(peak*17))
    }
    return d
  },[sheet,index])
  return <svg viewBox="0 0 184 19" preserveAspectRatio="none" aria-hidden="true"><path d={line} stroke="currentColor"/></svg>
}

const targetsFor=items=>{
  const some=type=>items.some(l=>l.type===type)
  const choices={...driveTargets}
  if(!some('particles')){delete choices.particles;delete choices.density}
  if(!some('light'))delete choices.light
  if(items.every(l=>!l.three))delete choices.depth
  if(items.every(l=>['null','camera','light'].includes(l.type)))delete choices.opacity
  if(items.every(l=>l.type==='camera'))delete choices.scale
  return choices
}
function setup(items,drive){
  const targets=targetsFor(items)
  const defaults=['shake',targets.scale?'scale':'depth',targets.particles?'particles':targets.light?'light':'none']
  return drive||{enabled:true,gate:12,decay:140,offset:0,bands:defaults.map(target=>({target,amount:driveAmounts[target]}))}
}
function Spectrum({s,items,kind,source,apply,alert,Foot}){
  const {p}=s,first=items.find(l=>l.musicDrive),drive=first?.musicDrive
  const [d,configure]=useState(()=>setup(items,drive))
  const set=data=>configure(current=>({...current,...data}))
  const setBand=(i,next)=>set({bands:d.bands.map((b,k)=>k===i?{...b,...next}:b)})
  const targets=targetsFor(items)
  const tracks=useMemo(()=>musicTracks(p),[p])
  const saved=p.rhythms?.[drive?.id]
  const [chosen,choose]=useState(source||saved?.track||defaultMusicTrack(tracks,s.selected)?.id)
  const track=tracks.find(t=>t.id===chosen)
  const [job,status]=useState({}),[retry,again]=useState(0)
  const task=useRef(null)
  const fallback=!retry&&(saved?.track===chosen?saved:Object.values(p.rhythms||{}).find(x=>x.track===chosen&&x.asset===track?.asset.id))
  useEffect(()=>{
    if(!track||fallback)return
    const controller=task.current=new AbortController(),signal=controller.signal
    const update=data=>{if(!signal.aborted)status({track,retry,...data})}
    update({progress:0})
    const run=async()=>{
      const item=resources.get(track.asset.id),plan=musicPlan(p,track)
      if(!item)throw Error('音频素材离线，请重新连接。')
      if(!plan)throw Error('音轨没有落在合成范围内。')
      const raw=await new BeatScan(item).scan(plan,signal,progress=>update({progress}),true)
      if(!signal.aborted)update({sheet:musicEnvelope(raw,plan,track,id())})
    }
    run().catch(e=>update({error:e.message}))
    return ()=>controller.abort()
  },[p,track,retry,fallback])
  const active=job.track===track&&job.retry===retry?job:{}
  const sheet=fallback||active.sheet
  const [changes,update]=useState({})
  const revised=sheet&&changes.id===sheet.id?changes.parts:sheet?.parts
  const parts=kind==='parts'
  const reload=()=>{again(v=>v+1);status({})}
  const setPart=(i,data)=>update({id:sheet.id,parts:revised.map((q,k)=>i===k?{...q,...data}:q)})
  const start=sheet?sheetStart(p,sheet):0
  const frame=q=>clamp(Math.round((start+q.at)*p.fps),0,p.frames-1)
  const remove=<Button icon={Unlink2} size={14} disabled={!first} onClick={()=>apply(doc=>applyDrive(doc,s.layerIds,null,null))}>解除频段驱动</Button>
  const options=tracks.map(t=>[t.id,t.name])
  if(!track&&saved)options.push([saved.track,saved.name])
  const addParts=doc=>{
    const marks=new Map((doc.songMarks||[]).map(m=>[m.f,m]))
    let count=0
    for(const part of revised)if(!part.ignore){
      const f=frame(part)
      if(start+part.at<0||start+part.at>=p.frames/p.fps)continue
      marks.set(f,{f,kind:part.kind});count++
    }
    if(!count)return {error:'请选中至少一个合成范围内的段落。'}
    doc.songMarks=[...marks.values()].sort((a,b)=>a.f-b.f)
    doc.markers=Array.from(new Set([...doc.markers,...marks.keys()])).sort((a,b)=>a-b)
    return {count}
  }
  return <>
    {options.length?<Row title="音轨"><Drop rawLabels options={options} tip="联动音轨" value={chosen} onChange={v=>{choose(v);again(0);status({})}}/>
      <Button icon={RotateCcw} size={14} tip="重新分析音轨" onClick={reload} disabled={!track}/></Row>:<>
      <p className="hint">添加音乐或带声音的视频，分析后就能把频段连到画面上。</p>
      <Button kind="soft" icon={Music2} onClick={()=>modal('autoBeat')}>添加音轨</Button>
    </>}
    {!sheet&&track&&(active.error?<p role="alert">{active.error}</p>:<div className="v31Progress" role="status">
      <progress value={active.progress||0} max="1"/><span>正在分析音频 {Math.round(100*(active.progress||0))}%</span>
      <Button kind="soft" onClick={()=>{task.current?.abort();status({track,retry,error:'已取消分析，可重新分析音轨。'})}}>停止</Button></div>)}
    {sheet&&(parts?<div className="songParts">
      <p className="hint">根据能量和重复段落估计。点击时间码定位，可修改名称和起始帧。</p>
      <div className="songList">
        {revised.map((q,i)=><div key={i} className="songPart">
          <Switch label={'写入段落 '+(i+1)} checked={!q.ignore} onChange={v=>setPart(i,{ignore:!v})}/>
          <Button tip={'定位段落 '+(i+1)} onClick={()=>seek(frame(q))}>{timecode(frame(q),p.fps)}</Button>
          <Drop tip={'段落类型 '+(i+1)} options={songParts} value={q.kind} onChange={kind=>setPart(i,{kind})}/>
          <NumberField tip={'段落起始帧 '+(i+1)} n={frame(q)} precision={0} min={Math.max(0,Math.ceil(start*p.fps))} max={Math.min(p.frames-1,Math.ceil((start+sheet.span)*p.fps)-1)} unit="帧" onChange={f=>setPart(i,{at:f/p.fps-start})}/>
        </div>)}
      </div>
    </div>:<>
      <div className="driveBands">
        {d.bands.map(({target,amount},i)=><div className="driveBand" key={i}>
          <span>{driveBand[i]}</span>
          <Signal sheet={sheet} index={i}/>
          <ArrowRight size={14}/>
          <Drop tip={driveBand[i]+'动作'} options={targets} value={target} onChange={target=>setBand(i,{target,amount:driveAmounts[target]})}/>
          <NumberField tip={driveBand[i]+'幅度'} n={amount} min={-2000} max={2000} disabled={target==='none'} unit={driveUnit[target]} onChange={amount=>setBand(i,{amount})}/>
        </div>)}
      </div>
      <details className="v31Fold">
        <summary>阈值与时间</summary>
        <Row title="响应阈值"><NumberField tip="响应阈值" n={d.gate} min={0} max={99} unit="%" onChange={gate=>set({gate})}/></Row>
        <Row title="衰减"><NumberField tip="衰减时间" n={d.decay} min={0} max={2000} step={10} unit="ms" onChange={decay=>set({decay})}/></Row>
        <Row title="时间偏移"><NumberField tip="动作时间偏移" n={d.offset} min={-5000} max={5000} unit="ms" onChange={offset=>set({offset})}/></Row>
      </details>
      <p className="hint">{items.length?'所选图层共享频段数据。更换来源或变速后，请重新分析。':'请先选择要响应音乐的图层。'}</p>
    </>)}
    {alert}
    <Foot disabled={!sheet||(!parts&&!items.length)} action={()=>apply(parts?addParts:doc=>applyDrive(doc,s.layerIds,sheet,d))} label={parts?'写入段落标记':'应用频段驱动'} icon={Activity} extra={parts?null:remove}/>
  </>
}

const pages={keys:'关键帧',layers:'依次入场',drive:'频段驱动',parts:'歌曲段落'}
export function MusicPanel({s,m,Foot}){
  const {p,frame,keySelection:refs}=s
  const [kind,setKind]=useState(m.page||(refs.length?'keys':s.layerIds.length>1?'layers':'drive'))
  const [error,report]=useState(''),[filter,setFilter]=useState('all'),[mode,align]=useState('snap')
  const [step,interval]=useState(1),[reverse,invert]=useState(false),[link,bind]=useState(true)
  const selection=useMemo(()=>new Set(s.layerIds),[s.layerIds])
  const layers=p.layers.filter(l=>selection.has(l.id)&&l.type!=='audio'),items=layers.filter(l=>l.type!=='adjust')
  const keys=kind==='keys',order=!keys||mode==='sequence'
  const marks=useMemo(()=>targetMarks(p,filter).filter(f=>f>=(order?frame:0)&&f<p.frames),[filter,p,frame,order])
  const apply=fn=>{
    const extra={modal:null,keyMenu:null}
    let result
    const ok=edit(doc=>{
      result=fn(doc)
      if(result.error){report(result.error);return false}
      if(result.refs)extra.keySelection=result.refs
      if(kind==='layers')extra.keySel=null
    },'',extra)
    if(ok)toast('音乐联动已更新 · '+result.count)
  }
  const alert=error?<p role="alert" className="v31Error">{error}</p>:null
  const bindKeys=mode=>apply(doc=>linkKeys(doc,refs,{mode,step,filter,from:frame}))
  const stagger=remove=>apply(doc=>arrangeLayers(doc,s.layerIds,{step,filter,from:frame,link,reverse,remove}))
  const go=page=>{setKind(page);report('')}
  return <div className="v31 musicTools">
    <div className="v31Modes" role="group" aria-label="联动方式">
      {Object.entries(pages).map(([k,v])=><button key={k} type="button" aria-pressed={k===kind} onClick={()=>go(k)}>{v}</button>)}
    </div>
    {kind==='drive'||kind==='parts'?<Spectrum {...{s,items,kind,apply,alert,Foot}} source={m.source}/>:<>
      <div className="musicSummary">
        <span>{keys?<>已选关键帧 <b>{refs.length}</b></>:<>画面图层 <b>{layers.length}</b></>}</span>
        <span>可用标记 <b>{marks.length}</b></span>
        <span className="spacer"/>
        <Button icon={Music2} size={14} kind="soft" onClick={()=>modal('autoBeat')}>自动踩点</Button>
      </div>
      <Row title="使用标记"><Drop tip="使用标记" options={{all:'所有标记',accent:'仅重拍',hand:'仅手动标记'}} value={filter} onChange={setFilter}/></Row>
      {keys?<Row title="绑定方式"><Drop tip="绑定方式" value={mode} onChange={align} options={{snap:'对齐最近标记',offset:'保留原有时间偏移',sequence:'从播放头依次对齐'}}/></Row>:<>
        <Row title="入场顺序"><Drop tip="入场顺序" options={{down:'从上到下',up:'从下到上'}} value={reverse?'up':'down'} onChange={v=>invert(v==='up')}/></Row>
        <CheckBox checked={link} onChange={bind}>标记移动时，图层和关键帧跟随</CheckBox>
      </>}
      {order&&<Row title="间隔"><NumberField tip="标记间隔" n={step} min={1} max={128} precision={0} onChange={interval} unit="拍"/></Row>}
      {order&&marks.length>0&&<div className="beatDestinations">
        {marks.filter((v,i)=>i%step===0).slice(0,Math.min(keys?new Set(refs.map(r=>r.f)).size:layers.length,5)).map(f=><span key={f}>{timecode(f,p.fps)}</span>)}
      </div>}
      <p className="hint">{keys?!refs.length?'在时间轴框选关键帧，再右键选择「音乐联动」。':order?'相同时间的关键帧作为一组，依次对齐播放头之后的标记。':'拖动时间轴标记时，关联的关键帧会一起移动。移除标记后保留当前动画。':
        '从播放头开始安排入场，保留图层时长和动画。超出结尾时延长合成。'}</p>
      {alert}
      <Foot label={keys?'绑定关键帧':'安排入场'} disabled={!marks.length||!(keys?refs.length:layers.length)} icon={Link2}
        action={()=>keys?bindKeys(mode):stagger(false)}
        extra={<Button size={14} icon={Unlink2} disabled={keys?!refs.length:!layers.some(l=>l.cueBeat!=null)} onClick={()=>keys?bindKeys('off'):stagger(true)}>解除绑定</Button>}/>
    </>}
  </div>
}
