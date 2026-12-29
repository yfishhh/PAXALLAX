import {activeCamera,cleanCuts} from './cine.mjs'
import {reconnect32} from './links.mjs'
import {remapLetters} from './letters.mjs'
import {importArtwork} from './psd-import.mjs'
import {psdRestore} from './psd.mjs'
import {restoreAssets} from './asset-queue.mjs'
import {relativeMedia,projectForSave} from './portable-project.mjs'
import {restoredSource} from './shelf-store.mjs'
import {touched} from './fx3/browse.mjs'
import {pictureClocks} from './cadence.mjs'
import {clipFrames,clockFx,videoFx,flowActive,overrideDuration,timed,mapTime,mapPreset,reverseClip,retimed} from './retime.mjs'
import {viewDefaults,observerFor,nextLayout,viewCount,inspectionModes,frameSelection} from './views.mjs'
import {modelGeometry} from './model-geometry.mjs'
import {dimensions} from './sources.mjs'
import {boneMatch} from './rig.mjs'
import {plateTiming,pinOffset} from './plate-clock.mjs'
import {transportBounds,compareActive,hasPicture,comparisonLimit} from './review-range.mjs'
import {PreviewClock} from './preview-clock.mjs'
import {nextSlowShot,slowLookahead} from './motion-budget.mjs'
import {frozen} from './frozen-frames.mjs'
import {docDraft,layerDraft} from './depth/draft.mjs'
import {positionPlan,stackMove} from './layer-move.mjs'
import {trimSelection,trimCommand} from './layer-trim.mjs'
import {nullParentPlan} from './parent-null.mjs'
import {planLayerSplit} from './layer-split.mjs'
import {mediaTracks,pictureTracks,playingAt,canInsert,childFrame,compLayer,compView,sections,storeView,checkComps,precompose} from './comps.mjs'
import {editMatte,filterMattes,releaseMattes} from './track-matte.mjs'
import {gridPivot,anchorNames} from './pivot.mjs'
import {frameMedia,canFrame} from './media-fit.mjs'
import {centerLayer} from './transform.mjs'
import {useSyncExternalStore} from 'react'
import {clamp,round,parseLyrics,easePresets,ident,translate,pos} from './math.mjs'
import {layer,evaluate,setValue,empty,shiftLayer,setParent,live,sceneAt,value,id,key,toggleKey,visual,spatial,sourceTime,normalize,normalizeResponsive,isSplitScale,textLayerName} from './project.mjs'
import {trackOf,indexAt,activeTrack} from './keyframes.mjs'
import {presets,impactLayer,transitionLayer,specs,addFx,fxKey} from './catalog.mjs'
import {snapshotFxPreset,userFxLayers} from './userfx.mjs'
import {estimateScreen} from './screen-key.mjs'
import {sourceOf,amplitudeFor,mediaHooks,makeAsset,clearMedia,discardAsset,cancelModelReads,resources,stopAll,sync,playbackFrame,followsAudio,detectTempo,primeVideoIndex,prepareCurrentMotion} from './media.mjs'
import {native,call,projectCall,on,download,pick} from './bridge.mjs'
import {parseLarge,ProjectChunks,slicedSize} from './large-project.mjs'
import {encodeProject} from './project-encode.mjs'
import {replacementKinds} from './layer-source.mjs'
import {tr,uiLanguage,setUiLanguage} from './locale/i18n.mjs'
import {splitText,splitPath} from './split.mjs'
import {bakeNewton} from './newton-bake.mjs'
import {watchRecovery,readRescues,readRescue,getDraft,writeDraft,draftReceipt,markSession,freshSession} from './recovery.mjs'
import {autoSaveClock,readAutoOptions,writeAutoOptions,autoOptions} from './autosave.mjs'
import {directGpuPreference,storeGpuPreference} from './direct-clock.mjs'
import {rigEdits,skeletonId} from './rig-edit.mjs'
import {remapImages,textureRoles,hasMeshEdits,sameTopology} from './model-spec.mjs'
import {problem} from './crash.mjs'
import {clearMotionCache,trackedPointWorld,trackedPlaneTransform} from './tracking.mjs'

const guideDefaults={lights:'auto',grid:'space',bounds:true,frustum:true,activeOnly:false}
export function updateGuides(partial={},reveal=false){
  const guides={...guideDefaults}
  if(['auto','selected','all','none'].includes(partial?.lights))guides.lights=partial.lights
  if(['space','all','none'].includes(partial?.grid))guides.grid=partial.grid
  for(const key of ['bounds','frustum','activeOnly'])if(typeof partial?.[key]==='boolean')guides[key]=partial[key]
  try{localStorage.setItem('pax-view-guides',JSON.stringify(guides))}catch{}
  patch(reveal?{guides,showHandles:true,handlesHidden:false}:{guides})
}
const initialProject=empty(),events=new Set(),draftEvents=new Set()
// A layer edit can submit its draft while React prepares the inspector and
// timeline. This path never renders a final frame or creates a revision.
export function onLayerDraft(fn){draftEvents.add(fn);return ()=>draftEvents.delete(fn)}
let state={uiLanguage:uiLanguage(),doc:initialProject,layerIds:[],layerAnchor:null,layerMenu:null,renameId:null,trail:[],p:initialProject,home:true,recent:[],selected:null,playing:false,frame:0,step:1,graph:null,graphMode:'value',graphProp:'',graphAxis:0,keySelection:[],keyMenu:null,maskId:null,
  tab:'素材',shelf:'project',libMode:'fx',inspect:'属性',exprProp:'',expanded:{},revealed:{},keySel:null,auto:false,loop:true,mute:false,snap:true,beats:true,showHandles:false,
  adaptive:true,directX:native&&directGpuPreference(),nativeLive:directPreference(native),nativeRealtime:realtimePreference(),review:null,reviewSelection:null,reviewPopup:false,reviewPrefs:{rangeMode:'auto',seconds:1},ramBuilding:false,priming:false,guides:guideDefaults,
  ...viewDefaults(),autoSave:readAutoOptions(),autoSavedAt:0,autoSaveError:'',guide:false,checker:false,tool:'select',gizmoSpace:'local',quality:1,tlZoom:1,trackH:32,
  dirty:false,modal:null,menu:null,notice:'',revision:0,loading:true,saving:false,path:'',fonts:[],working:null,poster:null,userPresets:[],userFxPresets:[],workStart:0,workEnd:null}
export const get=()=>state
export const previewBusy=()=>state.playing||state.ramBuilding||!!state.working||state.loading
const subscribe=cb=>{events.add(cb);return()=>events.delete(cb)}
// Numeric parameter scrubbing only needs the stage and the inspector.
// Keep the rest of the workbench on the committed revision until release.
let panelState=state,inspectorState=state,shellState=state,scalarDraft=null
let stageState=state,tracksState=state
const cameraAt=s=>activeCamera(s.p,s.frame)
// The program monitor has its own transport. Every frame still updates the
// clock, the marker, both playhead parts and animated property controls.
// Rebuild the surrounding tools only on actual camera or UI changes.
function publishPanes(picture){
  if(!picture||!state.playing||state.reviewPopup||state.pathView||
     stageState.p!==state.p||cameraAt(state)!==cameraAt(stageState)){
    stageState=state
  }
  if(!picture||!state.playing||tracksState.p!==state.p||state.graph||state.tlZoom!==1||
    tracksState.keySelection!==state.keySelection||Object.values(state.expanded).some(Boolean)||
    state.revealed&&Object.values(state.revealed).some(Boolean)){
    tracksState=panelState
  }
}
const readPanel=()=>panelState,readInspector=()=>inspectorState,readShell=()=>shellState
// These panes use the entire committed snapshot whenever anything they
// display changes. Skip only fields owned by the library or status area.
// A new document, locale, media revision, edit, selection or seek is live.
const passiveFields=new Set(['recent','rescues','saving','backupAt','backupError','hasBackup','lastSaved','autoSave','autoSavedAt','autoSaveError',
  'notice','busy','cancelRead','tab','libMode','shelf','userPresets','userFxPresets'])
function contentReader(source){
  let prev
  return ()=>{
    const next=source()
    if(!prev||next===prev||next.p!==prev.p||next.frame!==prev.frame||next.selected!==prev.selected||next.revision!==prev.revision)return prev=next
    for(const k in next)if(next[k]!==prev[k]&&!passiveFields.has(k))return prev=next
    return prev
  }
}
const layoutFields=['home','modeling','focus','layoutReset','tab','inspect','modal','layerMenu','notice','busy','cancelRead','uiLanguage']
let lastLayout
function readLayout(){
  const next=readShell()
  if(!lastLayout||next.home||next.layerMenu||layoutFields.some(k=>lastLayout[k]!==next[k]))lastLayout=next
  return lastLayout
}
const paneReaders={inspector:contentReader(readInspector),stage:contentReader(()=>stageState),timeline:contentReader(()=>tracksState),shell:readShell,layout:readLayout}
export function useStudio(live=false){
  return useSyncExternalStore(subscribe,paneReaders[live]||(live?get:readPanel))
}
// A scalar field without keys or linked axes only needs its own readout
// while scrubbing. Other controls see the full committed edit on release.
export function useFieldLayer(layer,prop){
  return useSyncExternalStore(subscribe,()=>scalarDraft?.prop===prop&&scalarDraft?.layer.id===layer.id?scalarDraft.layer:layer)
}
function updateStudio(draft=false,field=null,directTick=false,picture=false){
  // Frame-independent panels do not need to reconcile the entire effects
  // library for each playback timestamp. User edits still publish immediately.
  if(!draft&&!directTick)shellState=state
  if(!draft)panelState=state
  publishPanes(picture)
  scalarDraft=field
  if(!field)inspectorState=state
  events.forEach(cb=>cb())
}
export function patch(data,layerDraft=false,directTick=false,clockOnly=false){
  if(state.railEdit&&data.railEdit===undefined&&('selected' in data&&data.selected!==state.railEdit.id||data.modeling||data.loading||data.trail&&data.trail.at(-1)?.id!==state.trail.at(-1)?.id||data.home||data.p&&!data.p.layers.some(l=>l.id===state.railEdit.id&&l.rail&&!l.locked))){
    data={...state.railEdit.save,...data,railEdit:null}
  }
  // Temporary transport is independent from the project and its undo stack.
  // A real edit keeps its own cursor, while Esc restores the saved one.
  const review=state.review
  const changesScope=data.p&&data.p!==state.p||data.home||data.loading||data.working||data.modal||data.modeling||
    data.viewLayout&&data.viewLayout!=='1'||data.view&&data.view!=='camera'||'workStart' in data||'workEnd' in data
  if(state.previewIssue&&(changesScope||data.playing||data.ramBuilding||'frame' in data||'review' in data||data.reviewPopup===false))data.previewIssue=null
  // A removed beat owner must never keep filtering the other tracks when
  // the selector has fallen back to “all tracks”.
  if(data.p&&data.p!==state.p&&!data.reviewPrefs&&state.reviewPrefs.track){
    const id=state.reviewPrefs.track
    if(!data.p.beatTracks?.some(t=>t.id===id)||!data.p.layers.some(l=>l.id===id))data.reviewPrefs={...state.reviewPrefs,track:''}
  }
  // A ruler selection belongs to this work area, never to the saved project.
  // Retain it for edits of this composition until playback or explicit exit.
  if(state.reviewSelection&&(data.review===null||data.ramBuilding||data.playing&&!review&&!data.review||
      data.trail||data.home||data.working||data.loading||data.modal||data.modeling||data.viewLayout||data.view||
      'workStart' in data||'workEnd' in data||data.p&&(data.p.frames!==state.p.frames||data.p.fps!==state.p.fps)||
      review&&changesScope))data.reviewSelection=null
  if(changesScope&&(review||state.reviewPopup)){
    if(review){
      cancelTicks();stopAll();previewClock=null
      data={loop:review.savedLoop,...data,review:null,playing:false,priming:false}
    }
    data.reviewPopup=false
  }
  if(review&&data.review===undefined&&'frame' in data)data.frame=clamp(data.frame,review.start,review.end-1)
  if(review&&data.review===undefined&&'loop' in data)data.loop=true
  // Camera tools and the workspace tabs must also target a real viewport.
  // Prefer focusing an existing pane over replacing the user's arrangement.
  const layout=data.viewLayout||state.viewLayout
  if(data.view&&layout!=='1'&&!('views' in data)&&!('activeSlot' in data)){
    const views=[...state.views],count=layout==='4'?4:2
    let slot=views.slice(0,count).indexOf(data.view)
    if(slot<0){slot=clamp(state.activeSlot||0,0,count-1);views[slot]=data.view}
    data={...data,activeSlot:slot,views}
  }
  if(data.home||data.loading)data.folded={}
  if(state.tool==='placeShape'&&(data.playing||data.working||data.modal||data.home||data.view&&data.view!=='camera'||data.p&&data.p!==state.p||'selected' in data&&data.selected!==state.selected))data.tool??='select'
  if('selected' in data&&!('layerIds' in data)){
    data.layerIds=data.selected?[data.selected]:[]
    data.layerAnchor=data.selected
  }
  if(('frame' in data||'selected' in data||'modal' in data||'p' in data)&&!('layerMenu' in data))data.layerMenu=null
  if(('selected' in data||'modal' in data||'p' in data)&&!('renameId' in data))data.renameId=null
  if(data.home||data.loading||'modeling' in data&&data.modeling!==state.modeling)data.curvePanel=false
  if('keySelection' in data)data.keySel=data.keySelection.at(-1)||null
  else if('keySel' in data)data.keySelection=data.keySel?[data.keySel]:[]
  if(state.modeling&&!('modelDesk' in data)&&(data.modeling===false||data.modelScene||'selected' in data&&data.selected!==state.selected))data.modelDesk=null
  if(state.tool==='puppet'&&(data.inspect&&data.inspect!=='属性'||data.modeling||data.view&&data.view!=='camera'||'selected' in data&&state.selected!==data.selected))data.tool??='select'
  if(state.figure&&data.figure===undefined&&(
    data.tool&&data.tool!=='puppet'||data.loading||data.home||data.modeling||data.railEdit||data.viewLayout&&data.viewLayout!=='1'||
    data.trail&&data.trail.at(-1)?.id!==state.trail.at(-1)?.id||
    data.p&&!data.p.layers.some(l=>l.id===state.selected&&!l.locked&&['image','video','comp'].includes(l.type)))){
    data={...state.figSavedView,tool:'select',...data,figure:false,figSavedView:null,figBox:'',figBind:false}
  }
  if('selected' in data&&data.selected!==state.selected){
    const next=(data.p||state.p).layers.find(l=>l.id===data.selected)
    if(next?.three&&spatial(next)&&!state.handlesHidden)data.showHandles??=true
    data.maskId??=null
    data.graphProp??=''
    if(state.tool.startsWith('mask')||state.tool==='focusPick')data.tool??='select'
    data.pathView??=false;data.maskVertex??=null
  }
  const joint=boneMatch(data.keySel?.prop||data.graphProp)
  if(joint&&!('bonePick' in data))data.bonePick={id:data.keySel?.id||data.selected||state.selected,index:+joint[1]}
  if(data.keySel&&data.keySel.prop!==state.graphProp&&!('graphProp' in data)){
    data.graphProp=data.keySel.prop;data.graphAxis=0
  }
  if('p' in data&&data.p!==state.p){
    const refs=data.keySelection||state.keySelection
    if(refs.length){
      const layers=new Map(data.p.layers.map(l=>[l.id,l]))
      data.keySelection=refs.filter(a=>{
        const l=layers.get(a.id),track=l?.k[a.prop]
        return !l?.locked&&track?.length&&activeTrack(l,a.prop)&&track[indexAt(track,a.f)]?.f===a.f
      })
      data.keySel=data.keySelection.at(-1)||null
    }
  }
  if(('frame' in data||'modal' in data||'selected' in data)&&!('keyMenu' in data))data.keyMenu=null
  if(data.doc&&data.doc!==state.doc&&frozen.entries.size)frozen.sync(state.doc,data.doc)
  if(state.directBoot&&data.playing===false)data.directBoot=false
  state={...state,...data}
  if(directTick){
    // Start only a frame already due. Publish that time to the controls
    // when the renderer owns the current inputs. Changes outside the
    // clock (edits, pause or seek) supersede this callback immediately.
    const stamp=state
    if(presentDue(stamp,()=>{if(state===stamp)updateStudio(false,null,true,true)}))return
  }
  if(layerDraft&&draftEvents.size&&document.body.classList.contains('dragging')){
    for(const draw of draftEvents)if(draw(state)){
      const s=state
      // Curves, keys and expanded tracks still follow every change.
      const light=(layerDraft==='number'||!!layerDraft.field)&&!s.auto&&!s.keySel&&!s.graph&&!s.expanded[s.selected]&&!s.reviewPopup
      return updateStudio(light,light&&layerDraft.field?{prop:layerDraft.field,layer:selected(s)}:null)
    }
  }
  updateStudio(false,null,directTick||clockOnly)
}
import {frameCache} from './frame-cache.mjs'
import {prepareMappedAudio} from './retime-audio.mjs'
import {LivePulse,nextDeadline,rateFrame,realtimePreference,saveRealtime} from './live-rate.mjs'
import {directPreference,saveDirectPreference,directMonitor,directAttached,directProgress,directStep,presentDue,directStop,directStride} from './direct-clock.mjs'
export {directMetrics} from './direct-clock.mjs'
export function setDirectX(enabled){
  if(state.playing)pause()
  storeGpuPreference(enabled)
  patch({directX:enabled})
}
export function setNativeLive(enabled,quality=state.quality,realtime=state.nativeRealtime){
  if(state.review)return
  if(state.playing||state.ramBuilding)pause()
  saveDirectPreference(enabled)
  saveRealtime(realtime)
  if(enabled){
    frameCache.cancelLive()
    frameCache.horizon=null
  }
  frameCache.generation++
  frameCache.notify()
  patch({nativeLive:!!enabled,nativeRealtime:!!realtime,quality,previewIssue:null})
}
export const selected=(s=state)=>s.p.layers.find(l=>l.id===s.selected)
export const select=(id,extra={})=>patch({selected:id,keySel:null,...extra})
// Give the grabbed member focus without dropping its peers on pointerdown.
export function focusForDrag(id,extra={}){
  const {layerIds,layerAnchor}=state
  const keep=layerIds.length>1&&layerIds.includes(id)
  select(id,keep?{...extra,layerIds,layerAnchor}:extra)
  return keep
}
// Timeline shortcuts and the timing inspector share the same bounds and undo step.
export function trimSelected(mode,frames){
  if(!state.selected||state.working||state.loading)return
  if(state.playing||state.ramBuilding||state.priming)pause()
  const set=trimSelection(state.p,state.layerIds,selected())
  const plan=trimCommand(set,mode,mode==='duration'?frames:state.frame)
  if(!plan)return
  return edit(plan.apply,mode==='duration'?'timelineLength':'',{},plan.clones)
}
export function startPositionDrag(id,scene,group){
  const {p,frame,trail,layerIds,auto}=state
  let ids=layerIds
  if(state.modeling&&state.modelScene){
    const visible=new Set(scene.order.filter(l=>l.type==='model').map(l=>l.id))
    ids=ids.filter(k=>visible.has(k))
  }
  const plan=positionPlan(p,ids,id,scene,frame,auto)
  let current=p,last=null
  return delta=>{
    if(!plan||state.p!==current||state.selected!==id||state.frame!==frame||state.trail!==trail||state.playing)return
    if(!delta.every(Number.isFinite)||delta.every((v,i)=>Math.abs(v-(last?.[i]||0))<1e-7))return
    const ok=edit(draft=>plan.apply(draft,delta),group,{},plan.clones)
    if(ok){last=delta;current=state.p}
    return ok
  }
}
// A memoized closed row does not rerender when a different row opens.
// Always merge the current expansion and property filters at click time.
export function toggleTracks(id=null){
  const ids=id!=null?[id]:state.layerIds.length?state.layerIds:state.selected?[state.selected]:[]
  if(!ids.length)return
  const expanded={...state.expanded},revealed={...state.revealed}
  const allOpen=ids.every(k=>expanded[k]||Object.keys(revealed[k]||{}).length>0)
  for(const k of ids){
    delete revealed[k]
    if(allOpen)delete expanded[k]
    else expanded[k]=true
  }
  if(id!=null)select(id,{expanded,revealed})
  else patch({expanded,revealed})
}
const REVEAL={
  position:l=>spatial(l)?['position']:[],
  rotation:l=>spatial(l)?(l.three?['rx','ry','rz']:['rz']):[],
  scale:l=>spatial(l)&&l.type!=='camera'&&l.type!=='light'?(isSplitScale(l)?['scaleX','scaleY']:['scale']):[],
  opacity:l=>(visual(l)||l.type==='adjust')?['opacity']:[],
  anchor:l=>spatial(l)&&l.type!=='camera'&&l.type!=='light'?['ax','ay']:[]
}
// AE-style P / R / S / T / A: reveal or hide one property group on the selected layers.
export function revealProps(kind){
  const ids=state.layerIds.length?state.layerIds:state.selected?[state.selected]:[]
  const targets=ids.map(id=>state.p.layers.find(l=>l.id===id)).filter(Boolean).map(l=>({id:l.id,props:(REVEAL[kind]||(()=>[]))(l)})).filter(t=>t.props.length)
  if(!targets.length)return
  const current=state.revealed||{},SCALE=['scale','scaleX','scaleY']
  const covers=(entry,prop)=>(SCALE.includes(prop)?SCALE:[prop]).some(v=>entry?.[v])
  const showing=targets.every(t=>t.props.every(prop=>covers(current[t.id],prop)))
  const next={...current}
  for(const {id,props} of targets){
    const entry={...(current[id]||{})}
    for(const prop of props)for(const v of SCALE.includes(prop)?SCALE:[prop])delete entry[v]
    if(!showing)for(const prop of props)entry[prop]=true
    if(Object.keys(entry).length)next[id]=entry
    else delete next[id]
  }
  patch({revealed:next})
}
export const refresh=()=>{
  if(state.review){pause();patch({review:null,loop:state.review.savedLoop,reviewPopup:false})}
  frameCache.clear();patch({revision:state.revision+1})
}
let noticeTime
export function toast(notice){clearTimeout(noticeTime);patch({notice});noticeTime=setTimeout(()=>patch({notice:''}),3300)}
export function warn(e){console.error(e);toast(e.message||String(e))}
mediaHooks(()=>{if(!state.loading&&!state.playing&&!state.working)patch({revision:state.revision+1})},toast)

