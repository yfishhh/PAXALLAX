import {QueuePanel,enqueue} from './queue-panel.jsx'
import {ListVideo} from 'lucide-react'
import {ShotPanel} from './shot-panel.jsx'
import {tr,enText} from './locale/i18n.mjs'
import {clearAutoBeats} from './beat-marks.mjs'
import {DepthStudio} from './depth/studio.jsx'
import {PsdDialog} from './psd-dialog.jsx'
import {FolderDialog} from './folders.jsx'
import {GradeDialog} from './grade-dialog.jsx'
import {ShelfDialog} from './shelf.jsx'
import {PerformancePanel} from './performance.jsx'
import {MusicPanel} from './music-panel.jsx'
import {BeatPanel} from './beat-panel.jsx'
import {ResolutionFields} from './resolution-fields.jsx'
import {sizeError,pixelsAt,outputGeometry} from './resolutions.mjs'
import {modelCommands,currentModelKeys} from './model-keymap.mjs'
import {KeymapPanel} from './keymap-panel.jsx'
import {currentKeys,changes,keyText,helpBinding,commandLabel} from './keymap.mjs'
import {Tabs} from './ui.jsx'
import {BoardDialog} from './board/board.jsx'
import {matches as searchFx} from './fx3/browse.mjs'
import React,{useRef,useState,useEffect} from 'react'
import {Button,CheckBox,Drop,Row,ColorField,NumberField,Switch} from './ui.jsx'
import {X,Check,Activity,ArrowRight,FileMusic,FilePlus2,Download,Settings2,Save,FolderOpen,AudioLines,Camera,FileText,ArrowLeftRight,ArrowDownToLine,RotateCcw,Search,BookmarkPlus,Copy} from 'lucide-react'
import {modal,patch,get,importFiles,useStudio,edit,openProject,addLayer,save,lyricsFrom,pause,mark,toast,range,setTempo,selected,applyEffect,saveFxPreset} from './state.mjs'
import LayerFinder from './layer-finder.jsx'
import {TrackStudio} from './track-studio.jsx'
import {Newton} from './physics-panel.jsx'
import {canLeave,related,mediaTracks,compSize} from './comps.mjs'
import {createPrecomp,newRig,endSession,setGizmoSize,toggleGizmoSpace} from './state.mjs'
import {shutterAngles,sampleCounts,defaults} from './motion-blur.mjs'
import {VoiceDialog} from './voice-panel.jsx'
import {SpeechDialog} from './speech-ui.jsx'
import {empty,resizeProject,focalDistance,spatial} from './project.mjs'
import {presets,specs} from './catalog.mjs'
import {parseLyrics,round,clamp,timecode} from './math.mjs'
import {outputRates,canSupersample} from './output.mjs'
import {copyText} from './crash.mjs'
import {renderMovie,cancelRender} from './export.mjs'
import {PackageDialog} from './package-dialog.jsx'
import {SourcePicker} from './source-picker.jsx'
import {call,native,pick} from './bridge.mjs'
import {graphicsDevice,engineText,videoEncoders,encoderPreference,chooseEncoder} from './acceleration.mjs'
import {motionStatus,observeMotion} from './motion-fields.mjs'
import {CacheStorage} from './cache-storage.jsx'
import {continuousWindow,hasPicture} from './review-range.mjs'
import {TripoPanel} from './tripo-panel.jsx'
import {frameCache,CACHE_SIZES,AHEAD_OPTIONS} from './frame-cache.mjs'
import {selectLanguage,setNativeLive,setAutoSave,setDirectX,directMetrics} from './state.mjs'
import {THEMES,getTheme,applyTheme} from './prefs.mjs'
const close=()=>get().modal?.type==='psd'?get().modal.respond(null):patch({modal:null})
function Foot({label,action,icon:Icon=Check,disabled=false,extra}){
  return <div className="modalFoot">{extra}<div className="spacer"/><Button kind="soft" onClick={close}>取消</Button><Button kind="solid" onClick={action} disabled={disabled} icon={Icon}>{label}</Button></div>
}
function Setup({s,newDoc}){
  const p=newDoc?empty():s.p
  const [floatColors,setFloatColors]=useState(p.floatColors===true)
  const [title,setTitle]=useState(p.title),[w,setW]=useState(p.width),[h,setH]=useState(p.height),[fps,setFps]=useState(p.fps),[seconds,setSec]=useState(round(p.frames/p.fps,4)),[bg,setBg]=useState(p.bg),[rig,setRig]=useState(false)
  const frames=Math.round(seconds*fps)
  const valid=(!sizeError(w,h)&&frames>=1&&frames<=2160000&&title.trim().length>0)
  function apply(){
    const change=p=>{resizeProject(p,w,h,fps,frames);Object.assign(p,{title:title.trim(),bg,floatColors})}
    if(newDoc){
      change(p)
      if(rig){
        import('./project.mjs').then(async({layer,setParent})=>{
          const a=layer(p,'null',0,{name:tr('运镜控制')}),b=layer(p,'camera',0,{name:tr('主摄像机')})
          p.layers.push(a,b);setParent(p,b,a.id,0);await openProject(p)
        })
      }else openProject(p)
    }else edit(change,'',{modal:null,frame:clamp(Math.round(s.frame*fps/p.fps),0,frames-1),workStart:0,workEnd:null,keySel:null})
  }
  return <>
    <Row title="名称"><input className="textInput" value={title} aria-label="合成名称" autoFocus={newDoc} onFocus={e=>{if(newDoc)e.target.select()}} onKeyDown={e=>{if(e.key==='Enter'&&valid&&!e.nativeEvent.isComposing)apply()}} onChange={e=>setTitle(e.target.value)} maxLength={72}/></Row>
    <ResolutionFields w={w} h={h} change={(a,b)=>{setW(a);setH(b)}}/>
    <Row title="帧率"><Drop tip="合成帧率" value={fps} options={[12,15,24,25,30,48,50,60,120].map(n=>[n,n+' fps'])} onChange={v=>setFps(+v)}/></Row>
    <Row title="时长"><NumberField tip="合成时长" unit="秒" n={seconds} onChange={setSec} step={.1} min={1/fps} max={18000} precision={4}/><span>{frames} 帧</span></Row>
    <Row title="背景"><ColorField color={bg} onChange={setBg}/></Row>
    <Row title="连续调色"><Drop tip="连续调色精度" value={floatColors?'float':'legacy'}
      options={[['float','高精度 · 合并计算'],['legacy','兼容 · 逐步取整']]} onChange={v=>setFloatColors(v==='float')}/></Row>
    {!newDoc&&floatColors!==p.floatColors&&<p className="hint">切换精度会改变连续调色的舍入结果，预览和导出同步生效。</p>}
    {newDoc&&<CheckBox checked={rig} onChange={setRig}>同时创建摄像机和运镜空对象</CheckBox>}
    {!valid&&!sizeError(w,h)?<p className="dangerText">请填写名称，总帧数需在 1 至 2160000 之间。</p>:!newDoc&&seconds<p.frames/p.fps-.001?<p className="hint">超出合成区间的图层会保留，可延长时长找回。</p>:null}
    <Foot label={newDoc?'创建项目':'应用'} disabled={!valid} action={apply}/>
  </>
}
function NewCamera({s,m}){
  const [type,setType]=useState('two'),[lens,setLens]=useState(35),[dof,setDOF]=useState(false),[aperture,setAperture]=useState(32)
  const [focus,setFocus]=useState(null),[follow,setFollow]=useState(true),[rig,setRig]=useState(!!m.rig)
  const [name,setName]=useState(tr('摄像机 ')+(s.p.layers.filter(l=>l.type==='camera').length+1))
  const distance=round(s.p.width*lens/36,3)
  function create(){
    const v={name:name.trim()||'摄像机',nodeMode:type,focal:lens,z:-distance,focus:focus??distance,aperture,dof,focusLock:follow&&type==='two'}
    close()
    if(rig)newRig(v);else addLayer('camera',v)
    patch({view:'camera',tool:'select'})
  }
  return <>
    <Row title="名称"><input className="textInput" value={name} maxLength={64} aria-label="摄像机名称" onChange={e=>setName(e.target.value)}/></Row>
    <div className="cameraType">{[['one','单节点摄像机','用位置和旋转控制方向'],['two','双节点摄像机','朝向目标点或跟随图层']].map(([v,t,help])=>
      <button key={v} className={type===v?'on':''} aria-pressed={type===v} aria-label={t} onClick={()=>setType(v)}>
        <b>{t}</b><small>{help}</small>
      </button>)}</div>
    <Row title="焦距"><Drop tip="镜头预设" value={lens} options={[...new Set([15,18,24,28,35,50,85,105,135,200,lens])].sort((a,b)=>a-b).map(v=>[v,v+' mm'])} onChange={v=>setLens(+v)}/><NumberField n={lens} min={5} max={300} step={.5} unit="mm" tip="镜头焦距" onChange={setLens}/></Row>
    <p className="hint">水平视角 {round(2*Math.atan(18/lens)*180/Math.PI,1)}°　初始 Z 为 −{round(distance,1)} px</p>
    <Row title="景深"><Switch checked={dof} label="启用景深" onChange={setDOF}/></Row>
    {dof&&<>
      {type==='two'&&<CheckBox checked={follow} onChange={setFollow}>焦点跟随目标</CheckBox>}
      {(!follow||type==='one')&&<Row title="对焦距离"><NumberField n={focus??distance} min={1} max={100000} tip="初始对焦距离" step={5} unit="px" onChange={setFocus}/></Row>}
      <Row title="光圈"><NumberField n={aperture} min={0} max={500} step={1} tip="初始光圈" unit="px" onChange={setAperture}/></Row>
    </>}
    <CheckBox checked={rig} onChange={setRig}>同时创建并绑定运镜空对象</CheckBox>
    <Foot label="创建摄像机" icon={Camera} action={create}/>
  </>
}
function Lyrics({s,m}){
  const [text,setText]=useState(m.text||''),[style,setStyle]=useState(0),[seconds,secs]=useState(2.5),[markers,setMarkers]=useState(false)
  const rows=parseLyrics(text),all=[...presets,...s.userPresets]
  async function read(){
    try{
      const [file]=await pick('.lrc,.srt,.txt')
      if(file){
        const buf=await file.arrayBuffer()
        let str=new TextDecoder().decode(buf)
        if(str.includes('�'))str=new TextDecoder('gb18030').decode(buf)
        setText(str)
      }
    }catch(e){toast(e.message)}
  }
  return <>
    <div className="flex"><Button kind="soft" icon={FileText} onClick={read}>读取 LRC / SRT / TXT</Button><div className="spacer"/><span>{rows.length} 行</span></div>
    <textarea aria-label="歌词文本" rows="8" value={text} onChange={e=>setText(e.target.value)} placeholder={'粘贴歌词，每行一句。也可以使用带时间码的歌词。\n\n[00:00.00]风把云写成信\n[00:02.40]寄往海的另一边'}/>
    <Row title="文字预设"><Drop value={style} tip="歌词样式" options={all.map((x,i)=>[i,x.name+'  ·  '+x.category])} onChange={v=>setStyle(+v)}/></Row>
    <Row title="定时方式"><Drop tip="定时方式" options={[[0,rows[0]?.time!=null?'使用文件时间码':'从播放头等距排列'],[1,'按时间轴标记逐句对齐']]} value={+markers} onChange={v=>setMarkers(!!+v)}/></Row>
    {(rows[0]?.time==null||markers)&&<Row title={markers?'末句时长':'每句时长'}><NumberField n={seconds} onChange={secs} min={.1} max={90} step={.1} unit="秒"/></Row>}
    <p className="hint">{markers?'当前有 '+s.p.markers.length+' 个打点，至少需要 '+rows.length+' 个。':'每句生成一个独立的 2D 文字图层，默认放在画面下方，不随摄像机移动。'}</p>
    <Foot label="建立歌词图层" icon={FileMusic} disabled={!rows.length} action={()=>lyricsFrom(text,all[style].props,seconds,markers)}/>
  </>
}
function Beats({s}){
  const {p}=s,sounds=mediaTracks(p).filter(l=>p.assets.find(a=>a.id===l.asset)?.hasAudio)
  const [track,set]=useState(sounds.find(a=>a.id===s.selected)?.id||sounds[0]?.id),taps=useRef([])
  function tap(){
    const a=taps.current,now=performance.now()
    if(now-a.at(-1)>2000)a.length=0
    a.push(now);if(a.length>9)a.shift()
    if(a.length>1)edit(p=>p.bpm=clamp(round(60000*(a.length-1)/(now-a[0]),1),20,400),'tap')
    else toast('跟着节奏再点几次')
  }
  return <>
    <Button icon={AudioLines} kind="soft" className="detectBeats" command="autoBeat" title="识别歌曲中的鼓点与重拍" onClick={()=>modal('autoBeat',{source:track})}>自动踩点</Button>
    <Button icon={AudioLines} kind="soft" onClick={()=>modal('music')}>音乐联动</Button>
    <Row title="节拍网格"><Switch label="节拍网格" checked={s.beats} onChange={beats=>patch({beats})}/></Row>
    <Row title="节拍速度"><NumberField n={p.bpm} tip="每分钟拍数" min={20} max={400} step={.1} unit="BPM" onChange={v=>edit(p=>p.bpm=v,'bpm')}/><Button kind="soft" icon={AudioLines} onClick={tap}>点按测速</Button></Row>
    <Row title="首拍偏移"><NumberField n={p.beatOffset} tip="首拍偏移" min={-p.frames} max={p.frames} precision={0} unit="帧" onChange={v=>edit(p=>p.beatOffset=v,'offset')}/><Button kind="soft" onClick={()=>edit(p=>p.beatOffset=s.frame)}>用播放头</Button></Row>
    {sounds.length>0&&<Row title="音频分析"><Drop rawLabels options={sounds.map(l=>[l.id,l.name])} value={track} onChange={set}/><Button kind="soft" onClick={()=>setTempo(sounds.find(l=>l.id===track))}>估算 BPM</Button></Row>}
    <div className="two"><Button kind="soft" onClick={()=>edit(p=>{
      let step=p.fps*240/p.bpm
      const ms=new Set(p.markers)
      for(let f=p.beatOffset%step;f<p.frames&&ms.size<5000;f+=step)if(f>=0&&Math.round(f)<p.frames)ms.add(Math.round(f))
      p.markers=Array.from(ms).sort((a,b)=>a-b)
    })}>每四拍添加标记</Button><Button kind="soft" onClick={()=>edit(p=>{p.markers=[];delete p.beatTracks})}>清空标记 ({p.markers.length})</Button></div>
    {p.beatTracks?.length>0&&<Button kind="soft" onClick={()=>edit(clearAutoBeats)}>清除所有自动踩点，保留手动标记</Button>}
    <p className="hint">{commandLabel('mark')?tr('播放时按 {key} 打点。右键点击标记可移除，拖动图层或关键帧可吸附到节拍。按住 Alt 临时关闭吸附。自动估算适合节奏稳定、重拍清晰的音乐。').replace('{key}',()=>commandLabel('mark')):tr('可在偏好设置中为打点分配按键。右键点击标记可移除，拖动图层或关键帧可吸附到节拍。按住 Alt 临时关闭吸附。自动估算适合节奏稳定、重拍清晰的音乐。')}</p>
    <div className="modalFoot"><div className="spacer"/><Button kind="solid" onClick={close}>完成</Button></div>
  </>
}
function MotionSettings({s}){
  const p=s.p
  const [angle,setAngle]=useState(p.shutterAngle)
  const [samples,setSamples]=useState(p.blurSamples)
  const count=p.layers.filter(l=>l.motionBlur===true&&l.type!=='adjust').length
  function apply(){
    if(angle!==p.shutterAngle||samples!==p.blurSamples){
      edit(p=>Object.assign(p,{shutterAngle:angle,blurSamples:samples}))
    }
    close()
  }
  return <>
    <Row title="快门角度"><Drop tip="快门预设" value={angle} options={[...new Set([...shutterAngles,angle])].sort((a,b)=>a-b).map(v=>[v,v+'°'])} onChange={v=>setAngle(+v)}/>
      <NumberField tip="快门角度" unit="°" n={angle} min={1} max={360} precision={0} onChange={setAngle}/></Row>
    <Row title="每帧采样"><Drop tip="运动模糊采样" options={sampleCounts.map(n=>[n,n+' 次采样'+(n===16?' · 默认':'')])} value={samples} onChange={v=>setSamples(+v)}/></Row>
    <div className="summary">{count===1?'已对 1 个图层开启':<>已对 {count} 个图层开启</>}　{p.fps} fps　曝光 {round(1000*angle/(360*p.fps),2)} ms</div>
    <p className="hint">{commandLabel('blur')?tr('选中图层后，按 {key} 或点时间轴的「运动模糊」。也可以点图层名右侧的重叠圆环。快门角度与采样次数对所有开启运动模糊的图层生效。').replace('{key}',()=>commandLabel('blur')):tr('选中图层后，点时间轴的「运动模糊」或图层名右侧的重叠圆环。快门角度与采样次数对所有开启运动模糊的图层生效。')}</p>
    <p className="hint">快门角度越大，拖影越长。提高采样次数能让快速运动的边缘更平滑。播放、暂停和导出时都使用所选次数。</p>
    <Foot label="应用" action={apply} extra={<Button icon={RotateCcw} onClick={()=>{setAngle(defaults.shutterAngle);setSamples(defaults.blurSamples)}}>重置参数</Button>}/>
  </>
}
function Export({s,m}){
  const old=m.settings||{},p=s.p
  const [format,setFormat]=useState(old.format||m.format||'mp4'),[q,setQ]=useState(old.q||1)
  const [alpha,setAlpha]=useState(old.transparent??false),[sound,setSound]=useState(old.sound??true)
  const [encoder,setEncoder]=useState(()=>old.encoder||encoderPreference())
  const accelerated=native&&format==='mp4'&&encoder==='nvenc'
  const [crf,setCrf]=useState(old.crf??17),[work,setWork]=useState(old.work??Boolean(s.workStart||s.workEnd))
  const [fps,setFps]=useState(old.fps||p.fps),[smooth,setSmooth]=useState(old.smooth??false)
  const [aa,setAA]=useState(old.ssaa??false)
  const [custom,setCustom]=useState(()=>old.custom||pixelsAt(p,1,format)),[fit,setFit]=useState(old.fit||'contain')
  const [adding,setAdding]=useState(false),[queueError,setError]=useState('')
  const png=format==='png',sequence=format==='pngseq',alphaOK=png||sequence||format==='mov',customSize=q==='custom'
  const [cw,ch]=customSize?custom:pixelsAt(p,q,format)
  const inputError=sizeError(cw,ch)
  const even=v=>format==='mp4'&&!inputError?Math.ceil(v/2)*2:v
  const w=even(cw),h=even(ch),problem=sizeError(w,h),valid=!inputError&&!problem
  useEffect(()=>{
    if(!accelerated||!valid)return
    const timer=setTimeout(()=>chooseEncoder({format,encoder,width:w,height:h,fps,crf},call),250)
    return ()=>clearTimeout(timer)
  },[accelerated,valid,format,encoder,w,h,fps,crf])
  const canAA=valid&&canSupersample(w,h)
  const ssaa=aa&&canAA
  const resolution=ssaa&&outputGeometry(p,w,h,customSize?fit:undefined,ssaa)
  const [start,end]=png?[s.frame,s.frame+1]:work?range():[0,p.frames]
  const frames=(end-start)*(fps/p.fps)
  const settings={format,width:w,height:h,start,end,crf,encoder:accelerated?'nvenc':'x264',transparent:alphaOK&&alpha,sound:sound&&!png&&!sequence,fps,smooth,q,work,ssaa,custom,fit:customSize?fit:undefined}
  const action=()=>valid&&!adding&&renderMovie(settings)
  async function queue(){
    if(!valid||adding)return
    const active=()=>get().modal===m&&get().p===p
    setAdding(true);setError('')
    try{
      if(await enqueue(p,settings,active)&&active())patch({modal:{type:'renderQueue32'}})
    }catch(e){setError(e.message)}
    finally{setAdding(false)}
  }
  return <>
    <Row title="文件格式"><Drop tip="导出格式" value={format} onChange={setFormat} options={{mp4:'MP4 · H.264 + AAC',prores:'MOV · ProRes 422 HQ',mov:'MOV · ProRes 4444',pngseq:'PNG · 图片序列',png:'PNG · 当前帧'}}/></Row>
    <Row title="输出尺寸"><Drop tip="输出尺寸" value={q} options={[...[1,.75,.5,.25].map(v=>[v,pixelsAt(p,v,format).join(' × ')+'　'+v*100+'%']),['custom','自定义 / 我的预设']]} onChange={v=>setQ(v==='custom'?v:+v)}/></Row>
    {customSize&&<ResolutionFields w={cw} h={ch} scope="输出" change={(a,b)=>setCustom([a,b])}/>}
    {valid&&format==='mp4'&&(cw!==w||ch!==h||!customSize&&q===1&&(p.width!==w||p.height!==h))&&<p className="hint">MP4 使用偶数宽高，本次输出为 {w} × {h}，工程尺寸不变。</p>}
    {problem&&(!customSize||!inputError)&&<p className="dangerText">{problem}</p>}
    {customSize&&valid&&p.width*h!==p.height*w&&<Row title="画面适配"><Drop tip="画面适配" value={fit} onChange={setFit} options={{contain:'完整显示 · 留边',fill:'铺满画面 · 居中裁切',stretch:'拉伸至输出尺寸'}}/></Row>}
    {canAA&&<Row title="边缘抗锯齿"><Switch label="4× 超采样" checked={ssaa} onChange={setAA}/><span>{ssaa?'4× 超采样':'标准'}</span></Row>}
    {ssaa&&<p className="hint">以 {resolution.width} × {resolution.height} 渲染后适配输出尺寸，适合细线与 3D 轮廓。渲染会更慢，占用更多显存。</p>}
    {native&&format==='mp4'&&<Row title="视频编码"><Drop tip="视频编码" value={encoder} options={videoEncoders} onChange={setEncoder}/></Row>}
    {accelerated&&<p className="hint">按输出尺寸试编码，显卡不可用时自动改用 x264。</p>}
    {format==='mp4'?<Row title="画质"><Drop value={crf} options={accelerated?[[14,'极高 · CQ 14'],[17,'高 · CQ 17'],[21,'均衡 · CQ 21'],[26,'小文件 · CQ 26']]:[[14,'极高 · CRF 14'],[17,'高 · CRF 17'],[21,'均衡 · CRF 21'],[26,'小文件 · CRF 26']]} onChange={v=>setCrf(+v)}/></Row>:alphaOK&&<Row title="透明通道"><Switch label="透明通道" checked={alpha} onChange={setAlpha}/></Row>}
    {!png&&<>
      <Row title="输出帧率"><Drop tip="输出帧率" value={fps} options={outputRates(p).map(n=>[n,n+' fps'+(n===p.fps?' · 跟随合成':n===120?' · 高刷屏':' · '+n/p.fps+' 倍采样')])} onChange={v=>setFps(+v)}/></Row>
      <Row title="平滑运动"><Switch label="平滑运动" checked={smooth} onChange={setSmooth}/><span>{smooth?'全帧曝光 · 360°':'跟随合成设置'}</span></Row>
      <Row title="输出范围"><Drop tip="输出范围" options={[[0,'完整合成'],[1,'工作区间 B – N']]} value={+work} onChange={v=>setWork(!!+v)}/></Row>
      {!sequence&&<Row title="混合音频"><Switch checked={sound} onChange={setSound} label="混合音频"/></Row>}
    </>}
    {!png&&smooth?<p className="hint">减轻快速运镜时的跳动，移动的边缘会稍柔和。本次导出对所有图层使用 360° 全帧曝光，工程设置不变。</p>:!png&&p.layers.some(l=>l.motionBlur===true&&l.type!=='adjust')&&<p className="hint">运动模糊已开启：{p.layers.filter(l=>l.motionBlur===true&&l.type!=='adjust').length} 个图层　{p.shutterAngle}° · 每帧 {p.blurSamples} 次采样</p>}
    <div className="summary">{w} × {h}　{png?'第 '+s.frame+' 帧':fps+' fps　'+frames+' 帧　'+round((end-start)/p.fps)+' 秒'}</div>
    {!png&&fps>p.fps&&<p className="hint">按新帧率重新计算动画，原视频素材按自身帧率取帧。{fps>60?'建议在高刷新率屏幕上播放。':''}</p>}
    {format==='mov'&&<p className="hint">ProRes 4444 适合带透明通道的素材，文件较大。</p>}
    {format==='prores'&&<p className="hint">ProRes 422 HQ 适合后期剪辑，不含透明通道。</p>}
    {sequence&&<p className="hint">选择父文件夹后会新建独立目录，从第 000000 帧开始编号。图片序列不含音频。</p>}
    {queueError&&<div className="p32JobError" role="alert">{queueError}</div>}
    <Foot label="选择位置并导出" icon={Download} action={action} disabled={!valid||adding}
      extra={native&&<Button icon={ListVideo} disabled={!valid||adding} onClick={queue}>{adding?'正在保存快照':'加入渲染队列'}</Button>}/>
  </>
}
function ExportError({m}){
  const [status,setStatus]=useState('复制详情')
  const details=useRef()
  const copy=async()=>{
    const data=m.detail||m.message
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(data)
      else if(!copyText(data))throw Error()
      setStatus('已复制')
    }catch{
      details.current.open=true
      const range=document.createRange()
      range.selectNodeContents(details.current.querySelector('pre'))
      const sel=document.getSelection();sel.removeAllRanges();sel.addRange(range)
      setStatus('请按 Ctrl+C')
    }
  }
  const back=()=>patch({modal:{type:'export',settings:m.settings}})
  const relink=async()=>{
    const doc=get().doc
    close()
    const nextId=await importFiles(null,m.missing)
    if(!document.querySelector('.crashBackdrop')&&!get().modal&&!get().home&&!get().working&&(get().doc===doc||get().p.assets.some(a=>a.id===nextId)))back()
  }
  return <div className="exportIssue" role="alert">
    {m.at&&<strong>{m.at}</strong>}
    <p className="summary">{m.message}</p>
    {m.advice&&<p>{m.advice}</p>}
    <details ref={details}><summary>查看错误详情</summary><pre>{m.detail||m.message}</pre></details>
    <div className="modalFoot">
      <Button icon={Copy} onClick={copy}>{status}</Button><div className="spacer"/>
      <Button kind="soft" onClick={close}>返回编辑</Button>
      {m.missing?<Button kind="solid" icon={FolderOpen} onClick={relink}>重新链接</Button>:
        <Button kind="solid" icon={Settings2} onClick={back}>调整后重试</Button>}
    </div>
  </div>
}
const helpDefaults=[
  ['常用',[
    ['Shift + A','打开添加组件，在搜索框输入名称就能快速添加'],
    ['Ctrl + 空格','在选中图层上查找并添加特效'],
    ['Ctrl + Z / Y','撤销、重做'],
    ['Ctrl + S / Ctrl + Shift + S','保存、另存工程'],
    ['Ctrl + I','导入素材'],
    ['替换素材','选中素材图层，在「属性」顶部点「替换素材」。可搜索、双击，或用方向键和回车确认。也可以按住 Alt 从素材库拖到所选图层。'],
    ['Ctrl + M','导出合成'],
    ['空格 / ← →','播放与暂停、逐帧查看'],
    ['Ctrl + Home','将当前图层移到画面中心'],
    ['Ctrl + Alt + Home','锚点居中，画面位置保持不变'],
    ['F1 / ?','查找快捷键和使用帮助'],
    ['Ctrl + ,','偏好设置中可以更改按键绑定、界面主题和拖柄大小'],
    ['Ctrl + Alt + 0','复位工作面板、视图和时间轴布局']
  ]],
  ['3.2 新功能',[
    ['人物布控','选图片、视频或预合成，在属性里点「人物布控」，选择全身或半身并对齐关节。切到摆姿，拖动手脚打帧，按住 Shift 同步两侧。'],
    ['运镜轨道','在摄像机属性里绘制轨道。拖方点改路径，拖圆点调曲率，Alt 单独调整一侧。给轨道进度打帧，在曲线编辑器里改速度。'],
    ['机位切换','把播放头放在切点，选中目标摄像机，点「切到此机位」。拖时间尺上的标记移动切点，右键删除。开启景深可指定跟焦目标。'],
    ['联动控制器','右键多选图层新建控制器，或在已有空对象里添加滑块。父级传递空间变换，滑块可同时控制多个图层的焦距、位置、字距或特效。'],
    ['矢量动画','用钢笔落点，Enter 闭合，Shift+Enter 保留开放路径。多选闭合形状做布尔运算，选单个形状生成描边或轮廓变形。'],
    ['沿路径分布','在动效里给图层选择路径。文字可沿线排字，粒子可沿线发射。选中路径和多个图层可等距排列。'],
    ['镜头模板','在「预设」里打开镜头模板库，或右键时间轴图层保存模板。插入时可以换文字和素材，再按工程 BPM 或拍数调整时长。'],
    ['渲染队列','Ctrl+M 设置格式后加入队列。关闭面板可继续编辑，原素材要留在原处。暂停后可接着渲染，退出软件后未完成的任务需从头重试。']
  ]],
  ['3.1 新功能',[
    ['性能分析','在工程菜单打开「性能分析」。展开图层看效果耗时，点雪花冻结预合成。也可在预合成属性里打开「智能冻结」。'],
    ['Ctrl + G','多选图层后创建文件夹。点组名全选，点箭头折叠，点眼睛或锁控制全组。'],
    ['Ctrl + Shift + G','解散所选图层所在的文件夹，保留原有叠放顺序。'],
    ['PSD','拖入 PSD，选择「分层与文件夹」。源文件保存后，选中导入的图片层，在「替换素材」旁点「同步 PSD」。'],
    ['木偶变形','选图片、视频或预合成，在属性里点「木偶变形」。Shift 单击放固定钉，单击放活动钉。移到后续帧再拖动。'],
    ['逐字动画','在文字属性中展开「逐字动画」。Ctrl 点选多个字，Shift 连选。点菱形打帧或展开「按顺序入场」生成动画。'],
    ['音乐联动','在「自动踩点」或「动效」中打开「音乐联动」。右键所选关键帧绑定标记，右键多个图层安排入场。还可按频段驱动动画或写入歌曲段落。']
  ]],
  ['工程与预览',[
    ['Ctrl + N / O','新建、打开工程'],['Ctrl + K','合成设置'],['Ctrl + Shift + C','将所选图层预合成'],['双击预合成 / Alt + ←','进入、返回上一级合成'],
    ['双击文字','直接在画面中编辑文字'],['拖放特效','将特效拖到时间轴图层或画面中的对象上'],
    ['Ctrl + Shift + H','显示或隐藏图层控制框、灯光辅助线和拖柄'],['0','按当前工作区缓存预览'],['滚轮 / 中键拖动','缩放或移动画布'],['V / H / C','选择、平移、运镜'],
    ['蓝色缓存线','直放按合成尺寸显示，不自动预读。按 0 可手动缓存工作区。需要预读时，在「预览缓存」里选择「连续优先」。蓝线只标记已就绪的画面。'],
    ['回看改动','在播放按钮旁点「回看改动」，自动循环改动附近的两拍。没有音乐时参考关键帧或剪点。选「看完整改动」可在下一圈扩到整句。回看中按空格暂停，Esc 先关菜单再退出。'],
    ['分屏与交替','点回看旁的小箭头，选修改前、当前、分屏或前后交替。分屏暂停后点任一侧标签可查看整帧亮度直方图。可固定修改前画面。改过音轨或时间映射时，只做同时间码静帧比较。'],
    ['前方可连播','从播放头开始，只算已经完成的连续帧。点时长跳到第一个缺帧。按住 Alt 拖动时间尺可框选回看范围。也能拖动白色括线两端或输入帧号。'],
    ['预览卡顿','点 RAM 或按 0 预渲染工作区，再按 0 停止排队。连续优先会等画面就绪，实时优先按工程时间播放。'],
    ['扩展缓存','在「预览缓存」开启内存或硬盘副本。默认关闭。灰色虚线表示可尝试恢复，恢复完成后才显示蓝线。可分别清理本次会话、当前工程或全部工程的本地预览。'],
    ['自定义组件栏','右键顶部组件栏，选择最多八个常用工具，拖动调整顺序。工具布局保存在这台电脑。'],
    ['画面适配','右键视频或图片，选择水平镜像、垂直翻转、适配画面或填满画面。混合模式在图层的属性面板。'],
    ['自定义尺寸','新建、合成设置、预合成和导出里都能输入宽高。点保存并命名后，下次可直接选用。宽高旁的链条可锁定比例。'],
    ['子合成比例','新建预合成时输入独立尺寸。进入子合成后打开合成设置可随时修改。中心保持不变，超出子画布的部分会被裁切。'],
    ['文字入场与出场','新文字默认没有进场或出场动画。选中文字后，可选文字动画预设或在动效里调整。'],
    ['父级空对象','单选图层后点击空对象，自动匹配起止帧和 2D 或 3D 状态。有父级时在两层之间插入。按住 Alt 单击可独立创建。'],
    ['锚点九宫格','在属性 → 变换点选居中、左上、右下等九个位置。开启「保持画面位置」会同时补偿位置。支持多选图层。']
  ]],
  ['时间轴与蒙版',[
    ['Ctrl + F','按名称、类型、文字、特效或 #序号查找图层。用方向键选择，按回车定位。'],
    ['图层栏宽度','左右拖动时间标尺左侧的分隔线，可显示完整图层名。双击复位。'],
    ['Ctrl / Shift + 单击图层','追加或连续选择'],['父级螺旋','拖到目标图层建立父子级，Alt 单击解除绑定'],
    ['P / R / S / T / A','位置、旋转、缩放、不透明度、锚点'],['U / J / K','一起展开或收起所选图层的属性、上一个或下一个关键帧'],
    ['框选与右键','拖动空白轨道框选关键帧，Shift 加选。右键可选普通、定格、缓动。'],
    ['F9 / F3','应用缓动、切换曲线编辑器。可按属性选择速度或值曲线。'],
    ['跨图层联动','在时间轴上跨轨道框选相邻的关键帧，进入曲线后拖动手柄。点链条可改为单独编辑，保留选区。'],
    ['Ctrl + Alt + C / V','复制、粘贴所选曲线。保留目标关键帧的时间和值。多轨按图层顺序匹配，多段按时间顺序循环。'],
    ['Shift + F3','打开自定义曲线。拖动手柄或输入坐标，试播后点「应用」。输入名字保存到本机，其他工程也能双击预设套用。'],
    ['Shift + F','放大选中关键帧'],['Ctrl + ← →','移动所选关键帧一帧'],['Ctrl + Shift + ← →','移动所选关键帧十帧'],['Ctrl + C / V','复制、粘贴关键帧或图层'],
    ['Ctrl + D / Ctrl + Shift + D','复制、分割图层'],['Delete','删除所选关键帧或图层'],['[ / ]','将图层首帧、末帧对齐播放头'],['Alt + [ / ]','将所选图层的入点或出点裁到当前帧'],
    ['分割所选图层','多选后点剪刀或按 Ctrl+Shift+D，同时切开跨过播放头的未锁定图层。后半段保持多选，Ctrl+Z 整组撤销。'],
    ['拖动片段边缘','多选后同步裁剪，按住 Alt 暂停吸附。属性里的持续帧数可统一时长。'],
    ['B / N','设置工作区入点、出点'],['Home / End','跳到工作区首帧、末帧'],['Shift + ← →','前后移动十帧'],['M / Shift + S','打点、切换吸附'],['Shift + B','切换所选图层的运动模糊'],['Ctrl 或 Alt + 滚轮','缩放时间轴，也可用加号或减号'],
    ['G / Q','钢笔蒙版、矩形或椭圆蒙版'],['Enter / Esc','闭合路径、取消绘制'],['双击边线 / 右键顶点','添加或删除顶点'],['Alt + 拖动手柄','单独调节一侧的贝塞尔手柄']
  ]],
  ['跟踪与稳定',[
    ['文字贴不稳','墙面和招牌选「局部贴附」，移动物体选「紧跟特征点」。拖到文字偏离的帧，按住 Alt 单击正确位置。点「净预览」复查。'],
    ['入口','点左侧「跟踪」，在右上角选择视频图层。每次分析一段没有切镜的画面。已有平面跟踪可从「已应用」继续编辑。'],
    ['平面跟踪','在纹理清晰的一帧圈出平面，排除前景遮挡，拖动贴合面四角。分析后检查低置信度区域，可逐帧校正和分段重算。'],
    ['3D 跟踪摄像机','已知焦距可直接输入。未知时试用估算固定焦距。拍摄接近平面、纯旋转或缺少视差时，选择平面匹配或云台纯旋转。'],
    ['Shift + 单击特征','选文字、平面或绑定图层作为跟踪目标。依次点击同一表面的三个点，确定平面朝向。'],
    ['排除区域','框住运动前景或水印，点击重新分析。检查首尾帧的锁定位置与重投影误差。'],
    ['2D 运动跟踪','在特征清楚的一帧移动跟踪框。双点模式同时解算旋转与缩放。选择绑定图层可保留原动画。'],
    ['逐帧复查','拖动质量条查看误差。橙色标记需要复查的范围，点击「待查」可跳到下一段。'],
    ['修正 P1 / P2','二维跟踪中选择一个修正点，在遮挡前后分别点选正确位置。修正点之间会重新跟踪。可移除单个修正或清除后重选。'],
    ['变形稳定器','先试平滑运动，再对比透视或局部网格变形。可锁定到某一帧，分屏查看边缘和裁切量。'],
    ['分屏对比','拖动中间分界线，双击居中。轨迹图可切换 X、Y、旋转和缩放，拖动图表能定位对应帧。'],
    ['使用工作区','在时间轴选定工作区。检测到切镜后，可把滑块移到目标片段，点「截取当前镜头」后重新分析。'],
    ['调整稳定参数','点左侧「跟踪」→「已应用」，选择要调整的稳定结果。原素材和变换未变时，能从工程读取运动数据。'],
    ['避免漂移','相机路径平滑会改变原始投影。需要严格贴合画面时将平滑设为 0%。']
  ]],
  ['3D 与灯光',[
    ['辅助显示','点击图层控制框旁的下拉按钮，可以隐藏灯光标记、模型边框、地面网格和视锥。双视图下可只在活动视口显示拖柄。'],
    ['图案投影','选中聚光灯、面光源或平行光，选用内置图案或导入一张图片。投影和体积雾可共用图案。'],
    ['W','循环切换综合、移动、旋转和缩放拖柄。先打开图层的 3D 开关。'],
    ['拖动 X / Y / Z','沿轴平移，拖动末端字母也有效。拖中心球在画面内平移，拖小方片沿两轴移动。'],
    ['拖动圆环 / 方块','绕轴旋转或缩放。Shift 吸附，Alt 精调。拖柄获得键盘焦点后可用方向键。'],
    ['局部 / 全局','跟随对象坐标系，或始终沿世界坐标轴移动。'],
    ['C 后拖动','调整摄像机朝向，Shift 推拉，Alt 平移。双节点相机可绑定空对象作为目标。'],
    ['视图书签','用 2、3、4 视图对照构图和机位。用视图栏的书签保存观察角度和布局，方便回到同一位置。'],
    ['自定义视图','拖动空白环绕，Shift 拖动平移，滚轮缩放，双击空白复位。观察视角不写入合成摄像机。'],
    ['F','自定义视图定位到所选图层的锚点。视图右上角的相机按钮可找到渲染摄像机，拖轴直接修改机位。'],
    ['灯光','组件内选面光源、聚光灯等，或添加三点布光。让接收光照的对象开启 3D，阴影需要投射物和接收面。'],
    ['接影平面','选中物体后，在组件的灯光分类下添加。对齐脚下的地面，调阴影颜色和浓度，只保留投影。'],
    ['光束与材质','调散射显示光束。调金属度、粗糙度和环境反射控制高光，在建模工作区可单独调整部件。']
  ]],
  ['建模与材质',[
    ['多模型场景','在建模区点「新建模型图层」可继续添加。点「全部模型场景」排布多个模型，双击单个模型进行精修。'],
    ['进入建模','在左侧切换到「建模」，或双击画面中的模型。左侧可创建形体或导入 FBX、GLB、GLTF、OBJ。'],
    ['O / H / 0','环绕、平移、视角复位。编辑时按住 Alt 拖动可临时环绕。'],
    ['V / F / E','移动顶点、选面、挤出。Ctrl 单击可单选三角形。'],
    ['B / G / X / I','笔刷、填充、橡皮、吸色。通过部件下拉框控制材质范围。'],
    ['[ / ]','调小、调大笔刷。涂色和网格操作均可撤销。'],
    ['贴图文件','外部 .bin、.mtl 与图片放在模型同目录或其子文件夹。移动工程时记得一起复制。'],
    ['骨骼与动作','导入已绑定的 FBX 或 GLB。选择动作片段和一根骨骼，手调姿势可叠加在原动作上。也能展开原动作到时间轴。'],
    ['R / G / S','骨骼编辑中切换旋转、移动、缩放。时间轴可直接调整骨骼关键帧。'],
    ['I / Shift + I','骨骼编辑中记录当前通道或选中骨骼的完整姿势。'],
    ['G / R / S','在全部模型场景里移动、旋转或缩放模型。按场景变换打帧键记录当前变换。'],
    ['F / Shift + F','在全部模型场景中聚焦或隔离所选模型。隔离只影响建模视图。'],
    ['D / P / I','打开破碎面板、拾取局部冲击点、为破碎进度打帧。可选全局破碎，也可以在模型上拾取冲击点并调整半径。'],
    ['破碎动画','点「一键破碎」或「反向聚合」生成关键帧。超密网格按表面分片。动态破碎请导出视频，静态 GLB 保存当前帧。'],
    ['Shift + F1','按操作场景自定义建模按键。按键冲突时可改绑。'],
    ['导出模型','「骨骼动作 · GLB」按合成帧率导出骨架、蒙皮和动作。「静态姿势」只保存当前帧。保留所有编辑步骤请保存 PVX。'],
    ['Esc','返回合成工作区']
  ]],
  ['形状与遮罩',[
    ['放置形状','点击形状工具，再单击画面放置，或按住拖动决定尺寸。Shift 保持比例，Alt 从中心绘制，右键或 Esc 取消。'],
    ['正圆与正方形','选中图层，在「蒙版 → 居中蒙版」内点形状。固定画面以合成中心为准，跟随图层以图层中心为准。'],
    ['替换当前','更换居中轮廓时保留羽化、透明度与混合。若原路径或变换有动画，会停用旧蒙版并保留动画。「新增」会叠加另一个蒙版。'],
    ['整体变换','拖动边角调尺寸，拖圆柄旋转，拖中心移动。Shift 等比，Alt 固定对角。点「画面居中」可只改位置。'],
    ['图层遮罩','从来源旁边的连线按钮拖到时间轴的来源层。Shift 拖动可添加来源。选择透明度、亮度、红绿蓝通道或反转，并设置叠加方式。'],
    ['形状图层','点「形状」，再点画布放置或拖动设尺寸。Shift 等比，Alt 从中心画，Esc 取消。顶部可换形状或居中放置。属性里可调圆角、渐变、描边、路径修剪和重复排列。'],
    ['编辑形状路径','点「转为路径」后拖顶点，双击边线插点。也可用钢笔绘制新形状。蒙版和形状可按当前轮廓互相生成。']
  ]],
  ['画板与抠图',[
    ['素材绘画','选择视频或图片，在属性中打开画板。添加组件中也可以创建空白画板。可分纸层作画、逐帧绘制和查看洋葱皮。'],
    ['画板快捷键','B 画笔，E 橡皮，I 吸色，G 填充，左右方括号调笔刷大小。K 播放，左右键逐帧，Ctrl + Enter 应用到图层。'],
    ['智能抠图','选中素材后打开「智能抠图」。B 点选或涂抹保留部分，E 排除，R 框选。按住 Alt 临时反向。'],
    ['双向跟踪','选好候选轮廓后设置范围并跟踪，可设置每秒智能复检。三角形表示建议检查的帧，白色菱形表示保留的手动帧。'],
    ['逐帧修边','在有问题的帧按 D 补回、X 擦除。重新跟踪保留手动帧。可调扩张、羽化和净化边缘。'],
    ['笔迹跟随主体','先跟踪主体，再在绘画纸层打开此项。整段笔迹随主体平移，逐帧笔迹保持原位。Ctrl + S 在画板内导出当前帧 PNG。']
  ]],
  ['变速与特效',[
    ['Ctrl + Alt + T','开关时间重映射。按 Shift 点击小曲线打帧，竖拖圆点调源时间。平线定格，下降段倒放，音高随速度变化。'],
    ['Ctrl + Alt + R','切换正放与倒放。右键图层可把整层定格在当前帧。'],
    ['自动踩点','选中音乐或带声音的视频，点时间轴的「自动踩点」。调节灵敏度和最短间隔，试听后写入鼓点、重拍或底鼓。圆点表示普通鼓点，菱形表示重拍。拖动或按方向键微调会把它转成手动点，右键可移除。'],
    ['抽帧','特效 → 时间 → 抽帧。按帧率或间隔取样，可打关键帧。24 fps 选一拍三，画面每秒更新 8 次。仅素材保留外层连续动画，调整层可控制整个时段。'],
    ['动作慢放','给视频添加此效果可减速并光流插帧。果冻感默认 8%，设为 0 可关闭额外弹性。开启重映射后由曲线决定速度。'],
    ['单帧修正','动作慢放遇到局部错位时，暂停并在「前原帧、自动、后原帧」中选择。只替换当前取样，左右小箭头能跳到其他修正位置。'],
    ['人物与遮挡','快速运动可选精细度 3，保持高主体保护和低果冻感。桌面版会在本机分析相邻帧。没有足够图像信息时，遮挡处仍可能错位。'],
    ['动态模糊','根据视频画面内部运动添加拖影。图层运动模糊用于变换与运镜，两者可独立开关或一起使用。'],
    ['一键去幕','右键图片或视频，自动识别绿、红、蓝、黑、白幕，也可取样自定义颜色。查看黑白遮罩后调整边缘和溢色。'],
    ['特效分类','用相机图标抓取当前画面预览。可搜多个关键词，点星号收藏。部分校色示意支持 Shift 单击带入缩略图参数。'],
    ['表达式','Alt 单击属性旁的菱形，试用预设或关联其他图层，观察曲线。可临时停用、收藏或烘焙为关键帧。'],
    ['重力与碰撞','左上菜单打开「力场与碰撞」。指定固定物体、刚体和边界，调节力场及关节，预览后可烘焙到时间轴。'],
    ['歌曲字幕','在素材面板选择音视频，点「歌曲字幕」。识别后可逐句试听、分行、对齐已有歌词，再写入字幕。'],
    ['录制配音','素材面板点「录制配音」，或在文字属性选「为本句配音」。录音后试听、裁切，点「加入时间轴」保存 WAV 和音频图层。']
  ]],
  ['工作区与素材',[
    ['切换布局','左上素材区的布局图标可切换左右分栏、上下分栏、只看资源或只看属性。窗口较窄时自动使用上下分栏。'],
    ['全片总览','拖动左侧竖向时间尺快速跳转。按住 Shift 吸附手动标记和节拍。白色细框表示放大后的时间轴范围。'],
    ['逐帧轮','转一圈移动一秒，拖动轮心或滚轮逐帧微调。Shift 加速，Alt 精细拖动。单击时间码可直接输入。'],
    ['项目素材','单击搜索框旁边的列表或胶片按钮切换缩略图。拖到时间轴可指定入点，双击加入合成。'],
    ['预设素材库','素材 → 预设素材。40 项光效、质感、图形、画框和背景会适配合成画幅。'],
    ['我的素材库','可存入图片、视频和独立 GLB，也可悬停在项目素材上，单击书签图标存入。'],
    ['我的音效库','素材 → 音效 → 存入音效。只收录你导入的音频，支持试听和跨工程使用。移出后在「已移出」里还原。'],
    ['图片绘画','在时间轴右键单击图片图层，选「在画板中编辑」。也可以在属性里选「素材绘画」。'],
    ['中继器','特效 → 构图 → 中继器。在效果里选择横排、环形、阵列、螺旋或渐隐。副本数包含原件。可用「一秒展开」快速生成关键帧。'],
    ['粒子图层','从顶部组件添加粒子，在属性里选择预设、发射器和运动方式。用 X、Y、Z 调整范围，可用重拍驱动爆发。'],
    ['深度图','选中图片或视频后点左侧「深度图」。可以生成或导入灰度图，再用曲线、笔刷、取样对焦和关键帧调节景深。白色近，黑色远。'],
    ['连续调色','在合成设置中选择高精度，连续的像素调色会合并计算，减少中间舍入。旧工程默认使用兼容模式。'],
    ['调色面板','左侧点「调色」。选择图层或全合成，对比原画与调色后画面。可用色轮、曲线、HSL 和 .cube LUT，点「应用调色」确认。']
  ]],
  ['故障与恢复',[
    ['导出中断','展开错误详情可以看到阶段和出错帧。选择「调整后重试」保留原参数。缺少素材或模型贴图时可以直接重新链接。'],
    ['边缘抗锯齿','在导出设置中开启 4× 超采样可平滑几何边缘。较大尺寸、显存较低或已开启高采样运动模糊时推荐标准模式。'],
    ['工程恢复','编辑时会自动保存草稿。发生异常后，可在主页选择恢复副本。可另存为新文件，原文件会保留。'],
    ['素材丢失','在素材库替换已移动的文件。工程保留素材路径，移动或发送工程时请带上原素材与配套贴图。'],
    ['预览中断','图形设备恢复时预览会重建。若仍有问题，先另存恢复副本，再降低精度、清空预览缓存并重试。'],
    ['错误详情','展开详情查看错误原因与日志。复制给他人前可检查文件路径和工程名。'],
    ['窗口无响应','可先等待。如果原生窗口显示了最近草稿，可将它另存为新文件再重启。未写入的改动可能丢失。']
  ]]
]
function Shortcuts({s}){
  const changed=changes(),modelMap=currentModelKeys()
  const modelTips={'D / P / I':['fracture','impact','keyProgress'],'Shift + F1':['shortcuts'],'G / R / S':['move','rotate','scale'],'F / Shift + F':['frame','isolate'],'O / H / 0':['orbit','pan','reset'],'V / F / E':['point','face','extrude'],'B / G / X / I':['brush','fill','erase','sample'],'[ / ]':['smaller','larger'],'R / G / S':['boneRotate','boneMove','boneScale'],'I / Shift + I':['keyBone','keyPose']}
  const helpSections=helpDefaults.map(([title,rows])=>[title,rows.map(([key,t])=>{
    const ids=title==='建模与材质'&&modelTips[key]
    return [ids?ids.map(id=>keyText(modelMap[id])).join(' / '):title==='建模与材质'?key:helpBinding(key),t]
  })])
  helpSections.push(['建模按键',modelCommands.map(c=>[keyText(modelMap[c.id]),c.group+' · '+c.name])])
  if(changed.length)helpSections.push(['我的按键',changed.map(c=>[keyText(currentKeys()[c.id]),c.name+'（默认 '+keyText(c.key)+'）'])])
  const [term,setTerm]=useState(''),[tab,setTab]=useState(s.modeling?helpSections.findIndex(([n])=>n==='建模按键'):changed.length?helpSections.length-1:0)
  const filter=x=>x.toLowerCase().replace(/\s+/g,'')
  const needle=filter(term)
  const results=needle?helpSections.flatMap(([label,items])=>items.filter(([k,t])=>filter(label+k+t).includes(needle)||filter(enText(label)+enText(k)+enText(t)).includes(needle)).map(pair=>[...pair,label])):helpSections[tab][1]
  return <div className="guideBook">
    <label className="guideSearch"><Search size={16}/><input autoFocus placeholder="搜索功能或快捷键" aria-label="搜索功能或快捷键" value={term} onChange={e=>setTerm(e.target.value)}/>
      {term?<Button tip="清空搜索" size={14} icon={X} onClick={()=>setTerm('')}/>:<kbd>F1</kbd>}</label>
    <div className="guideLayout">
      <div className="guideSections" role="group" aria-label="使用帮助分类">
        {helpSections.map(([name],i)=><button key={name} aria-pressed={!needle&&i===tab} type="button" onClick={()=>{setTab(i);setTerm('')}}>{name}</button>)}
      </div>
      <div className="guideRows" tabIndex={0} key={needle+'-'+tab}>
        {!results.length&&<p className="hint">没有找到对应操作。可以搜索「跟踪」「挤出」或「恢复」。</p>}
        {results.map(([k,t,group])=><div className="guideRow" key={(group||'')+k+t}><kbd>{k}</kbd><span>{t}{group&&<small>{group}</small>}</span></div>)}
      </div>
    </div>
  </div>
}
function CacheDialog(){
  const [,bump]=useState(0)
  useEffect(()=>frameCache.subscribe(bump),[])
  const s=get(),info=frameCache.details(),stats=info.stats,totals=stats.counts,change=stats.change
  const graphics=graphicsDevice(frameCache.device),engine=React.useSyncExternalStore(observeMotion,motionStatus)
  const mb=n=>n>=1024?(Math.round(n/102.4)/10)+' GB':Math.round(n)+' MB'
  const memory=n=>!n?'0 MB':n<1048576?(n/1024).toFixed(0)+' KB':mb(n/1048576)
  const previewKey=tr(commandLabel('preview'))
  const perFrame=info.width*info.height*4
  const playback=continuousWindow(s,frameCache)
  const settings=(key,label,desc)=><><Row title={label}><Switch label={label} checked={frameCache[key]} onChange={v=>frameCache.changeSetting(key,v)}/></Row>
    {desc&&<p className="hint">{desc}</p>}</>
  const measure=(key,label)=>stats.times[key]&&<div><dt>{label}</dt><dd>{stats.times[key].median} / {stats.times[key].p95} ms</dd></div>
  return <>
    <div className="summary cacheOverview">
      <strong>{s.nativeLive?'直放':hasPicture(s.p)?'前方可连播 '+playback.seconds.toFixed(2)+' 秒':'当前合成无需等待画面'}</strong>
      <span>已缓存 {info.frames} 帧　{memory(info.bytes)} / {mb(info.limitMB)}</span>
      <progress max={info.limitMB*1048576} value={info.bytes+info.frozen} aria-label="成品显存用量"/>
      {info.frozen>0&&<span>冻结占用 {memory(info.frozen)}</span>}
      <span>{info.width} × {info.height}　单帧 {memory(perFrame)}　约可容纳 {info.capacity} 帧</span>
    </div>
    {native&&s.directX&&s.nativeLive&&<p className="hint" title={directMetrics()?.nativeError||''}>
      {directMetrics()?.nativeReady?<span translate="no">Direct3D 11 · {directMetrics()?.adapter}</span>:directMetrics()?.nativeError?'已切换至兼容渲染器。':'正在准备 Direct3D 11…'}
    </p>}
    <Button kind="soft" icon={Activity} onClick={()=>modal('performancePanel')}>性能分析与智能冻结</Button>
    <Row title="预览方式"><Drop tip="预览方式" disabled={!!s.review} value={s.nativeLive?'live':frameCache.continuous?'ordered':'clock'} options={{live:'直放',ordered:'连续优先',clock:'实时优先'}} onChange={v=>{
      if(v==='live')return setNativeLive(true)
      frameCache.setContinuous(v==='ordered')
      if(s.nativeLive)setNativeLive(false)
    }}/></Row>
    <p className="hint">{s.nativeLive?'按原尺寸播放，不预读。有声音时跟随音频，负载高时可能跳帧。':!frameCache.ahead?'已关闭自动预读，普通播放允许跳帧。回看与手动预渲染仍然可用。':frameCache.continuous?'补齐缺帧再走，保留补帧和运动模糊采样。缓冲时声音和画面一起等。':'按时间播放，负载过高时允许跳帧。精确比较会等待两个版本都就绪。'}</p>
    {s.nativeLive?<><Row title="无声时保持原速"><Switch label="无声时保持原速" disabled={!!s.review} checked={s.nativeRealtime} onChange={v=>setNativeLive(true,undefined,v)}/></Row>
      <p className="hint">{s.nativeRealtime?'无声时也按时间播放，必要时跳过预览帧。':'无声时按帧顺序播放，复杂画面可能变慢。'}</p></>:
      <Row title="向前预读"><Drop tip="向前预读" value={frameCache.ahead} options={AHEAD_OPTIONS} onChange={v=>frameCache.setAhead(+v)}/></Row>}
    <Row title="缓存上限"><Drop tip="缓存上限" value={info.limitMB} options={CACHE_SIZES.map(v=>[v,mb(v)])} onChange={v=>frameCache.setLimit(+v)}/></Row>
    {info.limitMB>6144&&<p className="hint">这是预览帧的显存上限，按需使用。请为渲染和其他应用留出显存，显存不足时可调低上限。</p>}
    {!s.nativeLive&&settings('smooth','平滑起播',tr('大视频先备好后续 5 帧。连续优先下，慢放会按渲染速度临时预读最多 8 秒，设为 1 秒时不扩展。可点「立即播放」提前开始。')+(previewKey?tr('按 {key} 预渲染或取消。').replace('{key}',()=>previewKey):''))}
    {!s.nativeLive&&<Row title="锁定拖动精度"><Switch label="锁定拖动精度" checked={!s.adaptive} onChange={v=>patch({adaptive:!v})}/></Row>}
    {settings('inherit','保留未改帧')}
    {frameCache.inherit&&settings('intermediate','复用高开销背景')}
    {settings('compare','修改前画面','只保留一份比较基准。关闭会释放这份基准，当前画面不受影响。')}
    <details className="cacheDetails cacheResources">
      <summary>资源详情</summary>
      <dl>
        <div><dt>预览渲染</dt><dd className="cacheAdapter" title={graphics.device}>{graphics.label}{graphics.device&&<span translate="no"> · {graphics.device}</span>}</dd></div>
        <div><dt>动作分析</dt><dd>{engineText[engine]}</dd></div>
        <div><dt>当前精度 / 一半精度</dt><dd>{(info.capacity/s.p.fps).toFixed(2)} / {(Math.floor(.85*info.limitMB*1048576/(Math.max(1,Math.round(info.width/2))*Math.max(1,Math.round(info.height/2))*4))/s.p.fps).toFixed(2)} 秒</dd></div>
        <div><dt>修改前独占 / 上限</dt><dd>{memory(info.exclusive)} / {mb(.2*info.limitMB)}</dd></div>
        <div><dt>高开销背景 / 复用</dt><dd>{memory(info.plates)} / {totals.intermediate} 帧</dd></div>
        <div><dt>空闲纹理 / 总估算</dt><dd>{memory(info.pooled)} / {memory(info.total)}</dd></div>
        <div><dt>等待显卡完成</dt><dd>{frameCache.inFlight.size} 帧 · {memory(info.pendingBytes)}</dd></div>
        <div><dt>预合成 / 修改前</dt><dd>{info.parked} 个 / {info.previous} 帧</dd></div>
        <div><dt>传输缓冲 / 还原队列</dt><dd>{memory(info.store.pbo)} / {info.store.restoring} 帧</dd></div>
        <div><dt>内存 / 硬盘恢复</dt><dd>{totals.restoreMemory||0} / {totals.restoreDisk||0} 帧</dd></div>
        <div><dt>直接命中 / 静帧复用</dt><dd>{totals.hit} / {totals.share} 次</dd></div>
        <div><dt>重新绘制 / 迟到丢弃</dt><dd>{totals.render} / {totals.late} 帧</dd></div>
        <div><dt>显存驱逐 / 实时跳帧</dt><dd>{totals.evict} / {totals.skipped} 帧</dd></div>
        {change&&<div><dt>本次保留</dt><dd>{change.kept} / {change.prior} 帧</dd></div>}
        <div><dt>上次变化</dt><dd>{change?.reason||'尚无改动'}</dd></div>
        <div><dt>最近等待</dt><dd>{stats.lastWait||'无'}</dd></div>
      </dl>
      <h4>最近耗时 · 中位数 / 第 95 百分位</h4>
      <dl>
        {measure('decode','素材准备')}{measure('submit','提交渲染')}{measure('gpu','显卡完成')}
        {measure('complete','排队至就绪')}{measure('firstDisplay','编辑至显示提交')}
        {measure('readbackMain','复制占用主线程')}{measure('restoreMemory','从内存还原')}{measure('restoreDisk','从硬盘还原')}
        {measure('display','就绪后首个刷新时机')}{measure('reviewReady','回看准备')}{measure('playReady','起播准备')}
      </dl>
      <p className="hint">蓝线只统计当前精度已完成的成品。显存按共用纹理去重估算，合成过程、解码器和显卡驱动另有占用。</p>
    </details>
    <CacheStorage/>
    <div className="modalFoot"><Button kind="soft" title="清空显卡和内存中的预览，磁盘副本可在扩展缓存中单独清理" disabled={!info.frames&&!info.previous&&!info.bytes&&!info.pendingBytes&&!info.store.bytes&&!frameCache.previous} onClick={()=>{
      const p=frameCache.comp
      frameCache.clear()
      frameCache.comp=p
      bump(n=>n+1)
    }}>清空缓存</Button><div className="spacer"/><Button kind="solid" onClick={close}>完成</Button></div>
  </>
}
function EffectSearch({s}){
  const l=selected(s),input=useRef(null),box=useRef(null)
  const [query,setQuery]=useState(''),[index,setIndex]=useState(0)
  useEffect(()=>{const frame=requestAnimationFrame(()=>input.current?.focus());return()=>cancelAnimationFrame(frame)},[])
  const list=searchFx(query)
  const active=Math.min(index,Math.max(0,list.length-1))
  useEffect(()=>{setIndex(0)},[query])
  useEffect(()=>{box.current?.querySelector('.fxResult.on')?.scrollIntoView({block:'nearest'})},[active,query])
  function apply(type){if(!type)return;close();applyEffect(type)}
  return <>
    <div className="fxSearchBox"><Search size={15} aria-hidden="true"/><input ref={input} type="text" aria-label="搜索并添加特效" placeholder="输入特效名称或分类，回车添加到图层" value={query} autoComplete="off" spellCheck={false}
      onChange={e=>setQuery(e.target.value)}
      onKeyDown={e=>{
        if(e.nativeEvent.isComposing)return
        if(e.key==='ArrowDown'){e.preventDefault();setIndex(i=>Math.min(list.length-1,Math.max(0,i)+1))}
        else if(e.key==='ArrowUp'){e.preventDefault();setIndex(i=>Math.max(0,i-1))}
        else if(e.key==='Enter'){e.preventDefault();if(list[active])apply(list[active].id)}
        else if(e.key==='Escape'){e.preventDefault();close()}
      }}/></div>
    <p className="fxTarget">添加到图层：<b>{l?literal(l.name):'未选择'}</b><span>　{list.length} 个匹配</span></p>
    <div className="fxResults" role="listbox" aria-label="特效结果" ref={box}>
      {list.map((x,i)=><button type="button" key={x.id} role="option" aria-selected={i===active} className={'fxResult'+(i===active?' on':'')} onMouseEnter={()=>setIndex(i)} onClick={()=>apply(x.id)}><span>{x.name}</span><small>{x.section}</small></button>)}
      {!list.length&&<div className="fxEmpty">没有找到匹配的特效</div>}
    </div>
    <div className="fxFoot"><span><kbd>↑ ↓</kbd> 选择</span><span><kbd>Enter</kbd> 添加</span><span><kbd>Esc</kbd> 关闭</span></div>
  </>
}
function Prefs(){
  const s=useStudio('shell'),[theme,setTheme]=useState(getTheme()),[tab,choose]=useState(get().modal?.keys?'按键绑定':'外观与工作区')
  return <>
    <Tabs items={['外观与工作区','按键绑定']} current={tab} onChange={choose} className="prefsTabs"/>
    {tab==='按键绑定'?<KeymapPanel done={close}/>:<>
    <fieldset className="uiLanguage">
      <legend>界面语言</legend>
      <div>{[['zh-CN','中文'],['en','English']].map(([key,name])=>
        <label key={key} lang={key} translate="no">
          <input type="radio" name="uiLanguage" value={key} checked={s.uiLanguage===key} onChange={()=>selectLanguage(key)}/>
          <span translate="no"><Check size={12} aria-hidden="true"/>{name}</span>
        </label>)}</div>
    </fieldset>
    <p className="hint">切换后立即生效。项目文字、图层名称和导出画面保持原样。</p>
    <div className="themeGrid" role="radiogroup" aria-label="界面主题">
      {THEMES.map(t=><button type="button" key={t.id} role="radio" aria-checked={theme===t.id} className={'themeCard'+(theme===t.id?' on':'')} onClick={()=>{applyTheme(t.id);setTheme(t.id)}}>
        <span className="themeSwatch" aria-hidden="true">{t.swatch.map((c,i)=><i key={i} style={{background:c}}/>)}</span>
        <b>{t.name}</b><small>{t.note}</small>
      </button>)}
    </div>
    <div className="handleOptions">
      {native&&<Row title="DirectX 11"><Switch label="DirectX 11" checked={s.directX} onChange={setDirectX}/></Row>}
      {native&&<p className="hint">{s.directX?'直放优先使用 Direct3D 11。编辑和多视图沿用兼容渲染器。':'使用兼容渲染器。'}</p>}
      <Row title="自动保存工程" className="autoSaveRow">
        <Switch label="自动保存工程" checked={s.autoSave.enabled} onChange={enabled=>setAutoSave({enabled})}/>
        {s.autoSave.enabled&&<div className="saveEvery">
          <span>保存间隔</span>
          <NumberField n={s.autoSave.minutes} tip="自动保存间隔" unit={s.uiLanguage==='en'?' min':' 分钟'} precision={0} min={1} max={120} step={1} commitOnRelease onChange={minutes=>setAutoSave({minutes})}/>
        </div>}
      </Row>
      <p className="hint">{!native?'浏览器版仅保留恢复草稿，写回原文件需使用桌面版。':
        s.autoSave.enabled&&!s.home&&!s.path?'按 Ctrl+S 选择工程保存位置，之后将自动写回。当前仍保留恢复草稿。':
        '只写回已命名且有修改的工程。关闭此项或尚未选定路径时，仍保留恢复草稿。'}</p>
      {s.autoSaveError&&<p className="hint" role="alert">{s.autoSaveError}</p>}
      <Row title="3D 拖柄大小"><div className="handleScale">
        <input aria-label="3D 拖柄大小" type="range" min={75} max={160} step={5} value={s.gizmoSize||100} onChange={ev=>setGizmoSize(+ev.target.value)}/>
        <output>{s.gizmoSize||100}%</output>
        <Button icon={RotateCcw} tip="恢复默认大小" size={13} onClick={()=>setGizmoSize(100)}/>
      </div></Row>
      <Row title="坐标系"><Drop tip="拖柄坐标系" value={s.gizmoSpace||'local'} options={{local:'局部 · 跟随对象',global:'全局 · 沿世界轴'}} onChange={toggleGizmoSpace}/></Row>
    </div>
    <div className="modalFoot"><Button kind="soft" icon={RotateCcw} tip="复位工作区布局" onClick={()=>{patch({layoutReset:Date.now()});close()}}>复位布局</Button><div className="spacer"/><Button kind="solid" onClick={close}>完成</Button></div>
    </>}
  </>
}
function FxPreset({s}){
  const adjust=s.p.layers.filter(l=>s.layerIds.includes(l.id)&&l.type==='adjust'&&!l.locked)
  const usable=adjust.filter(l=>l.fx.length||l.masks.length)
  const effects=usable.reduce((n,l)=>n+l.fx.length,0)
  const [name,setName]=useState(()=>usable[0]?.name||'用户预设')
  const ready=usable.length>0&&name.trim().length>0
  function save(){
    if(!ready)return
    saveFxPreset(name.trim(),usable.map(l=>l.id))
    close()
  }
  return <>
    <Row title="名称"><input className="textInput" aria-label="用户预设名称" value={name} autoFocus onFocus={e=>e.target.select()} onChange={e=>setName(e.target.value)} maxLength={24} onKeyDown={e=>{if(e.key==='Enter'&&ready&&!e.nativeEvent.isComposing)save()}}/></Row>
    <p className="hint">{usable.length?'将保存 '+usable.length+' 个调整图层、'+effects+' 个效果，以及它们的关键帧和蒙版。':'请先选中带特效的调整图层。'}</p>
    <p className="hint">保存在这台电脑上，之后可在「预设 → 用户预设」里再次使用。</p>
    <Foot label="保存到用户预设" icon={BookmarkPlus} action={save} disabled={!ready}/>
  </>
}

