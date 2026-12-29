import {Clapperboard as ShotIcon} from 'lucide-react'
import {tr,searchLabel} from './locale/i18n.mjs'
import {startMediaDrag} from './shelf-actions.mjs'
import {ShelfTabs,ShelfPane,SaveToShelf} from './shelf.jsx'
import {FxDirectory} from './fx3/directory.jsx'
import {renderPreset} from './fx3/preset-proof.mjs'
import {queueProof} from './fx3/proof-queue.mjs'
import React,{useEffect,useRef,useState,memo} from 'react'
import {Mic,Folder,Type,Blend,Zap,Music,Layers3,Search,Plus,Import,FileMusic,Music2,FolderPlus,Film,Image as ImageIcon,BookmarkPlus,X,RefreshCw,Trash2,ChevronRight,List,AudioLines,Replace,FileText,LayoutGrid,RemoveFormatting} from 'lucide-react'
import {Button,Tabs,Drop,Icon} from './ui.jsx'
import {canInsert,sections} from './comps.mjs'
import {openLayerMenu,enterComp,addComp,get,patch,useStudio,selected,edit,addMedia,importFiles,applyPreset,savePreset,storePresets,applyEffect,impact,transition,applyUserPreset,removeFxPreset,modal,toast,assign,previewBusy} from './state.mjs'
import {presets,impacts,transitions,specs,fontNames} from './catalog.mjs'
import {sourceTime,layer,empty} from './project.mjs'
import {drawSource} from './sources.mjs'
import {resources} from './media.mjs'
import {round} from './math.mjs'
import {clipSeconds} from './retime.mjs'
// Keep the original project tab / preset mode state for keyboard actions and saved layouts.
const fxCount=Object.keys(specs).length
export function LibraryNav({hidden,reveal}){
  const s=useStudio('shell')
  const active=hidden?'':s.tab==='素材'?'素材':s.libMode==='preset'?'预设':'特效'
  const presetCount=impacts.length+presets.length+s.userPresets.length+transitions.length+(s.userFxPresets?.length||0)
  function choose(label){
    reveal()
    patch({tab:label==='素材'?'素材':'特效',libMode:label==='预设'?'preset':'fx'})
  }
  const item=(label,title,count)=><button type="button" className={active===label?'on':''}
    aria-pressed={active===label} aria-label={label} title={title} onClick={()=>choose(label)}>
    <span>{label}</span>{count!=null&&<small aria-hidden="true">{count}</small>}
  </button>
  return <nav className="tabs sourceNav" aria-label="资源库">
    {item('素材','项目素材、预设素材、我的素材和音效')}
    <div className="libraryModes">
      {item('特效',fxCount+' 种图层特效',fxCount)}
      {item('预设',presetCount+' 个单帧、文字、转场和个人预设',presetCount)}
    </div>
  </nav>
}
const presetKinds=['单帧','文字动画','转场预设','用户预设']
const textCategories=['逐字','标题','歌词','律动','我的']
const PreviewText=memo(function PreviewText({item,i,user}){
  const preview=useRef(null)
  useEffect(()=>{
    const cv=preview.current,ctx=cv.getContext('2d'),scratch=document.createElement('canvas')
    const p=empty(),l=layer(p,'text',0,{...item.props,text:item.label})
    l.size=78;l.tracking=Math.min(l.tracking,20);l.distance=116;l.gravity=1200;l.velocity=0;l.delay=.09;l.drift=l.spin=0
    l.animDur=Math.min(l.animDur,1.2)
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
    function draw(t){
      const box=drawSource(scratch,l,t,10,1)
      const ratio=Math.min(202/box.w,58/box.h,.8)
      ctx.clearRect(0,0,246,122)
      const w=box.width*ratio,h=box.height*ratio
      ctx.drawImage(scratch,(246-w)/2,(120-h)/2,w,h)
    }
    let raf=0,start=0
    const loop=now=>{if(!previewBusy())draw(((now-start)/1000)%2.2);raf=requestAnimationFrame(loop)}
    const enter=()=>{if(reduced)return;cancelAnimationFrame(raf);start=performance.now();raf=requestAnimationFrame(loop)}
    const leave=()=>{cancelAnimationFrame(raf);draw(6)}
    const button=cv.parentNode
    button.addEventListener('pointerenter',enter);button.addEventListener('pointerleave',leave)
    draw(6)
    return()=>{cancelAnimationFrame(raf);button.removeEventListener('pointerenter',enter);button.removeEventListener('pointerleave',leave)}
  },[item])
  return <div className="tileWrap"><button className="tile textTile" aria-label={'应用「'+(user?item.name:tr(item.name))+'」'} title={'应用「'+(user?item.name:tr(item.name))+'」'} onClick={()=>applyPreset(item)}>
    <canvas width="246" height="122" ref={preview}/>
    <span translate={user?"no":undefined}>{item.name}<Plus size={12}/></span>
  </button>{user&&<Button className="tileDelete" icon={X} size={12} tip="删除自定义预设" onClick={()=>storePresets(get().userPresets.filter(x=>x.id!==item.id))}/>}</div>
})
const thumbs=new Map()
async function thumbnail(type,id,preset,active){
  const token=type+id
  if(thumbs.has(token))return thumbs.get(token)
  const url=await queueProof({type,id,preset},active,()=>renderPreset(type,id,preset).toDataURL('image/webp',.88))
  if(!url)return
  thumbs.set(token,url)
  if(thumbs.size>180)thumbs.delete(thumbs.keys().next().value)
  return url
}
function useThumbnail(type,id,preset=null){
  const ref=useRef(null),[url,set]=useState(()=>thumbs.get(type+id))
  useEffect(()=>{
    if(url)return
    let generation=0,work
    const observer=new IntersectionObserver(([e])=>{
      const token=++generation,active=()=>generation===token
      cancelIdleCallback(work)
      if(!e.isIntersecting)return
      work=requestIdleCallback(async()=>{
        if(!active())return
        try{
          const next=await thumbnail(type,id,preset,active)
          if(next&&active())set(next)
        }catch{}
      },{timeout:1200})
    })
    observer.observe(ref.current)
    return()=>{generation++;observer.disconnect();cancelIdleCallback(work)}
  },[id,type,url,preset])
  return [ref,url]
}
const Thumbnail=memo(function Thumbnail({type,id,name,duration}){
  const [ref,url]=useThumbnail(type,id)
  const fx=type==='特效',display=tr(name),label=type==='单帧'?'在播放头添加 '+duration+' 帧「'+display+'」':type==='转场'?'在播放头添加 '+duration+' 帧转场「'+display+'」':'应用「'+display+'」'
  return <button ref={ref} className="tile fxTile" aria-label={label} title={fx?label+' · 也可拖到图层或画面':label}
    draggable={fx}
    onDragStart={fx?e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('fx',id);e.dataTransfer.setData('text/plain',name);e.stopPropagation()}:undefined}
    onClick={()=>type==='单帧'?impact(id,duration):type==='转场'?transition(id,duration):applyEffect(id)}>
    {url?<img src={url} draggable={false}/>:<div className="thumbSpace"/>}
    <span>{name}<Plus size={12}/></span>
  </button>
})
const UserFxTile=memo(function UserFxTile({item}){
  const [ref,url]=useThumbnail('用户预设',item.id,item)
  const label='在播放头添加用户预设「'+item.name+'」'
  return <div className="tileWrap">
    <button ref={ref} className="tile fxTile" aria-label={label} title={label} onClick={()=>applyUserPreset(item)}>
      {url?<img src={url} draggable={false}/>:<div className="thumbSpace"/>}
      <span translate="no">{item.name}<Plus size={12}/></span>
    </button>
    <Button className="tileDelete" icon={X} size={12} tip="删除用户预设" onClick={()=>removeFxPreset(item.id)}/>
  </div>
})
export function Waveform({peaks,offset=0,seconds,volume=1,className='wave',mapped,project}){
  const canvas=useRef()
  useEffect(()=>{
    const cv=canvas.current
    if(!cv||!peaks)return
    const draw=()=>{
      if(!cv.clientWidth)return
      const w=cv.width=Math.min(12000,cv.clientWidth*2),h=cv.height=cv.clientHeight*2
      const ctx=cv.getContext('2d')
      const span=(seconds!=null?seconds*100:peaks.length)/w
      ctx.fillStyle=getComputedStyle(cv).color
      for(let i=0;i<w;i+=3){
        const j=Math.floor(mapped?sourceTime(project,mapped,mapped.start+(mapped.end-mapped.start)*i/w)*100:offset*100+span*i)
        let v=0
        for(let k=j;k<j+Math.ceil(span*3);k++)v=Math.max(v,peaks[k]||0)
        let height=Math.max(1,Math.round(Math.min(1,v*volume*1.5)*h))
        ctx.fillRect(i,(h-height)/2,2,height)
      }
    }
    const ob=new ResizeObserver(draw);ob.observe(cv)
    draw();return()=>ob.disconnect()
  // Unrelated edits must not rebuild a clip's waveform. Only expressions
  // can depend on the rest of the composition at a fixed mapping.
  },[peaks,offset,seconds,volume,mapped,mapped&&project?.fps,mapped&&clipSeconds(project,mapped),mapped?.expr?.timeRemap&&project])
  return <canvas ref={canvas} className={className}/>
}
import {usesImage} from './model-spec.mjs'
const Asset=memo(function Asset({a,index,current,loading,r,thumb,peaks}){
  const [confirm,setConfirm]=useState(false)
  function remove(){
    const n=sections(get().doc).reduce((n,c)=>n+c.layers.filter(l=>l.asset===a.id||usesImage(l,a.id)).length,0)
    if(n){toast('请先删除使用该素材的 '+n+' 个图层');return}
    if(!confirm){setConfirm(true);return}
    edit(p=>{p.assets=p.assets.filter(row=>row.id!==a.id)})
  }
  return <div className="asset" data-asset-id={a.id} translate="no" role="group" tabIndex={0} aria-label={a.name} aria-current={current?'true':undefined} aria-busy={loading&&!r||undefined}
    onContextMenu={e=>{
      if(!r||!['video','image'].includes(a.type)||e.target.closest('button'))return
      const l=selected()
      openLayerMenu(e,l?.asset===a.id&&l.type===a.type?l:null,a)
    }}
    onKeyDown={e=>{if(e.target===e.currentTarget&&r&&e.key==='Enter'){e.preventDefault();e.stopPropagation();addMedia(a)}}}
    draggable={!!r} onDragStart={e=>startMediaDrag(e,'asset',a.id)} onDoubleClick={e=>r&&!e.target.closest('button')&&addMedia(a)} title={a.path||a.name}>
    <span className="filmIndex" aria-hidden="true">{String(index+1).padStart(2,'0')}<i/><Icon type={a.type} size={13}/></span>
    <div className={'assetPic '+a.type}>{!r?<span>{loading?'读取中':'未链接'}</span>:a.type==='model'?<Icon type="model" size={22}/>:thumb?<img src={thumb} crossOrigin="anonymous" decoding="async" draggable={false} alt=""/>:<Waveform peaks={peaks}/>}</div>
    <div className="assetInfo"><strong translate="no" title={a.name}>{a.name}</strong><small>{a.type==='model'?(a.format||'3D').toUpperCase()+' · '+(a.jointCount?a.jointCount+'骨骼 · '+(a.motionClips?.length||0)+'动作':(a.triCount||0)+' 面'):a.duration?round(a.duration,2)+' s':a.width+' × '+a.height}</small></div>
    <div className="assetBtns">
      {r&&<SaveToShelf a={a}/>}
      <Button icon={Replace} disabled={loading} tip="替换 / 重新链接" size={14} onClick={()=>importFiles(null,a.id)}/>
      <Button icon={Trash2} disabled={loading} tip={confirm?'再点一次移除':'从素材库移除'} active={confirm} size={14} onClick={remove}/>
    </div>
    <Button icon={Plus} tip="加入合成" disabled={loading||!r} onClick={()=>addMedia(a)}/>
  </div>
})
// The row height follows the actual contact strip (including its container
// query) or the compact list. Keep the focused item mounted across scrolls.
const AssetList=memo(function AssetList({assets,query,contact,current,loading,revision,progress,uiLanguage}){
  const box=useRef(null)
  const items=React.useMemo(()=>{
    const result=[]
    for(let i=0;i<assets.length;i++)if(!query||searchLabel(assets[i].name,query))result.push([assets[i],i])
    return result
  },[assets,query,uiLanguage])
  const virtual=items.length>24
  const [frame,resize]=useState({start:0,count:12,row:contact?72:53})
  React.useLayoutEffect(()=>{
    if(!virtual)return
    const el=box.current,scroll=el.parentElement
    let row=frame.row,origin=0,band=-1,count=-1
    const refresh=()=>{
      const next=Math.max(0,Math.floor((scroll.scrollTop-origin)/row)-3)
      const n=Math.ceil(scroll.clientHeight/row)+7
      const start=Math.min(Math.max(0,items.length-n),next)
      if(start===band&&n===count)return
      band=start;count=n
      resize({start,count,row})
    }
    const measure=()=>{
      const sample=el.querySelector('.asset')
      if(!sample||!sample.offsetHeight)return
      const style=getComputedStyle(sample)
      row=sample.getBoundingClientRect().height+(parseFloat(style.marginBottom)||0)
      origin=el.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop
      band=-1
      refresh()
    }
    const observer=new ResizeObserver(measure)
    observer.observe(scroll);observer.observe(el)
    scroll.addEventListener('scroll',refresh,{passive:true})
    measure()
    return ()=>{scroll.removeEventListener('scroll',refresh);observer.disconnect()}
  },[items,contact,virtual])
  const start=virtual?Math.min(frame.start,Math.max(0,items.length-frame.count)):0
  const end=virtual?Math.min(items.length,start+frame.count):items.length
  const item=i=>{
    const [a,index]=items[i],r=resources.get(a.id)
    return <Asset key={a.id} {...{a,index,loading,r}} current={current===a.id} thumb={a.type==='image'&&!a.basis?r?.url:r?.thumb} peaks={r?.peaks}/>
  }
  if(!virtual)return items.map((_,i)=>item(i))
  const rows=[],focus=document.activeElement?.closest('[data-asset-id]')?.dataset.assetId
  const keep=focus?items.findIndex(([a])=>a.id===focus):-1
  const pad=(a,b)=>{if(b>a)rows.push(<div key={'pad:'+a} aria-hidden="true" style={{flex:'none',height:frame.row*(b-a)}}/>)}
  if(keep>=0&&keep<start){pad(0,keep);rows.push(item(keep));pad(keep+1,start)}
  else pad(0,start)
  for(let i=start;i<end;i++)rows.push(item(i))
  if(keep>=end){pad(end,keep);rows.push(item(keep));pad(keep+1,items.length)}
  else pad(end,items.length)
  return <div ref={box} className="assetWindow">{rows}</div>
})

