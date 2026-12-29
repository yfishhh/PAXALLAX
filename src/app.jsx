import {finishRail} from './cine-panel.jsx'
import {modelCommand,modelScope,modelTip} from './model-keymap.mjs'
import {copyCurve,pasteCurve} from './curve-actions.mjs'
import {runModelKey} from './model-keys.jsx'
import {DepthIcon} from './depth/icon.jsx'
import {captureLayers,planLayerPaste} from './layer-clipboard.mjs'
import {commandFor,hintFor,eventKey} from './keymap.mjs'
import {armShape} from './shape-placement.jsx'
import {openBoard} from './board/open.mjs'
import {Paintbrush as DrawBoard,ScissorsLineDashed as SmartCut} from 'lucide-react'
import React,{useState,useLayoutEffect,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Layers,FolderPlus,FolderOpen,FilePlus,FolderInput,RefreshCcw,Save,SaveAll,Settings2,ChevronDown,Video,Scan,SlidersHorizontal,Type,Shapes,Plus,Undo2,Redo2,Keyboard,Clapperboard,Film,FileMusic,Download,ChevronRight,Import,AudioLines,Mic,Sparkles,Menu,ScanLine,Check,Focus,Ellipsis,PanelsTopLeft,Orbit,BookOpen,LibraryBig,Triangle,Camera,RotateCcw,ArrowDownToLine,MemoryStick,Activity,Palette,Lightbulb,Box} from 'lucide-react'
import {goMarker,applyEffect,timeAction,trimSelected,maximizePane,viewDefaults,centerSelection,focusObserver,requestPrecompose,returnComp,get,patch,useStudio,edit,update,assign,select,selected,addLayer,addNull,splitLayers,addMedia,removeLayer,reorder,duplicate,askReplace,openProject,openFile,save,play,pause,seek,range,ramPreview,undo,canUndo,canRedo,importFiles,modal,mark,init,newRig,recover,toast,revealProps,toggleTracks,openEffectSearch} from './state.mjs'
import {clamp,easePresets} from './math.mjs'
import {shiftLayer,layer,key,toggleKey,value,spatial,visual} from './project.mjs'
import {Home} from './home.jsx'
import {nudgeKeys,clearKeyBuffer,copyKeys,pasteKeys,deleteKeys,selectAllKeys,changeMode,graphFor} from './key-actions.mjs'
import {goHome} from './state.mjs'
import {House,Spline,PanelRightOpen,Columns3} from 'lucide-react'
import {native} from './bridge.mjs'
import {QueueIndicator} from './queue-panel.jsx'
import {ListVideo} from 'lucide-react'
import {runQueueWorker} from './queue-worker.mjs'
import {initTheme} from './prefs.mjs'
import {uiLanguage,setUiLanguage} from './locale/i18n.mjs'
import {ProjectOverview} from './scrub-controls.jsx'
import {Library,LibraryNav} from './library.jsx'
import {LayerTools,enterModels,leaveModels} from './components.jsx'
import {ModelStudio} from './model-studio.jsx'
import {Stage} from './stage.jsx'
import {Timeline,LayerMenu} from './timeline.jsx'
import {Inspector,segment} from './inspector.jsx'
import {leaveFigure} from './figure-tools.mjs'
import {deleteActivePin} from './puppet.jsx'
import {openFolder,ungroup} from './folders.jsx'
import {Dialogs} from './dialogs.jsx'
import {AiPanel} from './ai.jsx'
import {useAi,toggleAiPanel,initAi} from './ai.mjs'
import {Button,TemplateIcon,drag} from './ui.jsx'
import {describeCrash,reportCrash,connectWorkspace,installCrashHandlers} from './crash.mjs'
import './style.css'
import './animation.css'
import {maskTool} from './mask-editor.jsx'
import './masks.css'
import './studio.css'
import './parallax.css'
import './themes.css'
import './obsidian.css'
import './ai.css'
import './track-panel.css'
import './black.css'
import './board/board.css'
import './fx3/directory.css'
import './view-nav.css'
import './speech.css'
import './voice.css'
import './expression-panel.css'
import './physics.css'
import './beat-panel.css'
import './shelf.css'
import './particles.css'
import './grade.css'
import './workbench.css'
import './workspace.css'
import './toolbar.css'
import './media-tools.css'
import './track-studio.css'
import './screen-key.css'
import './review.css'
import './locale/interface.css'
import './depth/studio.css'
import './selection.css'
import './source-picker.css'
import './v31.css'
import './v32.css'
import {toggleReview,exitReview,expandReview,moveReview,cycleComparison,jumpGap} from './review-actions.mjs'
import {Blend as ColorGrade,ScanSearch} from 'lucide-react'