export function Dialogs(){
  const s=useStudio('shell'),m=s.modal,busy=s.working,ref=useRef()
  useEffect(()=>{
    if((m||busy)&&!ref.current?.open)ref.current?.showModal()
    else if(!m&&!busy&&ref.current?.open)ref.current?.close()
  },[m,busy])
  const type=busy?'progress':m?.type
  const titles={renderQueue32:'渲染队列',shotLibrary32:'镜头模板库',performancePanel:'性能分析',music:'音乐联动',psd:'导入 PSD',folders:'图层文件夹',tripo:'Tripo 3D',sourcePicker:'替换素材',package:'打包工程',depth:'深度图',grade:'调色面板',mediaShelf:'素材库',autoBeat:'音乐自动踩点',board:'画板',speech:'智能字幕',voice:'录制配音',findLayer:'查找图层',precompose:'预合成',newton:'力场与碰撞',motion:'运动模糊设置',camera:'新建摄像机',track:'跟踪与稳定','new':'新建项目',comp:'合成设置',lyrics:'导入歌词',fxsearch:'搜索特效',export:'导出合成',beats:'节拍与打点',cache:'预览缓存',help:'快捷键与使用帮助',prefs:'偏好设置',fxpreset:'保存到用户预设',close:'保存当前工程？',confirm:'保存当前工程？',progress:'导出合成',done:'导出完成',error:'无法完成导出'}
  async function proceed(saveFirst){
    if(saveFirst&&!await save())return
    close()
    if(type==='close'){endSession();call('close')}
    else m.action()
  }
  return <dialog ref={ref} aria-label={titles[type]} className={'modal '+type} onCancel={e=>{e.preventDefault();if(type==='package')window.dispatchEvent(new Event('cancelCollection'));else if(type==='depth')window.dispatchEvent(new Event('depthExit'));else if(type==='board')window.dispatchEvent(new Event('boardExit'));else if(type==='voice')window.dispatchEvent(new Event('voiceExit'));else if(type==='track')window.dispatchEvent(new Event('trackExit'));else if(type==='grade')window.dispatchEvent(new Event('gradeExit'));else if(!busy)close()}} onPointerDown={e=>{
    if(e.target===ref.current&&!busy&&!['package','confirm','close','board','grade','depth','track','voice'].includes(type)){
      const r=ref.current.getBoundingClientRect()
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
    }
  }}>
    {type==='package'?<PackageDialog s={s} close={close}/>:type==='depth'?<DepthStudio s={s} m={m}/>:type==='voice'?<VoiceDialog s={s} m={m}/>:type==='track'?<TrackStudio key={m.fxId||m.pinHost||'new'} s={s} m={m}/>:type==='grade'?<GradeDialog s={s} m={m}/>:type==='board'?<BoardDialog s={s} m={m}/>: (m||busy)&&<>
      <div className="modalTitle"><h2>{titles[type]}</h2>{native&&type==='export'&&<Button className="p32QueueGo" icon={ListVideo} size={14} onClick={()=>modal('renderQueue32')}>渲染队列</Button>}{!busy&&<Button icon={X} tip="关闭" onClick={close}/>}</div>
      <div className="modalBody" key={type}>
        {(type==='new'||type==='comp')&&<Setup s={s} newDoc={type==='new'}/>}
        {type==='performancePanel'&&<PerformancePanel s={s} m={m} close={close}/>}
        {type==='renderQueue32'&&<QueuePanel s={s} close={close}/>}
        {type==='shotLibrary32'&&<ShotPanel s={s} m={m} Foot={Foot}/>}
        {type==='music'&&<MusicPanel s={s} m={m} Foot={Foot}/>}
        {type==='psd'&&<PsdDialog m={m} Foot={Foot}/>}
        {type==='folders'&&<FolderDialog s={s} Foot={Foot}/>}
        {type==='precompose'&&<PrecompDialog s={s}/>}
        {type==='motion'&&<MotionSettings s={s}/>}
        {type==='newton'&&<Newton s={s}/>}
        {type==='cache'&&<CacheDialog/>}
        {type==='tripo'&&<TripoPanel close={close}/>}
      {type==='camera'&&<NewCamera {...{s,m}}/>}
        {type==='speech'&&<SpeechDialog s={s} m={m} Foot={Foot}/>}
        {type==='lyrics'&&<Lyrics {...{s,m}}/>}
        {type==='findLayer'&&<LayerFinder s={s}/>}
        {type==='fxsearch'&&<EffectSearch s={s}/>}
        {type==='mediaShelf'&&<ShelfDialog s={s}/>}
        {type==='sourcePicker'&&<SourcePicker {...{s,m,close}}/>}
        {type==='autoBeat'&&<BeatPanel {...{s,m,close}}/>}
        {type==='beats'&&<Beats s={s}/>}
        {type==='export'&&<Export {...{s,m}}/>}
        {type==='prefs'&&<Prefs/>}
        {type==='fxpreset'&&<FxPreset s={s}/>}
        {type==='help'&&<Shortcuts s={s}/>} 
        {['confirm','close'].includes(type)&&<><p>「{literal(s.doc.title)}」有尚未保存的修改。</p><Foot label="保存" icon={Save} action={()=>proceed(true)} extra={<Button onClick={()=>proceed(false)}>不保存</Button>}/></>}
        {busy&&<><div className="flex"><strong>{busy.name}</strong><div className="spacer"/><span>{round(busy.percent,1)}%</span></div>
          <progress max="100" value={busy.percent}/>
          <p>{busy.index||0} / {busy.frames} 帧　{busy.rate?round(busy.rate,1)+' fps　':''}{busy.remaining?'约剩余 '+busy.remaining+' 秒':''}</p>
          <div className="modalFoot"><div className="spacer"/><Button kind="soft" disabled={busy.cancelling||busy.percent>=100} onClick={cancelRender}>{busy.cancelling?'正在取消':'取消导出'}</Button></div></>}
        {type==='done'&&<><p translate="no">{m.path}</p><div className="summary">{m.width} × {m.height}　{m.frames>1?m.fps+' fps　':''}{m.frames} 帧　用时 {round(m.seconds,1)} 秒</div>
          {m.encoder&&<p className="hint">视频编码　<span translate="no">{videoEncoders[m.encoder]}</span></p>}
          {m.encoderFallback&&<p className="hint">本次硬件试编码未通过，已用 CPU 完成导出。</p>}
          <div className="modalFoot"><Button icon={FolderOpen} kind="soft" onClick={()=>call('reveal')}>在文件夹中查看</Button><div className="spacer"/><Button kind="solid" onClick={close}>完成</Button></div></>}
        {type==='error'&&<ExportError m={m}/>} 
      </div>
      {s.notice&&<div className="dialogToast">{s.notice}</div>}
    </>}
  </dialog>
}


