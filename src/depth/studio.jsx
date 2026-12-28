import React,{useRef,useMemo,useState,useEffect,useLayoutEffect} from 'react'
import {Import,TriangleAlert,Undo2,Redo2,X,Trash2,Layers,Plus,Download,Check as Accept,ScanLine,Paintbrush,Pause,Play,Square,FileImage,Film,Blend,RefreshCcw,LockKeyhole} from 'lucide-react'
import {Button,Drop} from '../ui.jsx'
import {get,patch,edit,addMedia,importFiles,toast} from '../state.mjs'
import {id} from '../project.mjs'
import {native,projectBudget} from '../bridge.mjs'
import {tr} from '../locale/i18n.mjs'
import {clamp,round} from '../math.mjs'
import {depthEligible,createDepth,depthTick,depthPair,depthAt,depthBytes,depthNumbers,validateDepth,sampleTimes,mapValue} from './data.mjs'
import {makeMedia} from '../board/session.mjs'
import {initialMap} from './paint.mjs'
import {depthEngine} from './engine.mjs'
import {depthSize} from './analyze.mjs'
import {depthSurfaceSize} from './pass.mjs'
import {projectBytes} from './draft.mjs'
import {analysisPlan,clipRange,shotAt,depthLayer,outputBudget,captureStroke} from './edit.mjs'
import {DepthIcon} from './icon.jsx'
import {Viewer} from './view.jsx'
import {Adjustments,Check,Choose,Field,Param,Segments} from './controls.jsx'

const historyLimit=64
const toMiB=bytes=>round(bytes/1048576,1)
const stopError=e=>e?.name==='AbortError'
const defaults={tool:'set',size:80,value:80,opacity:100,softness:52,tolerance:5,feather:0,single:true,pressure:true}
const startSession=l=>l.depthMap?{...l.depthMap,enabled:true}:createDepth()

// The undo buffer keeps empty intermediate records cheap, shares frame data
// between edits and trims the oldest snapshots after large re-analyses.
function trimHistory(stack){
  const seen=new Set()
  let bytes=0
  for(let i=stack.length-1;i>=0;i--){
    if(i<stack.length-historyLimit){stack.splice(0,i+1);return}
    const {frames,strokes}=stack[i]
    if(!seen.has(frames)){
      seen.add(frames)
      for(const frame of Object.values(frames)){
        if(!seen.has(frame)){seen.add(frame);bytes+=frame.bytes.length}
      }
    }
    if(!seen.has(strokes)){
      seen.add(strokes)
      for(const {region} of strokes)if(region&&!seen.has(region)){
        seen.add(region);bytes+=region.mask.bytes.length
      }
    }
    if(bytes>projectBudget&&i<stack.length-1){stack.splice(0,i+1);return}
  }
}
function useDraft(layer){
  const [initial]=useState(()=>startSession(layer)),[d,replace]=useState(initial)
  const h=useRef({prev:[],next:[],current:initial,key:'',time:0}).current
  function update(change,key=''){
    const value=change(h.current)
    if(!value||value===h.current)return
    if(!key||h.key!==key||performance.now()-h.time>650){
      h.prev.push(h.current)
      if(h.prev.length>historyLimit||value.frames!==h.current.frames||value.strokes.at(-1)?.region)trimHistory(h.prev)
    }
    h.time=performance.now();h.key=key;h.next=[];h.current=value;replace(value)
  }
  function set(values,key){update(cur=>({...cur,...values}),key)}
  function undo(redo=false){
    const from=redo?h.next:h.prev,to=redo?h.prev:h.next
    if(!from.length)return
    h.key='';to.push(h.current);h.current=from.pop();replace(h.current)
  }
  return {d,set,update,undo,canUndo:h.prev.length>0,canRedo:h.next.length>0,dirty:d!==initial}
}