export function Library(){
  const s=useStudio('shell'),{p}=s,comps=Object.entries(p.comps),count=p.assets.length+comps.length
  const [contact,setContact]=useState(()=>{try{return localStorage.getItem('pax-asset-list')!=='compact'}catch{return true}})
  const compact=()=>{
    setContact(!contact)
    try{localStorage.setItem('pax-asset-list',contact?'compact':'contact')}catch{}
  }
  const tab=s.tab==='素材'?'素材':'特效'
  const selectedAsset=tab==='素材'?selected(s)?.asset:null
  const mode=s.libMode==='preset'?'preset':'fx'
  const [query,setQuery]=useState(''),[kind,setKind]=useState('单帧'),[duration,setDuration]=useState(1),[transDur,setTransDur]=useState(12)
  const match=t=>searchLabel(t,query)
  useEffect(()=>{setQuery('')},[tab,mode,kind])
  const textAll=[...presets,...s.userPresets],userFx=s.userFxPresets||[]
  const setting=tab==='素材'?'素材':mode==='fx'?'特效':'预设'
  const kindCount=k=>k==='单帧'?impacts.length:k==='文字动画'?textAll.length:k==='转场预设'?transitions.length:userFx.length
  const showDuration=tab==='特效'&&mode==='preset'&&kind==='单帧'
  const showTransDur=tab==='特效'&&mode==='preset'&&kind==='转场预设'
  const showBookmark=tab==='特效'&&mode==='preset'&&kind==='文字动画'
  const textGroups=[]
  if(tab==='特效'&&mode==='preset'&&kind==='文字动画'){
    for(const c of textCategories){
      const items=textAll.filter(a=>a.category===c&&match(a.name+a.label+a.category)).map((a,i)=><PreviewText key={a.id||a.name} item={a} i={i} user={!!a.id}/>)
      if(items.length)textGroups.push([c,items])
    }
  }
  return <aside className="panel library" aria-label={setting+'库'}>
    <div className="libraryInner">
    {tab==='素材'&&<ShelfTabs mode={s.shelf}/>}
    {tab==='素材'&&s.shelf!=='project'?<ShelfPane key={s.shelf} mode={s.shelf}/>:<>
    {!(tab==='特效'&&mode==='fx')&&<div className="libraryTools">
      {tab==='特效'&&mode==='preset'&&<div className="presetKinds" role="group" aria-label="预设分类">
        {presetKinds.map(k=><button type="button" key={k} className={kind===k?'on':''} aria-pressed={kind===k} onClick={()=>setKind(k)}>{k}<small>{kindCount(k)}</small></button>)}
      </div>}
      <div className="flex"><label className="search"><Search size={14}/><input type="text" aria-label={'搜索'+setting} placeholder={'搜索'+setting} value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<Button icon={X} size={12} tip="清空搜索" onClick={()=>setQuery('')}/>}</label>
        {tab==='素材'&&p.assets.length>0&&<Button className="contactSwitch" icon={contact?List:Film} size={15} tip={contact?'切换为紧凑列表':'切换为胶片视图'} onClick={compact}/>}
        {tab==='素材'&&<Button icon={Import} size={15} kind="solid" title="导入视频、图片、音频、字幕或模型" onClick={()=>importFiles()}>导入素材</Button>}
        {tab==='特效'&&mode==='preset'&&<Button kind="soft" icon={ShotIcon} onClick={()=>modal('shotLibrary32')}>镜头模板</Button>}
        {showBookmark&&<Button icon={BookmarkPlus} tip="将选中文字存为我的预设" onClick={savePreset}/>}
        {showDuration&&<Drop tip="效果时长" options={[[1,'1 帧'],[2,'2 帧'],[3,'3 帧'],[5,'5 帧'],[8,'8 帧']]} value={duration} onChange={n=>setDuration(+n)}/>}
        {showTransDur&&<Drop tip="转场时长" options={[[8,'8 帧'],[12,'12 帧'],[16,'16 帧'],[24,'24 帧'],[32,'32 帧']]} value={transDur} onChange={n=>setTransDur(+n)}/>}</div>
    </div>}
    {tab==='特效'&&mode==='fx'?<FxDirectory project={s.path}/>:<div key={tab+mode+kind} className={'libraryScroll scroll'+(tab==='素材'&&contact?' contactRoll':'')}>
      {tab==='素材'?<>
        {comps.filter(([,c])=>match(c.title)).map(([id,c])=><CompAsset key={id} {...{s,id,c}}/>)}
        <AssetList assets={p.assets} {...{query,contact}} current={selectedAsset} loading={s.loading} revision={s.revision} progress={s.loadingIndex} uiLanguage={s.uiLanguage}/>
        {count>0&&!comps.some(([,c])=>match(c.title))&&!p.assets.some(a=>match(a.name))&&<p className="assetEmpty">没有匹配的素材</p>}
        {count?<button className="dropHere" onClick={()=>importFiles()} title="视频、图片、音频、LRC / SRT 字幕、FBX / GLB / GLTF / OBJ 模型">
          <Plus size={14}/><b>添加更多素材</b>
        </button>:<div className="dropHere virgin">
          <button className="importBlank" onClick={()=>importFiles()} title="打开文件选择器"><FolderPlus size={24}/><b>点此选择或拖入素材</b></button>
          <span>视频、图片、音频、字幕或模型</span>
        </div>}
      </>:<div className="gallery">
        <>
          {kind==='单帧'&&<>
            {impacts.map(([name],id)=>match(name)?<Thumbnail key={'impact-'+id} type="单帧" id={id} name={name} duration={duration}/>:null)}
            <div className="noItems">没有匹配的单帧预设</div>
          </>}
          {kind==='文字动画'&&<>
            {textGroups.map(([label,items])=><React.Fragment key={label}>
              <h4 className="galleryHead">{label}<small>{items.length}</small></h4>
              {items}
            </React.Fragment>)}
            <div className="noItems">{query?'没有匹配的文字动画预设':'选中文字后，点搜索框旁的收藏按钮保存到「我的」。'}</div>
          </>}
          {kind==='转场预设'&&<>
            {transitions.map(([name],id)=>match(name+'转场')?<Thumbnail key={'trans-'+id} type="转场" id={id} name={name} duration={transDur}/>:null)}
            <div className="noItems">没有匹配的转场预设</div>
          </>}
          {kind==='用户预设'&&<>
            {userFx.map(item=>match(item.name)?<UserFxTile key={item.id} item={item}/>:null)}
            <div className="noItems">{userFx.length?'没有匹配的用户预设':'选中调整图层后右键「添加到自定义预设」，即可把做完的特效存成用户预设。'}</div>
          </>}
        </>
      </div>}
    </div>}
    {tab==='素材'?<div className="speechEntries" role="group" aria-label="字幕与配音">
      <Button icon={FileMusic} size={14} title="导入歌词" onClick={()=>modal('lyrics')}>{compactLabel("导入歌词")}</Button>
      <Button icon={AudioLines} size={14} title="歌曲字幕" onClick={()=>modal('speech')}>{compactLabel("歌曲字幕")}</Button>
      <Button icon={Mic} size={14} title="语音输入 · 从播放头录制配音" onClick={()=>modal('voice')}>{compactLabel("录制配音")}</Button>
    </div>:<div className="libraryHint">{mode==='fx'?'悬停预览，拖到图层应用　Ctrl+空格 搜索':kind==='单帧'?'单击在播放头插入调整层 · 可选帧数':kind==='文字动画'?'单击应用文字预设 · 选中文字后可收藏':kind==='转场预设'?'单击在播放头插入转场调整层 · 进度已打关键帧':'单击在播放头插入保存的调整图层'}</div>}</>}
    </div>
  </aside>
}


