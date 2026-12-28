import {tr} from './locale/i18n.mjs'
import React,{useState,useEffect,useMemo,useRef} from 'react'
import {Mic,Square,Play,Volume2,Headphones,Plus,RotateCcw,Scissors,X,Check} from 'lucide-react'
import {Button,Row,Drop,NumberField,CheckBox} from './ui.jsx'
import {get,patch,edit,pause,seek,toast,selected} from './state.mjs'
import {makeAsset} from './media.mjs'
import {layer} from './project.mjs'
import {clipFrames} from './retime.mjs'
import {VoiceCapture,micError} from './voice-capture.mjs'
import {native,call} from './bridge.mjs'
import {sampleRate as rate,minimumSamples,maximumSamples,envelope,speechBounds,peakOf,indexedPeak,decibels,takeRange,wavOf} from './voice-pcm.mjs'
import {timecode,clamp} from './math.mjs'

const storage='paxallax.voice.v1'
function preferences(){
  let v={}
  try{v=JSON.parse(localStorage.getItem(storage))||{}}catch{}
  return {count:[0,3,5].includes(v.count)?v.count:3,clean:!!v.clean,mix:!!v.mix}
}
const sec=n=>(n/rate).toFixed(2)
const seconds=t=>Math.floor(t/60).toString().padStart(2,'0')+':'+(Math.max(0,t)%60).toFixed(2).padStart(5,'0')
function soundTrack({pcm,from,to,gain}){return takeRange(pcm,from,to,gain)}
function previewClip(p,start,asset,name){
  const end=start+clipFrames(asset.duration,p.fps)
  const sound=layer({...p,frames:Math.max(p.frames,end)},'audio',start,{asset:asset.id,name,end,volume:100,muted:false})
  return edit(project=>{
    if(!project.assets.some(a=>a.id===asset.id))project.assets.push(asset)
    project.layers.push(sound)
    project.frames=Math.max(project.frames,end)
  },'',{selected:sound.id,inspect:'属性',tab:'素材',frame:start,modal:null,menu:null,playing:false,keySel:null,voiceMix:null})
}
function releasePlayer(player){
  if(!player)return
  player.audio.onended=player.audio.onerror=null
  player.audio.pause();player.audio.removeAttribute('src')
  URL.revokeObjectURL(player.url)
}
function VoiceWave({take,history,meter,playing,position,recording,change}){
  const samples=take&&!recording?take.wave:history
  const length=take?.pcm.length||0
  const left=take&&!recording?take.from/length*100:0,right=take&&!recording?take.to/length*100:100
  const gain=take&&!recording?10**(take.gain/20):1
  const onRange=(side,x)=>{
    const n=Math.round(x*length)
    change(side==='from'?{from:clamp(n,0,take.to-minimumSamples)}:{to:clamp(n,take.from+minimumSamples,length)})
  }
  const handle=side=><button type="button" className="voiceHandle" aria-label={side==='from'?'调整录音起点':'调整录音终点'}
    style={{left:(side==='from'?left:right)+'%'}} role="slider" aria-valuemin={side==='from'?0:(take.from+minimumSamples)/rate}
    aria-valuemax={(side==='from'?take.to-minimumSamples:length)/rate} aria-valuenow={take[side]/rate} aria-valuetext={sec(take[side])+' 秒'}
    onPointerDown={e=>{if(e.button===0)e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return
      const box=e.currentTarget.parentElement.getBoundingClientRect();onRange(side,(e.clientX-box.x)/box.width)}}
    onKeyDown={e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
      e.preventDefault();onRange(side,e.key==='Home'?0:e.key==='End'?1:(take[side]+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?4800:480))/length)}}/>
  return <div className="voiceMonitor">
    <div className="voiceWave">
      {!samples.length&&<div className="voiceIdle"><Mic size={17}/>等待录音</div>}
      <svg viewBox="0 0 280 64" preserveAspectRatio="none" aria-hidden="true">
        {samples.map((a,i)=>{
          const x=280*(i+.5)/samples.length,h=Math.max(.65,Math.min(30,a*30*gain))
          return <line key={i} x1={x} x2={x} y1={32-h} y2={32+h} className={x/2.8<left||x/2.8>right?'dim':a*gain>1?'peak':''}/>
        })}
      </svg>
      {take&&!playing&&!recording&&<>{handle('from')}{handle('to')}</>}
      {playing&&<b style={{left:clamp(position/length*100,left,right)+'%'}}/>}
    </div>
    <div className="voiceLevel" role="meter" aria-label="输入峰值" aria-valuemin={-72} aria-valuemax={0} aria-valuenow={Math.min(0,Math.round(decibels(meter)))}>
      <i className={meter>31900?'peak':''} style={{width:clamp(100+100*decibels(meter)/72,0,100)+'%'}}/>
    </div>
    <div className="voiceDb"><span>−72</span><span>−36</span><span>−12</span><span>{meter?Math.round(decibels(meter)): '−∞'} dB</span></div>
  </div>
}