function Empty({s}){
  const media=s.p.assets.filter(depthEligible)
  const [target,select]=useState(media[0]?.id||'')
  const asset=media.find(a=>a.id===target)
  return <div className="dpEmpty">
    <Button icon={X} tip="关闭" onClick={()=>patch({modal:null})} className="dpDismiss"/>
    <DepthIcon size={38}/><h2>深度图</h2>
    <p>先在合成里加入图片或视频，就能生成深度图、局部修深或调整焦点。</p>
    {!!media.length&&<div className="dpRow">
      <Drop rawLabels tip="选择工程素材" value={target} options={media.map(a=>[a.id,a.name])} onChange={select}/>
      <Button kind="soft" disabled={!asset} icon={Plus} onClick={()=>addMedia(asset)}>加入合成</Button>
    </div>}
    <Button kind="solid" icon={Import} disabled={!!s.busy} onClick={()=>importFiles(null,null,{forDepth:true})}>导入图片或视频</Button>
    <p role="status">{s.busy||s.notice}</p>
  </div>
}
export function DepthStudio({s,m}){
  const options=useMemo(()=>s.p.layers.filter(l=>depthEligible(l)&&l.end>0&&l.start<s.p.frames),[s.p])
  const [selected,select]=useState(m.id||s.selected)
  const layer=options.find(l=>l.id===selected)||options.find(l=>l.id===s.selected)||
    options.find(l=>!l.locked&&!l.hidden&&l.start<=s.frame&&s.frame<l.end)||options.find(l=>!l.locked)||options[0]
  useEffect(()=>{
    if(layer)return
    const close=()=>patch({modal:null})
    window.addEventListener('depthExit',close)
    return ()=>window.removeEventListener('depthExit',close)
  },[layer])
  if(!layer)return <Empty s={s}/>
  return <Session key={layer.id} {...{s,layer,select,options}}/>
}

