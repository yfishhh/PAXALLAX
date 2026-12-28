import {tr} from '../locale/i18n.mjs'
import React,{useState,useEffect,useLayoutEffect,useRef,useMemo} from 'react'
import {Undo2,Redo2,Check,X,Brush,ScanLine,ImageDown,AlertTriangle,EyeOff,PenLine,BookOpen} from 'lucide-react'
import {Button} from '../ui.jsx'
import {native,call,download,projectBudget} from '../bridge.mjs'
import {patch,addLayer,edit,get,toast,seek,update} from '../state.mjs'
import {clamp} from '../math.mjs'
import {layer} from '../project.mjs'
import {createBoard,stamp,matteAt,pack,unpack,base64,validateBoard} from './data.mjs'
import {brushes,renderPage,surface,fromAlpha} from './ink.mjs'
import {makeMedia,pixels,analyzer,hintPoints,localSelect,trace} from './session.mjs'
import {bounds,paintMask,colorRegion} from './mask.mjs'
import {rectangle} from './subject.mjs'
import {attachEdge,guidance} from './edge.mjs'
import {paintView} from './preview.mjs'
import {Rail,PaintOptions,Sheets,FrameBar,CutOptions,TrackOptions} from './tools.jsx'
import {Terrain} from './viewport.jsx'