const past=[],future=[]
let groupKey,groupTime,saved=initialProject,backupTime
let batch=false,batchDirty=false
const snapshot=()=>({
  doc:state.doc,trail:state.trail,frame:state.frame,layerIds:state.layerIds,layerAnchor:state.layerAnchor,
  p:state.p,selected:state.selected,keySelection:state.keySelection,
  workStart:state.workStart,workEnd:state.workEnd,
  modelContext:state.modeling?{modelScene:!!state.modelScene,modelDesk:state.modelDesk,
    bonePick:state.bonePick,boneTool:state.boneTool,openRig:null,openFracture:null}:null
})
export const canUndo=()=>past.length>0,canRedo=()=>future.length>0
let writing=null,writingDoc=null,firstChange=0,backupAlerted=false
export async function flushDraft(){
  clearTimeout(backupTime)
  firstChange=0
  const epoch=projectEpoch
  // A visibility change, GPU reset and timer can all request the same write.
  // Share it and queue only the latest document, including on a failed write.
  while(writing){
    if(writingDoc===state.doc)return writing
    await writing
  }
  if(epoch!==projectEpoch||state.doc===saved||state.home||state.loading||state.saving)return
  const doc=state.doc
  writingDoc=doc
  writing=(async()=>{
    try{
      // Portable projects keep absolute paths only in their recovery draft.
      // Its digest identifies that exact copy after a relative-path save.
      const time=await writeDraft(doc,canAutoSave()||!!state.path&&projectForSave(doc,state.path)!==doc)
      if(epoch!==projectEpoch||state.doc===saved)return
      if(state.doc===doc)patch({hasBackup:true,backupAt:time,backupError:''})
      backupAlerted=false
    }catch(err){
      if(epoch!==projectEpoch||state.doc===saved)return
      patch({backupError:err.message||String(err)})
      if(!backupAlerted){
        backupAlerted=true
        problem('自动草稿未保存',err,'请检查磁盘空间，或将工程另存到其他文件夹。当前工程仍可编辑。',[['另存工程',()=>save(true)],['重试',flushDraft]])
      }
    }finally{writing=null;writingDoc=null}
  })()
  return writing
}
const autoClock=autoSaveClock(epoch=>{
  if(epoch!==projectEpoch||!canAutoSave())return
  // A project save never changes the playback or keyboard focus. Do not
  // serialize a partially dragged value or compete with a live preview.
  if(batch||previewBusy()||state.priming||state.modal||state.saving||writing||
    document.body.classList.contains('dragging'))return autoClock.start(epoch,1000)
  save(false,true)
})
function canAutoSave(){
  return native&&state.autoSave.enabled&&!!state.path&&!state.home&&state.doc!==saved
}
function scheduleAutoSave(){
  if(!canAutoSave()||state.saving)autoClock.cancel()
  else autoClock.start(projectEpoch,state.autoSave.minutes*60000)
}
export function setAutoSave(update){
  const autoSave=autoOptions({...state.autoSave,...update})
  autoClock.cancel()
  patch({autoSave,autoSaveError:''})
  if(!writeAutoOptions(autoSave))toast('此设置仅在本次运行期间有效')
  scheduleAutoSave()
}
function backup(){
  scheduleAutoSave()
  clearTimeout(backupTime)
  const dirty=state.doc!==saved
  markSession(dirty)
  if(!dirty){firstChange=0;return}
  if(!firstChange)firstChange=Date.now()
  backupTime=setTimeout(flushDraft,Math.min(900,Math.max(0,4000-(Date.now()-firstChange))))
}
export function breakGroup(){
  groupKey=null
  if(panelState!==state)updateStudio()
}
// Group every edit made by one AI turn into a single undo step. The snapshot is
// only pushed when the first edit actually lands, so read-only turns stay clean.
export function beginBatch(){if(batch)return;batch=true;batchDirty=false}
export function endBatch(){if(!batch)return;batch=false;batchDirty=false;breakGroup()}
// Pointer moves in the inspector, material editor and 3D viewport only write
// the selected layer. Share all other layers with the previous undo snapshot.
// Callbacks that receive the whole composition still get a fully isolated draft.
function singleLayerDraft(source,key,id,clone){
  const c=key?source.comps[key]:source
  const next={...c,layers:c.layers.map(l=>clone instanceof Map?(clone.get(l.id)?.(l)??l):l.id===id?clone(l):l)}
  return key?{...source,comps:{...source.comps,[key]:next}}:next
}
export function edit(fn,group='',extra={},cloneLayer=null,numeric=false){
  if(state.working||state.loading)return
  const now=performance.now(),key=state.trail.at(-1)?.id
  const doc=cloneLayer?singleLayerDraft(state.doc,key,state.selected,cloneLayer):docDraft(state.doc),p=compView(doc,key)
  const result=fn(p,p.layers.find(l=>l.id===state.selected),doc)
  if(result===false)return
  if(!cloneLayer&&(p.linkedBeats||p.songMarks))reconcileBeats(p)
  storeView(doc,key,p)
  try{checkComps(doc)}catch(e){toast(e.message);return false}
  if(batch){
    if(!batchDirty){past.push(snapshot());if(past.length>85)past.shift();batchDirty=true}
  }else if(!group||group!==groupKey||(now-groupTime>750&&!document.body.classList.contains('dragging'))){
    past.push(snapshot())
    if(past.length>85)past.shift()
  }
  future.length=0;groupKey=group;groupTime=now
  frameCache.note(p,past.at(-1)?.p||state.p)
  patch({p,doc,dirty:true,...extra},numeric===true?'number':numeric||!!cloneLayer)
  backup()
  return true
}
export function undo(redo=false){
  const list=redo?future:past,other=redo?past:future
  if(!list.length||state.working||state.loading||batch)return
  pause();other.push(snapshot());breakGroup()
  const {modelContext,...item}=list.pop()
  const same=item.trail.at(-1)?.id===state.trail.at(-1)?.id
  const bounds=same&&state.p.fps===item.p.fps&&state.p.frames===item.p.frames?state:item
  const workStart=clamp(bounds.workStart,0,item.p.frames-1)
  const workEnd=bounds.workEnd==null?null:clamp(bounds.workEnd,workStart+1,item.p.frames)
  const graph=same&&item.selected===state.selected&&state.graph?state.graph:null
  if(same)frameCache.note(item.p,state.p)
  // Creating or duplicating a model automatically opens the assembly.
  // Undo that transition with the edit, without forcing users back into
  // modeling after they have left it, or changing tools on ordinary edits.
  const restoreModel=same&&state.modeling&&modelContext&&state.p.layers.length!==item.p.layers.length
  patch({...item,...(restoreModel?modelContext:null),frame:Math.min(same?state.frame:item.frame,item.p.frames-1),dirty:item.doc!==saved,graph,workStart,workEnd})
  backup()
}
// A multi-curve drag only mutates keys. Share untouched layers, images,
// model buffers and neighboring tracks with the undo snapshot.
export function editTracks(refs,fn,group='',extra={},original=null){
  const wanted=new Map()
  for(const {id,prop} of refs){
    if(!wanted.has(id))wanted.set(id,new Set())
    wanted.get(id).add(prop)
  }
  if(!wanted.size)return
  const clones=new Map()
  for(const [id,props] of wanted)clones.set(id,l=>{
    if(l.locked)return l
    const k={...l.k}
    for(const prop of props)if(k[prop])k[prop]=(original?.get(id)?.k[prop]||k[prop]).map(a=>{
      const copy={...a}
      if(Array.isArray(a.v))copy.v=a.v.slice()
      if(a.h)copy.h={...a.h}
      return copy
    })
    return {...l,k}
  })
  return edit(fn,group,extra,clones)
}
export function update(fn,group='',extra={}){
  const l=selected()
  if(!l||l.locked)return
  return edit((p,l)=>fn(l,p),group,extra,fn.length<2&&l.type!=='comp'?layerDraft:null)
}
export function assign(data,group=''){
  const l=selected()
  if(!l||l.locked)return
  if(l.type==='text'&&l.letterIds&&typeof data.text==='string')return update(t=>{remapLetters(t,data.text);Object.assign(t,data)},group,{keySel:null})
  if(l.type==='comp')return update(t=>Object.assign(t,data),group)
  return edit((p,t)=>Object.assign(t,data),group,{},t=>({...t}))
}
export function setTrackMatte(matteId,matteMode,more=false){
  const l=selected()
  if(!l||l.locked)return
  let hidden=false
  const ok=edit((p,target)=>{
    const from=p.layers.find(q=>q.id===matteId)
    hidden=from&&!from.hidden
    try{editMatte(p,target,matteId,matteMode,more)}
    catch(e){toast(e.message);return false}
  })
  if(ok&&hidden)toast('已隐藏遮罩来源。解除最后一处引用时会恢复。')
  return ok
}
export function patchMatte(index,data,group=''){
  return update((target,p)=>{
    const list=target.matteExt
    if(!list?.[index])return false
    if(data==null){list.splice(index,1);releaseMattes(p)}
    else if(data.step){
      const next=index+data.step
      if(next<0||next>=list.length)return false
      list.splice(next,0,...list.splice(index,1))
    }else Object.assign(list[index],data)
  },group)
}
export function makeTrackSource(shape){
  const s=state,l=selected()
  if(!l||l.locked||!visual(l)&&l.type!=='adjust')return
  const size=Math.max(8,Math.round(Math.min(s.p.width,s.p.height)*.62))
  const source=layer(s.p,'shape',l.start,{name:shape==='ellipse'?'圆形遮罩':'方形遮罩',shape,w:size,h:size,end:l.end,fill:'#ffffff'})
  return edit((p,target)=>{
    p.layers.splice(p.layers.indexOf(target),0,source)
    try{editMatte(p,target,source.id,'alpha',!!target.matteSource)}
    catch(e){toast(e.message);return false}
  })
}
export function setExpression(prop,code,group='expr'){
  prop=trackOf(prop)
  update(l=>{
    l.expr??={}
    if(!code||!String(code).trim()){delete l.expr[prop];if(l.exprDisabled)delete l.exprDisabled[prop]}
    else l.expr[prop]=String(code).slice(0,4000)
  },group)
}
export function param(prop,v,group='',field=false){
  const l=selected()
  if(!l||l.locked)return
  const name=trackOf(prop)
  return edit((p,t)=>setValue(t,prop,state.frame,v,state.auto),group,{},t=>{
    const k={...t.k}
    if(k[name])k[name]=structuredClone(k[name])
    return {...t,k}
  },field&&name===prop&&typeof v==='number'&&!l.k[name]?.length&&!l.expr?.[name]?{field:prop}:true)
}
export function toggle(prop){
  prop=trackOf(prop)
  pause()
  const l=selected()
  if(!l||l.locked)return
  const f=state.frame,exists=l.k[prop]?.some(k=>k.f===f)
  update(l=>toggleKey(l,prop,f),'',{keySel:exists?null:{id:l.id,prop,f},expanded:{...state.expanded,[l.id]:true}})
}
import {followBeat} from './music-links.mjs'
import {removePoint,reconcileBeats,markerAfter} from './beat-marks.mjs'
export function shiftMarker(f,to){
  pause()
  if(state.p.markers.includes(to)){if(f!==to)toast('目标帧已有标记，请换一个位置');return}
  const extra={}
  const changed=edit(p=>{
    const action=followBeat(p,f,to)
    if(!action.moved){if(action.error)toast(action.error);return false}
    if(action.key&&state.keySelection.length)extra.keySelection=state.keySelection.map(action.key)
  },'',extra)
  if(changed)seek(to)
}
export function goMarker(direction){
  const {p,frame}=state
  const next=markerAfter(p.markers,frame,direction)
  if(next!=null&&next>=0&&next<p.frames)seek(next)
  else toast(p.markers.length?'这个方向没有更多标记':'还没有标记，可在时间轴选择「自动踩点」')
}
export function mark(f=state.frame){
  edit(p=>{
    const i=p.markers.indexOf(f)
    if(i>=0)removePoint(p,f)
    else{p.markers.push(f);p.markers.sort((a,b)=>a-b)}
  })
}
let playStart,playFrame,request,ramTimer,previewClock,rateOpening,audioStart,primeLimit=185
export const range=()=>{
  const start=clamp(state.workStart,0,state.p.frames-1)
  return [start,clamp(state.workEnd??state.p.frames,start+1,state.p.frames)]
}
export function stopRamPreview(){
  cancelAnimationFrame(ramTimer);ramTimer=0
  if(state.ramBuilding)patch({ramBuilding:false})
}
// A range of keys is an edit target independent of the playhead. Moving
// time must not collapse a linked graph, including a direct-playback pause.
// Blank-lane clicks and layer changes clear selection explicitly.
function transportFrame(frame){
  if(!state.keySel||state.keySelection.length>1||state.curvePanel||state.keySel.f===frame)return {frame}
  return {frame,keySel:null}
}
export function pause(){
  audioStart=null
  cancelTicks();stopRamPreview();stopAll();previewClock=null
  if(state.playing||state.priming){
    const frame=directStop(state,performance.now())
    patch(frame===state.frame?{playing:false,priming:false}:{playing:false,priming:false,...transportFrame(frame)})
  }
}
export function startBufferedPreview(){
  const clock=previewClock
  if(!state.playing||!state.priming||!clock?.motion||!clock.ordered||state.review||clock.doc!==state.p)return
  const [start,end]=transportBounds(state)
  // Keep the original lead target for background rendering. This bypass
  // only applies to the current wait, and never allows an uncached frame.
  if(clock.count(state.frame,start,end,state.loop)>=6)clock.startNow=true
}
export function seek(f,stop=true,reveal=false){
  if(stop)pause()
  const frame=clamp(Math.round(f),0,state.p.frames-1)
  const next=transportFrame(frame)
  if(reveal)next.revealFrame=(state.revealFrame||0)+1
  // A manual seek still updates time-dependent controls synchronously.
  // The asset library, creation tools and header have no frame readouts.
  patch(next,false,false,!state.modal&&!state.keySel&&!state.menu&&!state.layerMenu&&!state.keyMenu)
}
function hasSound(p,f){
  return !state.mute&&mediaTracks(p,f).some(l=>!l.muted&&playingAt(l,f)&&
    (l.type==='audio'||l.type==='video'&&resources.get(l.asset)?.asset?.hasAudio===true))
}
function stopAtGap(ready,start,end){
  const h=frameCache.horizon
  const blocked=h?.blocked??start+(state.frame-start+ready)%(end-start)
  const timeout=h?.blocked==null
  const issue={blocked,timeout,branch:h?.branch,asset:h?.asset}
  pause()
  frameCache.stats.wait('第 '+blocked+(timeout?' 帧等待过久':' 帧读取失败'))
  patch({reviewPopup:true,previewIssue:issue})
}
const paced=()=>directMonitor(state)&&(state.directX||state.nativeRealtime||!state.mute&&followsAudio(state.p))
export function wakeMonitor(){
  if(!document.hidden&&state.playing&&paced())tick(true)
}
export function presentationTime(frame){
  return playStart+(frame-playFrame)*1000/state.p.fps
}
const pulse=new LivePulse(wakeMonitor)
function refreshPlayback(){
  request=null
  tick(false)
}
function cancelTicks(){
  if(request!=null)cancelAnimationFrame(request)
  request=null
  pulse.cancel()
}
function scheduleTick(){
  if(!state.playing)return
  if(request==null)request=requestAnimationFrame(refreshPlayback)
  if(paced()&&!document.hidden&&directAttached()){
    const [,end]=transportBounds(state)
    pulse.start(nextDeadline(playFrame,state.frame,end,directStride(),playStart,state.p.fps,performance.now()))
  }
}
function tick(timer){
  if(!state.playing)return
  const [start,end]=transportBounds(state),now=performance.now(),fps=state.p.fps
  const clock=previewClock?.doc===state.p?previewClock:null
  // Space can arrive before a brand-new graphics context has linked.
  // Keep that frame and defer the audio clock until the display attaches.
  // This waits for hardware initialization only, never for future frames.
  if(directMonitor(state)&&!directAttached()){
    playStart=now
    scheduleTick()
    return
  }
  if(state.directBoot){
    // A cold interpolation graph can take longer than a second. Start
    // audio and picture from the same time. There is no future frame here.
    playStart=now
    if(audioStart?.ticket.active&&audioStart.p===state.p&&!state.mute&&directMonitor(state)){
      scheduleTick()
      return
    }
    audioStart=null
    playFrame=state.frame
    patch({directBoot:false})
    if(!state.playing)return
    sync(state.p,state.frame,true,state.mute,frameCache.has(state.p,state.frame),false,directMonitor(state))
  }
  // A resolved foreground fence must not wait an extra timer interval
  // before this refresh can start the transport. This poll never waits.
  if(state.priming&&frameCache.live.size)frameCache.retireLive()
  const ready=clock?.count(state.frame,start,end,state.loop)??0
  if(state.priming){
    if(clock?.pendingBinding&&frameCache.comp!==state.p){
      if(now-playStart>=30000)return stopAtGap(0,start,end)
      scheduleTick();return
    }
    const target=clock?.primeGoal(state.frame,start,end,state.loop,state.primeTarget,ready,now)||1
    if(clock&&target!==state.primeTarget)patch({primeTarget:target})
    const waitForMore=ready<target&&!(clock?.startNow&&ready>=6)
    const wait=waitForMore&&clock?.waiting(now,ready)
    if(clock?.timedOut)return stopAtGap(ready,start,end)
    if(waitForMore&&(now-playStart<primeLimit||wait)){
      scheduleTick();return
    }
    playStart=now
    if(clock&&!clock.measured){
      frameCache.stats.record(state.review?'reviewReady':'playReady',now-clock.started)
      clock.measured=true
    }
    clock?.advanced(now)
    patch({priming:false})
  }
  const expected=playFrame+(now-playStart)*fps/1000
  const at=state.mute?null:playbackFrame(state.p,now,expected)
  if(at!=null)playStart=now-(at-playFrame)*1000/fps
  let frame=Math.max(state.frame,Math.floor(at??expected))
  const direct=directMonitor(state)
  // A device reports audio in short blocks. If its reading has only
  // just crossed two frame boundaries, give the intervening picture a
  // refresh. The next tick still uses the real audio clock, with no
  // accumulated debt. Long gaps and loop wraps follow audio immediately.
  if(at!=null&&fps>=48&&frame===state.frame+2&&at-frame<.45&&frame<end-1&&
    !state.review&&(direct||clock?.ordered&&ready>=3))frame--
  if(direct){
    const due=frame>state.frame
    const canAdvance=directProgress(state,now,due,!timer)
    const live=at!=null||due&&hasSound(state.p,state.frame)
    if(state.nativeRealtime&&!live){
      // A silent clip may be compiling its first motion estimate. Start
      // real-time pacing at that image, not partway through the scene.
      if(rateOpening!=null&&canAdvance&&state.frame!==rateOpening){
        rateOpening=null
        if(now-playStart>Math.max(100,2000/fps)){
          playFrame=frame=state.frame
          playStart=now
        }
      }
      frame=rateFrame(playFrame,state.frame,frame,end,directStride())
    }
    if(live)rateOpening=null
    const decision=directStep(state.frame,frame,canAdvance,live||state.nativeRealtime&&rateOpening==null)
    if(decision.wait){
      scheduleTick()
      return
    }
    frame=decision.frame
    if(decision.reset){playFrame=frame;playStart=now-500/fps}
  }
  // If a silent monitor missed a whole run of refresh callbacks, resume
  // with the next picture. Do not spend the lookahead on an invisible jump
  // and then wait for a refill. A running soundtrack keeps its own clock.
  if(at==null&&clock?.interrupted(now,frame-state.frame)&&!hasSound(state.p,state.frame)){
    frame=playFrame=state.frame+1
    playStart=now
  }
  if(clock?.ordered&&frame>state.frame&&(state.loop||ready<end-state.frame)){
    const wanted=frame-state.frame
    const steps=clock.advance(wanted,ready,end-start,state.loop)
    if(steps<wanted&&clock.waiting(now,ready)){
      if(clock.timedOut)return stopAtGap(ready,start,end)
      frame=state.frame+steps
      playFrame=frame
      // Discard elapsed time while the renderer was busy. Otherwise the next
      // animation tick jumps past precisely the frames we just waited for.
      playStart=now
      const sound=hasSound(state.p,frame)
      if(!clock.budgeted&&!state.review&&(clock.motion||
        nextSlowShot(pictureTracks(state.p,frame),frame,start,end,state.loop,2)))clock.enterMotion()
      if(sound||clock.motion||now-clock.lastProgress>240){
        const primeTarget=sound||clock.motion?clock.refill(frame,start,end,state.loop):clock.goal(frame,start,end,state.loop,3)
        stopAll()
        frameCache.stats.wait('等待第 '+(frame+1<end?frame+1:start)+' 帧')
        patch({...transportFrame(frame),priming:true,primeTarget,primeMotion:!!clock.motion})
        scheduleTick();return
      }
      if(!steps)playStart-=1000/fps
    }
    if(frame!==state.frame)clock.advanced(now)
  }
  if(clock&&!clock.ordered&&frame>state.frame+1)frameCache.stats.count('skipped',frame-state.frame-1)
  if(frame>=end){
    if(!state.loop){seek(end-1);return}
    const r=state.review
    if(r?.pending){
      const next=r.pending
      pause()
      patch({review:{...r,...next,rangeMode:next.mode,mode:r.mode,pending:null,pass:0},...transportFrame(next.start),revealFrame:(state.revealFrame||0)+1})
      play();return
    }
    if(r){
      // Seek the single soundtrack only once on a wrap. Comparing never
      // starts an audio player for the retained read-only revision.
      frame=start
      if(r.mode==='alternate')patch({review:{...r,pass:r.pass+1},...transportFrame(frame)})
    }else frame=start+(frame-start)%(end-start)
    playFrame=frame;playStart=performance.now()
  }
  if(state.frame!==frame)patch(transportFrame(frame),false,direct)
  scheduleTick()
}
// Manual RAM preview uses the same ordered decoder and GPU fence as idle
// lookahead. Keep the visible playhead parked until the bounded range is
// ready, so a long clip cannot evict its first frame before playback starts.
export function ramPreview(){
  if(state.review){
    const {savedLoop,savedFrame}=state.review
    pause();patch({review:null,reviewPopup:false,loop:savedLoop,frame:savedFrame})
  }
  if(state.ramBuilding){stopRamPreview();return}
  if(state.playing)pause()
  if(state.home||state.loading||state.working)return
  if(state.modeling||!state.p.layers.some(l=>!l.hidden&&l.type!=='audio'&&l.type!=='null')){
    if(!state.modeling)play()
    return
  }
  const [start,end]=range(),docRef=state.p
  // The first frame may still be waiting on shader link. Do not confuse
  // an unbound surface with a RAM budget smaller than one picture.
  let unbound=frameCache.comp!==docRef
  const capacity=frameCache.capacity()
  if(!unbound&&capacity<1)return toast('预览缓存不足一帧，请提高缓存上限')
  let ramEnd=unbound?end:Math.min(end,start+capacity)
  const stop=message=>{stopRamPreview();toast(message)}
  patch({ramBuilding:true,ramEnd,...transportFrame(start),menu:null})
  let cursor=start,lastProgress=performance.now()
  const step=()=>{
    if(!state.ramBuilding||state.p!==docRef||state.modal||state.working){stopRamPreview();return}
    if(unbound){
      if(frameCache.comp!==docRef){
        if(performance.now()-lastProgress>30000)return stop('第 '+cursor+' 帧尚未就绪，已保留完成的缓存。检查素材后按 0 重试')
        ramTimer=requestAnimationFrame(step);return
      }
      unbound=false
      lastProgress=performance.now()
      const slots=frameCache.capacity()
      if(slots<1)return stop('预览缓存不足一帧，请提高缓存上限')
      ramEnd=Math.min(end,start+slots)
      if(ramEnd!==state.ramEnd)patch({ramEnd})
    }
    if(range()[0]!==start||range()[1]!==end||frameCache.capacity()<ramEnd-start){
      stop('工作区或预览尺寸已改变，按 0 重新预渲染');return
    }
    const now=performance.now()
    if(cursor>start&&!frameCache.full(docRef,start))cursor=start
    const prior=cursor
    while(cursor<ramEnd&&frameCache.full(docRef,cursor))cursor++
    if(cursor>=ramEnd){
      ramTimer=0
      patch({ramBuilding:false,frame:start})
      if(ramEnd<end)toast('按显存上限先缓存前 '+(ramEnd-start)+' 帧')
      play()
      return
    }
    if(cursor>prior)lastProgress=now
    if(frameCache.horizon?.blocked!=null||now-lastProgress>30000){
      stop('第 '+cursor+' 帧尚未就绪，已保留完成的缓存。检查素材后按 0 重试');return
    }
    ramTimer=requestAnimationFrame(step)
  }
  ramTimer=requestAnimationFrame(step)
}
export function play(){
  if(state.playing||state.ramBuilding){pause();return}
  if(state.home||state.loading||state.working)return
  const [start,end]=transportBounds(state)
  const review=state.review
  if(review&&end-start<=1)return
  if(compareActive(state)){
    const check=comparisonLimit(frameCache,review)
    if(check.disabled||check.still)return toast(check.disabled||check.still)
  }
  playFrame=state.frame>=end-1||state.frame<start?start:state.frame;playStart=performance.now()
  rateOpening=state.nativeRealtime&&directMonitor(state)?playFrame:null
  const canBuffer=!!(frameCache.ahead&&!state.nativeLive||review)&&state.viewLayout==='1'&&!state.modeling&&
    (hasPicture(state.p)||compareActive(state))
  previewClock=canBuffer?new PreviewClock(frameCache,state.p,playStart,review):null
  const tracks=canBuffer?pictureTracks(state.p,playFrame):[]
  const visible=tracks.filter(l=>l.type==='video'&&playingAt(l,playFrame))
  const motion=canBuffer&&nextSlowShot(tracks,playFrame,start,end,state.loop,slowLookahead(frameCache,state.p.fps))
  const primeTarget=previewClock?.startup(playFrame,start,end,state.loop,!!motion,motion?.lead)||1
  const cold=frameCache.smooth&&canBuffer&&previewClock.count(playFrame,start,end,state.loop)<primeTarget
  const movies=cold?visible.filter(l=>Math.max(l.w,l.h)>=960):[]
  const needsReserve=canBuffer&&previewClock.count(playFrame,start,end,state.loop)<primeTarget
  const priming=!!(movies.length||needsReserve&&(compareActive(state)||frameCache.continuous&&(review||motion||!frameCache.has(state.p,playFrame))))
  // Real-time mode caps preroll. Ordered mode also waits for the first
  // optical pair, which can require a one-time hardware initialization.
  const heavy=movies.length>1||movies.some(l=>l.w*l.h>=3000000||flowActive(l)&&state.p.fps>=48)
  const audio=priming&&!state.mute&&state.p.layers.some(l=>
    (l.type==='audio'||l.type==='video'&&resources.get(l.asset)?.asset?.hasAudio===true)&&
    !l.muted&&playingAt(l,playFrame)&&!retimed(l))
  primeLimit=heavy?(audio?195:245):(audio?110:185)
  const ticket=directMonitor(state)&&!state.mute&&!frameCache.has(state.p,playFrame)&&hasSound(state.p,playFrame)&&
    prepareCurrentMotion(state.p,playFrame)
  audioStart=ticket?{p:state.p,ticket}:null
  if(audioStart)prepareMappedAudio(state.p)
  patch({playing:true,priming,directBoot:!!audioStart,primeTarget,primeMotion:!!previewClock?.motion,frame:playFrame,menu:null})
  if(!audioStart&&!priming&&(!directMonitor(state)||directAttached()))sync(state.p,state.frame,true,state.mute,frameCache.has(state.p,state.frame),false,directMonitor(state))
  scheduleTick()
}
import {placeModel} from './model-layout.mjs'
// Only the interactive Null command infers a parent. Scripts, tracking
// tools and camera rigs explicitly create their own independent controls.
export function addNull(){
  if(state.working||state.loading)return
  const child=selected()
  if(!child||state.layerIds.length!==1)return addLayer('null')
  if(child.locked||!spatial(child)){
    const standalone=addLayer('null')
    toast(child.locked?'已创建独立空对象，锁定图层保持不变':'音频和调整图层不支持父级，已创建独立空对象')
    return standalone
  }
  pause()
  const {p,frame}=state,at=clamp(frame,child.start,child.end-1)
  const plan=nullParentPlan(p,child,at,child.reactive!=='none'?amplitudeFor(p,at):undefined)
  if(!plan){toast('无法定位图层锚点，请检查位置和表达式');return}
  const {control,apply}=plan
  const ok=edit(apply,'',{selected:control.id,inspect:'属性',tool:'select',menu:null,
    keySel:null,showHandles:true,handlesHidden:false},l=>({...l}))
  if(ok)return control
}
export function addLayer(type,options={},at=state.frame){
  pause()
  const placing=type==='shape'&&state.tool==='placeShape'
  const p=state.p,l=layer(p,type,at,options)
  const n=p.layers.filter(a=>a.type===type&&(type!=='light'||a.lightType===l.lightType)).length
  if(type==='model')placeModel(p,l,at,{explicit:'x' in options||'y' in options||'z' in options})
  else if(n&&!options.name&&type!=='text')l.name+=' '+(n+1)
  edit(p=>{p.layers.unshift(l)},'',{selected:l.id,keySel:null,...(placing?{handlesHidden:false}:{}),...(type==='model'?{modelScene:!!n&&state.modeling}:{}),inspect:type==='adjust'?'效果':'属性',menu:null,tool:'select',tab:type==='adjust'?'特效':state.tab,libMode:type==='adjust'?'fx':state.libMode,showHandles:visual(l)||type==='null'||type==='light'})
  if(type==='null')toast('从子图层右侧的螺旋图标拖到空对象，即可绑定')
  if(type==='camera')toast('已启用最上方摄像机，只有开启 3D 的图层参与透视')
  if(type==='light')toast('已添加灯光。选中 3D 图层可调整受光和投影')
  if(type==='model'&&!state.modeling)toast('已添加模型。打开上方「建模」可编辑网格和材质')
  return l
}
export function addShadowPlane(){
  const {p,frame}=state,scene=sceneAt(p,frame),l=scene.map.get(state.selected)
  const opts={name:tr('接影平面'),three:true,shadowOnly:true,shadowMix:86,w:768,h:768,scale:Math.round(p.width*2.4/768*100),rx:90,y:p.height*.79}
  if(l?.three&&visual(l)&&!l.shadowOnly){
    const m=scene.world(l.id)
    opts.x=m[12];opts.z=m[14]
    opts.y=m[13]+.5*(Math.abs(m[1])*l.w+Math.abs(m[5])*l.h+Math.abs(m[9])*(l.d||0))+1
  }
  addLayer('shape',opts)
  toast(p.layers.some(l=>l.type==='light'&&l.shadows)?'接影平面已创建，可用拖柄贴合地面':'接影平面已创建。请添加灯光和投射阴影的物体')
}
export function addLightRig(preset='threePoint'){
  pause()
  const p=state.p,cx=p.width/2,cy=p.height/2,span=Math.max(p.width,p.height)
  const target=state.p.layers.find(a=>a.id===state.selected&&a.three&&a.type!=='light'&&a.type!=='camera')?.id||''
  let defs=[]
  if(preset==='cyber'){
    defs=[
      {name:tr('主光 · 赤橙'),lightType:'spot',lightColor:'#ff5a3c',intensity:175,x:cx-p.width*.34,y:cy-p.height*.26,z:-span*.42,rx:18,ry:-34,coneAngle:54,coneFeather:45,lightRadius:span*1.1,highlight:85,shininess:36,lightTarget:target},
      {name:tr('轮廓光 · 冰青'),lightType:'spot',lightColor:'#38d6ff',intensity:155,x:cx+p.width*.38,y:cy-p.height*.12,z:-span*.28,rx:12,ry:42,coneAngle:62,coneFeather:55,lightRadius:span*1.1,highlight:95,shininess:42,lightTarget:target},
    ]
  }else if(preset==='stage'){
    defs=[
      {name:tr('舞台顶聚光'),lightType:'spot',lightColor:'#fff3dc',scattering:65,intensity:195,x:cx,y:cy-p.height*.46,z:-span*.36,rx:42,ry:0,coneAngle:38,coneFeather:42,lightRadius:span*1.2,highlight:90,shininess:40,lightTarget:target},
      {name:tr('底氛围补光'),lightType:'ambient',lightColor:'#2d4875',intensity:18},
    ]
  }else{
    defs=[
      {name:tr('主光 Key'),lightType:'area',areaWidth:span*.36,areaHeight:span*.26,shadowSoftness:4.5,lightColor:'#fff0db',intensity:155,x:cx-p.width*.32,y:cy-p.height*.3,z:-span*.44,rx:22,ry:-30,coneAngle:58,coneFeather:48,lightRadius:span*1.2,highlight:75,shininess:32,lightTarget:target},
      {name:tr('补光 Fill'),lightType:'point',lightColor:'#b6d4ff',intensity:68,x:cx+p.width*.36,y:cy+p.height*.12,z:-span*.38,lightRadius:span*1.3,lightFalloff:1.5,highlight:28,shininess:18},
      {name:tr('轮廓光 Rim'),lightType:'spot',lightColor:'#92ccff',intensity:135,x:cx+p.width*.28,y:cy-p.height*.34,z:span*.19,rx:32,ry:38,coneAngle:50,coneFeather:55,lightRadius:span*1.1,highlight:110,shininess:48,lightTarget:target},
    ]
  }
  const made=defs.map(d=>{
    if(['area','spot','parallel'].includes(d.lightType)){
      const dx=cx-d.x,dy=cy-d.y,dz=-d.z
      d.rx=-Math.atan2(dy,Math.hypot(dx,dz))*180/Math.PI
      d.ry=Math.atan2(dx,dz)*180/Math.PI
    }
    return layer(p,'light',state.frame,d)
  })
  edit(doc=>{doc.layers.unshift(...made)},'',{selected:made[0].id,layerIds:[made[0].id],layerAnchor:made[0].id,inspect:'属性',showHandles:true,handlesHidden:false,keySel:null})
  toast('已创建 '+made.length+' 盏 3D 灯光组（拖动灯光或旋转环即可实时调光）')
}
export function newRig(options={}){
  pause()
  const p=state.p,rig=layer(p,'null',state.frame,{name:tr('运镜控制'),three:true}),cam=layer(p,'camera',state.frame,{name:tr('运镜摄像机'),...options})
  edit(p=>{
    p.layers.unshift(rig,cam)
    setParent(p,cam,rig.id,state.frame)
  },'',{selected:rig.id,menu:null,inspect:'属性',view:'camera',keySel:null})
  toast('已绑定摄像机。给运镜控制的旋转 Y 打关键帧即可环绕')
}
export function openLayerMenu(e,l,asset){
  if(state.working||state.loading||state.modal)return
  e.preventDefault();e.stopPropagation();pause()
  if(l&&!state.layerIds.includes(l.id))select(l.id)
  const r=e.currentTarget.getBoundingClientRect()
  patch({keySel:null,menu:null,layerMenu:{x:e.clientX||r.left+12,y:e.clientY||r.top+10,id:l?.id,asset:asset?.id}})
}
export function mediaAction(mode,id=state.selected,asset){
  const {p,frame}=state
  if(state.working||state.loading||state.modal)return
  pause();patch({layerMenu:null})
  const layer=p.layers.find(l=>l.id===id)
  try{
    if(asset&&!layer)return addMedia(asset,frame,false,mode)
    if(!canFrame(layer)||layer.locked)return
    const f=clamp(frame,layer.start,layer.end-1)
    return edit(next=>frameMedia(next,next.layers.find(l=>l.id===id),mode,f,state.auto,amplitudeFor(p,f)),'',
      {selected:id,keySel:null,inspect:'属性',frame:f})
  }catch(error){toast(error.message)}
}
// Replace one layer, never the shared project asset. Its source rectangle,
// name, edit points, draw stack and parent-relative keys belong to the layer.
export function replaceLayerSource(target,a,compId=''){
  if(!target||state.home||state.modal||state.loading||state.working)return false
  const l=state.p.layers.find(x=>x.id===target.id)
  if(!l||l.locked||l.type!==target.type||l.asset!==target.asset||l.compId!==target.compId){
    toast('目标图层已更改或锁定，素材未替换')
    return false
  }
  if(compId){
    if(l.type!=='comp'||!canInsert(state.doc,state.trail.at(-1)?.id,compId)){
      toast('请选择可替换的预合成，不能循环嵌套')
      return false
    }
    if(l.compId===compId)return false
  }else{
    if(!a||!resources.has(a.id))return false
    if(l.asset===a.id)return false
    if(!replacementKinds(l).includes(a.type)){
      toast(a.type==='image'&&l.type==='video'?'此图层有时间重映射，请用视频替换':'素材类型不兼容，原图层已保留')
      return false
    }
    if(l.type==='model'){
      const current=resources.get(l.asset)?.model,next=resources.get(a.id)?.model
      const before=state.p.assets.find(t=>t.id===l.asset)?.jointMap||skeletonId(current?.rig)
      if(hasMeshEdits(l)&&(!current||!next||!sameTopology(current,next))||
         rigEdits(l)&&(!before||JSON.stringify(before)!==JSON.stringify(a.jointMap||skeletonId(next?.rig)))){
        toast('模型网格或骨骼与现有编辑不匹配，原模型已保留')
        return false
      }
    }
  }
  pause()
  const swapped=edit(p=>{
    const item=p.layers.find(t=>t.id===l.id)
    if(compId){
      const source=p.comps[compId]
      item.compId=compId
      // Preserve the instance rectangle across a replacement and a reload.
      // Ordinary instances still follow edits to the composition dimensions.
      if(item.w!==source.width||item.h!==source.height)item.keepSourceBox=true
      else delete item.keepSourceBox
    }
    else{
      if(!p.assets.some(v=>v.id===a.id))p.assets.push(a)
      item.asset=a.id
      item.type=a.type
    }
  },'',{menu:null,layerMenu:null,revision:state.revision+1})
  if(swapped)toast('已替换所选图层的素材，属性与关键帧已保留')
  return swapped
}
export function addMedia(a,at=state.frame,register=false,placement='',request=null){
  const p=state.p
  let start=at
  if(request?request.empty:!p.layers.length)start=0
  const end=a.duration?start+clipFrames(a.duration,p.fps):p.frames
  const isModel=a.type==='model'
  const v=isModel?layer(p,'model',start,{name:a.name,asset:a.id,end,w:a.width||640,h:a.height||640,d:a.depth||640,modelKind:'mesh',
    textureAsset:a.hasTexture?'auto':'',fill:'#ffffff',three:true,materials:Object.fromEntries((resources.get(a.id)?.model?.parts||[]).map((part,i)=>[i,Object.fromEntries(['metallic','roughness','normalStrength','emission','emissionColor'].filter(k=>part.material?.[k]!=null).map(k=>[k,part.material[k]]))])),scale:a.width?round(78*Math.min(p.width/a.width,p.height/a.height),4):100})
  :layer(p,a.type,start,{name:a.name,asset:a.id,end,w:a.width||100,h:a.height||100,three:false,
    scale:a.width?round(100*Math.min(p.width/a.width,p.height/a.height),4):100})
  if(request)v.id=request.id
  if(isModel)placeModel(p,v,start)
  if(a.type==='video'&&frameCache.ahead&&!state.nativeLive)primeVideoIndex(v,p)
  const assembly=isModel&&state.modeling&&p.layers.some(t=>t.type==='model')&&!resources.get(a.id)?.model?.rig?.bones?.length
  return edit(p=>{
    if(register&&!p.assets.some(v=>v.id===a.id))p.assets.push(a)
    if(end>p.frames){
      for(const l of p.layers)if(l.end===p.frames&&['camera','null','adjust','image','particles'].includes(l.type)&&l.end-l.start>1)l.end=end
      p.frames=end
    }
    if(request){
      const i=p.layers.findIndex(l=>a.type==='audio'
        ?l.type==='audio'&&!request.before.has(l.id)
        :l.type==='audio'||request.before.has(l.id))
      p.layers.splice(i<0?p.layers.length:i,0,v)
    }else if(a.type==='audio')p.layers.push(v)
    else p.layers.unshift(v)
    if(placement==='screenKey')initialEffect(p,v,'screenKey')
    else if(placement&&canFrame(v))frameMedia(p,v,placement,start)
  },'',request&&!request.follow?{renameId:state.renameId,layerMenu:state.layerMenu}:{selected:v.id,keySel:null,inspect:placement==='screenKey'?'效果':'属性',frame:start,menu:null,...(isModel?{modelScene:assembly}:{}),showHandles:v.three&&visual(v)})
}
export function applyPreset(preset){
  pause()
  const l=selected()
  const label=presets.includes(preset)?tr(preset.name):preset.name
  if(l?.type==='text'&&!l.locked&&live(l,state.frame)){
    update(l=>{
      Object.assign(l,preset.props)
      for(const prop of Object.keys(preset.props))delete l.k[prop]
    },'',{inspect:'动效',keySel:null})
    seek(l.start)
  }else addLayer('text',{...preset.props,name:label,text:preset.label})
  toast('已应用「'+label+'」，空格预览')
}
export function savePreset(){
  const l=selected()
  if(l?.type!=='text'){toast('请先选择文字图层');return}
  const props={}
  for(const k of 'font size weight italic vertical align leading fill stroke outline tracking anim animDur stagger reverse out outDur physics gravity distance velocity bounce delay drift spin'.split(' '))props[k]=value(l,k,state.frame)
  const item={id:id(),name:l.name.slice(0,15),label:l.text.slice(0,6),category:'我的',props}
  storePresets([item,...state.userPresets]);toast('已收藏到文字库的「我的」')
}
export function storePresets(list){
  try{localStorage.setItem('tf-styles',JSON.stringify(list));patch({userPresets:list})}catch{toast('本机存储空间不足')}
}
export function storeFxPresets(list){
  try{localStorage.setItem('tf-fxpresets',JSON.stringify(list));patch({userFxPresets:list})}catch{toast('本机存储空间不足')}
}
export function rememberGraphMode(kind){
  if(kind!=='value'&&kind!=='speed')return
  try{localStorage.setItem('tf-graph-mode',kind)}catch{}
  if(state.graphMode!==kind)patch({graphMode:kind})
}
export function requestFxPreset(){
  const layers=state.p.layers.filter(l=>state.layerIds.includes(l.id)&&l.type==='adjust')
  if(!layers.length)return toast('请先选择调整图层')
  if(layers.some(l=>l.locked))return toast('图层已锁定，请先解锁')
  modal('fxpreset')
}
export function saveFxPreset(name,ids){
  const layers=state.p.layers.filter(l=>ids.includes(l.id)&&l.type==='adjust')
  if(!layers.length)return toast('请先选择调整图层')
  const preset=snapshotFxPreset(layers,name)
  storeFxPresets([preset,...state.userFxPresets])
  toast('已保存到用户预设「'+preset.name+'」· '+preset.layers.length+' 个调整图层')
  return preset
}
export function removeFxPreset(id){storeFxPresets(state.userFxPresets.filter(x=>x.id!==id))}
export function applyUserPreset(preset){
  pause()
  const extra={keySel:null,inspect:'效果',menu:null}
  let count=0
  const ok=edit(doc=>{
    const built=userFxLayers(doc,preset,state.frame)
    if(!built.length)return false
    doc.layers.unshift(...built)
    extra.selected=built[0].id
    count=built.length
    return true
  },'',extra)
  if(ok)toast('已应用用户预设「'+preset.name+'」· '+count+' 个调整图层')
  return ok
}
export function timeAction(action,id=state.selected){
  const l=state.p.layers.find(a=>a.id===id),s=state
  if(!timed(l)||l.locked)return toast('请选择未锁定的视频、音频或预合成图层')
  pause()
  const extra={selected:id,layerMenu:null,inspect:'属性',expanded:{...s.expanded,[id]:true},revealed:{...s.revealed,[id]:null},keySel:null,keySelection:[]}
  if(action!=='reverse')extra.graphProp='timeRemap'
  const ok=edit((p)=>{
    const target=p.layers.find(a=>a.id===id)
    if(action==='reverse')reverseClip(target)
    else if(action==='toggle')mapTime(p,target,!target.remapOn)
    else mapPreset(p,target,action,action==='freeze'?pictureClocks(p,s.frame)?.get(id)?.picture??s.frame:s.frame)
  },'',extra)
  if(ok&&action==='reverse')toast(l.reversed?'已恢复正放':'已倒放当前图层区间')
  return ok
}
import {repeatRecipe} from './repeater.mjs'
function initialEffect(p,l,type,values){
  if(type==='screenKey'){
    const media=sourceOf(l)
    const screen=['image','video'].includes(l.type)&&
      ((!media?.seeking&&estimateScreen(media))||estimateScreen(resources.get(l.asset)?.el))
    return addFx(l,type,values,screen?[screen]:[])
  }
  if(type!=='repeater'||values?.length)return addFx(l,type,values)
  const screen=l.fx.some(f=>f.enabled&&!clockFx(f.type))
  const item=evaluate(l,state.frame,state.frame,p,p.layers.indexOf(l)+1)
  return addFx(l,type,repeatRecipe('line',p,item,dimensions(item),screen))
}
function addToLayer(p,l,type){
  if(clockFx(type)){
    if(videoFx(type)&&l.type!=='video')return false
    const effect=l.fx.find(q=>q.type===type)
    if(effect?.enabled)return false
    const apply=()=>{
      if(effect)effect.enabled=true
      else{
        addFx(l,type)
        if(type==='stepTime'&&l.fx.length>1)l.fx.unshift(l.fx.pop())
      }
    }
    if(type==='flowSlow'){l.slowPercent??=50;overrideDuration(p,l,apply)}
    else apply()
  }else initialEffect(p,l,type)
  return true
}
export function applyEffect(type,values=undefined){
  if(type==='stepTime'&&selected())return applyEffectTo(state.selected,type)
  if(videoFx(type)){
    if(selected()?.type!=='video')return toast('请先选中视频图层，再应用「'+specs[type][0]+'」')
    return applyEffectTo(state.selected,type)
  }
  pause()
  let l=selected()
  if(!l||!(visual(l)||l.type==='adjust')||l.locked||!live(l,state.frame))l=addLayer('adjust')
  if(!update((l,p)=>initialEffect(p,l,type,values),'',{inspect:'效果'}))return
  touched(type)
  toast('已添加「'+specs[type][0]+'」到 '+l.name)
}
// Add an effect to one explicit layer, used when an effect tile is dropped on a timeline row or on the stage.
export function applyEffectTo(layerId,type){
  const name=specs[type]?.[0]
  const l=state.p.layers.find(a=>a.id===layerId)
  if(!name||!l)return false
  if(l.locked){toast('「'+l.name+'」已锁定，无法添加效果');return false}
  if(!(visual(l)||l.type==='adjust')){toast('「'+l.name+'」不支持添加特效');return false}
  if(state.working||state.loading)return false
  pause()
  if(clockFx(type)){
    if(videoFx(type)&&l.type!=='video'){toast('此效果需要视频画面，请直接添加到视频图层');return false}
    if(l.fx.some(t=>t.type===type&&t.enabled)){patch({inspect:'效果',selected:l.id});toast('请在效果面板调整已添加的「'+name+'」');return false}
  }
  const ok=edit(p=>addToLayer(p,p.layers.find(a=>a.id===layerId),type),'',{selected:l.id,layerIds:[l.id],layerAnchor:l.id,inspect:'效果',keySel:null})
  if(ok===true)touched(type)
  if(ok===true)toast('已添加「'+name+'」到 '+l.name)
  return ok===true
}
export function bakePin(){
  const l=selected(),p=state.p
  if(!l?.surfaceTrack||l.locked)return
  const props=['x','y','z','position','pinWeight']
  if(props.some(q=>l.expr?.[q]))return toast('请先把位置和贴附强度表达式转换成关键帧')
  if(l.end-l.start>40000)return toast('请将跟踪点裁剪到 40000 帧以内')
  const keys=[]
  for(let f=l.start;f<l.end;f++){
    const layer=evaluate(l,f,f,p,p.layers.indexOf(l)+1)
    const d=pinOffset(layer,f,p.fps)||[0,0,0]
    keys.push({f,v:[layer.x+d[0],layer.y+d[1],layer.z+d[2]],e:easePresets['线性']})
  }
  if(!keys.length)return
  update(item=>{
    item.k.position=keys
    for(const q of ['x','y','z','pinWeight'])delete item.k[q]
    delete item.surfaceTrack;delete item.pinWeight
  },'',{keySel:null,graph:null})
  toast('已将贴附和位置动画合并为 '+keys.length+' 个位置关键帧，可撤销')
}
export function applyTrackedCamera(plan,layerId,opts={}){
  if(!plan?.keys?.length)return false
  if(state.working||state.loading)return false
  const src=state.p.layers.find(a=>a.id===layerId)
  if(!src||src.type!=='video')return false
  const mode=opts.target||'camera'
  const needsPoint=mode==='point'||mode==='text'||mode==='solid'||mode==='catcher'||mode==='bind'
  if(needsPoint&&(!opts.point||!Number.isFinite(opts.point.x)||!Number.isFinite(opts.point.y))){toast('请先在预览里框选一个跟踪点');return false}
  if(mode==='multi'&&(!Array.isArray(opts.points)||!opts.points.length)){toast('没有可用于生成跟踪点云的特征点');return false}
  const bindTargetId=opts.bindId||opts.textId
  const bindSrc=mode==='bind'?state.p.layers.find(a=>a.id===bindTargetId):null
  if(mode==='bind'&&(!bindSrc||!spatial(bindSrc)||bindSrc.type==='camera'||bindSrc.type==='light'||bindSrc.id===layerId)){toast('请选择要绑定的空间图层');return false}
  if(mode==='bind'&&bindSrc.locked){toast('「'+bindSrc.name+'」已锁定，无法绑定');return false}
  pause()
  const p=state.p,first=plan.keys[0],LINEAR=easePresets['线性']
  if(src.three&&src.locked){toast('请先解锁素材，让视频作为二维背景');return false}
  const end=Math.min(src.end,p.frames,(plan.end??plan.keys.at(-1).f)+1)
  if(end<=plan.start)return false
  const cam=layer(p,'camera',plan.start,{name:tr('跟踪摄像机'),end,focus:p.width*(plan.focalMm||35)/36,focal:plan.focalMm||35})
  cam.x=first.x;cam.y=first.y;cam.z=first.z;cam.rx=first.rx||0;cam.ry=first.ry||0;cam.rz=first.rz||0
  cam.k.position=plan.keys.map(k=>({f:k.f,v:[k.x,k.y,k.z],e:LINEAR}))
  cam.k.rz=plan.keys.map(k=>({f:k.f,v:k.rz,e:LINEAR}))
  if(plan.has3DRot){
    cam.k.rx=plan.keys.map(k=>({f:k.f,v:k.rx||0,e:LINEAR}))
    cam.k.ry=plan.keys.map(k=>({f:k.f,v:k.ry||0,e:LINEAR}))
  }
  if(plan.variableZoom){
    cam.focal=first.focal||plan.focalMm||35
    cam.k.focal=plan.keys.map(k=>({f:k.f,v:k.focal||plan.focalMm||35,e:LINEAR}))
  }
  if(opts.stamps)cam.plateSync=plateTiming(plan,src,p,opts.stamps)
  const zLocal=opts.lock?0:-2
  const added=[cam]
  let trackNull=null,text=null,solid=null
  if(needsPoint){
    const usePlane=!!(opts.alignPlane&&opts.point?.planePoints?.length>=3)
    const xform=usePlane
      ?trackedPlaneTransform(plan,src,p,opts.point,{alignPlane:true,useDepth:opts.useDepth!==false})
      :{...trackedPointWorld(plan,src,p,opts.point.x,opts.point.y,opts.useDepth?opts.point.relDepth||0:0,opts.useDepth?opts.point.world:null),rx:0,ry:0,rz:0}
    trackNull=layer(p,'null',plan.start,{name:tr(usePlane?'跟踪平面基准':'跟踪点'),end})
    trackNull.three=true
    trackNull.x=xform.x;trackNull.y=xform.y;trackNull.z=xform.z
    if(opts.lock){trackNull.surfaceTrack={...opts.lock,camera:cam.id};trackNull.pinWeight=100}
    trackNull.rx=xform.rx||0;trackNull.ry=xform.ry||0;trackNull.rz=xform.rz||0
    added.push(trackNull)
    if(mode==='text'){
      const content=String(opts.text??'').trim()||'跟踪文字'
      text=layer(p,'text',plan.start,{text:content})
      text.name=textLayerName(content)
      text.start=plan.start;text.origin=plan.start;text.end=end
      text.three=true;text.parent=trackNull.id
      text.x=0;text.y=0;text.z=zLocal;text.out='none'
      added.push(text)
    }else if(mode==='solid'||mode==='catcher'){
      const sw=Math.max(120,Math.round(p.width*.24)),sh=Math.max(80,Math.round(p.width*.16))
      solid=layer(p,'shape',plan.start,{name:tr('跟踪参考平面'),shape:'rect',w:sw,h:sh,fill:'#3b82f6',outline:'#f5a524',stroke:4,opacity:72,end})
      if(mode==='catcher')Object.assign(solid,{name:tr('跟踪接影平面'),w:768,h:768,scale:Math.round(p.width/768*100),stroke:0,opacity:100,shadowOnly:true})
      solid.three=true;solid.parent=trackNull.id
      solid.x=0;solid.y=0;solid.z=zLocal
      added.push(solid)
    }
  }else if(mode==='multi'){
    const pts=opts.points.slice(0,12)
    pts.forEach((pt,i)=>{
      const world=trackedPointWorld(plan,src,p,pt.x,pt.y,opts.useDepth!==false?pt.relDepth||0:0,opts.useDepth!==false?pt.world:null)
      const n=layer(p,'null',plan.start,{name:tr('跟踪点 ')+(i+1),end})
      n.three=true;n.x=round(world.x,2);n.y=round(world.y,2);n.z=round(world.z,2)
      added.push(n)
    })
    trackNull=added[1]||null
  }
  const sel=text||solid||trackNull||cam
  const bindLabel=bindSrc?bindSrc.name:''
  const ok=edit(doc=>{
    if(src.three)doc.layers.find(a=>a.id===src.id).three=false
    doc.layers.unshift(...added)
    if(bindSrc){
      const t=doc.layers.find(a=>a.id===bindSrc.id)
      if(!t)return false
      t.three=true;t.parent=trackNull.id
      if(opts.keepAnimation!==false){
        const base=sceneAt(p,plan.start).map.get(bindSrc.id)
        t.bind=translate(-base.x,-base.y,-base.z+zLocal)
        return
      }
      t.bind=ident()
      for(const prop of ['position','x','y','z'])delete t.k[prop]
      if(t.expr)for(const prop of ['position','x','y','z'])delete t.expr[prop]
      t.x=0;t.y=0;t.z=zLocal
    }
  },'',{selected:bindSrc?bindSrc.id:sel.id,layerIds:[bindSrc?bindSrc.id:sel.id],layerAnchor:bindSrc?bindSrc.id:sel.id,inspect:'属性',keySel:null,menu:null})
  if(ok===true){
    if(bindSrc)toast('已把「'+bindLabel+'」设为 3D 并绑定到跟踪点，图层会随镜头锁定在所选特征上')
    else if(solid?.shadowOnly)toast('已把接影平面绑定到跟踪点。添加模型与灯光后可以看到阴影')
    else if(solid)toast('已创建 3D「跟踪参考平面」并锁定到特征平面，可直观检验贴合精度')
    else if(text)toast('已创建「'+text.name+'」并锁定到跟踪点，3D 文字会随镜头一起运动')
    else if(mode==='multi')toast('已创建跟踪摄像机与 '+(added.length-1)+' 个 3D 跟踪点空对象')
    else if(trackNull)toast('已创建跟踪摄像机与 3D「'+trackNull.name+'」· '+plan.keys.length+' 个关键帧，可把图层父级设为跟踪点')
    else toast('已创建「跟踪摄像机」· '+plan.keys.length+' 个关键帧，3D 图层会跟随素材运动')
  }
  return ok===true
}
export function applyMotionTrack2D(trackPlan,layerId,opts={}){
  if(!trackPlan?.keys?.length)return false
  if(state.working||state.loading)return false
  const mode=opts.target||'null'
  const bindSrc=mode!=='null'?state.p.layers.find(a=>a.id===opts.bindId):null
  if(mode!=='null'&&(!bindSrc||!spatial(bindSrc)||bindSrc.type==='camera'||bindSrc.type==='light'||bindSrc.id===layerId)){toast('请选择要应用 2D 跟踪数据的图层');return false}
  if(bindSrc?.locked){toast('「'+bindSrc.name+'」已锁定，无法写入跟踪关键帧');return false}
  pause()
  const p=state.p,first=trackPlan.keys[0],LINEAR=easePresets['线性']
  const created=mode!=='bind'?layer(p,'null',trackPlan.start,{name:tr(trackPlan.twoPoint?'2D 双点跟踪空对象':'2D 跟踪空对象'),end:Math.min(p.frames,(trackPlan.end??trackPlan.keys.at(-1).f)+1),three:false}):null
  const selectedId=bindSrc?.id||created.id
  const ok=edit(doc=>{
    let host
    if(created){
      doc.layers.unshift(created)
      host=created
      if(bindSrc){
        const t=doc.layers.find(a=>a.id===bindSrc.id),base=sceneAt(p,trackPlan.start).map.get(bindSrc.id)
        t.parent=created.id;t.bind=translate(-base.x,-base.y,-base.z)
      }
    }else{
      host=doc.layers.find(a=>a.id===bindSrc.id)
      if(host.expr)for(const prop of ['position','x','y','z',...(trackPlan.twoPoint?['rz','scale']:[])])delete host.expr[prop]
    }
    if(!host)return false
    const keepZ=host.z||0
    host.x=round(first.x,2);host.y=round(first.y,2)
    for(const prop of ['x','y','z'])delete host.k[prop]
    host.k.position=trackPlan.keys.map(k=>({f:k.f,v:[round(k.x,2),round(k.y,2),keepZ],e:LINEAR}))
    if(trackPlan.twoPoint){
      if(opts.applyRotation!==false){
        host.rz=round(first.rz,3)
        host.k.rz=trackPlan.keys.map(k=>({f:k.f,v:round(k.rz,3),e:LINEAR}))
      }
      if(opts.applyScale!==false){
        const baseScale=mode==='bind'?(host.scale||100):100
        host.scale=round(baseScale*first.scale/100,3)
        host.k.scale=trackPlan.keys.map(k=>({f:k.f,v:round(baseScale*k.scale/100,3),e:LINEAR}))
      }
    }
  },'',{selected:selectedId,layerIds:[selectedId],layerAnchor:selectedId,inspect:'属性',keySel:null,menu:null})
  if(ok===true){
    toast('已将 2D '+(trackPlan.twoPoint?'双点（位置+旋转+缩放）':'单点（位置）')+'跟踪数据写入「'+(created?created.name:bindSrc.name)+'」· '+trackPlan.keys.length+' 帧')
  }
  return ok===true
}
export function applyLayerStabilizer(plan,layerId,target='layer',options={}){
  if(!plan?.keys?.length)return false
  if(state.working||state.loading)return false
  const src=state.p.layers.find(a=>a.id===layerId)
  if(!src||src.type!=='video')return false
  if(target!=='adjust'&&src.locked){toast('「'+src.name+'」已锁定，无法添加稳定器');return false}
  pause()
  const p=state.p,LINEAR=easePresets['线性']
  const editing=!!options.fxId,hostBefore=editing?p.layers.find(a=>a.id===options.hostId):null
  if(editing){
    const prior=hostBefore?.fx.find(f=>f.id===options.fxId&&f.type==='stabilizer')
    if(!prior||hostBefore.locked||!(hostBefore.id===layerId||hostBefore.type==='adjust'&&prior.analysis?.sourceId===layerId)){
      toast('稳定器所在图层已锁定或发生变化');return false
    }
  }
  const adjust=!editing&&target==='adjust'?layer(p,'adjust',plan.start,{name:tr('稳定器'),end:plan.end+1,color:'#4f8cff'}):null
  const selectedId=hostBefore?.id||adjust?.id||layerId
  const edgeMode=plan.edgeMode??(plan.framing==='synthesize'?2:plan.framing==='crop'?1:0)
  const cropBase=(edgeMode===1?(plan.safeWindow||plan.crop||1):(plan.crop||1))*100
  const vals=k=>[
    k.tx,
    k.ty,
    (k.rot||0)*180/Math.PI,
    (k.s??1)*100,
    edgeMode===1?cropBase:(k.crop??plan.crop??1)*100,
    k.perspX||0,
    k.perspY||0,
    k.shutter||0,
    k.subspace||0,
    edgeMode
  ]
  const hasChannel=i=>plan.keys.some(k=>Math.abs(vals(k)[i])>1e-4)
  let report=null
  const ok=edit(doc=>{
    let host
    if(adjust){
      host=adjust
      const at=doc.layers.findIndex(a=>a.id===layerId)
      doc.layers.splice(at>=0?at:0,0,host)
    }else{
      host=doc.layers.find(a=>a.id===selectedId)
    }
    if(!host)return false
    const fx=editing?host.fx.find(x=>x.id===options.fxId):addFx(host,'stabilizer',[0,0,0,100,cropBase,0,0,0,0,edgeMode])
    if(!fx)return false
    if(!editing){host.fx.splice(host.fx.indexOf(fx),1);host.fx.unshift(fx)}
    else{
      delete fx.field
      for(let i=0;i<10;i++)delete host.k[fxKey(fx,i)]
    }
    if(plan.keys.some(k=>k.map)){
      fx.field={frames:plan.keys.map(k=>k.f-host.origin),maps:plan.keys.map(k=>k.map||[1,0,0,0,1,0,0,0,1,...Array(70).fill(0)])}
    }
    fx.analysis={...options.recipe,origin:host.origin,sourceId:src.id,start:plan.start,end:plan.end,method:plan.method}
    const props=Array.from({length:10},(_,i)=>fxKey(fx,i))
    const v0=vals(plan.keys[0])
    props.forEach((prop,i)=>host[prop]=v0[i])
    const keyChannels=[0,1,2,3]
    if(plan.envelopeCrop&&edgeMode===0||plan.start>host.start||plan.end+1<host.end)keyChannels.push(4)
    for(const i of [5,6,7,8])if(hasChannel(i))keyChannels.push(i)
    for(const i of keyChannels){
      const keys=plan.keys.map(k=>({f:k.f,v:vals(k)[i],e:LINEAR}))
      const idVal=i===3||i===4?100:0
      if(plan.start>0)keys.unshift({f:plan.start-1,v:idVal,e:LINEAR})
      if(plan.end<doc.frames-1)keys.push({f:plan.end+1,v:idVal,e:LINEAR})
      host.k[props[i]]=keys
    }
    report={name:host.name,frames:plan.keys.length}
  },'',{selected:selectedId,layerIds:[selectedId],layerAnchor:selectedId,inspect:'效果',keySel:null,menu:null})
  if(ok===true){
    const modeHint=edgeMode===2?'合成边缘 100%':edgeMode===1?'静态裁切':'裁切放大 '+round(plan.crop*100,1)+'%'
    toast((editing?'已更新':'已应用')+'「'+(report?.name||src.name)+'」的稳定器 · '+plan.keys.length+' 帧，'+modeHint)
  }
  return ok===true
}
export function openEffectSearch(){
  const l=selected()
  if(!l)return toast('请先选择图层，再按 Ctrl+空格 搜索并添加效果')
  if(l.locked)return toast('图层已锁定，请先解锁')
  if(!(visual(l)||l.type==='adjust'))return toast('请选择画面图层或调整图层，再添加效果')
  modal('fxsearch')
}
export function impact(i,duration=1){
  pause()
  const l=impactLayer(state.p,i,state.frame,duration)
  edit(p=>p.layers.unshift(l),'',{selected:l.id,keySel:null,inspect:'效果'})
  toast(l.name+' · '+(l.end-l.start)+' 帧')
}
export function transition(i,duration=12){
  pause()
  if(state.p.frames-state.frame<3)return toast('转场至少需要 3 帧，请将播放头往前移动')
  const l=transitionLayer(state.p,i,state.frame,duration)
  edit(p=>p.layers.unshift(l),'',{selected:l.id,keySel:null,inspect:'效果'})
  toast(l.name+' · '+(l.end-l.start)+' 帧，进度已打好关键帧')
}
export function splitSelected(parts=false){
  const l=selected()
  if(!l||l.locked)return toast('请先选择未锁定的图层')
  const isPath=l.type==='shape'&&l.shape==='path'&&Array.isArray(l.path)&&l.path.length>0
  if(l.type!=='text'&&!isPath)return toast('只有文字图层或路径形状可以拆分')
  pause()
  const extra={keySel:null,expanded:{...state.expanded}}
  let made=0
  const ok=edit((p,target)=>{
    const list=target.type==='text'?splitText(p,target,state.frame,{parts}):splitPath(p,target,state.frame)
    if(!list.length)return false
    p.layers.splice(p.layers.indexOf(target),0,...list)
    target.hidden=true
    extra.selected=list[0].id
    made=list.length
  },'',extra)
  if(ok===true)toast('已拆分为 '+made+' 个形状图层，原图层已隐藏，Ctrl+Z 可撤销')
  else if(ok===false&&!made)toast('没有找到可以拆分的笔画')
  return ok
}
export function runNewton(opts,tracks){
  pause()
  let count=0
  const ok=edit(p=>{count=bakeNewton(p,opts,tracks);return !!count},'',{modal:null,keySel:null,keySelection:[]})
  if(ok)toast(count?'已为 '+count+' 个图层烘焙物理关键帧，Ctrl+Z 可撤销':'没有可以模拟的图层')
  return ok
}
export function removeLayer(){
  const s=state,l=selected()
  if(!l||l.locked)return
  const ids=new Set(s.layerIds),extra={keySel:null}
  if(s.p.layers.some(a=>ids.has(a.id)&&a.locked))return toast('选择中有锁定的图层')
  edit(p=>{
    const i=p.layers.findIndex(a=>ids.has(a.id))
    for(const a of p.layers){
      if(ids.has(a.parent))setParent(p,a,'',state.frame)
      reconnect32(a,id=>ids.has(id)?'':id)
      if(ids.has(a.target))a.target=''
      if(ids.has(a.lightTarget))a.lightTarget=''
      if(ids.has(a.reactSource))a.reactSource=''
      filterMattes(a,id=>!ids.has(id))
    }
    p.layers=p.layers.filter(a=>!ids.has(a.id))
    cleanCuts(p)
    releaseMattes(p)
    extra.selected=(p.layers[i]||p.layers.at(-1))?.id
  },'',extra)
}
function copyBase(name){
  let base=String(name||'')
  while(/ 副本$/.test(base))base=base.slice(0,-3)
  base=base.replace(/ \d+$/,'')
  return base||'图层'
}
function nextCopyName(layers,l){
  if(l.type==='text')return textLayerName(l.text)
  if(['null','comp'].includes(l.type))return l.name
  const base=copyBase(l.name),escaped=base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const re=new RegExp('^'+escaped+'(?: (\\d+))?$')
  let max=0
  for(const a of layers){
    const m=re.exec(a.name||'')
    if(m)max=Math.max(max,Number(m[1]||0))
  }
  return base+' '+(max+1)
}
export function splitLayers(layerIds=state.layerIds,lead=state.selected,frame=state.frame,group=''){
  if(state.working||state.loading)return
  if(state.playing||state.ramBuilding||state.priming)pause()
  let plan
  try{plan=planLayerSplit(state.p,layerIds,lead,frame)}
  catch(e){toast(e.message);return}
  if(!plan){
    patch({layerMenu:null})
    toast(layerIds.length>1?'播放头需在至少一个未锁定的所选片段内部':'请把播放头移到图层内部')
    return
  }
  if(!edit(plan.apply,group,plan.selection,plan.clones))return
  if(layerIds.length>1){
    const count=plan.selection.layerIds.length
    const label=n=>n===1?tr('1 层'):n+' '+tr('层')
    toast(tr('已分割')+' '+label(count)+(plan.skipped?tr('，跳过')+' '+label(plan.skipped):'')+' · '+tr('已选中后半段'))
  }
  return plan.selection.selected
}
export function duplicate(split=false){
  if(split)return splitLayers()
  const l=selected(),f=state.frame,newId=id()
  if(!l||l.locked)return
  edit((p,l)=>{
    const copy=layerDraft(l);copy.id=newId
    if(copy.matteAutoHidden){delete copy.matteAutoHidden;copy.hidden=false}
    copy.name=nextCopyName(p.layers,l)
    if(copy.type==='model'&&state.modeling)placeModel(p,copy,f)
    p.layers.splice(p.layers.indexOf(l),0,copy)
  },'',{selected:newId,keySel:null,...(l.type==='model'&&state.modeling?{modelScene:true}:{})})
}
export function reorder(id,before){
  if(before===id)return
  edit(p=>{
    const i=p.layers.findIndex(l=>l.id===id)
    if(i<0||p.layers[i].locked)return false
    const [l]=p.layers.splice(i,1),j=p.layers.findIndex(a=>a.id===before)
    p.layers.splice(j<0?p.layers.length:j,0,l)
  })
}
// Insert a dragged layer at slot index counted after removing it from the stack.
export function reorderTo(id,slot){
  const layers=stackMove(state.p,state.layerIds,id,slot)
  if(!layers)return false
  return edit(p=>{p.layers=layers},'',{},new Map())
}
export function renameLayer(id,name){
  const l=state.p.layers.find(a=>a.id===id)
  if(!l||l.locked||l.type==='text')return false
  const clean=String(name??'').replace(/\r?\n/g,' ').trim().slice(0,120)
  if(!clean||clean===l.name)return false
  return edit(p=>{
    const a=p.layers.find(a=>a.id===id)
    if(!a||a.locked||a.type==='text')return false
    a.name=clean
  })
}
export function setTempo(l){
  try{
    const peaks=resources.get(l.asset)?.peaks,{bpm,offset}=detectTempo(peaks)
    edit(p=>{p.bpm=round(bpm*l.speed,2);p.beatOffset=Math.round(l.origin+(offset-l.source)*p.fps/l.speed)},'',{beats:true})
    toast('估计速度 '+state.p.bpm+' BPM，可在节拍面板微调')
  }catch(e){toast(e.message)}
}
export function lyricsFrom(raw,style,seconds,useMarkers){
  const p=state.p,rows=parseLyrics(raw),start=state.frame
  if(!rows.length){toast('请先输入歌词');return false}
  if(rows.length>1500){toast('每次最多导入 1500 行');return false}
  if(useMarkers&&p.markers.length<rows.length){toast('打点数量不足，每行需要一个标记');return false}
  const layers=rows.map((row,i)=>{
    const begin=useMarkers?p.markers[i]:row.time!=null?Math.round(row.time*p.fps):start+Math.round(i*seconds*p.fps)
    const stop=useMarkers?p.markers[i+1]??begin+Math.round(seconds*p.fps):row.end!=null?Math.round(row.end*p.fps):start+Math.round((i+1)*seconds*p.fps)
    const end=Math.max(begin+1,stop)
    const opts=style||presets[0].props
    return layer({...p,frames:end},'text',begin,{size:Math.round(p.height*.055),...opts,text:row.text,y:p.height*.825,end,three:false,animDur:Math.min(opts.animDur,(end-begin)*.58/p.fps),outDur:Math.min(opts.outDur,(end-begin)*.24/p.fps)})
  })
  edit(p=>{p.layers.unshift(...layers);p.frames=Math.max(p.frames,...layers.map(l=>l.end))},'',{selected:layers[0].id,frame:layers[0].start,modal:null,keySel:null,inspect:'属性'})
  toast('已添加 '+layers.length+' 行独立歌词图层')
  return true
}