const createNew=()=>askReplace(()=>modal('new'))
const open=()=>askReplace(openFile)
function fileMenu(){
  return [
    ['返回主页',House,'',goHome],
    ['新建项目',FilePlus,'Ctrl N',createNew],
    ['打开工程',FolderOpen,'Ctrl O',open],
    ['保存工程',Save,'Ctrl S',()=>save()],
    ['另存为',SaveAll,'Ctrl Shift S',()=>save(true)],
    ['打包工程…',FolderInput,'',()=>modal('package')],
    ['合成设置',Settings2,'Ctrl K',()=>modal('comp')],
    ['性能分析…',Activity,'',()=>modal('performancePanel')],
    ['预览缓存…',MemoryStick,'',()=>modal('cache')],
    null,
    ['素材库',FolderOpen,'',()=>modal('mediaShelf')],
    ['导入素材',Import,'Ctrl I',()=>importFiles()],
    ['导入 3D 模型…',Box,'',()=>{enterModels();importFiles(null,null,{modelsOnly:true})}],
    ['导入歌词',FileMusic,'',()=>modal('lyrics')],
    ['录制配音',Mic,'',()=>modal('voice')],
    ['智能字幕',AudioLines,'',()=>modal('speech')],
    ['音乐自动踩点',AudioLines,'Shift M',()=>modal('autoBeat')],
    ['节拍与打点',AudioLines,'',()=>modal('beats')],
    ['深度图…',DepthIcon,'',()=>modal('depth')],
    ['调色面板…',ColorGrade,'',()=>modal('grade')],
    ['跟踪与稳定…',ScanSearch,'',()=>modal('track',{mode:'planar'})],
    ['打开画板…',DrawBoard,'',()=>openBoard()],
    ['智能抠图…',SmartCut,'',()=>openBoard('cut')],
    ['力场与碰撞…',ArrowDownToLine,'',()=>modal('newton')],
    ...(native?[['渲染队列',ListVideo,'',()=>modal('renderQueue32')]]:[]),
    ['导出合成',Download,'Ctrl M',()=>modal('export')],
    null,
    ['恢复自动草稿',RotateCcw,'',()=>askReplace(recover)],
    ['偏好设置',Palette,'Ctrl ,',()=>modal('prefs')],
    ['快捷键',Keyboard,'?',()=>modal('help')]
  ]
}
function MenuList({name,items}){
  const ref=useRef(null)
  function close(){patch({menu:null})}
  useEffect(()=>{
    const cb=e=>{if(!e.target.closest('.menuAnchor'))close()}
    document.addEventListener('pointerdown',cb)
    return()=>document.removeEventListener('pointerdown',cb)
  },[])
  function nav(e){
    if(e.key==='Escape'){close();return}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return
    e.stopPropagation();e.preventDefault()
    const all=Array.from(ref.current.querySelectorAll('button'))
    all[(all.indexOf(document.activeElement)+all.length+(e.key==='ArrowDown'?1:-1))%all.length].focus()
  }
  return <div className="menu" ref={ref} role="menu" onKeyDown={nav}>
    {items.map((item,i)=>{
      if(!item)return <hr key={i}/>
      const [label,I,tip,action]=item
      return <button type="button" role="menuitem" key={i} onClick={()=>{close();action()}}><I size={15}/><span>{label}</span><kbd>{hintFor(tip.replaceAll(' ','+')).replaceAll('+',' ')}</kbd></button>
    })}
  </div>
}
function Header(){
  const s=useStudio('shell'),ai=useAi()
  const toggle=name=>patch({menu:s.menu===name?null:name})
  const undoable=canUndo(),redoable=canRedo()
  // Playback and pointer edits update the overview independently.
  return React.useMemo(()=><header>
    <div className="headerProject">
      <Button className="backHome" icon={House} tip="返回主页" onClick={goHome}/>
      <i className="sep"/>
    <div className="brand menuAnchor">
      <button aria-label="工程菜单" className="brandButton" title="工程菜单" onClick={()=>toggle('file')}><TemplateIcon size={23}/><b>PAXALLAX3.2</b><ChevronDown size={13}/></button>
      {s.menu==='file'&&<MenuList items={fileMenu()}/>}
    </div>
    <div className="titleSlot"><span className="headerSlash">/</span><Button tip="合成设置 (Ctrl+K)" className="projectTitle" onClick={()=>modal('comp')}><span translate="no">{s.p.title}</span>{s.dirty&&<i/>}<Settings2 size={13}/></Button><em className="compMeta" aria-hidden="true">{s.p.width}×{s.p.height} · {s.p.fps}FPS</em></div>
    </div>
    <nav className="modeStrip" aria-label="工作视图">
      <button aria-pressed={!s.modeling&&!s.focus&&!s.graph&&s.view==='camera'} onClick={()=>leaveModels({view:'camera',graph:null,focus:false})}><PanelsTopLeft size={19} aria-hidden="true"/><span title="合成">{compactLabel('合成')}</span></button>
      <button aria-pressed={!s.modeling&&!s.focus&&!s.graph&&s.view==='top'} onClick={()=>leaveModels({view:'top',graph:null,focus:false})}><Orbit size={20} aria-hidden="true"/><span>空间</span></button>
      <button aria-pressed={!!s.modeling} onClick={enterModels}><Box size={20} aria-hidden="true"/><span title="建模">{compactLabel('建模')}</span></button>
      <button aria-pressed={s.modal?.type==='grade'} title="调色面板" onClick={()=>modal('grade')}><ColorGrade size={19} aria-hidden="true"/><span title="调色">{compactLabel('调色')}</span></button>
      <button aria-pressed={s.modal?.type==='depth'} title="深度图" onClick={()=>modal('depth')}><DepthIcon size={20} aria-hidden="true"/><span title="深度图">{compactLabel('深度图')}</span></button>
      <button aria-pressed={s.modal?.type==='track'} title="跟踪与稳定" onClick={()=>modal('track',{mode:'planar'})}><ScanSearch size={19} aria-hidden="true"/><span title="跟踪">{compactLabel('跟踪')}</span></button>
      <button aria-pressed={!s.modeling&&!s.focus&&!!s.graph} onClick={()=>{leaveModels({focus:false});graphFor(s.graph)}}><Spline size={19} aria-hidden="true"/><span>曲线</span></button>
      <ProjectOverview/>
      <button aria-pressed={!!s.focus} onClick={()=>leaveModels({focus:!s.focus})}><Focus size={19} aria-hidden="true"/><span>专注</span></button>
    </nav>
    <LayerTools/>
    <div className="headerRight">
      <div className="flex tight history">
        <Button icon={Undo2} disabled={!undoable} tip={s.modeling?modelTip('undo'):'撤销 (Ctrl+Z)'} onClick={()=>undo()}/>
        <Button icon={Redo2} disabled={!redoable} tip={s.modeling?modelTip('redo'):'重做 (Ctrl+Y)'} onClick={()=>undo(true)}/>
      </div><i className="sep"/>
      <Button icon={Sparkles} tip="AI 剪辑助手" active={ai.open} onClick={()=>{if(!s.modal)toggleAiPanel()}}/>
      <Button icon={Palette} tip="偏好设置 (Ctrl+,)" onClick={()=>modal('prefs')}/>
      <Button icon={Keyboard} tip="快捷键 (?)" onClick={()=>modal('help')}/>
      <Button icon={Save} tip={'保存工程 (Ctrl+S)'+(s.autoSaveError?' · 自动保存失败 '+s.autoSaveError:s.backupError?' · 草稿保存失败':s.backupAt&&s.dirty?' · 自动草稿 '+new Date(s.backupAt).toLocaleTimeString():s.autoSavedAt?' · 工程已自动保存 '+new Date(s.autoSavedAt).toLocaleTimeString():'')} disabled={s.saving} onClick={()=>save()}/>
      <QueueIndicator/>
      <Button icon={Download} tip="导出合成 (Ctrl+M)" kind="solid" className="exportBtn" onClick={()=>modal('export')}>导出</Button>
    </div>
  </header>,[s.menu,s.menu==='file'&&s,s.p.title,s.p.width,s.p.height,s.p.fps,s.dirty,
    s.modeling,s.focus,s.graph,s.view,s.modal,undoable,redoable,ai.open,s.backupError,s.backupAt,s.saving,s.autoSavedAt,s.autoSaveError])
}
let clipboard
function shortcuts(e){
  const s=get(),l=selected(s),p=s.p,k=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey
  if(s.modal||s.working||s.loading||document.querySelector('.crashBackdrop'))return
  if(e.defaultPrevented||e.isComposing||e.keyCode===229)return
  if(e.target.closest?.('.shelfPlayer')||k===' '&&e.target.closest?.('.shelfPane button,.shelfTabs button'))return
  const hotkey=eventKey(e)
  if(hotkey==='F1'||hotkey==='Shift+/'&&!e.target.matches('input,textarea,select,[contenteditable=true]')){
    e.preventDefault();modal('help');return
  }
  // Non-text widgets can retain focus after picking a color or navigating
  // a list. Only the modeling history commands pass through these widgets.
  // Keep native undo in renames, numeric drafts, search and prompt text.
  const modelKey=s.modeling?modelCommand(hotkey,modelScope(s)):null
  const historyControl=(modelKey==='undo'||modelKey==='redo')&&
    e.target.matches('.modelStudio :is(select,input[type="color"],input[type="checkbox"],input[type="radio"])')
  if(e.target.matches('input.p32Slider')&&!ctrl&&!e.altKey&&/^(arrow(left|right|up|down)|home|end|pageup|pagedown)$/.test(k))return
  if(!historyControl&&e.target.matches('input:not([type="range"]),textarea,select,[contenteditable=true]')){
    if(k==='escape'||(k==='enter'&&!e.target.matches('textarea')))e.target.blur()
    return
  }
  if(k==='escape'&&s.curvePanel&&!s.keyMenu){e.preventDefault();patch({curvePanel:false});return}
  if(k==='escape'&&s.reviewPopup){e.preventDefault();patch({reviewPopup:false});return}
  if(k==='escape'&&s.figure&&!s.modal&&!s.menu&&!s.layerMenu&&!s.keyMenu){
    e.preventDefault()
    if(s.figBox)patch({figBox:''})
    else leaveFigure()
    return
  }
  if(k==='escape'&&s.railEdit&&!s.modal&&!s.menu&&!s.layerMenu&&!s.keyMenu){e.preventDefault();finishRail();return}
  if(k==='escape'&&s.review&&!s.menu&&!s.layerMenu&&!s.keyMenu){e.preventDefault();exitReview();return}
  if(k==='escape'&&s.reviewSelection&&!s.menu&&!s.layerMenu&&!s.keyMenu){e.preventDefault();patch({reviewSelection:null});return}
  if(s.tool==='placeShape'&&k==='escape'&&!s.menu){e.preventDefault();patch({tool:'select'});return}
  if(e.target.matches('summary')&&!ctrl&&!e.altKey&&(k==='enter'||k===' '))return
  if(e.target.matches('button')&&!e.altKey&&k==='enter')return
  if(hotkey==='Ctrl+Alt+0'){e.preventDefault();if(!e.repeat)patch({layoutReset:Date.now()});return}
  if(hotkey==='Ctrl+,'){e.preventDefault();modal('prefs');return}
  const command=s.modeling?modelKey:commandFor(e)
  if(s.home){
    if(command==='new'||command==='open'){e.preventDefault();if(!e.repeat)(command==='open'?open:createNew)()}
    return
  }
  if(s.modeling){
    if(k==='escape'){e.preventDefault();leaveModels();return}
    if(!command||document.querySelector('dialog[open]'))return
    if(runModelKey(command,e.repeat)){e.preventDefault();return}
    // A Delete in pose mode should never delete the rig itself.
    if(command==='remove'&&(l?.type!=='model'||['pose','fracture'].includes(modelScope(s))&&!s.keySelection.length)){e.preventDefault();return}
    if(command==='paste'&&clipboard?.layers.some(a=>a.type!=='model'))return
  }
  if(!s.modeling&&s.viewLayout!=='1'&&((!ctrl&&e.altKey&&k==='enter')||(s.maxPane&&k==='escape'&&!s.menu))){
    e.preventDefault();if(!e.repeat)maximizePane();return
  }
  if(k==='escape'){patch({layerMenu:null,menu:null,focus:false,keySel:null,keyMenu:null,graph:null,tool:'select'});return}
  const remove=()=>s.keySelection.length?deleteKeys():s.tool==='puppet'?deleteActivePin():removeLayer()
  function copy(){
    if(copyKeys()){clipboard=null;return}
    if(!l)return
    clearKeyBuffer()
    clipboard=captureLayers(s)
    if(clipboard)toast('已复制图层'+(clipboard.layers.length>1?' × '+clipboard.layers.length:''))
  }
  function paste(){
    if(pasteKeys()||!clipboard)return
    let plan
    try{plan=planLayerPaste(clipboard,s)}catch(e){toast(e.message);return}
    pause()
    edit(doc=>{
      doc.layers.unshift(...plan.copies)
      doc.frames=plan.frames
      if(plan.extra)Object.assign(doc,plan.extra)
    },'',plan.selection,new Map())
  }
  function jump(d){
    if(!l)return
    const a=Object.values(l.k).flat().map(k=>k.f).filter(f=>d*(f-s.frame)>0)
    if(a.length)seek(d<0?Math.max(...a):Math.min(...a))
  }
  const actions={
    new:createNew,open,save:()=>save(false),saveAs:()=>save(true),import:()=>importFiles(),settings:()=>modal('comp'),export:()=>modal('export'),
    paint:()=>openBoard(),captions:()=>modal('speech'),voice:()=>modal('voice'),cache:()=>modal('cache'),
    play,preview:()=>ramPreview(),review:toggleReview,reviewMore:expandReview,reviewCompare:cycleComparison,
    reviewPrevious:()=>moveReview(-1),reviewNext:()=>moveReview(1),reviewGap:jumpGap,
    prev:()=>seek(s.frame-1),next:()=>seek(s.frame+1),backTen:()=>seek(s.frame-10),aheadTen:()=>seek(s.frame+10),
    start:()=>seek(range()[0]),end:()=>seek(range()[1]-1),mark:()=>mark(),
    autoBeat:()=>modal('autoBeat'),prevMark:()=>goMarker(-1),nextMark:()=>goMarker(1),
    in:()=>patch({workStart:s.frame,workEnd:s.workEnd<=s.frame?null:s.workEnd}),out:()=>patch({workEnd:s.frame+1,workStart:Math.min(s.workStart,s.frame)}),
    add:()=>{pause();patch({menu:'layer',focus:false})},shape:()=>armShape(),text:()=>addLayer('text'),null:addNull,adjust:()=>addLayer('adjust'),
    camera:()=>modal('camera'),model:enterModels,light:()=>addLayer('light'),
    find:()=>{if(!s.modeling)modal('findLayer')},findFx:openEffectSearch,
    duplicate:()=>duplicate(),split:()=>splitLayers(),nest:requestPrecompose,group:()=>openFolder(),ungroup:()=>ungroup(),
    parent:()=>{if(s.trail.length)returnComp()},
    toStart:()=>{if(l)update(t=>shiftLayer(t,clamp(s.frame-l.start,-l.start,Math.max(-l.start,p.frames-l.end))))},
    toEnd:()=>{if(l)update(t=>shiftLayer(t,clamp(s.frame+1-l.end,-l.start,Math.max(-l.start,p.frames-l.end))))},
    trimStart:()=>trimSelected('start'),trimEnd:()=>trimSelected('end'),centerLayer:()=>centerSelection(false),centerAnchor:()=>centerSelection(true),
    reverse:()=>timeAction('reverse'),retime:()=>timeAction('toggle'),stepTime:()=>applyEffect('stepTime'),
    blur:()=>{if(!l||l.locked||!visual(l))return toast('请先选择可加运动模糊的图层');edit((p,item)=>{item.motionBlur=item.motionBlur!==true})},
    position:()=>revealProps('position'),rotation:()=>revealProps('rotation'),scale:()=>revealProps('scale'),opacity:()=>revealProps('opacity'),anchor:()=>revealProps('anchor'),
    expand:()=>toggleTracks(),
    priorKey:()=>jump(-1),nextKey:()=>jump(1),
    ease:()=>{if(!s.keySelection.length&&l){const {prop,a}=segment(s,l);if(prop)patch({keySel:{id:l.id,prop,f:a.f}})}changeMode('ease')},
    graph:()=>s.graph?patch({graph:null}):graphFor(),
    curvePanel:()=>patch({curvePanel:!s.curvePanel}),copyCurve,pasteCurve:()=>pasteCurve(),
    earlier:()=>nudgeKeys(-1),later:()=>nudgeKeys(1),earlierTen:()=>nudgeKeys(-10),laterTen:()=>nudgeKeys(10),
    select:()=>patch({tool:'select',pathView:false,showHandles:true,handlesHidden:false}),hand:()=>patch({tool:'hand'}),orbit:()=>patch({tool:'orbit',view:'camera'}),
    gizmo:()=>{
      if(!l?.three)return toast('请选择一个开启 3D 的图层')
      const modes=['all','move','rotate']
      if(s.view!=='top'&&!['camera','light'].includes(l.type))modes.push('scale')
      patch({gizmoMode:modes[(modes.indexOf(s.gizmoMode||'all')+1)%modes.length],tool:'select',showHandles:true,pathView:false})
    },
    pen:()=>maskTool('maskPen'),mask:()=>maskTool(s.tool==='maskRect'?'maskOval':'maskRect'),
    snap:()=>patch({snap:!s.snap}),handles:()=>patch({showHandles:!s.showHandles,handlesHidden:s.showHandles}),
    focus:()=>focusObserver(s.view,false),solo:()=>patch({focus:!s.focus}),
    zoomIn:()=>patch({tlZoom:Math.min(1024,s.tlZoom*1.4)}),zoomOut:()=>patch({tlZoom:Math.max(1,s.tlZoom/1.4)}),
    undo:()=>undo(false),redo:()=>undo(true),copy,paste,all:selectAllKeys,remove
  }
  if(!Object.hasOwn(actions,command))return
  e.preventDefault()
  if(!e.repeat||['prev','next','backTen','aheadTen','earlier','later','earlierTen','laterTen','zoomIn','zoomOut'].includes(command))actions[command]()
}
function lastLayout(){
  let prior={}
  try{prior=JSON.parse(localStorage.getItem('pax-workspace')||'{}')||{}}catch{}
  return {
    height:clamp(+prior.height||27,21,62),label:prior.label?clamp(+prior.label||320,244,620):null,width:prior.width?clamp(+prior.width||320,246,468):null,
    right:prior.right?clamp(+prior.right||310,256,440):null,paired:prior.paired!==false,
    ratio:clamp(+prior.ratio||46,24,76),mode:['lib','insp'].includes(prior.mode)?prior.mode:'split'
  }
}
// Drag handles and timelines cancel the browser's default focus change.
// Commit through the control's own blur handler before the new gesture runs.
function releaseTextFocus(e){
  const node=document.activeElement
  if(!node?.matches('textarea,input[type=text],input:not([type]),input[type=search],input[type=number],input[type=url],input[type=email],input[type=password],input[type=tel],[contenteditable=true]'))return
  if(e.composedPath().includes(node))return
  node.blur()
}
import {enterWorkspace} from './workspace-layout.mjs'
function App(){
  const s=useStudio('layout'),[prefs]=useState(lastLayout)
  // Start counting frames after React actually committed the first screen.
  useLayoutEffect(()=>{
    if(!window.chrome?.webview)return
    let id=requestAnimationFrame(()=>{
      id=requestAnimationFrame(()=>window.chrome.webview.postMessage({cmd:'firstPaint'}))
    })
    return ()=>cancelAnimationFrame(id)
  },[])
  useEffect(()=>{
    window.addEventListener('pointerdown',releaseTextFocus,true)
    return()=>window.removeEventListener('pointerdown',releaseTextFocus,true)
  },[])
  const [labelWidth,setLabelWidth]=useState(prefs.label)
  const [win,resizeWin]=useState(window.innerWidth),[paired,pair]=useState(prefs.paired),[rightW,resizeRight]=useState(prefs.right)
  useEffect(()=>{
    const check=()=>resizeWin(window.innerWidth)
    window.addEventListener('resize',check)
    return()=>window.removeEventListener('resize',check)
  },[])
  const [height,setH]=useState(prefs.height),[towerW,setTowerW]=useState(prefs.width),[towerSplit,setTowerSplit]=useState(prefs.ratio),[towerMode,setTowerMode]=useState(prefs.mode)
  const editing=!s.home
  const canPair=win>=1280,dual=editing&&!s.modeling&&!s.focus&&canPair&&paired&&towerMode==='split'
  const desiredLeft=win<=1040?254:win<=1180?266:win<=1220?282:clamp(win*.205,284,336)
  const left=clamp(towerW||desiredLeft,246,Math.min(468,win*.42,dual?win-907:win))
  const right=clamp(rightW||win*.212,256,Math.min(440,Math.max(256,win-left-650)))
  useEffect(()=>{
    const save=()=>{try{localStorage.setItem('pax-workspace',JSON.stringify({height,label:labelWidth,width:towerW,ratio:towerSplit,mode:towerMode,paired,right:rightW}))}catch{}}
    const id=setTimeout(save,180)
    window.addEventListener('pagehide',save)
    return ()=>{clearTimeout(id);window.removeEventListener('pagehide',save)}
  },[height,labelWidth,towerW,towerSplit,towerMode,paired,rightW])
  useEffect(()=>{
    if(!s.layoutReset)return
    setH(27);setLabelWidth(null);setTowerW(null);setTowerSplit(46);setTowerMode('split');resizeRight(null);pair(true)
    patch({layoutReset:0,focus:false,...viewDefaults(),tlZoom:1,trackH:32})
    toast('工作区布局已复位')
  },[s.layoutReset])
  const app=useRef(),prevNav=useRef({tab:s.tab,inspect:s.inspect})
  useLayoutEffect(()=>{if(editing&&!s.modeling)return enterWorkspace(app.current)},[editing,s.modeling])
  useEffect(()=>{
    const key=e=>shortcuts(e)
    window.addEventListener('keydown',key)
    const blur=()=>{if(!get().working)pause()}
    window.addEventListener('blur',blur)
    return()=>{window.removeEventListener('keydown',key);window.removeEventListener('blur',blur)}
  },[])
  useEffect(()=>{
    const prev=prevNav.current
    if(s.tab!==prev.tab&&towerMode==='insp')setTowerMode('split')
    else if(s.inspect!==prev.inspect&&towerMode==='lib')setTowerMode('split')
    prevNav.current={tab:s.tab,inspect:s.inspect}
  },[s.tab,s.inspect,towerMode])
  function resizeTower(e){
    const base=app.current.querySelector('.commandTower').getBoundingClientRect().width
    drag(e,dx=>setTowerW(clamp(base+dx,246,Math.min(window.innerWidth*.42,468))))
  }
  function resizeProps(e){
    const base=app.current.querySelector('.inspector').offsetWidth
    drag(e,dx=>resizeRight(clamp(base-dx,256,Math.min(440,Math.max(256,win-left-650)))))
  }
  function resizeTowerDeck(e){
    const tower=app.current.querySelector('.commandTower'),h=tower.clientHeight
    const start=tower.querySelector('.inspector').offsetHeight
    drag(e,(_,dy)=>setTowerSplit(clamp((start-dy)*100/Math.max(220,h),24,76)),null,'ns-resize')
  }
  function stepDivider(e,horizontal){
    const a=horizontal?['ArrowUp','ArrowDown']:['ArrowRight','ArrowLeft']
    if(!a.includes(e.key)&&!['Home','Enter'].includes(e.key))return
    e.preventDefault();e.stopPropagation()
    const direction=e.key===a[0]?1:e.key===a[1]?-1:0
    if(horizontal)setTowerSplit(direction?clamp(towerSplit+direction*3,24,76):46)
    else setTowerW(direction?clamp(app.current.querySelector('.commandTower').offsetWidth+direction*12,246,Math.min(window.innerWidth*.42,468)):null)
  }
  const voice=s.modal?.type==='voice'
  const layout=dual?'wide':towerMode
  const setLayout=id=>{
    if(id==='wide'||id==='split'){
      pair(id==='wide');setTowerMode('split')
    }else setTowerMode(id)
  }
  return <div className={'appShell '+(editing?'editing':'atHome')+(s.focus?' focusMode':'')+(s.modeling?' modelingMode':'')+(dual?' dualDock':'')} ref={app} style={{'--timelineH':height+'vh','--towerW':editing?(voice&&!dual?Math.max(left,308):left)+'px':undefined,'--propertyW':(voice?Math.max(right,308):right)+'px','--towerSplit':towerSplit+'%'}}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!s.modal&&e.dataTransfer.files.length)importFiles(e.dataTransfer.files)}}>
    {s.home?<Home s={s}/>:<><Header/>
    {s.modeling?<ModelStudio/>:<div className="upper directorDeck">
      <div className={'commandTower mode-'+layout} role="region" aria-label="工作面板">
        <div className="towerHead">
          <LibraryNav hidden={towerMode==='insp'} reveal={()=>{if(towerMode==='insp')setTowerMode('split')}}/>
          <div className="towerModes" role="group" aria-label="工作面板布局">
            {canPair&&<button type="button" title="左右分栏，素材在左、属性在右" aria-label="左右分栏，素材在左、属性在右" aria-pressed={dual} onClick={()=>setLayout('wide')}><Columns3 size={16}/></button>}
            {[['lib','仅显示素材、预设与特效'],['split','上下同时显示资源库和图层属性'],['insp','仅显示图层属性与表达式']].map(([id,title])=>
              <button key={id} type="button" aria-label={title} aria-pressed={layout===id} title={title} onClick={()=>setLayout(id)}>
                <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
                  <rect x="1.75" y="2.25" width="14.5" height="13.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.25"/>
                  <rect x="4" y="4.5" width="10" height="3.6" rx=".65" fill="currentColor" opacity={id==='insp'?.18:1}/>
                  <rect x="4" y="9.9" width="10" height="3.6" rx=".65" fill="currentColor" opacity={id==='lib'?.18:1}/>
                </svg>
              </button>)}
          </div>
        </div>
        <Library/>
        <div className="divider horiz towerDiv" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="资源库与图层属性的分栏高度" aria-valuemin={24} aria-valuemax={76} aria-valuenow={Math.round(100-towerSplit)} title="拖动调整分栏高度，双击复位" onKeyDown={e=>stepDivider(e,true)} onDoubleClick={()=>setTowerSplit(46)} onPointerDown={resizeTowerDeck}/>
        <Inspector deck={{expanded:towerMode==='insp',toggle:()=>setTowerMode(towerMode==='insp'?'split':'insp')}}/>
      </div>
      <div className="divider col towerColDiv" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="工作面板宽度" aria-valuemin={246} aria-valuemax={468} aria-valuenow={Math.round(left)} title="拖动调整面板宽度，双击复位" onKeyDown={e=>stepDivider(e,false)} onPointerDown={resizeTower} onDoubleClick={()=>setTowerW(null)}/>
      <div className="directorWing">
        <div className="theaterBay">
          <Stage/>
        </div>
        <div className="divider horiz wingDiv" role="separator" tabIndex={0} aria-orientation="horizontal" aria-label="时间轴高度"
          aria-valuemin={21} aria-valuemax={62} aria-valuenow={Math.round(height)} title="拖动调整时间轴高度，双击复位"
          onKeyDown={e=>{
            if(!['ArrowUp','ArrowDown','Home','Enter'].includes(e.key))return
            e.stopPropagation();e.preventDefault()
            setH(e.key.startsWith('Arrow')?clamp(height+(e.key==='ArrowUp'?3:-3),21,62):27)
          }} onDoubleClick={()=>setH(27)} onPointerDown={e=>drag(e,(_,dy)=>setH(clamp(height-dy*100/window.innerHeight,21,62)),null,'ns-resize')}/>
        <Timeline labelWidth={labelWidth} setLabelWidth={setLabelWidth}/>
      </div>
      {dual&&<div className="divider col propsDiv" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="图层属性宽度"
        aria-valuemin={256} aria-valuemax={Math.min(440,Math.max(256,win-left-650))} aria-valuenow={Math.round(right)} title="拖动调整属性面板宽度，双击复位"
        onPointerDown={resizeProps} onDoubleClick={()=>resizeRight(null)} onKeyDown={e=>{
          if(!['ArrowLeft','ArrowRight','Home','Enter'].includes(e.key))return
          e.stopPropagation();e.preventDefault()
          resizeRight(e.key.startsWith('Arrow')?clamp(right+(e.key==='ArrowLeft'?12:-12),256,Math.min(440,Math.max(256,win-left-650))):null)
        }}/>} 
    </div>}
    <AiPanel/>
    </>}
    {s.layerMenu&&<LayerMenu s={s}/>}
    <Dialogs/>
    <div className={'toast '+((s.notice||s.busy)&&!s.modal?'show':'')} role="status">{s.busy||s.notice}{s.busy&&s.cancelRead&&<button type="button" className="cancelRead" onClick={s.cancelRead}>取消导入</button>}</div>
  </div>
}
class Guard extends React.Component{
  constructor(props){super(props);this.state={error:null};this.retry=()=>this.setState({error:null})}
  static getDerivedStateFromError(error){return {error}}
  componentDidCatch(error,detail){
    console.error(error,detail)
    const info=describeCrash(error,'界面渲染错误',detail?.componentStack||'')
    const now=Date.now(),again=this.lastFailure&&now-this.lastFailure<8000
    this.lastFailure=now
    const recover=()=>{undo();this.retry()}
    reportCrash(info,{onClose:again?undefined:this.retry,closeText:again?'暂停编辑':'重试',actions:canUndo()?[['撤销上一步',recover]]:[]})
  }
  render(){
    if(!this.state.error)return this.props.children
    return <div className="guardRecovery"><h2>编辑器已暂停</h2>
      <button type="button" className="btn solid" onClick={this.retry}>重新打开编辑器</button>
      <button type="button" className="btn" onClick={()=>reportCrash({kind:'界面渲染错误',error:this.state.error},{onClose:this.retry})}>查看错误</button>
    </div>
  }
}
if(native&&window.__paxRenderJob){
  runQueueWorker()
}else{
connectWorkspace(()=>{
  try{pause()}catch{}
  const s=get()
  return s.home?null:{doc:s.doc,dirty:s.dirty,working:s.working}
})
installCrashHandlers()
setUiLanguage(uiLanguage(),false)
initTheme()
const root=createRoot(document.getElementById('root'))
root.render(<Guard><App/></Guard>)
init()
initAi()
if(TESTING){
  Promise.all([import('./state.mjs'),import('./locale/i18n.mjs'),import('./motion-fields.mjs'),import('./export.mjs'),import('./bridge.mjs'),import('./media.mjs'),import('./catalog.mjs'),import('./project.mjs'),import('./keyframes.mjs'),import('./key-actions.mjs'),import('./mask-path.mjs'),import('./transform.mjs'),import('./expressions.mjs'),import('./frame-cache.mjs'),import('./crash.mjs'),import('./tracking.mjs'),import('./rig.mjs'),import('./rig-edit.mjs'),import('./plate-clock.mjs'),import('./captions.mjs'),import('./anchor-lock.mjs'),import('./stabilizer-recipe.mjs'),import('./model-geometry.mjs'),import('./model-export.mjs'),import('./recovery.mjs'),import('./models.mjs'),import('./ai.mjs'),import('./ai-tools.mjs'),import('./tripo.mjs'),import('./ai-mcp.mjs'),import('./ai-api.mjs'),import('./review-actions.mjs'),import('./review-range.mjs'),import('./renderer.mjs'),import('./dx/command-device.mjs'),import('./dx/frame-port.mjs'),import('./fx3/proof-queue.mjs'),import('./grade.mjs'),import('./testing31.mjs'),import('./testing32.mjs')]).then(modules=>window.testStudio=Object.assign({},...modules))
}
}