function PrecompDialog({s}){
  const {p,layerIds}=s,first=selected(s)
  const [name,setName]=useState(()=>{
    let n=1
    while(Object.values(p.comps).some(c=>c.title===tr('预合成')+' '+n))n++
    return tr('预合成')+' '+n
  })
  const [trim,setTrim]=useState(true),[open,setOpen]=useState(false),[include,setInclude]=useState(false),[leave,setLeave]=useState(false)
  const group=related(p,layerIds),extra=group.length-layerIds.length
  const ids=include&&!leave?group:layerIds,inside=p.layers.filter(l=>ids.includes(l.id))
  const [custom,resize]=useState(null),base=compSize(p,first,leave),size=custom||base
  const locked=inside.some(l=>l.locked),valid=name.trim().length>0&&!locked&&!sizeError(size.width,size.height)
  const start=trim?clamp(Math.min(...inside.map(l=>l.start)),0,p.frames-1):0
  const end=trim?clamp(Math.max(...inside.map(l=>l.end)),start+1,p.frames):p.frames
  const gaps=p.layers.indexOf(inside.at(-1))-p.layers.indexOf(inside[0])+1!==inside.length
  const apply=()=>valid&&createPrecomp({ids,name:name.trim(),open,trim,leave,...size})
  return <>
    <Row title="合成名称"><input className="textInput" value={name} autoFocus onFocus={e=>e.target.select()} aria-label="预合成名称" maxLength={72}
      onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&valid&&!e.nativeEvent.isComposing)apply()}}/></Row>
    <div className="nestSummary"><strong>{inside.length} 个图层</strong><span>{size.width} × {size.height}</span><span>{p.fps} fps</span><span>{end-start} 帧</span></div>
    {layerIds.length===1&&canLeave(first)&&<Row title="图层属性"><Drop tip="图层属性" value={leave?'leave':'move'} options={{move:'将所有属性移入新合成',leave:'在当前合成保留变换、蒙版和效果'}} onChange={v=>{setLeave(v==='leave');resize(null)}}/></Row>}
    <ResolutionFields key={String(leave)} w={size.width} h={size.height} base={{w:base.width,h:base.height}} baseTitle={leave&&['video','image','comp'].includes(first.type)?'跟随素材':'跟随父合成'}
      change={(width,height)=>resize({width,height})}/>
    {size.width!==base.width||size.height!==base.height?<p className="hint">画布从中心调整，内容保持原比例。画布外的部分会被裁切，进入子合成仍可修改。</p>:null}
    <CheckBox checked={trim} onChange={setTrim}>将时长裁剪到所选图层的范围</CheckBox>
    {!!extra&&!leave&&<CheckBox checked={include} onChange={setInclude}>同时移入关联的 {extra} 个图层</CheckBox>}
    <CheckBox checked={open} onChange={setOpen}>创建后打开新合成</CheckBox>
    {locked?<p className="dangerText">请先解锁关联图层，或取消一起移入。</p>:extra&&!leave&&!include?<p className="dangerText">跨合成的父级、镜头目标或音频关联将断开。可将关联图层一起移入。</p>:null}
    {gaps&&<p className="hint">图层不连续，新合成会放在所选图层的最上方。</p>}
    <p className="hint">子合成使用独立镜头，背景透明。双击图层进入，编辑会同步到所有引用。</p>
    <Foot label="创建预合成" action={apply} disabled={!valid}/>
  </>
}