let importTail=Promise.resolve(),projectEpoch=0
export const projectToken=()=>projectEpoch
// serialize imports: a second drop waits for the current batch instead of racing makeAsset and edits
export function importFiles(dropped,replaceId,options={}){
  const files=dropped?Array.from(dropped):null
  if(files&&!files.length)return Promise.resolve()
  const epoch=projectEpoch
  const job=importTail.then(()=>{if(epoch===projectEpoch)return runImport(files,replaceId,options,epoch)})
  importTail=job.catch(()=>{})
  return job
}
export function importTexture(layerId,slot='textureAsset',part=null,files=null){
  if(!textureRoles.includes(slot)&&slot!=='goboAsset'&&slot!=='particleAsset')return
  return importFiles(files,undefined,{textureFor:layerId,slot,part})
}
async function runImport(files,replaceId,options={},epoch){
  pause()
  if(state.loading||state.working)return
  patch({menu:null})
  const textureFor=options.textureFor||''
  try{
    const prior=options.psdAsset
    const incoming=prior?.path&&native&&!files?[await call('resolve',{path:prior.path})]:native?await projectCall(files?'drop':'import',{single:!!prior||!!replaceId||!!textureFor||!!options.speech||!!options.beat||!!options.forTrack||!!options.forDepth,filter:prior?'psd':textureFor?'image':options.modelsOnly?'model':options.speech||options.beat?'speech':''},files):(files||await pick(prior?'.psd':textureFor?'image/*':options.modelsOnly?'.glb,.gltf,.obj,.fbx':options.forDepth?'video/*,image/*':options.forTrack?'video/*':options.beat?'video/*,audio/*':'video/*,audio/*,image/*,.psd,.lrc,.srt,.txt,.pvx,.glb,.gltf,.obj,.fbx',!prior&&!replaceId&&!textureFor&&!options.beat&&!options.forTrack&&!options.forDepth)).map(file=>file?.file instanceof File?file:{file,name:file?.name||'文件'})
    if(!Array.isArray(incoming)||!incoming.length||epoch!==projectEpoch)return
    const added=[],errors=[]
    const original=state.trail.at(-1)?.id
    const localSet=!native&&incoming.some(x=>/\.(gltf|obj|fbx)$/i.test(x?.name||''))
    let cancelled=false
    for(const row of incoming){
      if(cancelled||epoch!==projectEpoch)break
      if(!row||typeof row!=='object')continue
      if(localSet&&/\.(mtl|bin)$/i.test(row.name))continue
      const rowName=String(row.name||'文件')
      if(options.forDepth&&!/\.(png|jpe?g|webp|bmp|avif|gif|mp4|mpeg|m4v|mov|webm|ogv|mkv|avi|wmv|m2ts|mts|mpg)$/i.test(rowName)){errors.push(rowName+' · 请选择图片或视频');continue}
      if(options.forTrack&&!/\.(mp4|mpeg|m4v|mov|webm|ogv|mkv|avi|wmv|m2ts|mts|mpg)$/i.test(rowName)){errors.push(rowName+' · 请为跟踪选择视频');continue}
      if(options.modelsOnly&&!/\.(obj|glb|gltf|fbx)$/i.test(rowName)){errors.push(rowName+' · 请选择 FBX、GLB、GLTF 或 OBJ 文件');continue}
      if(textureFor&&!/\.(png|jpe?g|webp|bmp|avif|gif)$/i.test(rowName)){errors.push(rowName+' · 请选择图片作为贴图');continue}
      if(row.project||/\.pvx$/i.test(rowName)){
        try{
          const json=row.project||await row.file?.text?.()
          if(!json)throw Error('无法读取工程文件')
          return askReplace(()=>openProject(json,row.path))
        }catch(e){toast(rowName+' · '+e.message);continue}
      }
      if(state.home){toast('请先创建项目，或拖入 .pvx 工程文件');continue}
      if(row.lyrics!=null||/\.(lrc|srt|txt)$/i.test(rowName)){
        try{patch({modal:{type:'lyrics',text:row.lyrics??await row.file?.text?.()}})}
        catch(e){toast(rowName+' · 无法读取文本')}
        continue
      }
      if(row.error){errors.push(String(row.error));continue}
      try{
        const old=state.p.assets.find(a=>a.id===replaceId)
        if(/\.psd$/i.test(rowName)){
          if(old&&!old.psd||textureFor||state.modal||options.speech||options.beat)throw Error('请在项目素材中单独导入 PSD')
          await importArtwork(row,prior||old,()=>epoch===projectEpoch&&state.trail.at(-1)?.id===original&&!state.home&&!state.working&&!cancelled,()=>{cancelled=true})
          continue
        }
        if(prior)throw Error('请选择 PSD 源文件')
        if(old&&row.type&&old.type!==row.type)throw Error('请选择相同类型的文件')
        const model=/\.(glb|gltf|obj|fbx)$/i.test(rowName)
        patch({busy:'读取 '+rowName,cancelRead:model?()=>{cancelled=true;cancelModelReads()}:null})
        if(textureFor&&!/\.(png|jpe?g|webp|bmp|avif|gif)$/i.test(rowName))throw Error('请选择图片文件作为贴图')
        const a=await makeAsset({...row,name:rowName,companions:localSet?incoming:undefined})
        if(epoch!==projectEpoch||cancelled){discardAsset(a.id);break}
        if(textureFor&&a.type!=='image')throw Error('请选择图片文件作为贴图')
        if(old&&a.type!==old.type)throw Error('请选择相同类型的文件')
        added.push(a)
      }catch(e){if(e?.name!=='AbortError')errors.push(rowName+' · '+(e?.message||String(e)))}
      if(added.length&&(replaceId||textureFor))break
    }
    if(epoch!==projectEpoch||cancelled){
      added.forEach(a=>discardAsset(a.id))
      if(cancelled&&epoch===projectEpoch)toast('已取消导入')
      return
    }
    if(errors.length&&state.modal)toast(errors.join(' · '))
    else if(errors.length)problem(added.length?'部分文件未能导入':'导入失败',Error(errors.join('\n')),options.modelsOnly?'请选择包含网格的 FBX、GLB、GLTF 或 OBJ，外部贴图请放在模型目录。':textureFor?'请确认图片内容和格式有效。':'请确认素材可以读取，也可以重新选择文件。',[['重新选择',()=>importFiles(null,replaceId,options)]])
    if(!added.length||state.home||state.trail.at(-1)?.id!==original)return
    if(textureFor){
      const a=added[0]
      const attached=edit((p,_,doc)=>{
        p.assets.push(a)
        const target=p.layers.find(l=>l.id===textureFor)
        if(!target||target.locked)return false
        const slot=options.slot||'textureAsset'
        if(slot==='particleAsset'&&target.type==='particles'){target.particleAsset=a.id;target.particle='image';target.fill='#ffffff';target.particleTint='solid';return}
        if(slot==='goboAsset'&&target.type==='light'){target.goboAsset=a.id;target.lightPattern='image';return}
        if(target.type!=='model')return false
        if(options.part!=null){
          const mat=(target.materials??={})[options.part]??={}
          mat[slot]=a.id
          if(slot==='textureAsset')mat.fill='#ffffff'
        }else{
          target[slot]=a.id
          if(slot==='textureAsset'){target.fill='#ffffff';target.ignoreBaseColor=true}
          for(const m of Object.values(target.materials||{}))delete m[slot]
        }
      })
      if(attached)toast(options.slot==='particleAsset'?'贴图已应用到粒子图层':options.slot==='goboAsset'?'投影图案已应用到灯光':'贴图已应用到模型图层')
      else{discardAsset(a.id);toast('图层已锁定或不在当前合成中，贴图没有应用')}
    }else if(replaceId){
      const old=state.p.assets.find(a=>a.id===replaceId),next=added[0]
      const edited=next.type==='model'&&sections(state.doc).some(c=>c.layers.some(l=>l.asset===replaceId&&hasMeshEdits(l)))
      const compatible=edited&&(resources.has(replaceId)?sameTopology(resources.get(replaceId)?.model,resources.get(next.id)?.model):
        old?.triCount===next.triCount&&old?.vertexCount===next.vertexCount)
      const rigged=next.type==='model'&&sections(state.doc).some(c=>c.layers.some(l=>l.asset===replaceId&&rigEdits(l)))
      const before=old?.jointMap||skeletonId(resources.get(replaceId)?.model?.rig)
      const rigChanges=rigged&&(!next.jointMap||before&&JSON.stringify(before)!==JSON.stringify(next.jointMap))
      if(edited&&!compatible||rigChanges){
        const keep=()=>{
          if(epoch!==projectEpoch||original!==state.trail.at(-1)?.id){discardAsset(next.id);return}
          if(edit(p=>{p.assets.push(next)}))addMedia(next)
          else discardAsset(next.id)
        }
        problem(rigChanges?'骨骼层级发生变化':'模型的网格结构已改变',Error(rigChanges?'新模型的骨骼顺序、名称或层级不一致，不能安全套用原有姿势关键帧。':'原模型包含顶点、挤出或绘制记录。新文件的三角面与原文件不对应。'),'原模型已保留。可以把新文件作为独立模型导入，或重新选择原文件。',[['作为新模型导入',keep],['重新选择',()=>{discardAsset(next.id);importFiles(null,replaceId,options)}]],'保留原模型',()=>queueMicrotask(()=>{if(!state.doc.assets.some(x=>x.id===next.id))discardAsset(next.id)}))
        return
      }
      edit((p,_,doc)=>{
        const a=added[0],i=p.assets.findIndex(a=>a.id===replaceId)
        if(i<0)return false
        p.assets[i]=a
        for(const c of sections(doc))for(const l of c.layers){
          remapImages(l,replaceId,a.id)
          // File replacement keeps timing and any edits addressing the same mesh.
          if(l.asset!==replaceId)continue
          l.asset=a.id;l.w=a.width||l.w;l.h=a.height||l.h
          if(a.type==='model'){
            l.d=a.depth||l.d
            if(a.hasTexture&&l.textureAsset==='')l.textureAsset='auto'
          }
          if(a.duration)l.end=Math.max(l.start+1,Math.min(l.end,l.origin+clipFrames(a.duration-l.source,c.fps,l.speed)))
        }
      })
      if(state.missing?.length)patch({missing:state.missing.filter(x=>x.id!==replaceId)})
      toast('素材已替换，图层动画保留')
    }else{
      edit(p=>{p.assets.push(...added)},'',{tab:'素材',shelf:'project'})
      const auto=!state.p.layers.length||files||options.beat||options.forTrack||options.forDepth
      let placed=0
      for(const a of added)if(auto||a.type==='model'){addMedia(a);placed++}
      if(!auto&&!placed)toast('已导入 '+added.length+' 个素材，双击加入合成')
    }
    const note=added.find(a=>a.type==='model'&&a.notes?.length)?.notes?.[0]
    if(note)toast(note)
    if(replaceId)return added[0]?.id
  }catch(e){problem('导入失败',e,'请确认文件仍在原位置且可以读取。',[['重新选择',()=>importFiles(null,replaceId,options)]])}finally{patch({busy:null,cancelRead:null})}
}
export function askReplace(action){
  pause()
  if(state.saving){toast('正在保存工程，请稍候');return}
  if(state.dirty){patch({modal:{type:'confirm',action},menu:null});return}
  return action()
}
export function modal(type,extra={}){
  pause()
  if(type==='speech'&&extra.tab==='mic')type='voice'
  patch({modal:{type,...extra},menu:null,notice:'',...(type==='voice'?{modeling:false,modelScene:false,modelReturn:null,focus:false}:null)})
}
export async function save(as=false,automatic=false){
  if(state.home||state.saving||state.loading)return false
  if(automatic&&(!canAutoSave()||as))return false
  autoClock.cancel()
  if(automatic)patch({saving:true})
  else{pause();patch({menu:null,saving:true})}
  const epoch=projectEpoch
  try{
    if(writing)await writing
    if(epoch!==projectEpoch)return false
    const p=state.doc,output=projectForSave(p,as?'':state.path),name=p.title+'.pvx'
    let path
    if(native){
      const request={name,path:as?'':state.path,...(automatic?{automatic:true}:{})}
      const receipt=draftReceipt(p)
      const fromDraft=automatic&&output===p&&receipt
      if(fromDraft){
        path=await call('save',{...request,fromDraft})
        if(path===false&&(epoch!==projectEpoch||!canAutoSave()||state.doc!==p))return false
      }
      if(!fromDraft||path===false){
        const json=await encodeProject(output)
        if(epoch!==projectEpoch||automatic&&(!canAutoSave()||state.doc!==p))return false
        path=await call('save',{...request,json,...(receipt&&output!==p?{clearDraft:receipt}:{})})
      }
      if(!path)return false
    }else {download(name,new Blob([JSON.stringify(output)],{type:'application/json'}));path=name}
    if(epoch!==projectEpoch)return false
    let hasBackup=state.hasBackup
    if(native)hasBackup=await call('hasDraft').catch(()=>hasBackup)
    if(epoch!==projectEpoch)return false
    saved=p;backupAlerted=false
    const relocated=path!==state.path
    patch({path,dirty:p!==state.doc,hasBackup,backupAt:0,backupError:'',lastSaved:Date.now(),autoSavedAt:automatic?Date.now():0,autoSaveError:''})
    if(relocated)frameCache.store.relocate()
    markSession(p!==state.doc)
    if(automatic)return true
    await remember(path)
    if(epoch!==projectEpoch)return false
    toast(p===state.doc?'工程已保存':'保存期间有新修改，请再次保存')
    return p===state.doc
  }catch(e){
    if(automatic){
      if(epoch===projectEpoch){
        if(!state.autoSaveError)toast('自动保存失败，请检查原文件或另存为新工程')
        patch({autoSaveError:e.message||String(e)})
      }
    }else problem('工程保存失败',e,'修改还在编辑器中。请检查文件夹和磁盘空间，也可以另存到其他位置。',[['另存工程',()=>save(true)],['重试',()=>save(as)]])
    return false
  }finally{patch({saving:false});if(epoch===projectEpoch)backup()}
}
let requestedProject=0,readIntent=0
// Recent items can be clicked again while the first file is still being
// read. A slower old read must not replace a newer project or a fresh edit.
function beginRead(){
  const token=++readIntent,doc=state.doc,epoch=projectEpoch
  return ()=>token===readIntent&&doc===state.doc&&epoch===projectEpoch
}
// Validate while normalizing each layer. A large project must not do a
// second uninterruptible walk of every effect after the last UI yield.
export function restoreEffects(l){
  for(const fx of l.fx){
    if(!fx||!Object.hasOwn(specs,fx.type)||!Array.isArray(fx.colors))throw Error('不支持的图层效果')
    const params=specs[fx.type][2],prefix=fx.id+'_'
    for(let i=0;i<params.length;i++){
      const prop=prefix+i,v=l[prop]
      if(v===undefined)l[prop]=params[i][1]
      else if(!Number.isFinite(v))throw Error('不支持的图层效果')
    }
  }
}
export async function openProject(json,path='',recover=false){
  const request=++requestedProject,active=beginRead()
  const ready=()=>{if(request===requestedProject&&state.readingProject)patch({loading:false,readingProject:false,loadingIndex:0})}
  let p,legacy
  try{
    const start=performance.now(),source=typeof json==='string'
    const large=json instanceof ProjectChunks||source&&json.length>=slicedSize
    const begin=()=>{pause();patch({loading:true,readingProject:true,loadingIndex:0})}
    if(large)begin()
    const raw=large?await parseLarge(json,active):source?JSON.parse(json):json
    if(!active()){ready();return false}
    legacy=raw.version===1
    if(large||source&&json.length>=1024*1024||raw.layers?.length>=600){
      if(!large)begin()
      p=await normalizeResponsive(raw,active,undefined,start,6,restoreEffects)
      if(!p||!active()){ready();return false}
    }else p=normalize(raw,restoreEffects)
  }
  catch(e){ready();if(!active())return false;problem('无法打开工程',e,'请确认这是完整的 .pvx 工程文件。您也可以尝试自动草稿或其他版本。',[['打开其他工程',openFile]]);return false}
  projectEpoch++;pause();clearMedia();clearMotionCache();frameCache.clear(true);firstChange=0;backupAlerted=false;clearTimeout(backupTime)
  autoClock.cancel()
  past.length=0;future.length=0;batch=false;batchDirty=false;breakGroup();saved=recover?null:p
  patch({p,doc:p,review:null,reviewPopup:false,reviewPrefs:{...state.reviewPrefs,manual:null,track:'',rangeMode:state.reviewPrefs.rangeMode==='manual'?'auto':state.reviewPrefs.rangeMode},backupAt:0,backupError:'',lastSaved:0,autoSaveError:'',autoSavedAt:0,trail:[],selected:p.layers[0]?.id,loading:true,readingProject:false,loadingIndex:0,dirty:recover,path:legacy?'':path,frame:0,keySel:null,expanded:{},revealed:{},modal:null,menu:null,
    ...viewDefaults(),bonePick:null,rigFocus:null,tlZoom:1,inspect:'属性',tab:'素材',shelf:'project',libMode:'fx',workStart:0,workEnd:null,showHandles:!!p.layers[0]?.three&&spatial(p.layers[0]),handlesHidden:false,graph:null,graphProp:'',graphAxis:0,
    home:false,modeling:false,focus:false,pathView:false,maskVertex:null,maskId:null,tool:'select',auto:false,poster:null,guide:false,checker:false})
  if(path)remember(path)
  const opening=projectEpoch
  if(state.nativeLive&&p.assets.length)prepareCurrentMotion(p,0)
  const restorePsd=psdRestore(makeAsset,a=>native&&relativeMedia(a.path)?call('packResolve',{project:path,file:a.path}):restoredSource(a),()=>opening===projectEpoch,p.assets)
  const missing=p.assets.length?await restoreAssets(p.assets,async a=>{
    if(a.psd)return restorePsd(a)
    const packed=native&&relativeMedia(a.path)
    const data=packed?await call('packResolve',{project:path,file:a.path}):await restoredSource(a)
    if(opening!==projectEpoch){
      if(data?.url?.startsWith('blob:'))URL.revokeObjectURL(data.url)
      return
    }
    if((packed||a.shelfKey)&&native&&data.path)a.path=data.path
    if(native&&a.builtin&&data.path){delete a.builtin;a.path=data.path}
    await makeAsset({...a,...data,id:a.id})
  },()=>opening===projectEpoch,loadingIndex=>patch({loadingIndex})):[]
  if(opening!==projectEpoch)return false
  // Media callbacks coalesce while opening. Refresh dependent panels once
  // even when all peaks or model resources arrived before the final asset.
  patch({loading:false,loadingIndex:0,revision:state.revision+(p.assets.length?1:0),missing});backup()
  if(legacy&&path)toast('旧版位置轨道已合并，首次保存将另存为新文件')
  if(missing.length){
    patch({tab:'素材'})
    problem('有 '+missing.length+' 个素材需要重新链接',Error(missing.map(x=>x.name+'  ·  '+x.reason).join('\n')),'图层和关键帧已保留。可以现在选择文件，或稍后在素材库中替换。',[['重新链接首项',()=>importFiles(null,missing[0].id)]],'稍后处理')
  }
  return true
}
async function remember(path){
  if(!native||!path)return
  try{patch({recent:await call('remember',{path})})}catch{}
}
export async function recentFile(path,forget=false){
  const valid=forget?()=>true:beginRead()
  try{
    if(forget){patch({recent:await call('forget',{path})});return}
    const file=await projectCall('recent',{path})
    if(file&&valid())return openProject(file.project,file.path)
  }catch(e){if(valid())problem('无法打开最近工程',e,'文件可能已移动。可从新位置打开，或只移除这条记录。',[['移除记录',()=>recentFile(path,true)],['重新选择',openFile]])}
}
export function goHome(){
  askReplace(()=>{
    projectEpoch++;pause();clearMedia();clearMotionCache();frameCache.clear(true);past.length=0;future.length=0;batch=false;batchDirty=false;breakGroup()
    saved=empty()
    patch({p:saved,doc:saved,trail:[],home:true,autoSaveError:'',autoSavedAt:0,loading:false,readingProject:false,loadingIndex:0,modeling:false,dirty:false,selected:null,path:'',keySel:null,expanded:{},revealed:{},focus:false,menu:null,modal:null,tool:'select',graph:null,frame:0,libMode:'fx',notice:''})
    backup()
  })
}
export async function openFile(){
  const valid=beginRead()
  try{
    if(native){
      const doc=await projectCall('open')
      if(doc&&valid())return openProject(doc.project,doc.path)
    }else{
      const [file]=await pick('.pvx')
      const text=await file?.text()
      if(file&&valid())return openProject(text)
    }
  }catch(e){if(valid())problem('无法读取工程',e,'请确认工程文件存在且可读取。',[['重新选择',openFile]])}
}
export async function recover(key){
  const valid=beginRead()
  try{
    const json=key?await readRescue(key,true):await getDraft(true)
    if(!valid())return
    if(!json){toast('还没有可恢复的草稿');return}
    if(await openProject(json,'',true))toast('已恢复未保存的工程。按 Ctrl+S 另存到新文件')
  }catch(e){if(valid())problem('无法读取恢复副本',e,'可以从主页选择其他恢复版本或打开原工程。')}
}
export function endSession(){markSession(false)}
export function selectLanguage(next){
  if(next===uiLanguage()||!['en','zh-CN'].includes(next))return
  const saved=setUiLanguage(next)
  patch({uiLanguage:next})
  if(native)call('language',{language:next}).catch(()=>toast('界面语言已切换，本机设置未保存'))
  else if(!saved)toast('界面语言已切换，本机设置未保存')
}
export async function init(){
  try{
    watchRecovery(patch)
    on('keptOpen',()=>markSession(state.dirty))
    on('close',()=>{if(document.querySelector('.crashBackdrop'))return
      if(state.modal?.type==='voice'){window.dispatchEvent(new Event('voiceExit'));return}
      if(state.modal?.type==='depth'){window.dispatchEvent(new Event('depthExit'));return}
      if(state.modal?.type==='board'){window.dispatchEvent(new Event('boardExit'));return}
      if(state.saving){toast('正在保存，请稍后关闭');return}
      if(!state.working)modal('close');else toast('请先取消或等待导出完成')})
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.dirty&&!writing)flushDraft()})
    let userPresets=[],userFxPresets=[]
    try{updateGuides(JSON.parse(localStorage.getItem('pax-view-guides')||'{}'))}catch{}
    let graphMode='value',gizmoSpace='local',gizmoSize=100
    try{const saved=localStorage.getItem('tf-graph-mode');if(saved==='value'||saved==='speed')graphMode=saved}catch{}
    try{gizmoSize=clamp(+localStorage.getItem('pax-gizmo-size')||100,75,160)}catch{}
    try{const saved=localStorage.getItem('tf-gizmo-space');if(saved==='local'||saved==='global')gizmoSpace=saved}catch{}
    try{userPresets=JSON.parse(localStorage.getItem('tf-styles')||'[]')}catch{}
    try{userFxPresets=JSON.parse(localStorage.getItem('tf-fxpresets')||'[]')}catch{}
    if(!Array.isArray(userFxPresets))userFxPresets=[]
    userFxPresets=userFxPresets.filter(x=>x&&typeof x.id==='string'&&Array.isArray(x.layers)&&x.layers.length>0)
    let retry=false
    try{retry=sessionStorage.getItem('pax-retry')==='1';sessionStorage.removeItem('pax-retry')}catch{}
    const info=native?await projectCall('init',retry?{skipInitial:true}:{}):{}
    if(info.uiLanguage&&info.uiLanguage!==uiLanguage()){
      setUiLanguage(info.uiLanguage)
      patch({uiLanguage:uiLanguage()})
    }
    let hasBackup=info.backup
    if(!native)try{hasBackup=!!localStorage.getItem('tf-recovery')}catch{}
    const rescues=await readRescues(hasBackup,info.rescues).catch(()=>[])
    freshSession()
    patch({userPresets,userFxPresets,graphMode,gizmoSpace,gizmoSize,fonts:info.fonts||[],hasBackup,rescues,recent:info.recent||[],loading:false})
    if(native&&!info.fonts)call('fonts').then(fonts=>patch({fonts})).catch(()=>{})
    if(info.project&&!retry)await openProject(info.project,info.path)
  }catch(e){patch({loading:false});warn(e)}
}


