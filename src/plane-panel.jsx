import {tr} from './locale/i18n.mjs'
import React,{useState,useRef,useEffect,useMemo} from 'react'
import {BoxSelect,MousePointer2,PenTool,Hand,Scan,ShieldMinus,Undo2,Redo2,ChevronLeft,ChevronRight,
  SkipBack,SkipForward,Play,Pause,StepBack,StepForward,Check,RotateCcw,Diamond,TriangleAlert,ScanSearch,LocateFixed,OctagonPause} from 'lucide-react'
import {Button,Row,Drop,NumberField,CheckBox} from './ui.jsx'
import {applyH,rectangle,areaOf,convex,solvePins,correctedSegment,surfaceFor,stabilizeMap} from './plane-geometry.mjs'
import {applyPlane,canPin,newPlaneText,changeSurface} from './plane-actions.mjs'
import {I3,inv3} from './vision.mjs'
import {clamp,timecode} from './math.mjs'
import {analyzeVideoMotion} from './tracking.mjs'
import {PlaneView} from './plane-view.jsx'

const modelLabels={auto:'自动选择',position:'仅位置',similarity:'位置、旋转与缩放',affine:'仿射 · 含倾斜',perspective:'透视 · 四角独立'}
const commandNames={text:'新建贴合文字',fit:'四角贴合到图层',follow:'保持原位跟随',null:'生成跟踪空对象',stabilize:'锁定平面防抖'}
const verb={text:'创建贴合文字',fit:'应用四角贴合',follow:'应用跟随',null:'创建跟踪空对象',stabilize:'应用平面稳定'}
const tools=[['box','框选',BoxSelect],['polygon','多边形',PenTool],['edit','顶点',MousePointer2],['exclude','排除',ShieldMinus],['surface','贴合面',Scan],['correct','校正',LocateFixed],['hand','平移',Hand]]
const limit=1800
const center=rectangle(.25,.24,.75,.76)
const weak=r=>r.lost||r.score<.54
function initialTake(s,source,prior,low,high){
  if(prior)return prior.take
  const ws=Math.max(low,s.workStart||0),we=Math.min(high,(s.workEnd??s.p.frames)-1)
  const usingWork=we>ws&&(s.workStart>0||s.workEnd!=null)
  const ref=clamp(s.frame,usingWork?ws:low,usingWork?we:high)
  const from=usingWork?ws:low,to=usingWork?we:high
  const start=clamp(ref-Math.round(limit*.35),from,Math.max(from,to-limit+1))
  return {start,end:Math.min(to,start+limit-1),ref,area:[],surface:[],holes:[],pins:[],rows:[],model:'auto',smooth:0,detailed:false}
}
function Timeline({take,p,frame,seek,weakFrames,playing,toggle,disabled}){
  const {start,end,rows,pins,ref}=take
  const pos=f=>100*(f-start)/Math.max(1,end-start)+'%'
  const columns=useMemo(()=>{
    const bucket=Math.max(1,Math.ceil(rows.length/760)),data=[]
    for(let i=0;i<rows.length;i+=bucket){
      const group=rows.slice(i,i+bucket).sort((a,b)=>a.score-b.score)
      data.push(group[0])
    }
    return data
  },[rows])
  const jump=(direction,keys=weakFrames)=>{
    const a=keys.find(f=>f>frame),b=keys.findLast(f=>f<frame)
    seek(direction<0?b??keys.at(-1):a??keys[0])
  }
  const keys=pins.map(pin=>pin.f).sort((a,b)=>a-b)
  return <div className="planeTimeline">
    <div className="planeTransport">
      <span className="planeTC">{timecode(frame,p.fps)}</span>
      <Button tip="跟踪起始位置" icon={SkipBack} onClick={()=>seek(start)} disabled={disabled}/>
      <Button tip="跟踪上一帧" icon={StepBack} onClick={()=>seek(frame-1)} disabled={frame===start||disabled}/>
      <Button tip={playing?'暂停轨迹':'播放轨迹'} icon={playing?Pause:Play} active={playing} onClick={toggle} disabled={disabled||end===start}/>
      <Button tip="跟踪下一帧" icon={StepForward} onClick={()=>seek(frame+1)} disabled={frame===end||disabled}/>
      <Button tip="跟踪结束位置" icon={SkipForward} onClick={()=>seek(end)} disabled={disabled}/>
      <Button tip="跳到参考帧" icon={LocateFixed} onClick={()=>seek(ref)} disabled={disabled}>参考帧 {ref}</Button>
      <span className="spacer"/>
      {keys.length>0&&<div className="planeJump"><Button icon={ChevronLeft} tip="上一个校正帧" onClick={()=>jump(-1,keys)} disabled={disabled}/>
        <Diamond size={12}/>{keys.length}<Button icon={ChevronRight} tip="下一个校正帧" onClick={()=>jump(1,keys)} disabled={disabled}/></div>}
      {rows.length>0&&<div className="planeJump"><Button icon={ChevronLeft} tip="上一个待检查帧" disabled={!weakFrames.length||disabled} onClick={()=>jump(-1)}/>
        <TriangleAlert size={14}/>{weakFrames.length} 帧待检查
        <Button icon={ChevronRight} tip="下一个待检查帧" disabled={!weakFrames.length||disabled} onClick={()=>jump(1)}/></div>}
    </div>
    <div className="planeGraph" aria-label="跟踪可信度和校正帧" role="group">
      <div className="planeBars" aria-hidden="true">
        {columns.map((r,i)=><i key={i} style={{height:Math.max(5,100*r.score)+'%'}} className={weak(r)?'weak':''}/>)}
      </div>
      <span className="planeRef" style={{left:pos(ref)}}/>
      {pins.map(a=><i key={a.f} className="planeMark" style={{left:pos(a.f)}}/>)}
      <i className="planeHead" style={{left:pos(frame)}}/>
      <input type="range" aria-label="平面跟踪时间轴" min={start} max={end} value={frame} disabled={disabled} aria-valuetext={frame+' 帧'}
        onChange={e=>seek(Number(e.target.value))}/>
    </div>
    <div className="planeAxis"><span>{start}</span><span>{rows.length?'条高表示可信度 · 菱形为校正帧':'← / → 逐帧查看 · 空格播放'}</span><span>{end}</span></div>
  </div>
}
export function PlanePanel({s,m,source,active,markDirty,setWorking}){
  const p=s.p,hostPrior=p.layers.find(l=>l.id===m.pinHost),prior=hostPrior?.planePin
  const low=Math.max(source.start,0),high=Math.min(source.end,p.frames)-1
  const [take,write]=useState(()=>initialTake(s,source,prior,low,high))
  const [frame,go]=useState(take.ref),[shown,painted]=useState(-1),[tool,chooseTool]=useState(prior?'correct':'box')
  const [selected,choose]=useState(0),[draft,draw]=useState([]),[preview,proof]=useState(false)
  const [history,setHistory]=useState({back:[],forward:[]})
  const [progress,report]=useState(null),abort=useRef(null),[error,fail]=useState(''),[playing,play]=useState(false)
  const busy=!!progress,{area,surface,holes,rows,start,end,ref,pins}=take,track=!!rows.length
  const editable=area.length>=3,atRef=frame===ref
  const candidates=p.layers.filter(l=>l.id!==source.id&&canPin(l))
  const [output,setOutput]=useState(()=>({
    kind:prior?.mode||'text',bindId:hostPrior?.id||candidates[0]?.id||'',text:tr('跟踪文字'),keep:prior?.keep??true,
    amount:prior?.amount??100,zoom:prior?.zoom??100
  }))
  const kind=output.kind,bind=kind==='fit'||kind==='follow',stabilizing=kind==='stabilize'
  const proofHost=useMemo(()=>kind==='text'?newPlaneText(p,take,output.text):p.layers.find(l=>l.id===output.bindId),[kind,p,output.bindId,output.text,start,end])
  // Re-analyzing a stabilized shot must use the original plate.
  const plateProject=useMemo(()=>source.planePin?.mode==='stabilize'?{...p,layers:p.layers.map(l=>l.id===source.id?{...l,planePin:null}:l)}:p,[p,source])
  const plate=plateProject.layers.find(l=>l.id===source.id)
  const poses=useMemo(()=>solvePins(take),[take])
  const row=rows[frame-start],pose=poses[frame-start]||I3()
  const quad=applyH(pose,surface)
  const pinned=pins.some(a=>a.f===frame)
  const weakFrames=useMemo(()=>rows.flatMap((r,i)=>weak(r)&&!pins.some(a=>a.f===i+start)?[i+start]:[]),[rows,pins,start])
  const outputChanged=part=>{setOutput(a=>({...a,...part}));if(prior)markDirty(true);fail('')}
  function commit(next,nextFrame=frame){
    if(take===next)return
    setHistory(h=>({back:[...h.back.slice(-29),{take,frame}],forward:[]}))
    write(next);play(false);markDirty(true);fail('');go(clamp(nextFrame,next.start,next.end))
  }
  function undo(redo=false){
    const from=redo?'forward':'back',to=redo?'back':'forward'
    const snap=history[from].at(-1)
    if(!snap||busy)return
    setHistory({...history,[from]:history[from].slice(0,-1),[to]:[...history[to],{take,frame}]})
    markDirty(true);play(false);proof(false);write(snap.take);go(snap.frame);draw([]);choose(0);fail('')
    chooseTool(snap.take.rows.length?'correct':snap.take.area.length?'edit':'box')
  }
  function seek(f){
    if(busy||!Number.isFinite(f))return
    play(false);go(clamp(Math.round(f),start,end))
    if(!track&&f!==ref&&tool==='edit')chooseTool('box')
  }
  function toggle(){
    if(busy)return
    if(frame===end&&!playing)go(start)
    play(v=>!v)
  }
  useEffect(()=>{
    if(!active)play(false)
    if(!playing||frame!==shown||!active||busy)return
    const timer=setTimeout(()=>{if(frame>=end)play(false);else go(f=>Math.min(f+1,end))},Math.max(16,1000/p.fps))
    return()=>clearTimeout(timer)
  },[frame,shown,playing,end,active,busy,p.fps])
  useEffect(()=>()=>abort.current?.abort(),[])
  function setTool(id){
    play(false);draw([]);choose(0);chooseTool(id);proof(false);fail('')
    if(['edit','exclude'].includes(id))go(ref)
  }
  function reset(part){
    const next={...take,rows:[],pins:[],...part}
    next.ref=clamp(next.ref,next.start,next.end)
    commit(next,next.ref);proof(false);choose(0);draw([])
    chooseTool(next.area.length?'edit':'box')
  }
  function editRegion(points){
    if(points.length>128||points.length<3||Math.abs(areaOf(points))<.0001)return fail('至少圈出三个不交叉的顶点，请扩大选区。')
    const path=areaOf(points)<0?points.slice().reverse():points
    const redraw=tool!=='edit'
    const nextSurface=redraw||!surface.length||JSON.stringify(surface)===JSON.stringify(surfaceFor(area))?surfaceFor(path):surface
    reset({area:path,surface:nextSurface,ref:frame,holes:redraw?[]:holes})
  }
  function addVertex(point){
    if(track||area.length>=128)return
    let best=Infinity,at=0
    for(let i=0;i<area.length;i++){
      const [a,b]=area[i],[u,v]=area[(i+1)%area.length],dx=u-a,dy=v-b
      const t=clamp(((point[0]-a)*dx+(point[1]-b)*dy)/(dx*dx+dy*dy||1),0,1)
      const d=Math.hypot(a+dx*t-point[0],b+dy*t-point[1])
      if(d<best){best=d;at=i+1}
    }
    editRegion(area.toSpliced(at,0,point));choose(at)
  }
  function deleteVertex(i){
    if(track||area.length<=3)return
    editRegion(area.filter((_,j)=>j!==i));choose(Math.max(0,i-1))
  }
  function finish(){if(draft.length>=3)editRegion(draft)}
  function addHole(points){
    if(holes.length>=24)return fail('每个平面最多保留 24 个排除区域。')
    reset({holes:[...holes,points]});chooseTool('exclude')
  }
  function unpin(){commit({...take,pins:pins.filter(a=>a.f!==frame)})}
  function changeQuad(q){
    if(!convex(q))return fail('请保持角点顺序，避免交叉。')
    if(tool==='surface'||atRef){
      const next=applyH(inv3(pose),q)
      if(!convex(next))return fail('贴合面超出有效透视范围，请缩小范围。')
      commit(changeSurface(take,next))
    }else commit({...take,pins:[...pins.filter(a=>a.f!==frame),{f:frame,quad:q}].sort((a,b)=>a.f-b.f)})
  }
  const controls=tool==='edit'?area:quad
  function updateVertex(i,pt){
    const updated=controls.map((v,j)=>i===j?pt:v)
    if(tool==='edit'){editRegion(updated);choose(i)}else changeQuad(updated)
  }
  const onKey=e=>{
    if(busy||e.nativeEvent.isComposing||e.keyCode===229||e.target.matches('input,textarea,select,[contenteditable]'))return
    if(e.key==='Escape'&&draft.length){e.preventDefault();e.stopPropagation();draw([]);return}
    if(e.ctrlKey&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y');return}
    if(e.key==='Enter'&&tool==='polygon'&&draft.length>2){e.preventDefault();finish();return}
    if(e.key==='Backspace'&&draft.length){e.preventDefault();draw(draft.slice(0,-1));return}
    if(e.key===' '&&!e.target.closest('button')){e.preventDefault();toggle()}
    if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();seek(frame+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1))}
  }
  function cancel(){abort.current?.abort();abort.current=null;report(null);setWorking(false)}
  async function run(direction=0){
    if(busy||!editable)return
    const from=direction>0?frame:start,to=direction<0?frame:end,reference=direction?frame:ref
    if(to<=from)return fail('请至少选择两帧，或换一个跟踪方向。')
    if(to-from+1>limit)return fail('单次逐帧分析最多 1800 帧，请缩短范围或选用工作区。')
    const base=direction?pose:I3()
    const control=new AbortController()
    abort.current=control
    play(false);fail('');proof(false);setWorking(true);report({phase:'decode',index:0,total:to-from+1})
    try{
      const result=await analyzeVideoMotion({p:plateProject,layer:plate,start:from,end:to,signal:control.signal,
        analysisWidth:take.detailed?960:680,detailed:take.detailed,plane:{model:take.model,reference:reference-from,
          area:applyH(base,area),holes:holes.map(a=>applyH(base,a)),surface:applyH(base,surface)},
        onProgress:v=>{if(!control.signal.aborted&&(v.index%3===0||v.index===v.total))report(v)}})
      if(control.signal.aborted)return
      const next=direction?correctedSegment(take,result.rows,from,to,base,frame):{...take,...result}
      commit(next,reference);setTool('correct')
    }catch(e){
      if(!control.signal.aborted)fail(e.message)
    }finally{if(abort.current===control){abort.current=null;setWorking(false);report(null)}}
  }
  function apply(){
    if(!track||busy)return
    try{applyPlane(source,take,output)}catch(e){fail(e.message)}
  }
  const canWork=Math.min(high,(s.workEnd??p.frames)-1)>Math.max(low,s.workStart)
  const notFit=bind&&(!proofHost||!canPin(proofHost))
  const invalid=notFit||stabilizing&&!canPin(source)||kind==='text'&&!output.text.trim()
  const why=notFit?'请添加并解锁一个二维图层，或改为新建文字。':stabilizing&&!canPin(source)?'请先解锁视频并切换到 2D。':''
  const showProof=stabilizing||['fit','text'].includes(kind)&&['text','image','shape'].includes(proofHost?.type)
  const hint=tool==='edit'?'拖动顶点调整选区 · 双击边缘加点 · 右键顶点删除':
    tool==='polygon'?'逐点勾画 · 回到首点或按 Enter 闭合 · 退格撤回一点':
    tool==='exclude'?'拖框排除前景干扰，条纹区域不参与分析':
    tool==='surface'?'调整整段的贴合范围，不影响跟踪纹理':
    tool==='correct'?atRef?'参考帧上的四角决定整段贴合面':'拖动角点或内部校正当前帧，相邻校正帧之间自动过渡':
    tool==='hand'?'拖动画面平移，滚轮调节缩放':'选择纹理清晰的平面，避免跨越物体边缘'
  const point=controls[selected]
  const label=take.rows.length?row?.lost?(pinned?'手动校正':'暂时失锁 · 已插值或保持'):'可信度 '+Math.round((row?.score||0)*100)+'% · '+(row?.inliers||0)+' 个匹配点':(end-start+1)+' 帧'
  return <section className="planePanel" onKeyDown={onKey} tabIndex={-1} aria-label="平面跟踪编辑器">
    <div className="planeDeck">
      <div className="planeTools" role="group" aria-label="平面工具">
        {tools.map(([id,name,icon])=><Button icon={icon} key={id} size={15} tip={name} active={tool===id}
          aria-pressed={tool===id} disabled={busy||track&&['box','polygon','edit','exclude'].includes(id)||!editable&&['surface','edit','exclude'].includes(id)||id==='correct'&&!track}
          onClick={()=>setTool(id)}>{name}</Button>)}
        <span className="spacer"/>
        <Button icon={Undo2} tip="撤销平面编辑" onClick={()=>undo()} disabled={busy||!history.back.length}/>
        <Button icon={Redo2} tip="重做平面编辑" onClick={()=>undo(true)} disabled={busy||!history.forward.length}/>
      </div>
      <PlaneView {...{active,painted,fail,p:plateProject,l:plate,take,frame,pose,row,tool,selected,choose,editRegion,changeQuad,addHole,updateVertex,
        addVertex,deleteVertex,draft,finish,output,preview}} locked={busy||playing||shown!==frame} stop={()=>play(false)}
        host={proofHost} addPoint={pt=>{if(draft.length<128)draw([...draft,pt])}} cancelDraft={()=>draw([])}/>
      <div className="planeReadout"><span>{preview&&stabilizing?'查看稳定结果':preview?'查看贴合位置 · 未叠加图层特效':hint}</span>
        <b className={weak(row||{score:1})&&!pinned?'warn':''}>{label}</b>
      </div>
      <Timeline {...{take,p,frame,seek,weakFrames,playing,toggle}} disabled={busy}/>
    </div>
    <aside className="planeSidebar" aria-label="平面跟踪设置">
      <div className="planeScroll">
        <fieldset disabled={busy}>
          <div className="planeSection">
            <h3>分析范围 <small>第 {frame} 帧</small></h3>
            <div className="planeTwo">
              <label>起始帧<NumberField tip="平面起始帧" n={start} min={low} max={end} precision={0} disabled={track} onChange={v=>reset({start:v})}/></label>
              <label>结束帧<NumberField tip="平面结束帧" n={end} min={start} max={high} precision={0} disabled={track} onChange={v=>reset({end:v})}/></label>
            </div>
            <div className="planeTwo">
              <Button kind="soft" disabled={track||!canWork} onClick={()=>reset({start:Math.max(low,s.workStart),end:Math.min(high,(s.workEnd??p.frames)-1)})}>使用工作区</Button>
              <Button kind="soft" disabled={track||atRef} onClick={()=>reset({ref:frame})}>设为参考帧</Button>
            </div>
            {!track&&high-low+1>limit&&<small>已分段，单次最多逐帧分析 {limit} 帧。</small>}
            <Row title="运动模型"><Drop tip="平面运动模型" value={take.model} options={modelLabels} disabled={track} onChange={model=>reset({model})}/></Row>
            <CheckBox checked={take.detailed} disabled={track} onChange={detailed=>reset({detailed})}>精细跟踪 · 增加采样点</CheckBox>
          </div>
          <div className="planeSection">
            <h3>选区与贴合面 <small>{area.length} 点 · 排除 {holes.length} 处</small></h3>
            {!track&&<div className="planeTwo">
              <Button kind="soft" onClick={()=>reset({area:center,surface:center,ref:frame,holes:[]})}>框选中心区域</Button>
              {tool==='polygon'?<Button kind="soft" disabled={draft.length<3} onClick={finish}>闭合选区</Button>:
                <Button kind="soft" disabled={!holes.length} onClick={()=>reset({holes:holes.slice(0,-1)})}>撤回排除框</Button>}
            </div>}
            {editable&&<div className="planeTwo">
              <Button kind="soft" onClick={()=>{commit(changeSurface(take,surfaceFor(area)));setTool('surface')}}>贴合面复位</Button>
              {track?<Button kind="soft" icon={RotateCcw} size={13} onClick={()=>reset({ref})}>重选范围</Button>:
              <Button kind="soft" onClick={()=>reset({area:[],surface:[],holes:[]})}>清空区域</Button>}
            </div>}
            {point&&['edit','surface','correct'].includes(tool)&&<>
              <Row title={tool==='edit'?'顶点':'角点'}><Drop tip="当前控制点" value={selected} onChange={v=>choose(+v)}
                options={controls.map((_,i)=>[i,(i+1)+(tool==='edit'?'':' · '+['左上','右上','右下','左下'][i])])}/></Row>
              <div className="planeTwo">{['X','Y'].map((axis,i)=>{
                const n=i?p.height:p.width
                return <label key={i}>{axis} · 像素<NumberField n={point[i]*n} min={tool==='edit'?0:-n} max={tool==='edit'?n:n*2} step={.5} precision={2} tip={'控制点 '+axis} onChange={v=>updateVertex(selected,point.map((a,j)=>j===i?v/n:a))}/></label>
              })}</div>
            </>}
            {track&&<>
              <div className="planeTwo">
                <Button kind="soft" icon={Diamond} size={13} active={pinned} disabled={atRef} onClick={()=>pinned?unpin():commit({...take,pins:[...pins,{f:frame,quad}]})}>{pinned?'删除校正帧':'添加校正帧'}</Button>
                <Button kind="soft" disabled={!weakFrames.length} onClick={()=>{seek(weakFrames[0]);setTool('correct')}}>检查失锁帧</Button>
              </div>
              <div className="planeTwo">
                <Button kind="soft" tip="从显示帧向前段重新跟踪" disabled={frame<=start} onClick={()=>run(-1)}>向前段重算</Button>
                <Button kind="soft" tip="从显示帧向后段重新跟踪" disabled={frame>=end} onClick={()=>run(1)}>向后段重算</Button>
              </div>
              <Row title="平滑"><NumberField tip="轨迹平滑" min={0} max={100} n={take.smooth} unit="%" onChange={smooth=>commit({...take,smooth})}/></Row>
            </>}
          </div>
          <div className="planeSection">
            <h3>应用结果</h3>
            <Row title="输出"><Drop tip="平面跟踪输出" value={kind} options={commandNames} onChange={kind=>{proof(false);outputChanged({kind})}}/></Row>
            {kind==='text'&&<input className="textInput" aria-label="贴合文字" maxLength={120} value={output.text} onChange={e=>outputChanged({text:e.target.value})}/>}
            {bind&&candidates.length>0&&<Row title="目标图层"><Drop rawLabels tip="平面贴合目标" value={output.bindId} options={candidates.map(l=>[l.id,(p.layers.indexOf(l)+1)+' · '+l.name])} onChange={bindId=>outputChanged({bindId})}/></Row>}
            {['text','fit'].includes(kind)&&<CheckBox checked={output.keep} onChange={keep=>outputChanged({keep})}>保持素材比例</CheckBox>}
            {stabilizing&&<>
              <Row title="锁定强度"><NumberField tip="平面锁定强度" min={0} max={100} n={output.amount} unit="%" onChange={amount=>outputChanged({amount})}/></Row>
              <Row title="裁切缩放"><NumberField tip="平面稳定裁切缩放" min={100} max={400} n={output.zoom} unit="%" onChange={zoom=>outputChanged({zoom})}/></Row>
            </>}
            {track&&showProof&&<CheckBox checked={preview} onChange={v=>{proof(v);if(v&&stabilizing)chooseTool('hand')}}>{stabilizing?'预览稳定画面':'预览贴合位置'}</CheckBox>}
            {bind&&proofHost?.planePin&&<small>应用后会替换目标图层原有的平面跟踪，可撤销。</small>}
            {kind==='null'&&<small>将位置、旋转和缩放写入空对象关键帧。</small>}
            {kind==='follow'&&<small>以参考帧的位置为起点，保留图层现有变换。</small>}
            {why&&<small className="warn">{why}</small>}
            {stabilizing&&preview&&!stabilizeMap(pose,output.amount,output.zoom)&&<small className="warn">透视变化过大，请减小锁定强度。</small>}
          </div>
        </fieldset>
      </div>
      <div className="planeActions">
        {error&&<div className="planeError" role="alert">{error}</div>}
        {progress?<><div role="status">{progress.phase==='decode'?'逐帧读取视频':'求解平面运动'} · {progress.index} / {progress.total}</div>
          <progress max={2*progress.total} value={progress.index+(progress.phase==='plane'?progress.total:0)}/>
          <Button kind="soft" icon={OctagonPause} onClick={cancel}>取消平面分析</Button></>:<>
          <Button kind={track?'soft':'solid'} icon={ScanSearch} disabled={!editable||end<=start||draft.length>0} onClick={()=>run()}>{track?'重新跟踪整段':'开始平面跟踪'}</Button>
          {track&&<Button kind="solid" icon={Check} disabled={invalid} onClick={apply}>{verb[kind]}</Button>}
        </>}
      </div>
    </aside>
  </section>
}