function CompAsset({s,id,c}){
  const [confirm,setConfirm]=useState(false)
  const here=s.trail.at(-1)?.id,canAdd=canInsert(s.doc,here,id)
  function remove(){
    if(s.trail.some(t=>t.id===id))return toast('请先返回上一级合成')
    if(sections(s.doc).some(n=>n.layers.some(l=>l.compId===id)))return toast('请先移除引用此合成的图层')
    if(!confirm)return setConfirm(true)
    edit(p=>{delete p.comps[id]})
  }
  return <div className={'asset compAsset'+(id===here?' here':'')} draggable={canAdd} onDragStart={e=>startMediaDrag(e,'comp',id)}
    onDoubleClick={e=>{if(!e.target.closest('button'))enterComp(null,id)}} translate="no" title={c.title+tr(' · 双击编辑')}>
    <div className="assetPic"><Icon type="comp" size={20}/></div>
    <div className="assetInfo"><strong translate="no">{c.title}</strong><small>{id===here?'编辑中':'预合成'} · {round(c.frames/c.fps,2)} s</small></div>
    <div className="assetBtns"><Button icon={Trash2} tip={confirm?'再点一次移除':'移除预合成'} active={confirm} size={14} onClick={remove}/></div>
    <Button icon={Plus} tip={canAdd?'加入当前合成':'合成不能循环嵌套'} disabled={!canAdd} onClick={()=>addComp(id)}/>
  </div>
}