function Generation({api}){
  const {layer:l,d,set,frame,range,interval,chooseRange,busy,ready,run,openFile,manual,missing,skip,device,bytes,remove,total}=api
  const video=l.type==='video',[a,b]=interval
  const shape=depthSize(api.width,api.height,d.quality)
  const count=Math.ceil((b-a)/d.step)+1
  return <aside className="dpLeft">
    <div className="dpPanelScroll">
      <div className="dpHead"><h3>智能生成</h3><span className="dpDevice" title="本机分析">{device||'LOCAL'}</span></div>
      <Segments label="分析精度" value={d.quality} change={quality=>set({quality})} options={{fast:'快速',normal:'均衡',fine:'精细'}}/>
      <div className="dpResolution"><span>{shape.w} × {shape.h}</span><span>{'分析分辨率'}</span></div>
      <Choose label="计算设备" value={d.device} options={{auto:'自动 · 优先 GPU',cpu:'仅 CPU'}} change={device=>set({device})}/>
      <button className="dpWide dpGenerate" disabled={!ready||!native||busy} onClick={()=>run(false)}><ScanLine size={16}/>{video?'生成当前帧':'生成深度图'}</button>
      {!native&&<p className="dpHint">智能生成仅在 Windows 桌面版可用。</p>}
      {video&&<>
        <div className="dpHead"><h3>视频范围</h3><button className="dpMini" onClick={()=>chooseRange([range.from,range.to])}>工作区</button></div>
        <div className="dpRangeEdit">
          <div><button title="从当前帧开始" onClick={()=>chooseRange([frame,Math.max(b,frame)])}>起始帧</button>
            <Field label="分析起始帧" min={range.start} max={b} step={1} digits={0} value={a} change={v=>chooseRange([v,b])}/></div>
          <span>–</span>
          <div><button title="到当前帧结束" onClick={()=>chooseRange([Math.min(a,frame),frame])}>结束帧</button>
            <Field label="分析结束帧" min={a} max={range.last} step={1} digits={0} value={b} change={v=>chooseRange([a,v])}/></div>
        </div>
        <Param api={api} k="step" label="帧间隔" step={1} digits={0} unit=""/>
        <Param api={api} k="temporal" label="时序稳定"/>
        <Check label="仅补缺帧" value={missing} change={skip}/>
        <button className="dpWide" disabled={!ready||!native||busy} onClick={()=>run(true)}><Film size={15}/>{'分析范围'} · {count} 帧</button>
        <div className="dpHead"><h3>未分析帧</h3></div>
        <Choose label="帧间采样" value={d.sampling} options={{nearest:'最近一帧',blend:'保护边缘插值',hold:'保持前帧'}} change={sampling=>set({sampling})}/>
        <Choose label="范围外" value={d.outside} options={{keep:'沿用首尾帧',off:'显示原图'}} change={outside=>set({outside})}/>
      </>}
      <div className="dpHead"><h3>其他来源</h3></div>
      <input hidden type="file" accept="image/png,image/jpeg,image/webp,image/bmp" ref={api.file} aria-label="选择灰度图" onChange={e=>{
        const file=e.target.files[0]
        e.target.value='';if(file)openFile(file)
      }}/>
      <button className="dpWide" disabled={busy||!ready} onClick={()=>api.file.current.click()}><FileImage size={15}/>导入灰度图</button>
      <div className="dpRow dpBlank">
        <button className="dpWide" disabled={busy||!ready} onClick={()=>manual(false)}><Paintbrush size={14}/>空白手绘</button>
        <button className="dpWide" disabled={busy||!ready} onClick={()=>manual(true)}><Blend size={14}/>纵向渐变</button>
      </div>
      <div className="dpLegend"><i/><div><span>远 · 黑</span><span>近 · 白</span></div></div>
      <p className="dpHint">智能生成估计相对远近。导入灰度图时按画幅对齐，支持 16 位灰度 PNG。</p>
      {!!total&&<div className="dpMapInfo">
        <div className="dpHead"><h3>深度数据</h3><span>{toMiB(bytes)} MiB</span></div>
        <span>{total} 帧　·　{'笔迹数'} {d.strokes.length}</span>
        <button disabled={!api.pair?.exact} className="dpMini" onClick={()=>remove(false)}><Trash2 size={13}/>删除当前深度帧</button>
        {video&&<button className="dpMini" onClick={()=>remove(true)}><Trash2 size={13}/>清空深度数据</button>}
      </div>}
    </div>
  </aside>
}
function Session({s,layer:l,options,select}){
  const {p}=s
  const [range]=useState(()=>clipRange(s,l)),[frame,move]=useState(range.initial)
  const [width,height]=useMemo(()=>depthSurfaceSize(l.w,l.h),[l])
  const [interval,chooseRange]=useState([range.from,range.to])
  const [missing,skip]=useState(false),[device,setDevice]=useState('')
  const [source,setSource]=useState(null),[error,warn]=useState(''),[note,tell]=useState('')
  const [overlay,overlayMix]=useState(0)
  const [view,show]=useState(l.depthMap?.mode&&l.depthMap.mode!=='map'?'result':'map'),[tab,chooseTab]=useState(l.depthMap&&l.depthMap.mode!=='map'?'effect':'tune')
  const [brush,configure]=useState({...defaults,size:clamp(Math.round(Math.min(width,height)*.075),1,140)})
  const [pick,selectPick]=useState(''),[space,hold]=useState(false),[playing,play]=useState(false)
  const [histogram,histogramChanged]=useState(null),[token,stageReady]=useState(null)
  const [progress,report]=useState(null),[ask,confirm]=useState(null),[retry,refresh]=useState(0)
  const session=useDraft(l),{d,set,update,undo}=session
  const viewer=useRef(null),reader=useRef(null),engine=useRef(null),task=useRef(null),file=useRef(null),alive=useRef(true),stopAt=useRef(0)
  const running=!!progress
  const shot=useMemo(()=>shotAt(p,l,frame),[p,l,frame]),tick=depthTick(l,frame)
  const total=sampleTimes(d.frames).length
  const pair=useMemo(()=>depthPair(d,shot.stamp),[d.frames,d.sampling,d.outside,shot.stamp])
  const live=useMemo(()=>depthAt(d,tick),[d,tick])
  const bytes=useMemo(()=>depthBytes(d),[d.frames,d.strokes])
  const ready=!!source&&source.frame===frame,rendered=ready&&source.token===token
  const dirty=session.dirty&&(!!l.depthMap||!!total)
  const size=Math.min(width,height)
  function go(f){play(false);move(clamp(Math.round(f),range.start,range.last))}
  function pen(opts){configure(prev=>({...prev,...opts}))}
  function switchTab(k){
    play(false);selectPick('');chooseTab(k)
    if(k==='effect')show('result')
    if(k==='paint'&&(view==='result'||view==='source'))show('map')
    if(k==='tune'&&view==='source')show('map')
  }
  function paint(line){
    if(!line.points.length||line.tool==='ramp'&&line.points.length===1)return
    update(cur=>({...cur,strokes:[...cur.strokes,line]}))
  }
  function take(k,raw,mapped){
    const rawLevel=round(raw/65535*100,2),value=round(mapped/65535*100,2)
    if(k==='value'){pen({value:rawLevel,tool:brush.tool==='fill'?'fill':'set'});switchTab('paint')}
    if(k==='low')set({low:clamp(rawLevel,0,round(d.high-.1,2))})
    if(k==='high')set({high:clamp(rawLevel,round(d.low+.1,2),100)})
    if(k==='focal'){update(cur=>mapValue(cur,'focal',tick,value));show('result')}
    tell(tr('取样深度')+' '+value+'%　·　'+mapped+' / 65535')
  }
  function stop(){
    const job=task.current
    if(!job)return
    job.stop=true;job.wake?.();job.reader?.dispose()
    engine.current?.close()
  }
  function togglePause(){
    const job=task.current
    if(!job||job.stop)return
    job.paused=!job.paused
    if(!job.paused)job.wake?.()
    report(prev=>prev&&({...prev,paused:job.paused}))
  }
  useEffect(()=>{
    alive.current=true
    reader.current=makeMedia(p,l,[width,height])
    engine.current=depthEngine()
    return ()=>{
      alive.current=false;stop();reader.current?.dispose();engine.current?.close()
    }
  },[p,l,retry])
  useEffect(()=>{
    let valid=true
    warn('')
    reader.current.read(shot.at).then(image=>{
      if(valid&&image)setSource({frame,token:{},image})
    }).catch(err=>{if(valid){play(false);warn(err.message)}})
    return ()=>{valid=false}
  },[frame,shot,retry])
  useEffect(()=>{
    if(!playing||!rendered||running||ask)return
    const now=performance.now()
    const delay=Math.max(0,Math.min(1000/p.fps,stopAt.current-now))
    const handle=setTimeout(()=>{
      stopAt.current=performance.now()+1000/p.fps
      move(f=>f>=range.last?range.start:f+1)
    },delay)
    return ()=>clearTimeout(handle)
  },[frame,playing,rendered,running,ask])
  useEffect(()=>{
    if(pick)play(false)
  },[pick])
  function guard(action){
    play(false)
    if(dirty)confirm({message:'有未应用的深度调整，要放弃这些修改吗？',button:'放弃修改',action})
    else action()
  }
  function exit(){
    if(ask){confirm(null);return}
    if(running){stop();return}
    if(pick){selectPick('');return}
    guard(()=>patch({modal:null}))
  }
  useEffect(()=>{
    function key(e){
      if(e.target.closest?.('input:not([type=range]),textarea,select')||ask||running)return
      if((e.ctrlKey||e.metaKey)&&['KeyY','KeyZ'].includes(e.code)){
        e.preventDefault();play(false);undo(e.shiftKey||e.code==='KeyY');return
      }
      if(e.ctrlKey||e.metaKey||e.altKey)return
      if(e.code==='Space'&&!e.target.matches?.('button:focus-visible')){
        e.preventDefault();hold(true)
      }
      if(e.target.closest?.('input,button,.dpCurve'))return
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();go(frame+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1))}
      if(e.code==='KeyB'&&!e.repeat){
        switchTab('paint')
        if(['fill','erase','ramp'].includes(brush.tool))pen({tool:'set'})
      }
      if(e.code==='KeyG'&&!e.repeat){
        switchTab('paint');pen({tool:'fill'})
        if(!overlay)overlayMix(35)
      }
      if(e.code==='KeyE'&&!e.repeat){switchTab('paint');pen({tool:'erase'})}
      if(tab==='paint'&&(e.key==='['||e.key===']'))pen({size:clamp(Math.round(brush.size*(e.key==='['?.83:1.2)+(e.key==='['?-1:1)),1,Math.min(size*2,1800))})
    }
    const release=e=>{if(e.code==='Space'||e.type==='blur')hold(false)}
    window.addEventListener('keydown',key);window.addEventListener('keyup',release);window.addEventListener('blur',release);window.addEventListener('depthExit',exit)
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',release);window.removeEventListener('blur',release);window.removeEventListener('depthExit',exit)}
  })
  function begin(text,range=false){
    if(task.current||!ready)return
    play(false);warn('');tell('');selectPick('')
    const job=task.current={stop:false,paused:false,range}
    report({text,range,done:0,total:0});return job
  }
  function finish(job){
    job.reader?.dispose()
    if(task.current!==job)return
    task.current=null
    if(alive.current)report(null)
  }
  function manual(gradient){
    try{
      const record=initialMap(width,height,gradient)
      set({frames:{...d.frames,[shot.stamp]:record},...(!total&&d.smooth===depthNumbers.smooth[2]?{smooth:0}:{})})
      chooseTab('paint');show('map');overlayMix(gradient?0:35);play(false);warn('');selectPick('')
      if(gradient)pen({tool:'set'})
      tell('拖动笔刷修改深度，原始素材保持不变。')
    }catch(e){warn(e.message)}
  }
  async function fill(u,v){
    if(!pair||brush.opacity<=0)return
    const job=begin('正在选取相连区域…')
    if(!job)return
    try{
      const {region,count}=await engine.current.fill(source.image,u,v,brush.tolerance,brush.feather)
      if(job.stop||!alive.current)return
      if(bytes+region.mask.bytes.length+512>outputBudget(get().doc,l,projectBudget)){
        throw Error('工程超过 192 MB。请删除部分深度帧或缩短范围后重试。')
      }
      const line=captureStroke('fill',brush,l.type==='video'&&brush.single,size,shot.stamp)
      line.points.push([clamp(u,0,1),clamp(v,0,1),1])
      line.region=region
      paint(line)
      tell(tr('已填充区域')+'　'+count.toLocaleString()+' px')
    }catch(e){if(!stopError(e)&&!job.stop)warn(e.message)}
    finally{finish(job)}
  }
  async function openFile(file){
    const job=begin('正在导入灰度图…')
    if(!job)return
    try{
      const record=await engine.current.load(file)
      if(!alive.current||job.stop)return
      set({frames:{...d.frames,[shot.stamp]:record},...(!total&&d.smooth===depthNumbers.smooth[2]?{smooth:0}:{})})
      show('map')
      tell(tr('已导入灰度图')+'　'+record.w+' × '+record.h)
    }catch(e){if(!stopError(e)&&!job.stop)warn(e.message)}
    finally{finish(job)}
  }
  async function run(batch){
    const job=begin('正在加载本地模型…',batch)
    if(!job)return
    const frames={...d.frames}
    let done=0,count=0,startTime=performance.now(),lastUpdate=0,first=null,last=null
    try{
      const plan=batch?analysisPlan(p,l,interval[0],interval[1],d.step).filter(item=>!missing||!frames[item.stamp]):[shot]
      count=plan.length
      if(!count){tell('范围内的深度帧已齐全。');return}
      report({text:'正在加载本地模型…',range:batch,done,total:count})
      let remaining=outputBudget(get().doc,l,projectBudget)-bytes-65536
      if(batch)job.reader=makeMedia(p,l,[width,height])
      for(const step of plan){
        if(job.paused&&!job.stop)await new Promise(wake=>{job.wake=wake})
        if(job.stop||!alive.current)break
        const image=batch?await job.reader.read(step.at):source.image
        if(job.stop||!image)break
        const follow=last!=null&&Math.abs(step.stamp-last)<100000
        const {record,device}=await engine.current.analyze(image,d,follow,batch&&count>1?12:16)
        if(job.stop||!alive.current)break
        const prior=frames[step.stamp]
        const delta=record.bytes.length-(prior?.bytes.length||0)+(prior?0:100)
        if(remaining<delta||!prior&&total+done>=49999)throw Error('深度数据已接近工程容量上限。已保留完成的帧，请缩短范围或增大帧间隔。')
        remaining-=delta
        if(!follow&&prior?.cut)record.cut=true
        frames[step.stamp]=record
        done++;first??=step.f;last=step.stamp
        const now=performance.now()
        if(now-lastUpdate>120||done===count){
          setDevice(device)
          report({text:'正在生成深度图…',range:batch,done,total:count,paused:job.paused,seconds:(now-startTime)/1000})
          lastUpdate=now
        }
      }
    }catch(e){
      if(!job.stop&&alive.current&&!stopError(e))warn(e.message)
    }finally{
      if(alive.current&&done){
        set({frames})
        if(!depthPair({...d,frames},shot.stamp)?.exact&&first!=null)go(first)
        show(tab==='effect'?'result':'map')
        tell(tr(job.stop?'已停止并保留':'已生成')+' '+done+' / '+count+' '+tr('帧')+'　·　'+round((performance.now()-startTime)/1000,1)+' s')
      }else if(alive.current&&job.stop)tell('已停止分析')
      finish(job)
    }
  }
  async function savePNG(){
    const current=viewer.current
    if(!pair||!rendered||current?.token!==source.token||current?.settings!==live){warn('请等待当前画面更新后再导出。');return}
    const job=begin('正在导出深度图…')
    if(!job)return
    try{
      const {values,w,h}=current.pass.read()
      const saved=await engine.current.save(values,w,h,l.name+(l.type==='video'?'-'+String(frame).padStart(5,'0'):''))
      if(saved&&!job.stop)tell(tr('已导出 16 位灰度 PNG')+'　'+w+' × '+h)
    }catch(e){if(!stopError(e)&&!job.stop)warn(e.message)}
    finally{finish(job)}
  }
  function remove(all){
    const frames={...d.frames}
    if(all)set({frames:{},strokes:[]})
    else{
      delete frames[shot.stamp]
      set({frames,strokes:d.strokes.filter(line=>line.at!==shot.stamp)})
    }
    tell('已移除深度帧，可撤销。')
  }
  function commit(mode){
    if(running||(!total&&mode!=='remove')||l.locked&&mode!=='new')return
    play(false);warn('')
    const key=mode==='new'?id():l.id
    try{
      const ok=edit((target,_,doc)=>{
        const src=target.layers.find(q=>q.id===l.id)
        if(!src||src.locked&&mode!=='new'||src.asset!==l.asset)return false
        if(mode==='remove')delete src.depthMap
        else{
          const apply={...d,enabled:true}
          validateDepth({type:l.type,depthMap:apply})
          if(mode==='new'){
            const created=depthLayer(src,apply,key,tr('深度图')+' · '+l.name)
            target.layers.splice(target.layers.indexOf(src),0,created)
          }else src.depthMap=apply
          if(projectBytes(doc)>projectBudget)throw Error('工程超过 192 MB。请删除部分深度帧或缩短范围后重试。')
        }
      },'',{frame,modal:null,selected:key,layerIds:[key],layerAnchor:key,tool:'select',inspect:'属性',graph:null,graphProp:'',keySel:null,
        modeling:false,modelScene:false,modelReturn:null,showHandles:false,layerMenu:null})
      if(!ok){warn('无法写入图层，请检查工程或锁定状态');return}
      toast(mode==='new'?'已新建独立深度图层':mode==='remove'?'已移除深度图':'深度图已应用，可在属性中继续编辑。')
    }catch(e){warn(e.message)}
  }
  const api={...session,layer:l,interval,chooseRange,missing,skip,bytes,frame,p,range,go,source,ready,rendered,stageReady,
    width,height,size,live,pair,shot,tick,overlay,overlayMix,tab,switchTab,view,show,selectPick,pick,brush,pen,paint,take,viewer,space,playing,play,
    busy:running,histogram,histogramChanged,run,manual,fill,file,openFile,warn,device,total,remove,error}
  return <div className="dpStudio">
    <div className="dpTop" inert={!!ask||running}>
      <div className="dpTitle"><DepthIcon size={22}/><h2>深度图</h2></div>
      <Drop rawLabels tip="深度图目标" value={l.id} options={options.map(q=>[q.id,(p.layers.indexOf(q)+1)+'　/　'+q.name])}
        onChange={next=>{if(next!==l.id)guard(()=>select(next))}}/>
      <div className="dpRow">
        <Button icon={Undo2} size={16} tip="撤销深度调整" disabled={!session.canUndo} onClick={()=>{play(false);undo()}}/>
        <Button icon={Redo2} size={16} tip="重做深度调整" disabled={!session.canRedo} onClick={()=>{play(false);undo(true)}}/>
      </div>
      <div className="dpPush"/>
      {l.depthMap&&!l.locked&&<Button icon={Trash2} size={14} tip="移除深度图" onClick={()=>confirm({message:'移除图层上的深度图和所有修整记录？',button:'移除深度图',action:()=>commit('remove')})}/>}
      <Button icon={Download} kind="soft" size={14} disabled={!pair||!rendered} onClick={savePNG}>导出 16 位 PNG</Button>
      <Button icon={Layers} kind="soft" size={14} disabled={!total} onClick={()=>commit('new')}>新建深度图层</Button>
      <Button icon={Accept} kind="solid" size={15} disabled={!total||l.locked} onClick={()=>commit('apply')}>应用到图层</Button>
      <Button icon={X} size={17} tip="关闭深度图" onClick={exit}/>
    </div>
    <div className="dpBody" inert={!!ask||running}>
      <Generation api={api}/>
      <Viewer api={api}/>
      <Adjustments api={api}/>
    </div>
    <div className={'dpStatus'+(error?' error':'')} role={error?'alert':'status'}>
      {error?<><TriangleAlert size={14}/><span title={error}>{error}</span>
        {!ready&&<Button icon={RefreshCcw} size={13} onClick={()=>refresh(n=>n+1)}>重试</Button>}
        <Button icon={X} size={14} tip="关闭提示" onClick={()=>warn('')}/></>:l.locked?<><LockKeyhole size={14}/><span>图层已锁定，可导出或新建独立深度图层。</span></>:
        <span>{note||'滚轮缩放 · 中键拖动画面 · Alt 单击取样'}</span>}
      <div className="dpPush"/>
      {dirty&&<span className="dpDirty">未应用</span>}
      {pair&&<span>{pair.one.w} × {pair.one.h}　·　{pair.one.bits} bit</span>}
    </div>
    {progress&&<div className="dpOverlay">
      <div className="dpPrompt" role="status">
        <DepthIcon size={28}/>
        <h3>{progress.paused?'已暂停分析':progress.text}</h3>
        {progress.total>0&&<>
          <progress value={progress.done} max={progress.total}/>
          <p>{progress.done} / {progress.total}　{device||''}{progress.seconds?'　·　'+round(progress.seconds,1)+' s':''}</p>
        </>}
        <div className="dpRow">
          {progress.range&&<Button kind="soft" icon={progress.paused?Play:Pause} onClick={togglePause}>{progress.paused?'继续分析':'暂停分析'}</Button>}
          <Button kind="soft" icon={Square} size={12} onClick={stop}>{progress.range?'停止并保留':'取消'}</Button>
        </div>
      </div>
    </div>}
    {ask&&<div className="dpOverlay">
      <div className="dpPrompt" role="alertdialog" aria-label={ask.message}>
        <TriangleAlert size={23}/><h3>{ask.message}</h3>
        <div className="dpRow">
          <Button kind="solid" autoFocus onClick={()=>confirm(null)}>继续编辑</Button>
          <Button kind="soft" onClick={()=>{confirm(null);ask.action()}}>{ask.button}</Button>
        </div>
      </div>
    </div>}
  </div>
}
