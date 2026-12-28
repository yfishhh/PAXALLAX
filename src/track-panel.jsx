import {tr} from './locale/i18n.mjs'
import {MotionFrame} from './track-frame.jsx'
import React,{useRef,useState,useEffect,useMemo} from 'react'
import {Button,CheckBox,Drop,Row,NumberField} from './ui.jsx'
import {Pause,Play,Search,Crosshair,ScanLine,ChevronLeft,ChevronRight,RotateCcw,Target,BoxSelect,Trash2,StepForward,StepBack,Focus} from 'lucide-react'
import {patch,selected,applyTrackedCamera,applyMotionTrack2D,applyLayerStabilizer} from './state.mjs'
import {stabOptions,motionRecipe,savedMotion} from './stabilizer-recipe.mjs'
import {analyzeVideoMotion,drawMotionFrame,buildCameraTrack,buildStabilizer,buildPointTrack,trackPairAsync,motionCacheKey,getCachedAnalysis} from './tracking.mjs'
import {resources} from './media.mjs'
import {spatial,sourceTime} from './project.mjs'
import {round,clamp,timecode} from './math.mjs'
import {anchorLock,compositionPoint} from './anchor-lock.mjs'
import {previewWarp} from './track-preview.mjs'
import {inv3,projectH} from './vision.mjs'
const close=()=>patch({modal:null})
import {Wipe,MotionTelemetry,Review,RepairTools} from './track-review.jsx'
export function TrackDialog({s,m,Foot,toolMode,active,onApply,onWorking}){
  const p=s.p
  const l=p.layers.find(a=>a.id===m.layerId)||selected(s)
  const video=l&&l.type==='video',editing=m.mode==='stabilize'&&!!m.fxId
  const prior=useMemo(()=>stabOptions(m.recipe?.settings||m.recipe),[m.recipe])
  const low=m.low??Math.max(0,l?.start||0),high=m.high??Math.min(p.frames,l?.end||p.frames)-1
  const camera=toolMode==='camera',point2d=toolMode==='point2d',stabilize=toolMode==='stabilize'
  const [start,setStart]=useState(()=>clamp(m.from??low,0,p.frames-1))
  const [end,setEnd]=useState(()=>clamp(m.to??high,start,p.frames-1))
  const [detailed,setDetailed]=useState(prior.detailed)

  // 3D 摄像机反求参数
  const [solveMode,setSolveMode]=useState('auto')
  const [refIndex,setRefIndex]=useState(0)
  const [excluded,setExcluded]=useState(prior.exclude)
  const [excludeMode,setExcludeMode]=useState(false)
  const [loaded,setLoaded]=useState(0)
  const [shotType,setShotType]=useState(prior.shotType)
  const [focalMm,setFocalMm]=useState(prior.focalMm)
  const [camSmooth,setCamSmooth]=useState(0)
  const [camMode,setCamMode]=useState('camera')
  const [trackText,setTrackText]=useState(tr('跟踪文字'))
  const [attachment,setAttachment]=useState('surface')
  const [corrections,setCorrections]=useState([])
  const [adjusting,setAdjusting]=useState(false)
  const [clean,setClean]=useState(false)
  const [alignPlane,setAlignPlane]=useState(false)
  const [planePins,setPlanePins]=useState([])
  const [keepAnimation,setKeepAnimation]=useState(true)
  const [pointSize,setPointSize]=useState(100)
  const [bindId,setBindId]=useState(()=>{const t=s.p.layers.find(a=>a.type==='text')||s.p.layers.find(a=>spatial(a)&&a.id!==l?.id&&a.type!=='camera'&&a.type!=='light');return t?t.id:''})

  // 2D 单/双点运动跟踪参数
  const [twoPoint,setTwoPoint]=useState(false)
  const [pt2Target,setPt2Target]=useState('null')
  const [pt2Smooth,setPt2Smooth]=useState(0)
  const [pt2Win,setPt2Win]=useState(6)
  const [pins,setPins]=useState({P1:[],P2:[]})
  const [repair,setRepair]=useState('')
  const [marker,setMarker]=useState(null)
  const [percent,setPercent]=useState(50)
  const [seedB,setSeedB]=useState(null)
  const [trackB,setTrackB]=useState(null)

  // 变形稳定器 VFX 参数
  const [stabResult,setStabResult]=useState(prior.result)
  const [stabMethod,setStabMethod]=useState(prior.method)
  const [strength,setStrength]=useState(prior.strength)
  const [framing,setFraming]=useState(prior.framing)
  const [cropBalance,setCropBalance]=useState(prior.cropBalance)
  const [maxScale,setMaxScale]=useState(prior.maxScale)
  const [addScale,setAddScale]=useState(prior.additionalScale)
  const [rollingShutter,setRollingShutter]=useState(prior.rollingShutter)
  const [envelopeCrop,setEnvelopeCrop]=useState(prior.envelopeCrop)
  const [invertStab,setInvertStab]=useState(prior.invert)
  const [target,setTarget]=useState(editing&&m.hostId!==l?.id?'adjust':'layer')
  const [splitCompare,setSplitCompare]=useState(false)

  // 分析与交互预览状态
  const [status,setStatus]=useState('idle')
  const [progress,setProgress]=useState({index:0,total:0})
  const [analysis,setAnalysis]=useState(null)
  const [viewIdx,setViewIdx]=useState(0)
  const [playingPrev,setPlayingPrev]=useState(false)
  const [spaceSeed,setSpaceSeed]=useState(null)
  const [pointSeed,setPointSeed]=useState(null)
  const seed=point2d?pointSeed:spaceSeed
  const setSeed=point2d?setPointSeed:setSpaceSeed
  const [activePlane,setActivePlane]=useState(null)
  const [hoverPlane,setHoverPlane]=useState(null)
  const [track,setTrack]=useState(null)
  const [pointBusy,setPointBusy]=useState(false)
  const [dragBox,setDragBox]=useState(null)
  const [error,setError]=useState('')
  const abort=useRef(null)
  const canvasRef=useRef(null)
  const imgRef=useRef(null)
  const dragRef=useRef(null)

  const parameters=useMemo(()=>({exclude:excluded.length?excluded:null,focalMm:shotType==='custom'?focalMm:35,estimateFocal:shotType==='estimate',flatten:camera&&!!l?.three}),[excluded,shotType,focalMm,camera,l?.three])
  const stillProject=useMemo(()=>parameters.flatten?{...p,layers:p.layers.map(a=>a.id===l.id?{...a,three:false}:a)}:p,[p,l,parameters.flatten])
  const cacheKey=useMemo(()=>video?motionCacheKey(p,l,start,end,detailed,parameters):'',[p,l,video,start,end,detailed,parameters])
  const settingsChanged=analysis&&cacheKey!==analysis.cacheKey
  const cachedHit=status==='idle'&&!analysis&&cacheKey?getCachedAnalysis(cacheKey):null

  useEffect(()=>{
    if(!editing||!video)return
    const saved=cachedHit||savedMotion(m.recipe,cacheKey,p,start,end)
    if(saved){
      setAnalysis(saved);setStatus('done')
      setRefIndex(Math.min(saved.samples.length-1,prior.refIndex))
    }
  },[])
  useEffect(()=>()=>{abort.current?.abort()},[])
  useEffect(()=>{onWorking(status==='running')},[status,onWorking])
  useEffect(()=>{setPlayingPrev(false)},[active,toolMode])
  useEffect(()=>{
    if(!playingPrev||!analysis?.frameNumbers?.length)return
    const id=setInterval(()=>setViewIdx(i=>(i+1)%analysis.frameNumbers.length),Math.max(24,Math.round(1000*(analysis.stats.step||1)/Math.min(60,p.fps||30))))
    return()=>clearInterval(id)
  },[playingPrev,analysis,p.fps])

  useEffect(()=>{
    setPlanePins([]);setHoverPlane(null)
    setPins({P1:[],P2:[]});setRepair('');setMarker(null)
    if(!analysis){setSpaceSeed(null);setPointSeed(null);setSeedB(null);setActivePlane(null);setTrack(null);setTrackB(null);setPointBusy(false);setViewIdx(0);setPlayingPrev(false);return}
    const pts=(analysis.firstPoints||[]).filter(pt=>!pt.foreground)
    const fallbackPts=analysis.firstPoints||[]
    const size=analysis.analysisSize||{w:analysis.previewSize?.[0]||1,h:analysis.previewSize?.[1]||1}
    const best=pts[0]||fallbackPts[0]||{x:size.w/2,y:size.h/2}
    setSpaceSeed(best);setPointSeed(best)
    const far=(pts.length>1?pts:fallbackPts).reduce((acc,pt)=>{
      const d=Math.hypot(pt.x-best.x,pt.y-best.y)
      return d>(acc?.d||0)?{pt,d}:acc
    },null)?.pt
    setSeedB(far?{x:far.x,y:far.y}:{x:clamp(best.x+size.w*.22,4,size.w-4),y:clamp(best.y,4,size.h-4)})
    setActivePlane(analysis.planes?.find(pl=>pl.points.some(q=>q.id===best.id))||null)
    setRefIndex(i=>clamp(i,0,analysis.samples.length-1))
    setViewIdx(0)
  },[analysis])

  const anchorPlane=camera&&alignPlane?activePlane:null
  const observations=useMemo(()=>new Map(analysis?.cloud?.map(t=>[t.id,t.obs])||[]),[analysis])
  useEffect(()=>{setCorrections([]);setAdjusting(false)},[analysis,spaceSeed,anchorPlane])
  useEffect(()=>{
    setTrack(null);setTrackB(null)
    if(!analysis||!seed||(!camera&&!point2d)||!analysis.grayFrames){setPointBusy(false);return}
    const ctl=new AbortController()
    setPointBusy(true)
    const timer=setTimeout(async()=>{
      try{
        const anchor=camera?(anchorPlane?.points||[seed]).map(point=>({point,obs:observations.get(point.id)||[]})):null
        const seeds=[{seed,guides:point2d?pins.P1:[],anchor}]
        if(point2d&&twoPoint&&seedB)seeds.push({seed:seedB,guides:pins.P2})
        const [a,b]=await trackPairAsync(analysis,seeds,point2d?pt2Win:5,ctl.signal)
        if(!ctl.signal.aborted){setTrack(a);setTrackB(b||null)}
      }catch(e){if(!ctl.signal.aborted)setError(e?.message||'特征跟踪失败，请换一个对比度较高的位置')}
      finally{if(!ctl.signal.aborted)setPointBusy(false)}
    },110)
    return ()=>{ctl.abort();clearTimeout(timer)}
  },[analysis,seed,seedB,camera,point2d,twoPoint,pt2Win,pins,anchorPlane,observations])

  const size=analysis?.analysisSize
  const bindableLayers=p.layers.filter(a=>spatial(a)&&a.id!==l?.id&&a.type!=='camera'&&a.type!=='light')
  const bindLayer=bindableLayers.find(a=>a.id===bindId)||bindableLayers[0]||null

  const calculation=useMemo(()=>{
    if(!analysis||status!=='done')return {}
    try{
      if(camera)return {plan:buildCameraTrack(analysis.samples,p,{solveMode,shotType,focalMm,smooth:camSmooth,structure:analysis.structure,analysisWidth:size.w,analysisHeight:size.h})}
      if(stabilize)return {plan:buildStabilizer(analysis.samples,{
        result:stabResult,method:stabMethod,strength,framing,crop:framing==='autoScale',
        cropBalance,maxScale,additionalScale:addScale,rollingShutter,envelopeCrop,invert:invertStab,
        refFrame:analysis.frameNumbers?.[refIndex]??analysis.start
      },p)}
      if(point2d&&track)return {plan:buildPointTrack(track,twoPoint?trackB:null,analysis.frameNumbers,size,p,{trackRotScale:twoPoint,smooth:pt2Smooth})}
    }catch(e){return {problem:e?.message||'求解失败，请调整分析范围后再试'}}
    return {}
  },[analysis,status,camera,stabilize,point2d,p,solveMode,shotType,focalMm,camSmooth,stabResult,stabMethod,strength,framing,cropBalance,maxScale,addScale,rollingShutter,envelopeCrop,invertStab,refIndex,track,trackB,twoPoint,pt2Smooth])
  const {plan,problem}=calculation
  const needsPoint=camera&&['point','text','solid','catcher','bind'].includes(camMode)
  const attached=needsPoint&&attachment!=='world'
  const placing=attached&&adjusting
  const anchor=useMemo(()=>needsPoint&&plan&&seed&&(!alignPlane||anchorPlane)
    ?anchorLock(analysis,plan,p,l,seed,track,anchorPlane,attachment,corrections):null,
    [needsPoint,analysis,plan,p,l,seed,track,anchorPlane,attachment,corrections,alignPlane])
  const currentPin=corrections.find(q=>q.f===viewIdx)
  const cleanPreview=clean&&!!anchor&&!placing
  const exactPosition=(pt,idx)=>{
    const row=observations.get(pt.id)?.[idx]
    if(row?.f===idx)return row
    const pose=analysis.poses[idx]
    if(pose?.H)return projectH(pose.H,pt.x,pt.y,size.w,size.h)
    return pt
  }
  const referenceAt=pt=>{
    const h=analysis?.poses?.[viewIdx]?.H
    const inv=h&&inv3(h)
    return inv?projectH(inv,pt.x,pt.y,size.w,size.h):pt
  }

  // 绘制交互式预览画布（3D 特征云 + 靶标环 | 2D 双框点跟踪 | 变形稳定器实时分屏对比）
  useEffect(()=>{
    const cv=canvasRef.current
    if(!cv||!analysis||status!=='done')return
    const sz=analysis.analysisSize||{w:cv.width,h:cv.height}
    const ctx=cv.getContext('2d',{willReadFrequently:true})
    if(!ctx)return
    ctx.clearRect(0,0,sz.w,sz.h)
    const k=Math.max(1,sz.w/320)
    const idx=clamp(viewIdx,0,(analysis.frameNumbers?.length||1)-1)
    const pose=analysis.poses?.[idx]||{a:1,b:0,tx:0,ty:0}

    if(stabilize&&plan?.keys?.[idx]){
      const img=imgRef.current
      if(img&&(img.complete&&img.naturalWidth>0||analysis.saved&&Number(img.dataset.frame)===idx)){
        previewWarp(ctx,img,idx,plan,sz)
      }
      if(!excludeMode&&!excluded.length)return
    }

    if(excluded.length||excludeMode){
      ctx.save()
      const box=dragBox&&excludeMode?[[dragBox.x0/sz.w,dragBox.y0/sz.h,dragBox.x1/sz.w,dragBox.y1/sz.h]]:[]
      for(const b of [...excluded,...box]){
        const rect=[b[0]*sz.w,b[1]*sz.h,(b[2]-b[0])*sz.w,(b[3]-b[1])*sz.h]
        ctx.fillStyle='rgba(255,113,82,.19)';ctx.fillRect(...rect)
        ctx.strokeStyle='#ff845b';ctx.lineWidth=k;ctx.setLineDash([4*k,3*k]);ctx.strokeRect(...rect)
      }
      ctx.restore()
      if(stabilize||excludeMode)return
    }
    if(camera){
      const pScale=pointSize/100
      const projPt=pt=>idx===0?pt:exactPosition(pt,idx)
      // 1. 绘制 AE 风格 3D 特征点十字（按置信度与背景/前景区分配色）
      if(!cleanPreview)for(const pt of analysis.firstPoints||[]){
        const q=projPt(pt)
        const r=k*2.5*pScale
        ctx.strokeStyle=pt.foreground?'rgba(255,107,87,.38)':(pt.rms||0)<0.8?'rgba(245,165,36,.92)':'rgba(123,224,255,.78)'
        ctx.lineWidth=Math.max(.8,k*.75)
        ctx.beginPath();ctx.moveTo(q.x-r,q.y);ctx.lineTo(q.x+r,q.y);ctx.moveTo(q.x,q.y-r);ctx.lineTo(q.x,q.y+r);ctx.stroke()
      }
      // 2. 绘制 AE 3D 平面靶环（悬停或选中平面时）
      const showPlane=alignPlane?(planePins.length===3?activePlane:hoverPlane||activePlane):null
      if(!cleanPreview&&showPlane?.points?.length===3){
        const pts=showPlane.points.map(projPt)
        const pcx=(pts[0].x+pts[1].x+pts[2].x)/3,pcy=(pts[0].y+pts[1].y+pts[2].y)/3
        ctx.fillStyle=hoverPlane?'rgba(79,212,255,.16)':'rgba(245,165,36,.15)'
        ctx.strokeStyle=hoverPlane?'rgba(79,212,255,.85)':'rgba(245,165,36,.9)'
        ctx.lineWidth=Math.max(1,k*.9)
        ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y);ctx.lineTo(pts[1].x,pts[1].y);ctx.lineTo(pts[2].x,pts[2].y);ctx.closePath();ctx.fill();ctx.stroke()
        const ringR=clamp((showPlane.radius||16)*pScale,8*k,30*k)
        ctx.strokeStyle='#ff4d3d';ctx.lineWidth=Math.max(1.2,k*1.2)
        ctx.beginPath();ctx.arc(pcx,pcy,ringR,0,Math.PI*2);ctx.stroke()
        ctx.strokeStyle='rgba(255,255,255,.9)';ctx.lineWidth=Math.max(.9,k*.85)
        ctx.beginPath();ctx.arc(pcx,pcy,ringR*.52,0,Math.PI*2);ctx.stroke()
        ctx.beginPath();ctx.moveTo(pcx-ringR*1.25,pcy);ctx.lineTo(pcx+ringR*1.25,pcy);ctx.moveTo(pcx,pcy-ringR*1.25);ctx.lineTo(pcx,pcy+ringR*1.25);ctx.stroke()
      }
      if(!cleanPreview&&alignPlane)planePins.forEach((q,i)=>{
        const pt=projPt(q)
        ctx.fillStyle='#fdfdfd';ctx.beginPath();ctx.arc(pt.x,pt.y,k*6,0,Math.PI*2);ctx.fill()
        ctx.fillStyle='#111';ctx.font='bold '+k*8+'px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),pt.x,pt.y)
      })
      // 3. 绘制选中跟踪点运动轨迹
      if(!cleanPreview&&track?.points?.length>1&&!anchor){
        ctx.strokeStyle='rgba(123,224,255,.95)';ctx.lineWidth=Math.max(1,k)
        ctx.beginPath()
        for(let i=0;i<track.points.length;i++){const q=track.points[i];if(i===0)ctx.moveTo(q.x,q.y);else ctx.lineTo(q.x,q.y)}
        ctx.stroke()
        const curPt=track.points[idx]||track.points[track.points.length-1]
        ctx.fillStyle='#7be0ff';ctx.beginPath();ctx.arc(curPt.x,curPt.y,k*2.5,0,Math.PI*2);ctx.fill()
      }
      // 4. 绘制当前选中点选框
      const label=anchor?.preview[idx]
      const center=marker?.id==='anchor'&&marker.f===idx?marker:label
      if(label?.visible&&camMode==='text'&&trackText.trim()){
        ctx.save()
        ctx.translate(center.x,center.y)
        ctx.transform(...label.axes,0,0)
        ctx.textAlign='center';ctx.textBaseline='middle'
        ctx.font='600 '+Math.round(p.height*.095)+'px Microsoft YaHei, sans-serif'
        if('letterSpacing' in ctx)ctx.letterSpacing='6px'
        ctx.fillStyle='#fff';ctx.fillText(trackText,0,0)
        ctx.restore()
      }
      if(label?.visible&&!cleanPreview){
        if(attached){
          ctx.save()
          ctx.beginPath();ctx.strokeStyle='#f9f9f9ab';ctx.lineWidth=Math.max(.6,k*.8)
          ctx.moveTo(label.rawX,label.rawY);ctx.lineTo(center.x,center.y);ctx.stroke()
          ctx.beginPath();ctx.arc(label.rawX,label.rawY,2*k,0,Math.PI*2);ctx.stroke()
          ctx.restore()
        }
        ctx.save()
        ctx.beginPath();ctx.strokeStyle=currentPin?'#fff':label.ok?'#7be0ff':'#f7b968'
        ctx.lineWidth=Math.max(1,k*1.3);ctx.arc(center.x,center.y,7*k,0,Math.PI*2);ctx.stroke()
        ctx.beginPath();ctx.moveTo(center.x-12*k,center.y);ctx.lineTo(center.x+12*k,center.y);ctx.moveTo(center.x,center.y-12*k);ctx.lineTo(center.x,center.y+12*k);ctx.stroke();ctx.restore()
      }else if(seed&&!cleanPreview){
        const curSeed=idx===0?seed:seed.id!=null?projPt(seed):(track?.points?.[idx]||projPt(seed))
        const r=Math.max(7,sz.w*.021)
        ctx.strokeStyle='#4fd4ff';ctx.lineWidth=Math.max(1.2,k*1.3)
        ctx.strokeRect(curSeed.x-r,curSeed.y-r,r*2,r*2)
        ctx.fillStyle='#4fd4ff';ctx.beginPath();ctx.arc(curSeed.x,curSeed.y,Math.max(1.2,k),0,Math.PI*2);ctx.fill()
      }
      if(dragBox){
        const x=Math.min(dragBox.x0,dragBox.x1),y=Math.min(dragBox.y0,dragBox.y1),bw=Math.abs(dragBox.x1-dragBox.x0),bh=Math.abs(dragBox.y1-dragBox.y0)
        ctx.strokeStyle='rgba(255,255,255,.9)';ctx.lineWidth=Math.max(1,k);ctx.setLineDash([Math.max(3,k*3),Math.max(3,k*3)])
        ctx.strokeRect(x,y,bw,bh);ctx.setLineDash([])
      }
      return
    }

    if(point2d){
      const drawTrackerBox=(pt,tr,color,label)=>{
        if(!pt)return
        if(tr?.points?.length>1){
          ctx.strokeStyle=color;ctx.globalAlpha=.72;ctx.lineWidth=Math.max(1,k)
          ctx.beginPath()
          for(let i=0;i<tr.points.length;i++){const q=tr.points[i];if(i===0)ctx.moveTo(q.x,q.y);else ctx.lineTo(q.x,q.y)}
          ctx.stroke();ctx.globalAlpha=1
        }
        const retraced=tr?.points?.[idx]
        const held=marker?.id===label.slice(0,2)
        const cur=held?marker:retraced||pt
        if(held||cur.manual)color='#86c4ff'
        else if(cur.ok===false)color='#ff9665'
        const innerR=Math.max(5,pt2Win*1.5),outerR=innerR*2.1
        ctx.strokeStyle=color;ctx.lineWidth=Math.max(1.1,k*1.1)
        ctx.strokeRect(cur.x-innerR,cur.y-innerR,innerR*2,innerR*2)
        ctx.setLineDash([3*k,2*k]);ctx.strokeRect(cur.x-outerR,cur.y-outerR,outerR*2,outerR*2);ctx.setLineDash([])
        ctx.beginPath();ctx.moveTo(cur.x-4*k,cur.y);ctx.lineTo(cur.x+4*k,cur.y);ctx.moveTo(cur.x,cur.y-4*k);ctx.lineTo(cur.x,cur.y+4*k);ctx.stroke()
        ctx.font='600 '+Math.round(9*k)+'px sans-serif'
        const lx=clamp(cur.x-outerR,2,sz.w-ctx.measureText(label).width-2)
        const ly=cur.y-outerR<13*k?Math.min(sz.h-2,cur.y+outerR+11*k):cur.y-outerR-4*k
        ctx.strokeStyle='#050505d9';ctx.lineWidth=2.5*k;ctx.lineJoin='round';ctx.strokeText(label,lx,ly)
        ctx.fillStyle=color;ctx.fillText(label,lx,ly)
      }
      if(twoPoint&&seed&&seedB){
        const a=track?.points?.[idx]||seed,b=trackB?.points?.[idx]||seedB
        ctx.strokeStyle='rgba(255,255,255,.55)';ctx.lineWidth=k;ctx.setLineDash([3*k,3*k])
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([])
      }
      drawTrackerBox(seed,track,'#4fd4ff','P1 位置')
      if(twoPoint)drawTrackerBox(seedB,trackB,'#f5a524','P2 旋转/缩放')
    }
  },[analysis,status,viewIdx,seed,seedB,track,trackB,dragBox,camera,point2d,stabilize,twoPoint,pt2Win,alignPlane,activePlane,hoverPlane,planePins,pointSize,plan,marker,loaded,excluded,excludeMode,anchor,attached,currentPin,cleanPreview,camMode,trackText,p.height])

  if(!video)return <>
    <p className="dangerText">请选择一个视频图层后再使用跟踪与稳定。</p>
    <Foot label="关闭" action={close}/>
  </>

  const locked=l.locked
  const stale=()=>{setAnalysis(null);setStatus('idle');setError('');setPlayingPrev(false)}
  function changeRange(a,b){
    const s0=clamp(Math.round(a),low,high),s1=clamp(Math.round(b),s0,high)
    setRefIndex(0)
    setStart(s0);setEnd(s1);stale()
  }
  function chooseShot(){
    if(!analysis)return
    const cuts=analysis.cuts||[],frames=analysis.frameNumbers
    const from=cuts.filter(i=>i<=viewIdx).at(-1)||0,to=cuts.find(i=>i>viewIdx)??frames.length
    changeRange(frames[from],frames[to-1])
  }
  async function run(){
    if(status==='running')return
    abort.current?.abort()
    const ctl=new AbortController();abort.current=ctl
    setExcludeMode(false);setStatus('running');setError('');setAnalysis(null);setProgress({index:0,total:0});setPlayingPrev(false)
    try{
      const result=await analyzeVideoMotion({p,layer:l,start,end,detailed,...parameters,signal:ctl.signal,onProgress:pr=>setProgress(pr)})
      if(ctl.signal.aborted)return
      setAnalysis(result);setStatus('done')
    }catch(e){
      if(ctl.signal.aborted||e?.name==='AbortError'||/取消/.test(e?.message||''))return
      setError((e?.message||String(e))+'。请检查素材链接，或换一段画面细节更丰富的区间再试。');setStatus('error')
    }
  }
  function restoreCache(){
    if(!cachedHit)return
    setAnalysis(cachedHit);setStatus('done');setError('')
  }
  function cancel(){abort.current?.abort();setStatus('idle');setProgress({index:0,total:0})}
  function canvasPoint(e){
    const cv=canvasRef.current,r=cv.getBoundingClientRect()
    return {x:clamp((e.clientX-r.left)*size.w/Math.max(1,r.width),0,size.w),y:clamp((e.clientY-r.top)*size.h/Math.max(1,r.height),0,size.h)}
  }
  function pointInTri(px,py,pts){
    const [a,b,c]=pts
    const s1=(b.x-a.x)*(py-a.y)-(b.y-a.y)*(px-a.x)
    const s2=(c.x-b.x)*(py-b.y)-(c.y-b.y)*(px-b.x)
    const s3=(a.x-c.x)*(py-c.y)-(a.y-c.y)*(px-c.x)
    return (s1>=0&&s2>=0&&s3>=0)||(s1<=0&&s2<=0&&s3<=0)
  }
  function nearestPlaneAt(pt){
    const planes=analysis?.planes||[]
    for(const pl of planes)if(pointInTri(pt.x,pt.y,pl.points))return pl
    let best=null,bd=Infinity
    for(const pl of planes){const d=Math.hypot(pl.cx-pt.x,pl.cy-pt.y);if(d<bd){bd=d;best=pl}}
    return bd<Math.max(24,size.w*.14)?best:null
  }
  function seedFromBox(box){
    const pts=eligiblePoints(),w=size.w,h=size.h
    const dx=Math.abs(box.x1-box.x0),dy=Math.abs(box.y1-box.y0)
    const cx=(box.x0+box.x1)/2,cy=(box.y0+box.y1)/2
    if(dx<4&&dy<4){
      let near=null,nd=Infinity
      for(const pt of pts){const d=Math.hypot(pt.x-box.x0,pt.y-box.y0);if(d<nd){nd=d;near=pt}}
      if(near&&nd<=Math.max(8,w/24))return near
      return {x:clamp(box.x0,1,w-2),y:clamp(box.y0,1,h-2),relDepth:0}
    }
    const lx=Math.min(box.x0,box.x1),hx=Math.max(box.x0,box.x1),ly=Math.min(box.y0,box.y1),hy=Math.max(box.y0,box.y1)
    const inside=pts.filter(pt=>pt.x>=lx&&pt.x<=hx&&pt.y>=ly&&pt.y<=hy)
    if(inside.length){const best=inside.reduce((a,b)=>(b.s||0)>(a.s||0)?b:a);return best}
    return {x:clamp(cx,1,w-2),y:clamp(cy,1,h-2),relDepth:0}
  }
  function eligiblePoints(){
    const pts=analysis.firstPoints||[]
    return plan?.solved?pts.filter(pt=>pt.solved):pts
  }
  function nearestFeature(raw,threshold=Infinity){
    let best=null
    for(const pt of eligiblePoints()){
      const q=exactPosition(pt,viewIdx),d=Math.hypot(q.x-raw.x,q.y-raw.y)
      if(d<threshold){best=pt;threshold=d}
    }
    return best
  }
  function pinPlane(raw){
    const pt=nearestFeature(raw,Math.max(10,size.w/18))
    if(!pt){setError('请在特征点的十字附近单击。');return}
    const pins=planePins.includes(pt)?planePins.filter(p=>p!==pt):planePins.length===3?[pt]:[...planePins,pt]
    setError('');setAlignPlane(true);setHoverPlane(null)
    if(pins.length<3){setActivePlane(null);setPlanePins(pins);return}
    const [a,b,c]=pins
    if(Math.abs((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y))<size.w*size.h*.0004){
      setError('三个特征点接近一条直线，请换一个离连线更远的点。');return
    }
    const x=(a.x+b.x+c.x)/3,y=(a.y+b.y+c.y)/3
    setPlanePins(pins)
    setSeed({x,y,relDepth:(a.relDepth+b.relDepth+c.relDepth)/3||0})
    setActivePlane({points:pins,cx:x,cy:y,radius:(Math.hypot(a.x-x,a.y-y)+Math.hypot(b.x-x,b.y-y)+Math.hypot(c.x-x,c.y-y))/3})
  }
  function down(e){
    if(e.button!==0||status!=='done'||!analysis||stabilize&&!excludeMode)return
    setPlayingPrev(false)
    e.preventDefault()
    try{canvasRef.current.setPointerCapture(e.pointerId)}catch{}
    const raw=canvasPoint(e)
    if(excludeMode){dragRef.current={mode:'exclude',start:raw};setDragBox({x0:raw.x,y0:raw.y,x1:raw.x,y1:raw.y});return}
    if(attached&&(placing||e.altKey)&&anchor){
      const pin={id:'anchor',f:viewIdx,...raw}
      dragRef.current={mode:'anchor',pin};setMarker(pin);return
    }
    if(camera&&e.shiftKey){pinPlane(raw);return}
    if(camera){setError('');setPlanePins([]);setHoverPlane(null)}
    const pt=camera?referenceAt(raw):raw
    if(point2d&&repair){
      const pin={id:repair,f:viewIdx,...raw}
      dragRef.current={mode:'repair',pin}
      setMarker(pin);return
    }
    if(point2d){
      const a=track?.points?.[viewIdx]||seed,b=trackB?.points?.[viewIdx]||seedB
      const dA=a?Math.hypot(pt.x-a.x,pt.y-a.y):Infinity
      const dB=twoPoint&&b?Math.hypot(pt.x-b.x,pt.y-b.y):Infinity
      const which=twoPoint&&dB<dA?'moveB':'moveA'
      const key=which==='moveA'?'P1':'P2'
      if(pins[key].length){
        setRepair(key)
        const pin={id:key,f:viewIdx,...raw}
        dragRef.current={mode:'repair',pin};setMarker(pin);return
      }
      dragRef.current={mode:which,start:pt}
      if(which==='moveB')setSeedB({x:pt.x,y:pt.y,ref:viewIdx})
      else setSeed({x:pt.x,y:pt.y,relDepth:0,ref:point2d?viewIdx:0})
      return
    }
    let mode='box'
    if(seed){
      const r=Math.max(7,size.w*.021)
      if(Math.abs(pt.x-seed.x)<=r&&Math.abs(pt.y-seed.y)<=r)mode='move'
    }
    dragRef.current={mode,start:pt,raw}
    if(mode==='move')setSeed({x:pt.x,y:pt.y,relDepth:seed?.relDepth||0})
    else setDragBox({x0:pt.x,y0:pt.y,x1:pt.x,y1:pt.y})
  }
  function move(e){
    const d=dragRef.current
    if(!d){
      if(camera&&alignPlane&&!planePins.length&&status==='done'&&analysis){
        setHoverPlane(nearestPlaneAt(referenceAt(canvasPoint(e))))
      }
      return
    }
    const pt=camera&&d.mode!=='exclude'?referenceAt(canvasPoint(e)):canvasPoint(e)
    if(d.mode==='anchor'){setMarker({...d.pin,...canvasPoint(e)});return}
    if(d.mode==='repair'){setMarker({...d.pin,...pt});return}
    if(d.mode==='move'||d.mode==='moveA'){setSeed({x:pt.x,y:pt.y,relDepth:0,ref:point2d?viewIdx:0});return}
    if(d.mode==='moveB'){setSeedB({x:pt.x,y:pt.y,ref:viewIdx});return}
    setDragBox({x0:d.start.x,y0:d.start.y,x1:pt.x,y1:pt.y})
  }
  function up(e){
    const d=dragRef.current
    if(!d)return
    dragRef.current=null
    const pt=camera&&d.mode!=='exclude'?referenceAt(canvasPoint(e)):canvasPoint(e)
    setDragBox(null)
    if(d.mode==='anchor'){
      setMarker(null)
      if(e.type==='pointercancel')return
      const f=d.pin.f,point=canvasPoint(e)
      setCorrections(p=>[...p.filter(q=>q.f!==f),{f,...point}].sort((a,b)=>a.f-b.f))
      setAdjusting(false);setClean(false);return
    }
    if(d.mode==='repair'){
      setMarker(null)
      if(e.type==='pointercancel')return
      const {id,f}=d.pin
      setPointBusy(true);setError('')
      setPins(p=>({...p,[id]:[...p[id].filter(s=>s.f!==f),{f,...pt}].sort((a,b)=>a.f-b.f)}))
      return
    }
    if(e.type==='pointercancel')return
    if(d.mode==='exclude'){
      const [a,b,c,d2]=[d.start.x/size.w,d.start.y/size.h,pt.x/size.w,pt.y/size.h]
      if(Math.abs(a-c)>.015&&Math.abs(b-d2)>.015)setExcluded(list=>[...list,[Math.min(a,c),Math.min(b,d2),Math.max(a,c),Math.max(b,d2)]])
      setExcludeMode(false)
      return
    }
    if(d.mode==='moveA'){setSeed({x:pt.x,y:pt.y,relDepth:0,ref:viewIdx});return}
    if(camera&&d.raw){
      const raw=canvasPoint(e),click=Math.hypot(raw.x-d.raw.x,raw.y-d.raw.y)<4
      if(click||d.mode==='move'){
        const next=nearestFeature(raw,click?Math.max(8,size.w/24):3.5)||{x:pt.x,y:pt.y,relDepth:0}
        setSeed(next);setActivePlane(nearestPlaneAt(next));return
      }
    }
    if(d.mode==='moveB'){setSeedB({x:pt.x,y:pt.y,ref:viewIdx});return}
    const nextSeed=seedFromBox({x0:d.start.x,y0:d.start.y,x1:pt.x,y1:pt.y})
    setSeed(nextSeed)
    if(camera)setActivePlane(nearestPlaneAt(nextSeed))
  }
  function apply(){
    if(!plan||!analysis)return
    let ok=false
    if(camera){
      const inComp=q=>compositionPoint(q,p,size,plan.solved)
      const pt=anchor?.point
      const multiPts=eligiblePoints().filter(q=>!q.foreground).slice(0,32).map(inComp)
      ok=applyTrackedCamera(plan,l.id,{target:camMode,text:trackText,textId:bindLayer?.id,bindId:bindLayer?.id,point:pt,points:multiPts,alignPlane,keepAnimation,useDepth:plan.solved,lock:anchor?.lock,stamps:analysis.stamps})
    }else if(point2d){
      ok=applyMotionTrack2D(plan,l.id,{target:pt2Target,bindId:bindLayer?.id})
    }else{
      const recipe=motionRecipe(analysis,{result:stabResult,method:stabMethod,strength,framing,cropBalance,maxScale,
        additionalScale:addScale,rollingShutter,envelopeCrop,invert:invertStab,detailed,refIndex,exclude:excluded,shotType,focalMm},l,l.origin)
      ok=applyLayerStabilizer(plan,l.id,target,{recipe,hostId:m.hostId,fxId:m.fxId})
    }
    if(ok)patch({modal:null,modeling:false,modelScene:false,modelReturn:null,focus:false})
  }

  const bindOk=(camera&&camMode==='bind')||(point2d&&pt2Target!=='null')?(!!bindLayer&&!bindLayer.locked):true
  const canApply=status==='done'&&!!plan&&!settingsChanged&&(!camera||!analysis.cuts?.length)&&!excludeMode&&(camera?!(needsPoint&&(!anchor||attached&&pointBusy))&&bindOk&&!(l.three&&locked):point2d?!!track&&(!twoPoint||!!trackB)&&!pointBusy&&bindOk:target!=='layer'||!locked)
  const rangeText=r=>r?round(r[0],1)+' ~ '+round(r[1],1):'—'
  const summary=plan?.summary
  const displayPoint=point2d?(marker?.id==='P1'?marker:track?.points?.[viewIdx]||seed):(anchor?.preview[viewIdx]||seed)
  const compPoint=displayPoint&&size?{x:Math.round(displayPoint.x/size.scaleX),y:Math.round(displayPoint.y/size.scaleY)}:null
  const applyLabel=camera
    ?(camMode==='camera'?'创建跟踪摄像机':camMode==='point'?'创建摄像机与跟踪点':camMode==='solid'?'创建摄像机与平面':camMode==='catcher'?'创建摄像机与接影平面':camMode==='multi'?'创建摄像机与点云':camMode==='bind'?'创建并绑定图层':'创建摄像机与文字')
    :point2d?(pt2Target==='null'?'创建 2D 跟踪空对象':'应用 2D 跟踪到图层')
    :editing?'更新稳定器':'应用稳定器'
  const activeThumb=analysis?.frameThumbs?.[viewIdx]||analysis?.frameUrl||analysis?.previewUrl||''
  const curFrameNum=analysis?.frameNumbers?.[viewIdx]??start
  const wipe=stabilize&&splitCompare&&!excludeMode&&!!plan
  const seek=i=>{setPlayingPrev(false);setViewIdx(i)}

  return <>
    {editing&&<div className="trackNote">更新稳定器会替换此效果的关键帧，可撤销。</div>}
    <div className="trackWorkbench">
    <div className="trackSetup">
    <div className="trackRanges">
      <Row title="起始帧"><NumberField n={start} min={low} max={end} step={1} precision={0} tip="跟踪起始帧" disabled={status==='running'} onChange={v=>changeRange(v,end)}/></Row>
      <Row title="结束帧"><NumberField n={end} min={start} max={high} step={1} precision={0} tip="跟踪结束帧" disabled={status==='running'} onChange={v=>changeRange(start,v)}/></Row>
    </div>
    <div className="trackOptsBar">
      {(s.workStart||s.workEnd!=null)&&Math.min(high,(s.workEnd||p.frames)-1)>Math.max(low,s.workStart)&&<Button kind="soft" size={12} disabled={status==='running'} onClick={()=>changeRange(Math.max(low,s.workStart),Math.min(high,(s.workEnd||p.frames)-1))}>使用工作区</Button>}
      {analysis?.cuts?.length>0&&<Button kind="soft" size={12} onClick={chooseShot}>截取当前镜头</Button>}
      <CheckBox checked={detailed} onChange={v=>{setDetailed(v);stale()}} disabled={status==='running'}>精细分析 · 更多特征点</CheckBox>
      {analysis?.saved&&<span className="trackNote">已读取工程运动数据</span>}
      {cachedHit&&<Button kind="soft" size={12} onClick={restoreCache}>恢复上次分析</Button>}
    </div>

    {camera&&<div className="trackGrid2">
      <Row title="解算模式"><Drop tip="摄像机解算模式" value={solveMode} options={{auto:'自动识别',planar:'平面匹配','3d':'三维重建 · 6 自由度',tripod:'云台纯旋转'}} disabled={status==='running'} onChange={setSolveMode}/></Row>
      <Row title="镜头类型"><Drop tip="镜头类型" value={shotType} options={{fixed:'固定焦距 · 35 mm',estimate:'估算固定焦距',custom:'指定焦距',variable:'可变焦距'}} disabled={status==='running'} onChange={setShotType}/></Row>
      {shotType==='custom'&&<Row title="镜头焦距"><NumberField n={focalMm} min={10} max={300} step={1} precision={0} unit="mm" tip="指定镜头焦距" disabled={status==='running'} onChange={setFocalMm}/></Row>}
      <Row title="路径平滑"><NumberField n={camSmooth} min={0} max={100} step={5} precision={0} unit="%" tip="相机轨迹平滑" disabled={status==='running'} onChange={setCamSmooth}/></Row>
      <Row title="跟踪目标"><Drop tip="跟踪目标" value={camMode} options={{camera:'仅创建跟踪摄像机',point:'摄像机 + 3D 跟踪点',text:'摄像机 + 3D 跟踪文字',solid:'摄像机 + 3D 实底参考平面',catcher:'摄像机 + 接影平面',bind:'摄像机 + 绑定已有图层',multi:'摄像机 + 多点跟踪点云'}} disabled={status==='running'} onChange={setCamMode}/></Row>
      {l.three&&<p className={locked?'dangerText':'trackNote'}>{locked?'请先解锁视频，才能将它用作二维背景。':'创建相机时会关闭此视频的 3D 开关，避免画面随镜头移动两次。'}</p>}
      {camMode==='catcher'&&<p className="trackNote">接影平面仅显示其他物体的阴影。建议用下方的三点平面贴合地面或墙面。</p>}
      {camMode==='text'&&<Row title="文字内容"><input className="textInput" aria-label="跟踪文字内容" value={trackText} disabled={status==='running'} maxLength={24} onChange={e=>setTrackText(e.target.value)}/></Row>}
      {camMode==='bind'&&(bindableLayers.length?<Row title="绑定图层"><Drop tip="绑定目标图层" value={bindLayer?.id||''} options={Object.fromEntries(bindableLayers.map(a=>[a.id,a.name]))} disabled={status==='running'} onChange={setBindId}/></Row>:<p className="dangerText">合成里还没有可绑定的其他空间图层。</p>)}
      {needsPoint&&<Row title="贴附方式"><Drop tip="贴附方式" value={attachment} options={{surface:'局部贴附',feature:'紧跟特征点',world:'固定三维位置'}} onChange={setAttachment}/></Row>}
      {anchor&&<div className="anchorTools">
        <div className="flex"><b>{attached?(pointBusy?'正在复核…':'纹理覆盖 '+Math.round(anchor.stats.coverage*100)+'%'):'保持世界坐标'}</b><div className="spacer"/>
          <Button kind="soft" size={12} icon={ScanLine} tip="隐藏特征点和辅助线" active={cleanPreview} onClick={()=>{setClean(!cleanPreview);setAdjusting(false)}}>净预览</Button>
        </div>
        {attached&&<>
          <div className="trackNote">{attachment==='feature'?'跟随选中的细节，适合有独立运动的物体。':'用邻近纹理补足短时遮挡，适合墙面、招牌和地面。'}{!pointBusy&&!anchor.preview[viewIdx]?.ok?'当前帧缺少实测点，建议检查落点。':''}</div>
          <div className="flex">
            <Button icon={Crosshair} size={13} kind="soft" tip="校正当前帧落点 (Alt + 单击)" active={placing} onClick={()=>{setPlayingPrev(false);setExcludeMode(false);setAdjusting(!placing)}}>{placing?'点击画面定位':'校正落点'}</Button>
            <div className="spacer"/>
            <Button icon={ChevronLeft} size={12} tip="上一处校正" disabled={!corrections.some(q=>q.f<viewIdx)} onClick={()=>seek(corrections.filter(q=>q.f<viewIdx).at(-1).f)}/>
            <b>{corrections.length}</b>
            <Button icon={ChevronRight} size={12} tip="下一处校正" disabled={!corrections.some(q=>q.f>viewIdx)} onClick={()=>seek(corrections.find(q=>q.f>viewIdx).f)}/>
            <Button icon={Trash2} size={12} tip="删除当前帧校正" disabled={!currentPin} onClick={()=>setCorrections(c=>c.filter(q=>q.f!==viewIdx))}/>
          </div>
          <div className="trackNote">{placing?'拖动十字到目标位置，松开确认。':'Alt + 单击可修正这一帧及附近画面。'}{corrections.length?'重新选点会清空校正。':''}</div>
        </>}
      </div>}
      {needsPoint&&<CheckBox checked={alignPlane} onChange={v=>{setAlignPlane(v);setPlanePins([]);setError('');setHoverPlane(null);if(v&&seed)setActivePlane(nearestPlaneAt(seed))}} disabled={status==='running'}>贴合三点平面朝向</CheckBox>}
      {alignPlane&&analysis&&needsPoint&&<div className="trackNote">按住 Shift 依次点击同一表面的三个特征点。{planePins.length?'已选 '+planePins.length+' / 3。':activePlane?'当前使用自动选面。':'请先选择平面。'}</div>}
      {camMode==='bind'&&bindLayer&&<><CheckBox disabled={status==='running'} checked={keepAnimation} onChange={setKeepAnimation}>保留原位置动画</CheckBox><div className={keepAnimation?'trackNote':'dangerText'}>{keepAnimation?'将替换父级，从起始帧位置开始保留动画偏移。':'将替换父级并清空位置关键帧和表达式。'}</div></>}
      {camMode==='bind'&&bindLayer?.locked&&<p className="dangerText">「{bindLayer.name}」已锁定，请先解锁或换一个图层。</p>}
    </div>}

    {point2d&&<div className="trackGrid2">
      <CheckBox checked={twoPoint} onChange={v=>{setTwoPoint(v);if(!v&&repair==='P2')setRepair('')}} disabled={status==='running'}>双点跟踪（同时解算旋转与缩放）</CheckBox>
      {analysis&&status==='done'&&<RepairTools mode={repair} change={id=>{setPlayingPrev(false);setRepair(id);setExcludeMode(false)}} {...{twoPoint,viewIdx,pins,setPins,seek}}/>}
      <Row title="平滑轨迹"><NumberField n={pt2Smooth} min={0} max={100} step={5} precision={0} unit="%" tip="2D 轨迹平滑" disabled={status==='running'} onChange={setPt2Smooth}/></Row>
      <Row title="特征窗口"><NumberField n={pt2Win} min={3} max={14} step={1} precision={0} unit="px" tip="特征窗口半径" disabled={status==='running'} onChange={setPt2Win}/></Row>
      <Row title="应用目标"><Drop tip="2D 跟踪目标" value={pt2Target} options={{null:'新建 2D 跟踪空对象',parent:'绑定图层并保留动画',bind:'直接写入已有图层'}} disabled={status==='running'} onChange={setPt2Target}/></Row>
      {pt2Target!=='null'&&(bindableLayers.length?<Row title="目标图层"><Drop tip="2D 跟踪目标图层" value={bindLayer?.id||''} options={Object.fromEntries(bindableLayers.map(a=>[a.id,a.name]))} disabled={status==='running'} onChange={setBindId}/></Row>:<p className="dangerText">合成里还没有可写入的其他空间图层。</p>)}
      {pt2Target==='bind'&&<div className="dangerText">会覆盖原位置{twoPoint?'、旋转和缩放':''}关键帧与表达式。</div>}
      {pt2Target==='parent'&&<div className="trackNote">用新跟踪空对象替换父级，保留图层的原有动画。</div>}
      {pt2Target!=='null'&&bindLayer?.locked&&<p className="dangerText">「{bindLayer.name}」已锁定，请先解锁。</p>}
    </div>}

    {stabilize&&<>
      <div className="trackGrid2">
        <Row title="结果"><Drop tip="稳定结果模式" value={stabResult} options={{smooth:'平滑运动',noMotion:'无运动（锁定镜头）'}} disabled={status==='running'} onChange={setStabResult}/></Row>
        <Row title="方法"><Drop tip="稳定方法" value={stabMethod} options={{position:'位置 (仅平移)',psr:'位置、缩放、旋转',perspective:'透视 (8-DOF)',subspace:'局部网格变形'}} disabled={status==='running'} onChange={setStabMethod}/></Row>
        {stabResult==='smooth'&&<Row title="平滑强度"><NumberField n={strength} min={0} max={200} step={5} precision={0} unit="%" tip="平滑强度" disabled={status==='running'} onChange={setStrength}/></Row>}
        <Row title="边界处理"><Drop tip="稳定边界处理" value={framing} options={{autoScale:'稳定、裁切、自动缩放',synthesize:'镜像延展边缘',crop:'稳定、裁切 (静态黑框)',stabilizeOnly:'仅稳定 (显示移动边缘)'}} disabled={status==='running'} onChange={setFraming}/></Row>
        {!editing&&<Row title="应用到"><Drop tip="稳定器应用方式" value={target} options={{layer:'当前视频图层',adjust:'新建调整图层（稳定整个画面）'}} disabled={status==='running'} onChange={setTarget}/></Row>}
        <CheckBox checked={framing==='autoScale'} onChange={v=>setFraming(v?'autoScale':'stabilizeOnly')} disabled={status==='running'}>自动裁切放大避免露边</CheckBox>
      </div>
      <details className="trackAdv">
        <summary>高级变形与卷帘快门选项</summary>
        <div className="trackGrid2">
          <Row title="裁切↔平滑"><NumberField n={cropBalance} min={0} max={100} step={5} precision={0} unit="%" tip="裁切更少到平滑更多平衡" disabled={status==='running'} onChange={setCropBalance}/></Row>
          <Row title="最大缩放"><NumberField n={maxScale} min={100} max={300} step={5} precision={0} unit="%" tip="自动缩放上限" disabled={status==='running'} onChange={setMaxScale}/></Row>
          <Row title="附加缩放"><NumberField n={addScale} min={50} max={200} step={2} precision={0} unit="%" tip="附加缩放" disabled={status==='running'} onChange={setAddScale}/></Row>
          <Row title="果冻抑制"><NumberField n={rollingShutter} min={0} max={100} step={10} precision={0} unit="%" tip="卷帘快门果冻校正" disabled={status==='running'} onChange={setRollingShutter}/></Row>
          <CheckBox checked={envelopeCrop} onChange={setEnvelopeCrop} disabled={status==='running'||framing!=='autoScale'}>动态包络缩放（减少平稳段裁切）</CheckBox>
          <CheckBox checked={invertStab} onChange={setInvertStab} disabled={status==='running'}>反向稳定（复原原片抖动）</CheckBox>
        </div>
      </details>
    </>}

    {locked&&stabilize&&target==='layer'&&<p className="dangerText">图层已锁定，请先解锁，或改为应用到调整图层。</p>}
    {status==='running'&&<div className="trackProgress">
      <div className="flex"><span role="status">{{decode:'读取画面',flow:'双向光流',lens:'估算焦距',solve:'重建相机和点云'}[progress.phase]||'正在准备'}…</span><div className="spacer"/><span>{progress.index} / {progress.total}</span></div>
      <progress max={Math.max(1,progress.total)} value={progress.index}/>
      <div className="modalFoot"><div className="spacer"/><Button kind="soft" onClick={cancel}>取消分析</Button></div>
    </div>}
    {(problem||error)&&<p role="alert" className="dangerText">{problem||error}</p>}
    </div>
    {analysis&&status==='done'&&<div className="trackResult">
      <div className="trackSummary">
        <span>分析 <b>{analysis.stats.frames}</b> 帧（采样 {analysis.stats.samples} 帧）</span>
        <span>平均特征 <b>{round(analysis.stats.avgPoints,1)}</b></span>
        <span>平均内点 <b>{round(analysis.stats.avgInliers,1)}</b></span>
        {camera&&plan?.solution&&<span><b>{plan.solution}</b></span>}
        {camera&&shotType==='estimate'&&<span>{plan?.calibration?.estimated?'估算焦距':'参考焦距'} <b>{round(plan?.focalMm||35,1)} mm</b></span>}
        {plan?.solved?<span>重投影误差 <b>{round(plan.solveError,2)}</b> px · {analysis.structure.world.length} 个空间点</span>:<span>光流残差 <b>{round(analysis.stats.solveError,2)}</b> px</span>}
        {summary&&<>
          <span>{camera?'相机位移 X':point2d?'轨迹 X':'补偿位移 X'} <b>{rangeText(summary.x)}</b> px</span>
          <span>{camera?'相机位移 Y':point2d?'轨迹 Y':'补偿位移 Y'} <b>{rangeText(summary.y)}</b> px</span>
          {!point2d&&<span>{camera?'画面缩放':'缩放补偿'} <b>{rangeText(summary.scale)}</b>{camera?'×':'%'}</span>}
          <span>{camera?'相机旋转':point2d?'旋转角':'旋转补偿'} <b>{rangeText(summary.rot)}</b>°</span>
          {stabilize&&<>
            <span>裁切放大 <b>{round(plan.crop*100,1)}</b>%</span>
            {plan.telemetry&&<span>轨迹抖动预计减少 <b>{round(plan.telemetry.reduction,0)}%</b></span>}
          </>}
        </>}
      </div>
      <div className="solveStatus" aria-live="polite">
        {placing?<span>在当前画面单击或拖动，校正文字和跟踪点的位置。</span>:settingsChanged?<span>设置已更改，点击「重新分析」更新结果。</span>:camera&&analysis.cuts?.length>0?<span>第 {analysis.frameNumbers[analysis.cuts[0]]} 帧检测到切镜，请分段分析。</span>:camera&&plan?.fallback?<span>{plan.fallback}。已选用平面透视。</span>:camera&&plan?.calibration?.reason?<span>{plan.calibration.reason}，可改为指定焦距。</span>:stabilize&&plan?.clipped>0?<span>仍有 {plan.clipped} 帧可能露边，可提高缩放上限或选择镜像延展。</span>:<span>{camera?'点选特征或框选区域来定位参考点':point2d?(repair?'点选或拖动修正 '+repair+' 的位置':'拖动方框更换目标'):'拖动滑块检查稳定效果'}</span>}
        <Button tip="框选排除区域" icon={BoxSelect} size={14} active={excludeMode} onClick={()=>{setPlayingPrev(false);setAdjusting(false);setExcludeMode(!excludeMode)}}>排除区域</Button>
        {excluded.length>0&&<Button tip="清空排除区域" icon={Trash2} size={14} onClick={()=>setExcluded([])}>{excluded.length}</Button>}
      </div>
      <div className="trackViewport"><div className="trackStage" style={{'--ar':size.w/size.h}}>
        {analysis.saved?<RecipeFrame asset={l.asset} p={p} layer={l} analysis={analysis} idx={viewIdx} image={imgRef} setLoaded={setLoaded} setError={setError}/>:<img ref={imgRef} onLoad={()=>setLoaded(n=>n+1)} className="trackPreview" src={stabilize&&!splitCompare?activeThumb:(activeThumb||analysis.previewUrl)} alt={camera?'跟踪预览：点击或拖框选择画面中的特征点':'稳定与运动预览画布'} draggable={false}/>} 
        <canvas ref={canvasRef} className="trackCanvas" style={placing?{cursor:'crosshair'}:wipe?{clipPath:'inset(0 0 0 '+percent+'%)',cursor:'default'}:undefined} width={size.w} height={size.h} aria-label="跟踪点选择画布" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={()=>setHoverPlane(null)}/>
        {wipe&&<Wipe percent={percent} set={setPercent}/>}
      </div>
      </div>
      <div className="trackScrubBar">
        <Button icon={StepBack} tip="上一帧" size={13} disabled={viewIdx===0} onClick={()=>{setPlayingPrev(false);setViewIdx(viewIdx-1)}}/>
        <Button icon={playingPrev?Pause:Play} size={13} tip={playingPrev?'暂停预览':'播放预览'} onClick={()=>setPlayingPrev(v=>!v)}/>
        <Button icon={StepForward} tip="下一帧" size={13} disabled={viewIdx>=analysis.frameNumbers.length-1} onClick={()=>{setPlayingPrev(false);setViewIdx(viewIdx+1)}}/>
        <input type="range" aria-label="跟踪预览帧" min={0} max={Math.max(0,(analysis.frameNumbers?.length||1)-1)} value={viewIdx} onChange={e=>{setPlayingPrev(false);setViewIdx(+e.target.value)}}/>
        <span className="trackFrameRead">{timecode(curFrameNum,p.fps)}</span>
        {camera&&<label className="trackMiniCtrl"><span>点大小</span><input type="range" min={50} max={200} value={pointSize} onChange={e=>setPointSize(+e.target.value)}/></label>}
        {stabilize&&stabResult==='noMotion'&&<Button tip="锁定到当前参考帧" kind="soft" onClick={()=>setRefIndex(viewIdx)}>参考帧 {analysis.frameNumbers[refIndex]}</Button>}
        {stabilize&&<Button kind="soft" size={12} active={splitCompare} onClick={()=>setSplitCompare(v=>!v)}>分屏对比</Button>}
      </div>
      <Review {...{analysis,plan,viewIdx,seek}} mode={toolMode} a={track} b={twoPoint?trackB:null}/>
      {stabilize&&plan&&<MotionTelemetry samples={analysis.samples} target={plan.targetTrajectory} {...{viewIdx,seek}}/>}
      {(camera||point2d)&&<div className="trackPointInfo" data-seed-x={seed?round(seed.x,3):''} data-seed-y={seed?round(seed.y,3):''}>
        {compPoint?<span>{point2d?'P1':'跟踪点'} <b>({compPoint.x}, {compPoint.y})</b> px</span>:<span>在画面上点击或拖框选择要跟踪的特征点</span>}
        {pointBusy?<span>正在计算特征轨迹…</span>:track?<span>轨迹 <b>{round(track.stats.path,1)}</b> px · 锁定 <b>{track.stats.tracked}/{track.stats.frames}</b> 帧</span>:null}
        {attached&&anchor&&!pointBusy&&<span>平均校正量 <b>{round(anchor.stats.before,2)}</b> px {currentPin?' · 已手动校正':''}</span>}
        {camera&&plan?.solved&&<span>{seed?.world?'实测空间点 · 误差 '+round(seed.rms/size.scaleX,2)+' px':alignPlane&&activePlane?'参考平面':'首帧参考深度'}</span>}
        {point2d&&twoPoint&&trackB?.points?.[viewIdx]&&<span>P2 <b>({Math.round(trackB.points[viewIdx].x/size.scaleX)}, {Math.round(trackB.points[viewIdx].y/size.scaleY)})</b> px · 锁定 <b>{trackB.stats.tracked}/{trackB.stats.frames}</b> 帧</span>}
      </div>}
    </div>}
    {(!analysis||status!=='done')&&<div className="trackIdle">
      {l.asset&&<MotionFrame still p={stillProject} l={l} frame={start} fail={setError} active={active}/>}
      <div><ScanLine size={19}/><strong>{status==='running'?'正在分析镜头':(end-start+1)+' 帧 · '+(camera?'摄像机反求':point2d?'运动跟踪':'镜头稳定')}</strong>
      <span>{camera?'选择同一个连续镜头。有前景遮挡时，可在分析后框选排除区域。':point2d?'分析后在任意参考帧拖动跟踪框，向前和向后追踪目标。':'先分析运动，再在预览中分屏检查稳定效果和裁切范围。'}</span></div>
    </div>}
    </div>
    <Foot label={applyLabel} action={()=>onApply(apply)} disabled={!canApply}
      extra={<Button kind="soft" icon={Search} disabled={status==='running'} onClick={run}>{analysis?'重新分析':'开始分析'}</Button>}/>
  </>
}
// Projects keep numerical motion samples, not thumbnails. Decode just the
// requested frame when revisiting an effect after restarting the application.
function RecipeFrame({asset,p,layer,analysis,idx,image,setLoaded,setError}){
  const decoder=useRef(null),url=resources.get(asset)?.url
  const {w,h}=analysis.analysisSize
  useEffect(()=>{
    const video=document.createElement('video')
    video.muted=true;video.playsInline=true;video.preload='auto';video.crossOrigin='anonymous'
    if(!url){setError('素材尚未链接，无法显示预览。');return}
    decoder.current=video;video.src=url
    return ()=>{video.pause();video.removeAttribute('src');video.load();decoder.current=null}
  },[url])
  useEffect(()=>{
    const v=decoder.current,c=image.current
    if(!v||!c)return
    const f=analysis.frameNumbers[idx]
    const fail=()=>setError('无法读取素材画面，请确认素材没有移动或损坏。')
    const paint=()=>{
      if(v.seeking||v.readyState<2)return
      try{
        drawMotionFrame(c.getContext('2d'),v,p,layer,f)
        c.dataset.frame=String(idx)
        setLoaded(n=>n+1)
      }catch{fail()}
    }
    const load=()=>{
      if(v.readyState<1)return
      const time=clamp(sourceTime(p,layer,f)+.0005,0,Math.max(0,v.duration-.001))
      if(Math.abs(time-v.currentTime)>.0001)v.currentTime=time
      else paint()
    }
    const ready=()=>{if(!v.seeking)load()}
    v.addEventListener('loadedmetadata',load);v.addEventListener('loadeddata',ready)
    v.addEventListener('seeked',paint);v.addEventListener('error',fail)
    load()
    return ()=>{
      v.removeEventListener('loadedmetadata',load);v.removeEventListener('loadeddata',ready)
      v.removeEventListener('seeked',paint);v.removeEventListener('error',fail)
    }
  },[url,layer,p,idx,analysis])
  return <canvas ref={image} className="trackPreview recipeFrame" width={w} height={h} aria-label="已保存稳定器的原片预览"/>
}