export function VoiceDialog({s,m}){
  const {p}=s,l=selected(s),fps=p.fps
  const cue=useMemo(()=>s.frame,[]),base=useMemo(()=>m.target&&l?.type==='text'?l:null,[])
  const [start,place]=useState(base?clamp(base.start,0,p.frames-1):cue)
  const [endMode,limit]=useState(base?'layer':'free')
  const [text,script]=useState(l?.type==='text'?l.text:'')
  const [title,name]=useState(tr('配音')+' '+String(1+p.layers.filter(t=>t.type==='audio'&&t.name.startsWith(tr('配音'))).length).padStart(2,'0'))
  const [options,config]=useState(preferences),[devices,setDevices]=useState([]),[device,selectDevice]=useState('')
  const [phase,setPhase]=useState('idle'),[error,warn]=useState(''),[pending,confirm]=useState(false)
  const [take,setTake]=useState(null),[previous,setPrevious]=useState(null),[elapsed,time]=useState(0)
  const [bars,draw]=useState([]),[level,meter]=useState(0)
  const capture=useRef(null),player=useRef(null),raf=useRef(0),mounted=useRef(true)
  const live=phase==='recording',review=phase==='review',asking=phase==='asking',saving=phase==='saving'
  const running=live||phase==='countdown'||asking||phase==='finishing',busy=running||saving||review
  const stopAt=endMode==='layer'&&base?base.end:endMode==='work'?s.workEnd??p.frames:endMode==='comp'?p.frames:Infinity
  const insert=take?take.start+Math.round(take.from*fps/rate):start
  const secondsLeft=(stopAt-start)/fps
  const valid=secondsLeft>=.1
  const peak=useMemo(()=>take?indexedPeak(take.pcm,take.from,take.to):0,[take?.pcm,take?.from,take?.to])
  const outer=useRef({})
  function prefs(patch){
    const next={...options,...patch}
    config(next)
    try{localStorage.setItem(storage,JSON.stringify(next))}catch{}
  }
  function devicesNow(){
    navigator.mediaDevices?.enumerateDevices?.().then(list=>{
      if(!mounted.current)return
      const available=list.filter(x=>x.kind==='audioinput'&&x.deviceId&&x.deviceId!=='default')
      setDevices(available);selectDevice(id=>available.some(x=>x.deviceId===id)?id:'')
    }).catch(()=>{})
  }
  function at(f){
    const next=clamp(Math.floor(f),0,p.frames-1)
    if(next!==get().frame||!get().playing)patch({frame:next,playing:true,priming:false,voiceMix:options.mix,keySel:null})
  }
  function halt(f){
    cancelAnimationFrame(raf.current)
    releasePlayer(player.current);player.current=null
    pause()
    patch({frame:clamp(f,0,p.frames-1),voiceMix:null,playing:false})
    setPhase('idle');time(0);meter(0)
  }
  function change(part){
    if(take&&!busy)setTake({...take,...part})
  }
  function stop(){
    if(review){halt(insert);return}
    if(capture.current){setPhase('finishing');capture.current.stop()}
  }
  function close(){
    if(saving)return
    if(running||review){stop();return}
    if(take&&!pending){confirm(true);return}
    if(pending){confirm(false);return}
    dismiss()
  }
  function dismiss(){halt(cue);patch({modal:null})}
  outer.current={close,stop,busy,phase}
  useEffect(()=>{
    mounted.current=true
    const exit=()=>outer.current.close()
    const hidden=()=>{if(document.hidden&&outer.current.busy)outer.current.stop()}
    devicesNow()
    window.addEventListener('voiceExit',exit)
    navigator.mediaDevices?.addEventListener?.('devicechange',devicesNow)
    document.addEventListener('visibilitychange',hidden)
    return()=>{
      mounted.current=false
      window.removeEventListener('voiceExit',exit)
      navigator.mediaDevices?.removeEventListener?.('devicechange',devicesNow)
      document.removeEventListener('visibilitychange',hidden)
      cancelAnimationFrame(raf.current);releasePlayer(player.current);capture.current?.dispose()
      if(get().voiceMix!=null){pause();patch({voiceMix:null})}
      if(native)call('voiceEnd').catch(()=>{})
    }
  },[])
  function startAt(frame){
    if(busy)return
    const f=clamp(Math.round(frame),0,p.frames-1)
    place(f);seek(f,true,true)
    if(take)setTake({...take,start:f})
  }
  async function begin(){
    if(busy||capture.current||!valid)return
    pause();seek(start);warn('');confirm(false);draw([]);setPhase('asking')
    const job=new VoiceCapture({
      onPeak:level=>{
        if(capture.current!==job)return
        meter(level)
        draw(b=>b.slice(-139).concat(level/32768))
      },
      onEnd:(pcm,problem)=>{
        if(!mounted.current||capture.current!==job)return
        capture.current=null
        halt(start);draw([])
        if(pcm){
          const next={pcm,start,from:0,to:pcm.length,gain:0,wave:envelope(pcm)}
          setPrevious(take&&pcm.length+take.pcm.length<=maximumSamples?take:null)
          setTake(next)
          warn(problem||(peakOf(pcm)<32?'几乎没有收到声音，请检查输入设备或切换麦克风。':''))
        }else if(problem)warn(problem)
      }
    })
    capture.current=job
    try{
      const ok=await job.begin({...options,device,countdown:options.count,limit:secondsLeft*rate})
      if(!ok||capture.current!==job)return
      devicesNow()
      const frame=()=>{
        if(capture.current!==job||job.closed||job.stopping)return
        const t=job.elapsed()
        setPhase(t<0?'countdown':'recording');time(t)
        if(t>=0)at(start+t*fps)
        raf.current=requestAnimationFrame(frame)
      }
      frame()
    }catch(e){
      if(!mounted.current||capture.current!==job)return
      capture.current=null;setPhase('idle');warn(micError(e));draw([]);meter(0)
    }
  }
  async function listen(){
    if(busy||!take||player.current)return
    warn('')
    let audio,volume
    try{audio=new Audio();volume=URL.createObjectURL(wavOf(soundTrack(take)))}
    catch{warn('无法准备试听，请缩短配音或释放内存后重试。');return}
    const play=player.current={audio,url:volume}
    audio.src=volume
    const failed=()=>{if(player.current===play){halt(insert);warn('试听失败，配音仍在，可以重新试听或保存。')}}
    audio.onended=()=>{if(player.current===play)halt(insert)}
    audio.onerror=failed
    try{
      setPhase('review')
      await audio.play()
      const frame=()=>{
        if(player.current!==play)return
        const t=audio.currentTime
        time(t);at(insert+t*fps)
        meter(take.wave[clamp(Math.floor((take.from+t*rate)/take.pcm.length*take.wave.length),0,take.wave.length-1)]*32768*10**(take.gain/20))
        raf.current=requestAnimationFrame(frame)
      }
      frame()
    }catch{failed()}
  }
  async function apply(){
    if(!take||busy||outer.current.applying)return
    outer.current.applying=true
    setPhase('saving');warn('')
    let saved
    try{
      const pcm=soundTrack(take),label=title.trim()||'配音'
      const file=native?await call('voiceSave',{pcm}):{file:new File([wavOf(pcm)],label+'.wav',{type:'audio/wav'}),type:'audio'}
      saved=file.path
      const asset=await makeAsset(file)
      if(!mounted.current||get().p!==p)throw Error('工程已改变，请重新导入本次录音。')
      if(!previewClip(p,insert,asset,label))throw Error('未能添加到合成。')
      toast(native?'已保存 WAV 并加入音频图层「'+label+'」':'已加入音频图层，浏览器版素材仅本次可用')
    }catch(e){
      if(mounted.current){setPhase('idle');warn((e.message||'未能保存录音，请重试。')+(saved?' 录音保存在 '+saved:''))}
    }finally{outer.current.applying=false}
  }
  const titleBar=asking?'等待麦克风权限':live?'录音中':phase==='countdown'?'准备录音':review?'正在试听':phase==='finishing'?'正在结束':saving?'保存中':take?'已录制':'准备配音'
  const sound=running||review,clipping=take&&peak*10**(take.gain/20)>=32767
  function hotkey(e){
    if(pending||e.nativeEvent.isComposing||e.repeat||e.ctrlKey||e.metaKey||e.target.matches('textarea,input,select'))return
    if(e.code==='KeyR'&&!busy){e.preventDefault();begin()}
    if(e.code==='Space'&&!e.target.matches('button')){
      e.preventDefault()
      if(sound)stop()
      else if(take)listen()
      else begin()
    }
  }
  return <section className="voicePanel" tabIndex={-1} onKeyDown={hotkey}>
    <header><Mic size={17}/><h2>录制配音</h2><div className="spacer"/>
      <Button icon={X} disabled={saving} tip="关闭配音" onClick={close}/>
    </header>
    {pending&&<div className="voiceConfirm" role="alertdialog" aria-modal="true" aria-label="是否丢弃未保存的配音">
      <b>这条配音还没有保存</b><p>关闭后将丢弃这次录音和上一次试录。</p>
      <Button kind="solid" autoFocus onClick={()=>confirm(false)}>继续编辑</Button>
      <Button kind="soft" onClick={dismiss}>丢弃录音并关闭</Button>
    </div>}
    <div className="voiceFlow" inert={pending}>
      <div className="voiceTransport">
        <div className="voiceInfo"><span role="status" className={live?'live':''}>{titleBar}</span><span>{timecode(s.frame,fps)}</span></div>
        <output className="voiceTime" aria-live="off">{phase==='countdown'?Math.ceil(-elapsed):seconds(sound?elapsed:take?(take.to-take.from)/rate:0)}</output>
        <VoiceWave take={take} history={bars} meter={level} playing={review} position={(take?.from||0)+elapsed*rate} recording={running} change={change}/>
        <div className="voiceBtns">
          {running?<Button kind="solid" className="stopTake" icon={Square} disabled={phase==='finishing'} onClick={stop}>{live||phase==='finishing'?'停止录音':'取消录音'}</Button>
            :<Button kind={take?'soft':'solid'} icon={take?RotateCcw:Mic} onClick={begin} disabled={busy||!valid}>{take?'重录':'开始录音'}</Button>}
          {take&&!running&&<Button kind="solid" icon={review?Square:Play} onClick={review?stop:listen} disabled={saving}>{review?'停止试听':'试听'}</Button>}
        </div>
        {!valid&&!sound&&<small className="voiceWarn">可录时段不足 0.1 秒，请提前起点或选择自由录制。</small>}
        {error&&<small className="voiceWarn" role="alert">{error}</small>}
        {live&&level>32000&&<small className="voiceWarn">输入接近削波，请降低麦克风增益。</small>}
        {!sound&&previous&&<Button kind="soft" icon={RotateCcw} size={13} disabled={busy} onClick={()=>{setTake(previous);setPrevious(take);place(previous.start);seek(previous.start);warn('')}}>换回上一条 · {sec(previous.to-previous.from)} 秒</Button>}
      </div>
      <div className="voiceCue">
        <label htmlFor="voiceText">提词稿</label>
        <textarea className="textInput" id="voiceText" value={text} rows={3} placeholder="输入台词，或选中文字图层再打开配音" onChange={e=>script(e.target.value)}/>
      </div>
      {take&&!running&&<div className="voiceRange">
        <h3>裁切与增益</h3>
        <Row title="保留起点"><NumberField tip="配音裁切起点" unit="s" n={take.from/rate} precision={3} min={0} max={(take.to-minimumSamples)/rate} step={.01} reset={0} disabled={busy} onChange={v=>change({from:clamp(Math.round(v*rate),0,take.to-minimumSamples)})}/></Row>
        <Row title="保留终点"><NumberField tip="配音裁切终点" unit="s" n={take.to/rate} precision={3} min={(take.from+minimumSamples)/rate} max={take.pcm.length/rate} step={.01} reset={take.pcm.length/rate} disabled={busy} onChange={v=>change({to:clamp(Math.round(v*rate),take.from+minimumSamples,take.pcm.length)})}/></Row>
        <Row title="音量增益"><NumberField tip="配音增益" unit="dB" n={take.gain} min={-24} max={24} step={.2} precision={1} reset={0} disabled={busy} onChange={gain=>change({gain})}/></Row>
        <div className="voiceBtns">
          <Button icon={Scissors} size={13} kind="soft" disabled={busy} onClick={()=>{
            const span=speechBounds(take.pcm)
            if(!span)return warn('未检测到有效声音。')
            change({from:span[0],to:span[1]});warn('')
          }}>裁掉静音</Button>
          <Button icon={Volume2} size={13} kind="soft" disabled={busy||!peak} onClick={()=>change({gain:clamp(Math.floor((-1-decibels(peak))*10)/10,-24,24)})}>峰值 −1 dB</Button>
          <Button icon={RotateCcw} tip="重置裁切与增益" size={15} disabled={busy} onClick={()=>change({gain:0,from:0,to:take.pcm.length})}/>
        </div>
        {clipping&&<small className="voiceWarn">峰值可能削波，请降低增益。</small>}
        <small>按原时间对齐，入点 {timecode(insert,fps)}</small>
      </div>}

      <div className="voiceOptions">
        <h3>录制设置</h3>
        <Row title="图层名称"><input className="textInput" aria-label="配音图层名称" maxLength="80" disabled={saving} value={title} onChange={e=>name(e.target.value)}/></Row>
        <Row title="输入设备"><Drop tip="配音麦克风" value={device} disabled={busy} onChange={selectDevice}
          options={[[ '', '系统默认麦克风' ],...devices.map((v,i)=>[v.deviceId,v.label||'输入设备 '+(i+1)])]}/></Row>
        <Row title="录制起点"><NumberField tip="配音开始帧" step={1} min={0} max={p.frames-1} precision={0} n={start} unit="帧" disabled={busy} onChange={startAt}/></Row>
        <div className="voiceBtns">
          <Button kind="soft" disabled={busy} onClick={()=>startAt(cue)}>播放头</Button>
          <Button kind="soft" disabled={busy} onClick={()=>startAt(s.workStart)}>工作区起点</Button>
          {l&&<Button kind="soft" disabled={busy} onClick={()=>startAt(l.start)}>图层入点</Button>}
        </div>
        <Row title="停止时间"><Drop tip="配音停止时间" disabled={busy} value={endMode} onChange={limit}
          options={[[ 'free','手动停止' ],['work','工作区末尾'],['comp','合成末尾'],...(base?[['layer','当前文字结束']]:[])]}/></Row>
        <Row title="倒数准备"><Drop tip="录音倒计时" disabled={busy} options={{0:'关闭',3:'3 秒',5:'5 秒'}} value={options.count} onChange={v=>prefs({count:+v})}/></Row>
        <CheckBox disabled={busy} checked={options.mix} onChange={mix=>prefs({mix})}>同步播放合成原声</CheckBox>
        <CheckBox disabled={busy} checked={options.clean} onChange={clean=>prefs({clean})}>抑制噪声与回声</CheckBox>
        <small><Headphones size={14}/>播放原声时建议戴耳机，避免串音。</small>
        <small>单次最长 30 分钟。加入时间轴后，WAV 将保存在本机的 Voiceovers 目录。</small>
      </div>
    </div>
    <footer inert={pending}>
      <span>48 kHz　16 bit　MONO</span>
      <Button icon={saving?Check:Plus} disabled={!take||busy} kind="solid" onClick={apply}>{saving?'正在保存':'加入时间轴'}</Button>
    </footer>
  </section>
}