function useHistory(initial){
  const [book,put]=useState(initial)
  const history=useRef({past:[],next:[],last:0,name:'',current:initial})
  function change(b,group=''){
    const h=history.current
    if(h.current===b)return
    const time=Date.now()
    if(!group||h.name!==group||time-h.last>650){
      h.past.push(h.current)
      if(h.past.length>95)h.past.shift()
    }
    h.next=[];h.name=group;h.last=time;h.current=b;put(b)
  }
  function undo(redo=false){
    const h=history.current,from=redo?h.next:h.past,to=redo?h.past:h.next
    if(!from.length)return
    h.name=''
    to.push(h.current);h.current=from.pop();put(h.current)
  }
  return {book,change,undo,back:history.current.past.length>0,forward:history.current.next.length>0}
}
const inkDefaults={brush:'ink',color:'#ffffff',opacity:100,size:10,hard:100,smooth:38,pressure:true,solid:false,tolerance:16,merged:false,connected:true}
const matDefaults={size:22,tolerance:17,connected:true}
export function BoardDialog({s,m}){
  const [model]=useState(()=>{
    const p=s.p,old=p.layers.find(q=>q.id===m.layerId)
    const l=old||layer(p,'shape',s.frame,{name:tr('手绘'),w:p.width,h:p.height,board:createBoard(p.width,p.height,true)})
    const asset=p.assets.find(a=>a.id===l.asset)
    const b=l.board||createBoard(Math.round(asset?.width||l.w),Math.round(asset?.height||l.h))
    const start=Math.max(0,l.start),end=Math.min(p.frames,l.end)-1
    return {p,l,b,old,start,end,initial:clamp(Math.round(s.frame),start,end)}
  })
  const {p,l,b,old,start,end,initial}=model
  const {book,change,undo,back,forward}=useHistory(b),mat=book.cut,{w,h}=mat
  const [selected,choose]=useState(book.paper.at(-1).id)
  const active=book.paper.find(q=>q.id===selected)||book.paper.at(-1)
  const [frame,move]=useState(initial),[readyAt,settled]=useState(-1),[image,setImage]=useState(null)
  const [mode,switchMode]=useState(m.mode),cut=mode==='cut'
  const [tool,selectTool]=useState(cut?'auto':'brush'),[scene,setScene]=useState(cut?'overlay':'result')
  const [cfg,setCfg]=useState(inkDefaults),[maskCfg,setMaskCfg]=useState(matDefaults)
  const [swatches,store]=useState([]),[once,setOnce]=useState(false),[onion,setOnion]=useState(false),[solo,setSolo]=useState(false)
  const [background,setBackground]=useState(b.blank?'gray':'check'),[space,pan]=useState(false),[raw,setRaw]=useState(false)
  const [note,say]=useState(''),[failure,warn]=useState(''),[ask,confirm]=useState(false),[task,work]=useState(''),[playing,play]=useState(false)
  const [variants,setVariants]=useState([]),[copied,copyLines]=useState(null),[held,holdMap]=useState(null)
  const [manual,setManual]=useState(!native),[preview,setPreview]=useState(null)
  const [prefs,setPrefs]=useState({level:1,detail:84,interval:1,first:start,last:end})
  const [keys,showKeys]=useState(false)
  const api=useRef({}),mini=useRef(null),reader=useRef(null),process=useRef(null),controller=useRef(null)
  const stopped=useRef(false),timeline=useRef(0),loop=useRef(0)
  api.current.mini=mini
  const size=stamp(p,l,frame),key=stamp(p,l,frame,true)
  const record=mat.frames[key],heldFrame=matteAt(mat,key,true)
  const clearMap=useMemo(()=>pack(new Uint8Array(w*h)),[w,h])
  const visible=heldFrame?.map&&heldFrame.map!==clearMap?heldFrame:null
  const busy=!!task,ready=readyAt===frame||task==='track'
  const dirty=book!==b
  const tune=updates=>setCfg(c=>({...c,...updates}))
  const tuneMask=updates=>setMaskCfg(c=>({...c,...updates}))
  const adjust=updates=>setPrefs(c=>({...c,...updates}))
  const setCut=(data,group)=>change({...book,cut:{...mat,...data}},group)
  const flags=useMemo(()=>{
    const items=Object.values(mat.frames)
    const check=[]
    if(items.some(t=>t.check))for(let i=start;i<=end;i++)if(mat.frames[stamp(p,l,i,true)]?.check)check.push(i)
    return {manual:items.filter(q=>q.manual).length,check,auto:items.filter(q=>!q.manual).length}
  },[mat.frames,p,l,start,end])
  const status=record&&!visible?'空白帧':record?.manual?'手动帧':record?.check?'建议复核':record?'跟踪帧':visible?'沿用最近选区':'未选取'
  useEffect(()=>{
    stopped.current=false
    reader.current=makeMedia(p,l);process.current=analyzer()
    return()=>{stopped.current=true;controller.current?.abort();reader.current.dispose();process.current.abort();clearTimeout(loop.current)}
  },[])
  useEffect(()=>{
    if(task==='track')return
    let live=true
    const begin=performance.now()
    reader.current.read(frame).then(cv=>{
      if(!live||!cv)return
      setImage(cv);settled(frame)
      if(playing)loop.current=setTimeout(()=>{if(live)move(f=>f>=end?start:f+1)},Math.max(0,1000/p.fps-(performance.now()-begin)))
    }).catch(e=>{if(live){play(false);warn(e.message)}})
    return()=>{live=false;clearTimeout(loop.current)}
  },[frame,playing,task==='track'])
  function clear(){say('');warn('');setVariants([])}
  function go(f){
    if(busy)return
    play(false);clear();move(clamp(Math.round(f),start,end))
  }
  function toggle(){if(!busy){clear();play(v=>!v)}}
  function switchTo(k){
    if(busy||k===mode||k==='cut'&&book.blank)return
    play(false);clear();setRaw(false);pan(false);setSolo(false)
    switchMode(k);setScene(k==='cut'?'overlay':'result');selectTool(k==='cut'?'auto':'brush')
  }
  function pick(k){
    if(busy)return
    play(false);warn('');say('')
    if(!cut&&k==='erase')tune({size:42,hard:94,opacity:100})
    if(!cut&&k==='brush'&&tool==='erase')selectBrush(cfg.brush)
    selectTool(k)
  }
  function selectBrush(k){
    const brush=brushes.find(q=>q[0]===k)
    if(!brush)return
    tune({size:brush[2],opacity:brush[3],hard:brush[4],brush:k==='erase'?cfg.brush:k})
    selectTool(k==='erase'?k:'brush')
  }
  function pop(redo=false){if(!busy){play(false);clear();undo(redo)}}
  function writeLines(lines){
    if(active.locked)return warn('当前绘画层已锁定。点图层右侧的锁解锁。')
    if(!active.visible)return warn('当前绘画层已隐藏。点图层左侧的眼睛显示。')
    change({...book,inkOn:true,paper:book.paper.map(q=>q.id===active.id?{...q,lines:[...q.lines,...lines]}:q)})
  }
  function paint(op){
    const {pts,mode,cfg:c}=op
    if(mode==='pipette'){
      const cv=api.current.canvas
      const d=cv.getContext('2d').getImageData(clamp(Math.floor(pts[0][0]*cv.width/book.w),0,cv.width-1),clamp(Math.floor(pts[0][1]*cv.height/book.h),0,cv.height-1),1,1).data
      if(!d[3])return warn('取样点透明，请在可见像素上取色。')
      const color='#'+Array.from(d.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('')
      tune({color});store([color,...swatches.filter(v=>v!==color)].slice(0,8));return
    }
    const line={...c,mode,pts}
    if(l.type==='video')line.ref=size
    if(once)line.at=size
    if(mode==='bucket'){
      const cv=api.current.canvas,mw=cv.width,mh=cv.height
      const source=cfg.merged?cv:renderPage(active,size,book.w,book.h,mw,mh,mat)
      const data=source.getContext('2d',{willReadFrequently:true}).getImageData(0,0,mw,mh).data
      const area=colorRegion(data,mw,mh,pts[0][0]*mw/book.w,pts[0][1]*mh/book.h,cfg.tolerance,true)
      Object.assign(line,{mw,mh,area:pack(area)})
    }
    writeLines([line])
    if(mode!=='erase')store([c.color,...swatches.filter(v=>v!==c.color)].slice(0,8))
  }
  function saveMask(map,cues=[],data={},group=''){
    const entry={manual:true,map,cues,...(record?.track?{track:record.track}:{}),...data}
    setCut({enabled:true,frames:{...mat.frames,[key]:entry}},group)
  }
  async function auto(points,retain,box=false){
    if(box&&(points.length<2||Math.min(...[0,1].map(j=>Math.abs(points[1][j]-points[0][j])))<3))return warn('拖出一个方框，把整个主体包括进去。')
    const seed=record?.cues?.length?record.cues:!retain&&visible?.map?guidance(unpack(visible.map,w,h),w,h):[]
    const cues=box?rectangle(points,w,h):hintPoints(points,w,h,retain?1:0,seed.filter(q=>q[2]<2))
    if(!cues.some(q=>q[2]===1)){
      if(!visible)return warn('先用智能保留在主体上点一下。')
      return saveMask(paintManual(points,false))
    }
    work('infer')
    try{
      const usePrev=!box&&visible?.map&&!record?.cues?.length
      const previous=usePrev?unpack(visible.map,w,h):null
      const variants=await process.current.subject(image,key,mat,cues,prefs.detail*.01)
      if(stopped.current)return
      const result=variants.map(q=>{
        const data=unpack(q.map,w,h)
        if(previous){
          for(let i=0;i<data.length;i++)data[i]=retain?Math.max(data[i],previous[i]):Math.min(data[i],previous[i])
        }
        const cv=surface(94,64)
        const g=cv.getContext('2d');g.drawImage(fromAlpha(data,w,h),0,0,94,64)
        return {...q,map:pack(data),cues,url:cv.toDataURL()}
      })
      setVariants(result);saveMask(result[0].map,cues,{variant:0},'pick'+key+Date.now())
      say('已选取主体。切换候选，或用补回和擦除修边。')
    }catch(e){
      if(e.name==='AbortError'||stopped.current)return
      if(box){
        const [,[a,b],[c,d]]=cues
        const rect=[[a,b,1],[c,b,1],[c,d,1],[a,d,1],[a,b,1]]
        saveMask(pack(paintMask(new Uint8Array(w*h),w,h,rect,1,255,'lasso')))
        return warn('智能选区暂不可用，已保留矩形区域。用补回或擦除修整边缘。')
      }
      const data=localSelect(pixels(image,w,h),mat,visible,points,retain,maskCfg.tolerance,maskCfg.connected)
      saveMask(data);setManual(true);warn('智能选区暂不可用，已按颜色选取。可撤销后重新选择。')
    }finally{if(!stopped.current)work('')}
  }
  function paintManual(points,retain,shape='draw'){
    const old=unpack(visible?.map,w,h)
    return pack(paintMask(old,w,h,points,maskCfg.size*.5*w/book.w,retain?255:0,shape))
  }
  function stroke(op){
    if(busy||!ready||!image||raw||playing)return
    clear()
    if(!cut)return paint(op)
    const points=op.pts.map(([x,y,v])=>[x*w/book.w,y*h/book.h,v]),retain=!op.erase
    if(op.mode==='region')return auto(points,true,true)
    if(op.mode==='auto'||op.mode==='minus'||op.mode==='color'){
      if(!manual&&op.mode!=='color')return auto(points,retain)
      if(!retain&&!visible)return warn('请先选择要保留的部分。')
      saveMask(localSelect(pixels(image,w,h),mat,visible,points,retain,maskCfg.tolerance,maskCfg.connected))
    }else saveMask(paintManual(points,retain,op.mode))
  }
  function clearFrame(){
    clear();const frames={...mat.frames};delete frames[key];setCut({frames})
  }
  function resetSelection(){
    clear();saveMask(clearMap);pick('auto')
  }
  function improve(){
    if(!visible||!image)return
    clear()
    const current=unpack(visible.map,w,h)
    saveMask(pack(attachEdge(pixels(image,w,h),current,w,h,Math.max(2,Math.round(w/140)),prefs.detail*.01)))
  }
  function jump(dir){
    const list=flags.check.slice()
    if(dir<0)list.reverse()
    if(list.length)go(list.find(i=>(i-frame)*dir>0)??list[0])
  }
  async function track(direction){
    if(!ready||busy||playing||!visible)return
    play(false);clear()
    const job=controller.current=new AbortController()
    work('track')
    try{
      const results=await trace({p,l,start:frame,first:prefs.first,last:prefs.last,direction,cut:mat,reader:reader.current,ai:process.current,signal:job.signal,
        detail:prefs.detail*.01,interval:prefs.interval,level:prefs.level,progress:v=>{
          setPreview(v);move(v.frame)
        }})
      if(stopped.current)return
      if(results.visible||results.breaks.length!==(mat.breaks?.length||0))setCut({enabled:true,frames:results.frames,breaks:results.breaks})
      move(results.lastFrame)
      say((results.aborted?'已停止，保留 ': '完成 ')+results.visible+' 帧，建议复核 '+results.uncertain+' 帧'+(results.scans?'，智能复检 '+results.scans+' 次':''))
      if(results.notes.length)warn(results.notes.join('。'))
    }catch(e){if(!stopped.current&&e.name!=='AbortError')warn(e.message)}
    finally{if(!stopped.current){work('');setPreview(null);settled(-1)}}
  }
  function cancel(){controller.current?.abort();process.current.abort()}

function exit(){
    if(busy)return
    play(false)
    if(dirty)confirm(true)
    else patch({modal:null})
  }
  function commit(){
    if(busy||!dirty)return
    try{
      const board={...book,enabled:true}
      validateBoard({...l,board})
      const project=get().doc
      const bytes=new Blob([JSON.stringify(project)]).size+new Blob([JSON.stringify(board)]).size-(old?.board?new Blob([JSON.stringify(old.board)]).size:0)
      if(bytes>projectBudget-4*1024*1024)throw Error('工程接近 192 MB 容量上限，请缩短跟踪范围或清除部分自动帧。可先导出当前帧 PNG。')
      if(!old)addLayer('shape',{name:tr('手绘')+' '+(p.layers.filter(q=>q.board?.blank).length+1),w:board.w,h:board.h,board},l.start)
      else{
        const ok=edit((p,t)=>{
          const item=p.layers.find(v=>v.id===l.id)
          if(!item)throw Error('未找到原图层，请先导出当前帧保留修改。')
          item.board=board
        })
        if(!ok)return warn('当前工程正在忙，请稍后应用。')
      }
      patch({modal:null,inspect:'属性',tool:'select'})
      seek(frame)
      toast('画板修改已应用。可在图层属性里继续编辑。')
    }catch(e){warn(e.message);confirm(false)}
  }
  async function png(){
    if(!ready||busy)return
    play(false);work('export');clear()
    try{
      const canvas=surface(1,1),kind=scene==='overlay'?'result':scene
      paintView(canvas,image,p,l,frame,book,{scene:kind,exporting:true})
      const blob=await new Promise(res=>canvas.toBlob(res,'image/png'))
      if(!blob||blob.size>43*1024*1024)throw Error('PNG 过大，请缩小素材后重试。')
      const name=l.name+'-'+String(frame+1).padStart(4,'0')+(kind==='matte'?'-alpha':kind==='paint'?'-ink':'')
      if(native){
        const path=await call('boardSave',{name,base64:base64(new Uint8Array(await blob.arrayBuffer()))})
        if(!path)return
      }else download(name+'.png',blob)
      say('已保存 '+canvas.width+' × '+canvas.height+' PNG')
    }catch(e){warn(e.message)}
    finally{work('')}
  }
  useEffect(()=>{
    function keydown(e){
      if(e.isComposing)return
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation()
        if(ask)confirm(false)
        else if(keys)showKeys(false)
        else if(playing)play(false)
        else if(busy)cancel()
        else exit()
        return
      }
      if(ask||busy||e.target.matches('input:not([type=range]),textarea,select'))return
      const code=e.code
      const options=cut?{KeyB:'auto',KeyR:'region',KeyE:'minus',KeyD:'draw',KeyX:'erase',KeyG:'color',KeyL:'lasso',KeyH:'hand'}:{KeyB:'brush',KeyE:'erase',KeyI:'pipette',KeyG:'bucket',KeyL:'line',KeyU:'box',KeyO:'ellipse',KeyH:'hand'}
      const shortcuts={
        KeyF:()=>api.current.reset(),KeyM:()=>document.querySelector('.bdViewbar [data-view-mirror]')?.click(),
        Space:()=>pan(true),Backslash:()=>setRaw(true),
        ArrowLeft:()=>go(frame-(e.shiftKey?10:1)),ArrowRight:()=>go(frame+(e.shiftKey?10:1)),Home:()=>go(start),End:()=>go(end),KeyK:toggle,
        BracketLeft:()=>changeSize(-1),BracketRight:()=>changeSize(1),Slash:()=>showKeys(!keys)
      }
      function changeSize(direction){
        const n=(cut?maskCfg:cfg).size
        ;(cut?tuneMask:tune)({size:clamp(n+direction*Math.ceil(n*.11),1,500)})
      }
      let action
      if(e.ctrlKey||e.metaKey)action=code==='KeyZ'?()=>pop(e.shiftKey):code==='KeyY'?()=>pop(true):code==='Enter'?commit:code==='KeyS'?png:null
      else if(options[code])action=()=>pick(options[code])
      else if(code==='Space'&&e.target.matches('button:focus-visible'))return
      else if(e.target.matches('input[type=range]')&&code.startsWith('Arrow'))return
      else action=shortcuts[code]
      if(action){e.preventDefault();e.stopPropagation();action()}
    }
    const keyup=e=>{if(e.code==='Space')pan(false);if(e.code==='Backslash')setRaw(false)}
    const up=()=>{pan(false);setRaw(false)}
    window.addEventListener('keydown',keydown,true);window.addEventListener('keyup',keyup);window.addEventListener('blur',up);window.addEventListener('boardExit',exit)
    return()=>{window.removeEventListener('keydown',keydown,true);window.removeEventListener('keyup',keyup);window.removeEventListener('blur',up);window.removeEventListener('boardExit',exit)}
  })
  const pen=cut?maskCfg:cfg
  return <div className="bdStudio">
    <header className="bdHeader">
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true"><g stroke="currentColor" strokeWidth="1.45" strokeLinecap="round"><path d="M4 22 21 5M4 12V4h8M16 24h8v-8"/><circle cx="14" cy="14" r="6.4"/><path d="M5 18 2.5 25.5 10 23"/></g></svg>
      <strong>画板</strong><span translate="no" className="bdFilename" title={l.name}>{l.name}</span>
      <div className="bdMode"><button type="button" aria-pressed={!cut} onClick={()=>switchTo('draw')}><Brush size={14}/>绘画</button>
        {!book.blank&&<button type="button" aria-pressed={cut} onClick={()=>switchTo('cut')}><ScanLine size={15}/>智能抠图</button>}</div>
      <div className="spacer"/>
      <Button icon={Undo2} tip="画板撤销 Ctrl+Z" disabled={busy||!back} onClick={()=>pop()}/>
      <Button icon={Redo2} tip="画板重做 Ctrl+Y" disabled={busy||!forward} onClick={()=>pop(true)}/>
      <Button icon={BookOpen} tip="画板快捷键" active={keys} onClick={()=>showKeys(!keys)}/>
      <Button icon={ImageDown} size={15} kind="soft" tip="导出画板当前帧 PNG" disabled={busy||!ready} onClick={png}>导出 PNG</Button>
      <Button icon={Check} size={15} kind="solid" disabled={busy||!dirty} onClick={commit}>应用到图层</Button>
      <Button icon={X} tip="关闭画板" disabled={busy} onClick={exit}/>
    </header>
    <div className="bdGrid">
      <Rail cut={cut} tool={tool} pick={pick}/>
      <aside className="bdSide scroll bdLeft" key={mode}>
        <fieldset disabled={busy}>
        {cut?<CutOptions cut={mat} setCut={setCut} tool={tool} cfg={maskCfg} tune={tuneMask} local={manual} setLocal={setManual}
          choices={variants} index={record?.variant} hasSelection={!!visible} canClear={!!record} choose={i=>{const item=variants[i];saveMask(item.map,item.cues,{variant:i})}}
          keep={()=>saveMask(visible.map,visible.cues)} undoFrame={clearFrame} fine={improve} reselect={resetSelection} eraseFrame={()=>{clear();saveMask(clearMap)}}/>
          :<PaintOptions cfg={cfg} tune={tune} tool={tool} pick={selectBrush} history={swatches}/>}
        </fieldset>
      </aside>
      <div className="bdCenter">
        <Terrain model={{p,l,f:frame,image,board:book,active}} api={api} ready={ready} locked={busy||playing||raw}
          view={{cut,tool,cfg:pen,scene,setScene,space,raw,setRaw,background,setBackground,solo:solo&&!cut?active.id:null,onion:!cut&&onion,preview:preview?.entry}}
          onStroke={stroke}/>
        <div className={'bdStatus'+(failure?' error':'')} role="status">
          {failure?<><AlertTriangle size={14}/><span>{failure}</span><Button size={13} icon={X} tip="收起画板提示" onClick={()=>warn('')}/></>
            :task==='track'?<><progress max={preview?.total||1} value={preview?.completed||0}/><span>{preview?.refining?'复检主体':'跟踪中'}　{preview?.completed||0} / {preview?.total||'…'} 帧</span><Button kind="soft" onClick={cancel}>停止</Button></>
            :task==='infer'?<><progress/><span>正在本机分析主体…</span><Button kind="soft" onClick={cancel}>停止</Button></>
            :task==='export'?<span>正在生成 PNG…</span>
            :<><span>{note||(cut?status+'　按住 Alt 反向涂抹':(once?'当前帧':'整段')+'　空格平移　方括号调笔刷　I 吸色')}</span><small>{book.w} × {book.h}</small></>}
        </div>
      </div>
      <aside className="bdSide bdRight scroll">
        <div className="bdNavTitle"><h3>导航</h3>{cut&&l.type==='video'&&<small>手动 {flags.manual}　自动 {flags.auto}</small>}</div>
        <button className="bdNavigator" title="点按导航定位画布" aria-label="画布导航" onClick={e=>{const r=mini.current.getBoundingClientRect();if(!e.detail)api.current.reset();else api.current.center((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)}}><canvas ref={mini}/></button>
        {cut?<TrackOptions {...{p,l,frame,prefs,record,cancel,jump}} cut={mat} setCut={setCut} tune={adjust} busy={busy||!ready}
          hasSelection={!!visible} hasAuto={!!flags.auto} hasClip={!!held} canJump={!!flags.check.length}
          run={track} clearAuto={()=>{clear();setCut({breaks:[],frames:Object.fromEntries(Object.entries(mat.frames).filter(([,v])=>v.manual))})}}
          copy={()=>{holdMap(visible.map);say('已复制当前选区。')}} paste={()=>{clear();saveMask(held)}}/>
         :<Sheets video={l.type==='video'} {...{book,current:active.id,change,solo,setSolo,once,setOnce,onion,setOnion}} select={choose} hasClip={!!copied}
          copy={()=>{const lines=active.lines.filter(q=>q.at===size);if(!lines.length)return warn('本帧没有单独的笔迹。先选「只画当前帧」再绘画。');copyLines(lines);say('已复制 '+lines.length+' 笔。')}}
          paste={()=>{clear();writeLines(copied.map(v=>({...v,ref:size,at:size})));setOnce(true)}}/>}
      </aside>
    </div>
    <FrameBar {...{p,l,frame,go,book,cut,playing,toggle}} range={prefs} lock={busy}/>
    {keys&&<div className="bdKeyList" role="dialog" aria-label="画板快捷键"><h3>画板快捷键<Button tip="收起快捷键" icon={X} onClick={()=>showKeys(false)}/></h3>
      {[['空格 / 滚轮','平移 / 缩放'],['F / M','适合画面 / 镜像'],['B / E',cut?'智能保留 / 排除':'画笔 / 橡皮'],['[ / ]','缩小 / 放大笔刷'],[cut?'R':'U / O',cut?'框选主体':'矩形 / 椭圆'],[cut?'D / X':'I / G',cut?'手动补回 / 擦除':'吸色 / 填充'],['Alt + 落笔',cut?'临时反向':'临时吸色'],['K / 左右键','播放 / 逐帧'],['反斜杠','查看原图'],['Ctrl + S','导出当前帧 PNG'],['Ctrl + Enter','应用到图层']].map(([k,name])=><p key={k}><kbd>{k}</kbd>{name}</p>)}</div>}
    {ask&&<div className="bdShade"><div className="bdConfirm" role="alertdialog" aria-label="画板有未应用的修改">
      <h2>应用画板修改后退出？</h2><p>保留绘画层和抠图帧，之后可以继续编辑。</p>
      <div className="bdLine"><Button kind="soft" className="bdWarn" onClick={()=>patch({modal:null})}>放弃修改</Button><Button kind="soft" autoFocus onClick={()=>confirm(false)}>继续编辑</Button><Button kind="solid" onClick={commit}>应用并退出</Button></div>
    </div></div>}
  </div>
}

