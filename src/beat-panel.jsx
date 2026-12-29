import {tr} from './locale/i18n.mjs'
import React,{useState,useMemo,useEffect,useRef} from 'react'
import {AudioLines,ChevronDown,Minus,Plus,RotateCcw,Upload} from 'lucide-react'
import {Button,CheckBox} from './ui.jsx'
import {range,edit,toast,modal,importFiles,addMedia} from './state.mjs'
import {resources} from './media.mjs'
import {clamp} from './math.mjs'
import {musicPlan,musicTracks,defaultMusicTrack} from './beat-clock.mjs'
import {beatSettings,countBeats,beatIndex,writeBeats} from './beat-marks.mjs'
import {selectDrums} from './beat-analysis.mjs'
import {BeatScan} from './beat-scan.mjs'
import {BeatPreview} from './beat-preview.jsx'

function Picker({name,value,change,options,raw=false}){
  return <div className="beatSelect">
    <select translate={raw?'no':undefined} aria-label={tr(name)} value={value} onChange={e=>change(e.target.value)}
      title={options.find(([v])=>v===value)?.[1]}>
      {options.map(([id,text])=><option translate={raw?'no':undefined} key={id} value={id}>{text}</option>)}
    </select>
    <ChevronDown size={13} aria-hidden="true"/>
  </div>
}
const filters=[
  ['all','全部鼓点','保留底鼓、军鼓等明显的敲击和重拍'],
  ['accent','仅重拍','保留相对突出的敲击，适合切换镜头'],
  ['kick','仅底鼓','保留低频冲击，适合对齐缩放和震动']
]
function FrameShift({value,change}){
  const [draft,set]=useState(null)
  const move=d=>{set(null);change(clamp(value+d,-300,300))}
  return <div className="beatOffset">
    <Button icon={Minus} size={13} tip="提前一帧" onClick={()=>move(-1)} disabled={value<=-300}/>
    <input aria-label="整体偏移（帧）" type="number" min="-300" max="300" step="1"
      value={draft??value} onChange={e=>{
        const v=e.target.value
        set(v);change(clamp(Math.round(+v||0),-300,300))
      }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={()=>set(null)}/>
    <span>帧</span>
    <Button icon={Plus} size={13} tip="延后一帧" onClick={()=>move(1)} disabled={value>=300}/>
  </div>
}

function Analyze({track,s,work,close}){
  const {p}=s
  const [from,to]=work?range():[0,p.frames]
  const owned=p.beatTracks?.find(t=>t.id===track.id)
  const [settings,configure]=useState(()=>beatSettings(owned?.settings))
  const {mode,sense,spacing,offset}=settings
  const set=patch=>configure(prev=>({...prev,...patch}))
  const [replace,setReplace]=useState(true),[sync,setSync]=useState(false)
  const [job,setJob]=useState({}),[tries,retry]=useState(0)
  const task=useRef(null)
  const item=resources.get(track.asset.id)
  const plan=useMemo(()=>musicPlan(p,track,from,to),[track,p,from,to])
  const scan=useMemo(()=>item&&new BeatScan(item),[item,tries])
  useEffect(()=>{
    if(!scan||!plan)return
    const controller=task.current=new AbortController()
    const {signal}=controller
    const update=payload=>{if(!signal.aborted)setJob({plan,scan,...payload})}
    update({progress:0})
    scan.scan(plan,signal,progress=>update({progress})).then(data=>update({data}),err=>{
      if(!signal.aborted)update({error:err?.message||'无法读取音频，请检查源文件。'})
    })
    return ()=>controller.abort()
  },[plan,scan])
  const current=job.plan===plan&&job.scan===scan?job:{}
  const {data,error,cancelled}=current
  const marks=useMemo(()=>data?selectDrums(data.events,plan,settings):[],[data,plan,settings])
  const hand=useMemo(()=>{
    const index=beatIndex(p)
    return new Set(p.markers.filter(f=>!index?.has(f)))
  },[p])
  const overlaps=marks.reduce((n,m)=>n+Number(hand.has(m.f)),0)
  const known=useMemo(()=>!replace&&owned?new Set([...owned.beats,...owned.accents]):null,[owned,replace])
  const offered=known?marks.filter(m=>!known.has(m.f)):marks
  const count=offered.length-overlaps
  const accents=marks.reduce((n,m)=>n+Number(m.accent),0)
  const already=countBeats(p,track.id,from,to)
  const pulse=data?.pulse
  function write(clear=false){
    if(!clear&&(!data||!count))return
    const grid=!clear&&sync&&!!pulse
    const changed=edit(doc=>{
      writeBeats(doc,track.id,clear?[]:offered,{from,to,replace:clear||replace,settings:clear?undefined:settings})
      if(grid){
        doc.bpm=pulse.bpm
        doc.beatOffset=Math.min(plan.last-1,Math.round(pulse.offset*doc.fps+1e-7))+offset
      }
    },'',grid?{beats:true}:{})
    if(!changed)return
    close()
    toast(clear?'已清除本轨 '+already+' 个自动标记':'已写入 '+count+' 个踩点'+(overlaps?'，保留 '+overlaps+' 个重合的手动标记':''))
  }
  let empty=''
  if(!marks.length&&data){
    if(!data.events.length)empty='没有检测到明显的敲击，请检查音轨或换一段音乐。'
    else if(offset)empty='没有落在范围内的踩点，请减小偏移或提高灵敏度。'
    else empty=mode==='all'?'没有符合条件的鼓点，试试提高灵敏度。':'没有符合条件的踩点，试试全部鼓点或提高灵敏度。'
  }
  return <>
    {data?<div className="beatStage">
      <div className="beatSummary" role="status" aria-atomic="true">
        <span><i/>鼓点 <strong>{marks.length-accents}</strong></span>
        <span><i/>重拍 <strong>{accents}</strong></span>
        <span className="spacer"/>
        {!!pulse&&<span>估算 <strong>{pulse.bpm}</strong> BPM</span>}
      </div>
      <BeatPreview plan={plan} scan={scan} data={data} marks={marks} initial={s.frame}/>
    </div>:<div className="beatWaiting" role="status">
      {!item?<p>找不到源文件。请关闭窗口，在素材库中重新链接。</p>
        :!plan?<p>{work?'工作区间与这条音轨没有重叠，请选择整段图层。':'图层在合成内没有可分析的声音，请检查裁剪或时间重映射。'}</p>
        :cancelled||error?<>
          {error?<p role="alert" className="beatIssue">{error}</p>:<p>已取消分析，时间轴标记保持不变。</p>}
          <Button kind="soft" icon={RotateCcw} onClick={()=>retry(n=>n+1)}>重新分析</Button>
        </>:<>
          <p>正在识别鼓点和重拍…</p>
          <progress aria-label="识别进度" max="1" value={current.progress||undefined}/>
          <Button onClick={()=>{task.current?.abort();setJob({plan,scan,cancelled:true})}}>取消分析</Button>
        </>}
    </div>}
    <div className="beatParams">
      <div className="beatFilters" role="group" aria-label="筛选踩点">
        {filters.map(([key,label,title])=><button type="button" key={key} title={title}
          aria-pressed={mode===key} onClick={()=>set({mode:key})}>{label}</button>)}
      </div>
      <Button icon={RotateCcw} size={13} title="恢复全部鼓点、灵敏度 50、间隔 100 毫秒、偏移 0 帧"
        className="beatReset" onClick={()=>configure(beatSettings())}>重置</Button>
      <div className="beatSense">
        <label htmlFor="beatSense">识别灵敏度</label>
        <span>少</span>
        <input type="range" min="0" max="100" id="beatSense" style={{'--sense':sense+'%'}} value={sense} onChange={e=>set({sense:+e.target.value})}/>
        <span>多</span>
        <output htmlFor="beatSense" aria-live="off">{sense}</output>
      </div>
      <div className="beatTiming">
        <div>最短间隔<Picker name="最短间隔" value={String(spacing)} change={n=>set({spacing:+n})}
          options={[50,70,100,125,150,200,250,350,500,750,1000].map(v=>[String(v),v+' 毫秒'])}/></div>
        <div>整体偏移<FrameShift value={offset} change={offset=>set({offset})}/></div>
      </div>
    </div>
    <div className="beatPolicy">
      <CheckBox checked={!!pulse&&sync} disabled={!pulse} onChange={setSync}>同步 BPM 和首拍到节拍网格</CheckBox>
      {already>0&&<CheckBox checked={replace} onChange={setReplace}>替换本轨{work?'区间内':''}的 {already} 个自动点</CheckBox>}
    </div>
    <div className="beatNotice" aria-live="polite">
      {empty||(!count&&marks.length?'所选踩点均已有标记。':overlaps?overlaps+' 个踩点与手动标记重合，将保留手动标记。'
        :already&&!replace?'只追加新点，保留现有标记。':'保留手动标记和其他音轨的踩点。')}
    </div>
    <div className="modalFoot">
      {already>0&&<Button className="beatClear" title="只清除所选范围内本音轨的自动标记" onClick={()=>write(true)}>清除本轨{work?'区间':''}自动点</Button>}
      <Button icon={AudioLines} size={14} onClick={()=>modal('music',{source:track.id})}>音乐联动</Button>
      <span className="spacer"/>
      <Button kind="soft" onClick={close}>取消</Button>
      <Button kind="solid" disabled={!count} onClick={()=>write()}>写入 {count} 个标记</Button>
    </div>
  </>
}

export function BeatPanel({s,m,close}){
  const tracks=useMemo(()=>musicTracks(s.p),[s.p])
  const [source,choose]=useState(m.source),[work,scope]=useState(false)
  const [assetId,pick]=useState('')
  const available=s.p.assets.filter(a=>(a.type==='audio'||a.type==='video'&&a.hasAudio)&&resources.has(a.id))
  const pending=available.find(a=>a.id===assetId)||available[0]
  const track=tracks.find(t=>t.id===source)||defaultMusicTrack(tracks,source||s.selected)
  if(!track)return <div className="beatIntro">
    <AudioLines size={35} strokeWidth={1.25} aria-hidden="true"/>
    <h3>先添加一条音轨</h3>
    <Button kind="soft" icon={AudioLines} size={14} onClick={()=>modal('music',{page:s.keySelection.length?'keys':'layers'})}>音乐联动</Button>
    <p>把音乐或带声音的视频放到时间轴上，就能识别鼓点与重拍。</p>
    {pending&&<div className="beatFromBin">
      <Picker raw name="素材库中的音轨" options={available.map(a=>[a.id,a.name])} value={pending.id} change={pick}/>
      <Button kind="solid" icon={Plus} onClick={()=>addMedia(pending)}>添加到时间轴</Button>
    </div>}
    <Button kind={pending?'soft':'solid'} icon={Upload} disabled={!!s.busy} onClick={()=>importFiles(null,null,{beat:true})}>{s.busy?'正在导入…':'导入音频或视频'}</Button>
  </div>
  return <>
    <div className="beatSources">
      <div>音轨<Picker raw name="踩点音轨" value={track.id} change={choose}
        options={tracks.map((t,i)=>[t.id,(tracks.length>1?(i+1)+' · ':'')+t.name+(t.muted?tr(' （已静音）'):'')])}/></div>
      <div>范围<Picker name="分析范围" value={work?'work':'layer'} change={v=>scope(v==='work')}
        options={[['layer','整段图层'],['work','工作区间']]}/></div>
    </div>
    <Analyze key={track.id} {...{track,s,work,close}}/>
  </>
}