export function selectLayer(id,e){
  const {layerIds,layerAnchor,p}=state
  if(e.shiftKey&&layerAnchor){
    const a=p.layers.findIndex(l=>l.id===layerAnchor),b=p.layers.findIndex(l=>l.id===id)
    if(a>=0)return select(id,{layerIds:p.layers.slice(Math.min(a,b),Math.max(a,b)+1).map(l=>l.id)})
  }
  if(e.ctrlKey||e.metaKey){
    const next=layerIds.includes(id)?layerIds.filter(x=>x!==id):[...layerIds,id]
    return select(next.at(-1),{layerIds:next,layerAnchor:next.at(-1)})
  }
  select(id)
}
export function requestPrecompose(){
  const layers=state.p.layers.filter(l=>state.layerIds.includes(l.id))
  if(!layers.length||layers.some(l=>l.locked))return toast('请先选择未锁定的图层')
  modal('precompose')
}
export function createPrecomp(opts){
  const {frame,layerIds}=state
  const extra={modal:null,keySel:null,tab:'素材',inspect:'属性',tool:'select',view:'camera',graph:null,layerMenu:null}
  try{
    const ok=edit(p=>{extra.selected=precompose(p,opts.ids||layerIds,{...opts,frame}).id},'',extra)
    if(ok&&opts.open)enterComp(extra.selected)
    return ok
  }catch(e){toast(e.message);return false}
}
function switchComp(trail,frame,selection,restore={}){
  const p=compView(state.doc,trail.at(-1)?.id)
  pause();breakGroup()
  patch({p,trail,frame:clamp(frame,0,p.frames-1),selected:p.layers.find(l=>l.id===selection)?.id??p.layers[0]?.id,
    graph:null,expanded:{},revealed:{},graphProp:'',graphAxis:0,keySel:null,maskVertex:null,maskId:null,modal:null,menu:null,
    workStart:0,workEnd:null,zoom:1,tlZoom:1,pan:[0,0],view:'camera',tool:'select',inspect:'属性',pathView:false,...restore})
}
export function enterComp(layerId,source){
  if(state.working||state.loading)return
  const {p,trail,frame,selected,workStart,workEnd,tlZoom,zoom,pan,expanded,revealed}=state
  const l=p.layers.find(l=>l.id===layerId&&l.type==='comp'),id=l?.compId||source
  if(!id||!p.comps[id]||trail.at(-1)?.id===id)return
  const index=trail.findIndex(t=>t.id===id)
  if(index>=0)return returnComp(index+1)
  switchComp([...trail,{id,layer:l?.id||selected,frame,restore:{workStart,workEnd,tlZoom,zoom,pan,expanded,revealed}}],l?childFrame(p,l,frame):0)
}
export function returnComp(depth=state.trail.length-1){
  const t=state.trail[depth]
  if(!t||state.working||state.loading)return
  switchComp(state.trail.slice(0,depth),t.frame,t.layer,t.restore)
}
export function addComp(key,at=state.frame){
  if(!canInsert(state.doc,state.trail.at(-1)?.id,key))return toast('合成不能循环嵌套')
  const l=compLayer(state.p,key,at)
  edit(p=>{
    p.frames=Math.min(2160000,Math.max(p.frames,l.end))
    l.end=Math.min(l.end,p.frames)
    p.layers.unshift(l)
  },'',{selected:l.id,keySel:null,inspect:'属性',tool:'select'})
}

