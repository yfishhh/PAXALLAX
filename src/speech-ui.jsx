import {tr} from './locale/i18n.mjs'
import React,{useState,useEffect,useRef} from 'react'
import {AudioLines,FileMusic,Play,Trash2,Import,Scissors,Merge,Download,RotateCcw,Check,ChevronLeft,ChevronRight,AudioWaveform,Pause} from 'lucide-react'
import {Button,Row,Drop,NumberField,CheckBox} from './ui.jsx'
import {pause,edit,toast,selected,importFiles,get} from './state.mjs'
import {speechLanguages,speechRows,alignLyrics,checkCaptions,timedCaptions,captionText,msToClock} from './captions.mjs'
import {clipFrames,rate,retimed} from './retime.mjs'
import {captionClock,projectCaptions,listenRange} from './caption-clock.mjs'
import {resources} from './media.mjs'
import {call,on,native} from './bridge.mjs'
import {sourceTime} from './project.mjs'
import {presets} from './catalog.mjs'
import {clamp,round} from './math.mjs'

const local=x=>Math.round(x*1000)
function sources(p){
  const assets=p.assets.filter(a=>a.type==='audio'||a.type==='video'&&a.hasAudio!==false)
  const choices=[]
  for(const l of p.layers){
    const a=assets.find(a=>a.id===l.asset)
    if(a&&['audio','video'].includes(l.type))choices.push({a,l,id:l.id,label:tr('轨道')+' '+(p.layers.indexOf(l)+1)+' · '+l.name})
  }
  for(const a of assets)if(!choices.some(row=>row.a===a))choices.push({a,id:a.id,label:tr('素材 · ')+a.name})
  return choices
}
function previewSource(s,id,scope){
  const {p}=s,chosen=sources(p).find(q=>q.id===id)
  if(!chosen)return null
  const {a,l}=chosen,speed=l?rate(l):1
  const start=l?Math.max(l.start,scope==='work'?s.workStart:0):s.frame
  const end=l?Math.min(l.end,scope==='work'?s.workEnd??p.frames:p.frames):s.frame+clipFrames(a.duration,p.fps)
  if(l&&retimed(l))return {a,start,end,mapped:l,seconds:(end-start)/p.fps,speed:1,url:resources.get(a.id)?.url}
  const from=l?Math.max(0,sourceTime(p,l,start)):0
  const seconds=Math.min(a.duration-from,(end-start)*speed/p.fps)
  return {a,start,end,from,seconds,speed,ms:local(start/p.fps),url:resources.get(a.id)?.url}
}
const styles=[['plain','简洁对白'],['karaoke','逐字点亮'],...presets.map((p,i)=>[String(i),p.category+' · '+p.name])]
export function SpeechDialog({s,m,Foot}){
  const {p}=s,l=selected(s),list=sources(p)
  const [tab,tabSet]=useState(m.tab==='speech'?'speech':'song')
  const [id,choose]=useState(m.source||list.find(q=>q.id===l?.id)?.id||list[0]?.id||'')
  const [scope,range]=useState('clip'),[lang,language]=useState('auto'),[length,setLength]=useState(15)
  const [status,setStatus]=useState(''),[error,fail]=useState(''),[progress,setProgress]=useState(null)
  const [rows,setRows]=useState([]),[original,reset]=useState([]),[active,index]=useState(0)
  const [style,setStyle]=useState(m.tab==='speech'?'plain':'karaoke'),[position,locate]=useState('.84')
  const [sync,offset]=useState(0),[align,setAlign]=useState(false),[guide,setGuide]=useState('')
  const [detected,showLanguage]=useState(''),[note,tell]=useState('')
  const [playing,listen]=useState(-1)
  const key=list.some(x=>x.id===id)?id:list[0]?.id
  const audio=useRef(),job=useRef(0),alive=useRef(true),savedSource=useRef(null),review=useRef()
  const current=previewSource(s,key,scope)
  const b=status==='busy',working=!!status
  const timed=rows.map(q=>({...q,start:q.start+sync,end:q.end+sync}))
  const warning=rows.length?checkCaptions(timed):''
  function stop(){
    const audioNow=audio.current
    if(audioNow){clearTimeout(audioNow.timer);audioNow.el.pause();audioNow.el.removeAttribute('src');audio.current=null}
    if(alive.current)listen(-1)
  }
  function cancel(){
    job.current++
    stop()
    if(native)call('speechCancel').catch(()=>{})
    setStatus('');setProgress(null)
  }
  useEffect(()=>{
    alive.current=true
    on('speechProgress',q=>{if(alive.current)setProgress(q)})
    return ()=>{
      alive.current=false;job.current++;stop()
      on('speechProgress',null)
      if(native)call('speechCancel').catch(()=>{})
    }
  },[])
  function clear(){
    setRows([]);reset([]);index(0);offset(0);fail('');tell('');setAlign(false);stop()
  }
  function switchTab(next){
    if(working||next===tab)return
    tabSet(next);setStyle(next==='song'?'karaoke':'plain')
  }
  async function analyze(source){
    stop()
    if(!native){fail('离线识别需要使用 Windows 版。');return}
    const run=++job.current
    setStatus('busy');setProgress({phase:'decode',percent:0});fail('');tell('')
    try{
      if(source?.mapped)source=captionClock(p,source)
      if(!source||!(source.seconds>=.13))throw Error('区间过短，请选择含人声的轨道或工作区')
      if(!source.a?.path)throw Error('请重新链接原始音频或视频文件')
      const media={path:source.a.path}
      if(run!==job.current)return
      const parts=[],block=600
      let found=lang
      for(let sec=0;sec<source.seconds-.049;sec+=block){
        const lengthSec=Math.min(block,source.seconds-sec)
        if(source.seconds>block)tell('第 '+(1+Math.floor(sec/block))+' / '+Math.ceil(source.seconds/block)+' 段')
        const data=await call('speech',{mode:tab,language:found,length,from:source.from+sec,seconds:lengthSec,...media})
        if(run!==job.current)return
        if(found==='auto')found=data.language||lang
        const sub=speechRows(data.rows,source.ms+local(sec/source.speed),source.speed,source.ms+local((sec+lengthSec)/source.speed))
        parts.push(...sub)
      }
      const projected=projectCaptions(parts,source)
      if(!projected.length)throw Error('没有识别出清晰人声，可以指定语言或切换到对白模式重试')
      savedSource.current=source
      showLanguage(found);setRows(projected);reset(projected);index(0);offset(0);setAlign(false);tell('')
    }catch(e){if(run===job.current)fail(e.message||String(e))}
    finally{if(run===job.current){setStatus('');setProgress(null)}}
  }
  function audition(i){
    stop();index(i)
    const src=savedSource.current,r=timed[i]
    if(playing===i||!src?.url||!r)return
    const el=new Audio()
    const handle={el}
    audio.current=handle
    const cue=listenRange(src,r)
    if(!cue){stop();return fail('这句位于音轨范围外，或对应的是定格画面。')}
    el.preload='auto';el.src=src.url;el.playbackRate=cue.rate
    el.currentTime=cue.offset
    listen(i)
    el.onended=()=>{if(audio.current===handle)stop()}
    el.play().then(()=>{
      if(audio.current!==handle)return
      handle.timer=setTimeout(stop,Math.max(80,cue.ms))
    }).catch(()=>{if(audio.current===handle){stop();fail('试听失败，请检查原素材链接')}})
  }
  function change(i,partial){
    stop()
    setRows(list=>list.map((q,j)=>j===i?{...q,...partial}:q))
  }
  function applyGuide(){
    try{
      const result=alignLyrics(original,guide)
      setRows(result.rows);tell('已匹配 '+Math.round(result.fraction*100)+'% 的歌词字符，请试听核对');setAlign(false);index(0);fail('')
    }catch(e){fail(e.message)}
  }
  async function saveAs(format){
    try{
      const text=captionText(timed,format)
      const result=await call('saveCaptions',{name:p.title+' 字幕',format,text})
      if(result)tell('已保存到 '+result)
    }catch(e){fail(e.message)}
  }
  function apply(){
    try{
      pause();stop()
      const doc=get().p
      const layers=timedCaptions(doc,timed,style,Number(position),presets[+style]?.props)
      edit(p=>{p.layers.unshift(...layers);p.frames=Math.max(p.frames,...layers.map(l=>l.end))},'',{selected:layers[0].id,modal:null,frame:layers[0].start,inspect:'属性',keySel:null})
      toast('已生成 '+layers.length+' 句可编辑字幕')
    }catch(e){fail(e.message)}
  }
  function split(i){
    const r=rows[i],input=review.current?.querySelector('[data-row="'+i+'"] textarea')
    const at=input?.selectionStart||Math.floor(r.text.length/2)
    const left=r.text.slice(0,at).trim(),right=r.text.slice(at).trim()
    if(!left||!right)return fail('请先把光标放到句子中间')
    const mid=Math.round(r.start+(r.end-r.start)*(r.timing?.[at]??at/r.text.length))
    const both=[{...r,end:mid,text:left,timing:null},{...r,start:mid,text:right,timing:null}]
    stop();setRows([...rows.slice(0,i),...both,...rows.slice(i+1)]);index(i+1);fail('')
  }
  function merge(i){
    const a=rows[i],b=rows[i+1]
    if(!b)return
    stop();setRows([...rows.slice(0,i),{...a,text:a.text+(/[a-z]$/i.test(a.text)?' ':'')+b.text,end:b.end,timing:null},...rows.slice(i+2)]);index(i);fail('')
  }

  return <>
    <div className="speechModes" role="tablist" aria-label="识别方式">
      {[['song','歌曲人声',FileMusic],['speech','对白字幕',AudioLines]].map(([k,name,I])=><button type="button" role="tab" key={k} aria-selected={tab===k} disabled={working} onClick={()=>switchTab(k)}><I size={14}/>{name}</button>)}
      <span>本地识别</span>
    </div>
    <div className="speechGrid">
      <div className="speechOptions">
          <div className="speechSource">
            <b>识别音轨</b>
            <Button icon={Import} size={13} disabled={working} tip="导入音视频" onClick={async()=>{
              const prior=new Set(p.assets.map(a=>a.id))
              await importFiles(null,null,{speech:true})
              const match=sources(get().p).find(row=>!prior.has(row.a.id))
              if(match){clear();choose(match.id)}
            }}>导入</Button>
          </div>
          {list.length?<Drop rawLabels tip="字幕来源" value={key} disabled={working} options={list.map(q=>[q.id,q.label])} onChange={v=>{clear();choose(v)}}/>:<p className="hint">先导入含人声的音频或视频。</p>}
          {current&&<>
            {list.find(q=>q.id===key)?.l?<Row title="范围"><Drop tip="识别范围" value={scope} disabled={working} options={{clip:'图层区间',work:'工作区交集'}} onChange={v=>{clear();range(v)}}/></Row>:<div className="hint">素材尚未上轨，将从播放头插入字幕。</div>}
            <div className="speechFacts">{round(Math.max(0,current.seconds),2)} s　·　{current.mapped?'随时间曲线':current.speed+'×'}　·　从第 {current.start} 帧开始</div>
            {current.mapped&&<p className="hint">按原速正向识别和试听，字幕随变速和倒放排布，定格处留空。</p>}
          </>}
        <Row title="语言"><Drop tip="识别语言" options={speechLanguages} value={lang} disabled={working} onChange={language}/></Row>
        <Row title="每行约"><NumberField tip="每行目标字数" n={length} unit="字" min={6} max={52} precision={0} disabled={working} onChange={v=>setLength(Math.round(v))}/></Row>
        <Button kind="solid" icon={AudioWaveform} onClick={()=>analyze(current)} disabled={!key||working||!(current?.seconds>0)}>{rows.length?'重新识别':'开始识别'}</Button>
        {b&&<div className="speechProgress" role="status"><span>{progress?.phase==='decode'?'提取人声音轨…':'识别人声…'}　{progress?.percent||0}%</span><progress value={progress?.percent||0} max="100"/><Button kind="soft" onClick={cancel}>取消识别</Button></div>}
          <hr/>
          <Row title="样式"><Drop tip="识别字幕样式" value={style} options={styles} onChange={setStyle}/></Row>
          <Row title="位置"><Drop tip="字幕位置" value={position} options={{'.84':'下方','.5':'居中','.15':'上方'}} onChange={locate}/></Row>
          <Row title="整体偏移"><NumberField tip="字幕整体偏移" unit="ms" n={sync} step={10} min={-3600000} max={3600000} precision={0} reset={0} onChange={x=>offset(Math.round(x))}/></Row>
        <p className="hint">{tab==='song'?'先增强中置人声。伴奏、合唱和拖音可能影响结果，可粘贴歌词重新对齐。':'环境声较强时，指定语种通常更可靠。'}</p>
      </div>
      <div className="speechSheet">
        <div className="speechBar"><strong>校对</strong><span>{rows.length} 句{detected?' · '+(speechLanguages[detected]||detected):''}</span>
          <div className="spacer"/>
          <Button kind="soft" disabled={!rows.length||working} active={align} onClick={()=>{setAlign(!align);fail('')}}>对齐已有歌词</Button>
          <Button tip="恢复初次识别结果" size={14} icon={RotateCcw} disabled={!original.length||working} onClick={()=>{setRows(original);setAlign(false);fail('');tell('');offset(0);index(0)}}/>
        </div>
        {align?<div className="speechAlign"><p>粘贴对应区间的歌词，每行一句。按识别到的字音时间重新分行，替换下方的识别文字。</p>
          <textarea value={guide} onChange={e=>setGuide(e.target.value)} aria-label="待对齐歌词" placeholder="每行一句，也可以粘贴 LRC"/>
          <div className="flex"><Button kind="soft" onClick={()=>setAlign(false)}>返回校对</Button><div className="spacer"/><Button kind="solid" onClick={applyGuide} disabled={!guide.trim()}>按歌词对齐</Button></div>
        </div>:rows.length?<div className="speechRows" ref={review}>
          {rows.map((q,i)=><div key={i} className={'speechLine'+(active===i?' current':'')} data-row={i} onFocus={()=>index(i)}>
            <Button icon={playing===i?Pause:Play} size={13} tip={'试听第 '+(i+1)+' 句'} onClick={()=>audition(i)} disabled={working}/>
            <div className="speechTimes">
              <NumberField tip={'第 '+(i+1)+' 句开始时间'} step={.01} precision={3} n={timed[i].start/1000} max={86400} min={0} onChange={v=>change(i,{start:local(v)-sync})}/>
              <NumberField tip={'第 '+(i+1)+' 句结束时间'} step={.01} precision={3} n={timed[i].end/1000} max={86400} min={0} onChange={v=>change(i,{end:local(v)-sync})}/>
            </div>
            <textarea aria-label={'第 '+(i+1)+' 句字幕'} rows={2} spellCheck={false} value={q.text} onChange={e=>change(i,{text:e.target.value,timing:null,score:1})} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey){e.preventDefault();split(i)}}}/>
            <div className="speechEdits">
              <Button icon={Scissors} size={12} tip={'拆分第 '+(i+1)+' 句'} onClick={()=>split(i)}/>
              <Button icon={Merge} size={12} tip={'将第 '+(i+1)+' 句与下一句合并'} onClick={()=>merge(i)} disabled={i===rows.length-1}/>
              <Button icon={Trash2} size={12} tip={'删除第 '+(i+1)+' 句'} onClick={()=>{stop();setRows(rows.filter((_,j)=>j!==i));index(Math.min(i,rows.length-2))}}/>
            </div>
            {q.score<.56&&<i title="识别置信度偏低，请试听核对"/>}
          </div>)}
        </div>:<div className="speechEmpty">
          <div>{Array.from({length:47},(_,i)=><i key={i} style={{height:Math.round(5+Math.abs(Math.sin(i*.76)*Math.sin(i*.17)*Math.cos(i*.21)*44))}}/>)}</div>
          <b>{b?'正在电脑上处理声音':'识别后在这里校对'}</b>
          <span>{b?'可以随时取消，原素材会保留。':'可以改字、试听、分行和调整每句时间。'}</span>
        </div>}
        {rows.length>0&&!align&&<div className="speechBar bottom">
          <span>时间单位为秒 · 回车拆句</span><div className="spacer"/>
          {['srt','lrc'].map(fmt=><Button key={fmt} kind="soft" size={12} icon={Download} disabled={working||!!warning} onClick={()=>saveAs(fmt)}>{fmt.toUpperCase()}</Button>)}
        </div>}
      </div>
    </div>
    {(warning||error||note)&&<div className={'speechMessage '+(warning||error?'dangerText':'hint')} role="status">{error||warning||note}</div>}
    <Foot label="生成字幕图层" icon={Check} disabled={!rows.length||working||align||!!warning} action={apply}/>
  </>
}