export {defaultObserver,viewDefaults} from './views.mjs'
export function changeObserver(mode,cc){
  if(!inspectionModes.includes(mode))return
  const fields=mode==='custom1'?{customCam:cc}:{observers:{...state.observers,[mode]:cc}}
  patch(state.view===mode?fields:{...fields,view:mode})
}
export function focusObserver(mode=state.view,all=false){
  const {p,frame,selected,viewLayout,views,view}=state
  const choices=(viewLayout==='1'?[view]:views.slice(0,viewCount(viewLayout))).filter(q=>q!=='camera')
  if(!choices.length)return
  if(!choices.includes(mode))mode=choices.find(q=>q.startsWith('custom'))||choices[0]
  const scene=sceneAt(p,frame,amplitudeFor(p,frame)),l=scene.map.get(selected)
  if(!l?.three||!spatial(l)||!live(l,frame))return toast('请选择当前帧可见的 3D 图层')
  let bounds
  if(l.type==='model'){
    const geometry=modelGeometry(l,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,new Map())
    bounds=geometry?.bounds
  }else if(['shape','video','image','text','comp'].includes(l.type)){
    const {w,h}=dimensions(l)
    bounds={min:[-w/2,-h/2,0],max:[w/2,h/2,0]}
  }
  const data={tool:'select',showHandles:true,handlesHidden:false,pathView:false,observers:{...state.observers}}
  for(const key of (all?choices:[mode])){
    const cc=frameSelection(observerFor(state,key),scene,l,bounds)
    if(key==='custom1')data.customCam=cc
    else data.observers[key]={...cc,wire:false}
  }
  if(!all)data.view=mode
  patch(data)
}
export function setViewLayout(layout){patch(nextLayout(state,layout))}
export function setSlotView(slot,mode){
  const views=state.views.slice(),count=viewCount(state.viewLayout)
  if(!Number.isInteger(slot)||slot<0||slot>=count||mode!=='camera'&&!inspectionModes.includes(mode))return
  const previous=views.slice(0,count).indexOf(mode)
  if(previous!==-1&&previous!==slot)views[previous]=views[slot]
  views[slot]=mode
  patch({views,activeSlot:slot,view:mode})
}
export function maximizePane(slot=state.activeSlot){
  if(state.viewLayout==='1'||!Number.isInteger(slot)||!state.views[slot])return
  patch({activeSlot:slot,view:state.views[slot],maxPane:!state.maxPane||slot!==state.activeSlot})
}
export function resizePanes(x,y){
  patch({splitRatios:{...state.splitRatios,[state.viewLayout]:[clamp(x,.14,.86),clamp(y,.14,.86)]}})
}
export function setGizmoSize(percent){
  const gizmoSize=clamp(Math.round(+percent||100),75,160)
  try{localStorage.setItem('pax-gizmo-size',String(gizmoSize))}catch{}
  patch({gizmoSize})
}
export function toggleGizmoSpace(space){
  const next=space==='local'||space==='global'?space:(state.gizmoSpace==='global'?'local':'global')
  try{localStorage.setItem('tf-gizmo-space',next)}catch{}
  patch({gizmoSpace:next})
}
export function toggleThree(id){
  const layer=state.p.layers.find(l=>l.id===id)
  if(!layer||layer.locked||!spatial(layer)||layer.type==='camera'||layer.type==='light')return
  pause()
  const flat={...layer,three:false}
  const revealed={...state.revealed},entry={...revealed[id]}
  if(layer.three){
    for(const k of Object.keys(entry))if(!activeTrack(flat,k))delete entry[k]
  }else if(entry.rz)entry.rx=entry.ry=true
  if(Object.keys(entry).length)revealed[id]=entry
  else delete revealed[id]
  const changes={revealed,keyMenu:null}
  if(layer.three&&state.selected===id){
    if(!activeTrack(flat,state.graphProp))changes.graphProp='rz'
    if(!activeTrack(flat,state.exprProp))changes.exprProp='rz'
    if(state.graphAxis===2)changes.graphAxis=0
  }
  edit(p=>{p.layers.find(l=>l.id===id).three=!layer.three},'',layer.three?changes:{
    ...changes,selected:id,tool:'select',showHandles:true,handlesHidden:false,pathView:false,keySel:null
  })
}
export function anchorBox(l){
  if(l.type==='model'){
    const g=modelGeometry(l,l.modelKind==='mesh'?resources.get(l.asset)?.model:null,new Map())
    if(g?.bounds)return g.bounds
  }
  return dimensions(l)
}
export function centerSelection(anchorOnly=false,grid=null,keep=true){
  const s=state
  if(s.home||s.working||s.loading||s.modal)return
  const targets=s.p.layers.filter(l=>s.layerIds.includes(l.id)&&spatial(l)&&l.type!=='camera'&&(!anchorOnly||l.type!=='light'))
  if(!targets.length)return toast('请先选择画面图层或空对象')
  if(targets.some(l=>l.locked))return toast('请先解锁选中的图层')
  pause()
  const result=edit(p=>{
    const byId=new Map(p.layers.map(l=>[l.id,l]))
    const depth=l=>{
      let n=0
      while(l?.parent){l=byId.get(l.parent);n++}
      return n
    }
    const amplitude=amplitudeFor(p,s.frame)
    let changed=false
    try{
      for(const t of targets.sort((a,b)=>depth(a)-depth(b))){
        let command=anchorOnly
        if(grid!=null){
          const item=evaluate(t,s.frame,s.frame,s.p,s.p.layers.indexOf(t)+1)
          const posed=item.type==='model'?{...item,rigSeconds:(s.frame-item.origin)/p.fps}:item
          command={xy:gridPivot(grid,anchorBox(posed)),keep}
        }
        if(centerLayer(p,byId.get(t.id),s.frame,s.auto,command,amplitude))changed=true
      }
    }catch(err){toast(err.message);return false}
    if(!changed)toast(anchorOnly?'锚点已在指定位置':'图层已在画面中心')
    return changed
  },'',{keySel:null})
  if(result&&anchorOnly)toast((targets.length>1?targets.length+' 个图层 · ':'')+'锚点'+anchorNames[grid??4]+(keep?'，当前画面位置不变':'')+(s.auto?'，已打关键帧':''))
}
