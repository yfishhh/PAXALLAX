import {tr,searchLabel} from './locale/i18n.mjs'
import React,{useEffect,useRef,useState,useId,memo} from 'react'
import {Plus,FolderInput,Search,Maximize2,Archive,ArchiveRestore,BookmarkPlus,Star,Ellipsis,
  Image as ImageIcon,Box,Upload,Headphones,Play,Pause,X,Check,RefreshCw,ChevronDown} from 'lucide-react'
import {Button} from './ui.jsx'
import {get,modal,patch,pause,useStudio,toast} from './state.mjs'
import {call,native} from './bridge.mjs'
import {basisGroups,basisItems,paintBasis} from './shelf-art.mjs'
import {shelfSource,unpackPeaks,canCollect} from './shelf-store.mjs'
import {refreshShelf,clearShelfNote,collectFiles,stopCollecting,collectAsset,changeShelf,
  useShelf,insertShelf,shelfDrag,inProject} from './shelf-actions.mjs'

const modes=[['project','项目','项目素材'],['basis','预设素材','预设素材库'],['mine','我的素材','我的素材库'],['sound','音效','我的音效库']]
const names={audio:'音效',image:'图片',video:'视频',model:'GLB'}
const time=t=>t>=60?Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0'):Number(t||0).toFixed(2)+' s'
// After a pointer selection, Space belongs to the composition again.
// Keyboard activation keeps focus and the normal button semantics.
function releasePointer(e,expanded){
  if(!expanded&&e.detail>0)e.currentTarget.blur()
}
export function ShelfTabs({mode,expanded=false}){
  return <div className="shelfTabs" role="group" aria-label="素材来源">
    {modes.slice(expanded?1:0).map(([id,text,title])=>
      <button key={id} aria-pressed={mode===id} aria-label={title} title={title}
        onClick={e=>{releasePointer(e,expanded);patch({shelf:id,tab:'素材'})}}>{expanded?text:compactLabel(text)}</button>)}
  </div>
}
export function SaveToShelf({a}){
  const {pending}=useShelf()
  if(!canCollect(a))return null
  return <Button icon={BookmarkPlus} disabled={pending} size={14} tip={a.type==='audio'?'存入我的音效库':'存入我的素材库'}
    title="保存独立副本并让本项目使用该副本" onClick={()=>collectAsset(a)}/>
}

const ArtPreview=memo(function ArtPreview({item}){
  const ref=useRef()
  useEffect(()=>{
    const el=ref.current
    let timer
    const io=new IntersectionObserver(([e])=>{
      if(!e.isIntersecting)return
      io.disconnect()
      timer=requestIdleCallback(()=>paintBasis(el.getContext('2d'),item.basis,el.width,el.height),{timeout:520})
    },{rootMargin:'120px'})
    io.observe(el)
    return ()=>{io.disconnect();cancelIdleCallback(timer)}
  },[item.basis])
  return <canvas className="shelfArt" ref={ref} width="320" height="180" aria-hidden="true"/>
})
const Peaks=memo(function Peaks({preview}){
  const peaks=unpackPeaks(preview)
  if(!peaks.length)return <span className="shelfRule"/>
  const peak=Math.max(...peaks,.032)
  const d=Array.from(peaks,(v,i)=>{
    const h=Math.max(.02,Math.sqrt(v/peak))*10
    return 'M'+(i+.5)+' '+(11-h)+'v'+(2*h)
  }).join('')
  return <svg className="shelfWave" viewBox={'0 0 '+peaks.length+' 22'} preserveAspectRatio="none" aria-hidden="true">
    <path d={d} stroke="currentColor" strokeWidth=".69"/>
  </svg>
})
function ShelfPlayer({item,done}){
  const ref=useRef(null),[message,error]=useState(''),[playing,play]=useState(false),[position,at]=useState(0)
  useEffect(()=>{
    const el=ref.current
    let ended=false,url
    const start=async()=>{
      try{
        const result=await shelfSource({...item,shelfKey:item.key})
        if(ended){if(result.url.startsWith('blob:'))URL.revokeObjectURL(result.url);return}
        url=result.url
        el.src=url
        try{await el.play()}catch(e){
          if(ended||!native||!result.path||e.name==='NotAllowedError')throw e
          const compat=await call('proxy',{path:result.path})
          if(ended)return
          el.src=compat;await el.play()
        }
      }catch(e){if(!ended)error('无法试听，请检查设备或重新存入文件。')}
    }
    pause();start()
    return ()=>{
      ended=true
      el.pause();el.removeAttribute('src');el.load()
      if(url?.startsWith('blob:'))URL.revokeObjectURL(url)
    }
  },[item.key])
  const toggle=()=>{
    const el=ref.current
    if(el.paused)el.play().catch(()=>error('无法继续试听，请重新打开。'))
    else el.pause()
  }
  return <div className="shelfPlayer" onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();done()}
    if(e.key===' '&&e.target.type==='range'){e.preventDefault();if(!e.repeat)toggle()}
  }}>
    <audio ref={ref} onPlay={()=>play(true)} onPause={()=>play(false)} onTimeUpdate={e=>at(e.currentTarget.currentTime)} onEnded={()=>play(false)}/>
    {message?<span role="alert">{message}</span>:<>
      <Button icon={playing?Pause:Play} tip={playing?'暂停试听音效':'继续试听音效'} size={14} onClick={toggle}/>
      <input type="range" min="0" step=".005" max={item.duration} value={Math.min(item.duration,position)} aria-label="试听音效位置"
        onChange={e=>{at(+e.target.value);if(ref.current.readyState)ref.current.currentTime=+e.target.value}}/>
      <output aria-live="off">{time(position)}</output>
    </>}
    <Button icon={X} size={14} tip="结束试听" onClick={done}/>
  </div>
}
function ShelfEdit({item,groups,done}){
  const [name,rename]=useState(item.name),[group,categorize]=useState(item.group||'')
  const [confirm,confirmMove]=useState(false),[error,fail]=useState('')
  const id=useId(),{pending}=useShelf()
  async function commit(changes){
    if('name' in changes&&!changes.name.trim()){fail('请输入名称。');return}
    if(await changeShelf(item,changes))done()
  }
  return <form className="shelfForm" onSubmit={e=>{e.preventDefault();if(!confirm)commit({name,group})}}
    onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();e.preventDefault();done()}}}>
    <label>名称<input autoFocus value={name} maxLength={180} onChange={e=>{rename(e.target.value);fail('')}}/></label>
    <label>分类<input list={id} value={group} maxLength={48} placeholder="输入或选择分类" onChange={e=>categorize(e.target.value)}/></label>
    <datalist id={id}>{groups.map(g=><option key={g} value={g}/>)}</datalist>
    {error&&<span role="alert">{error}</span>}
    {confirm&&<p>移出后仍可还原，已有工程仍能读取副本。</p>}
    <div>
      <Button icon={Archive} size={14} disabled={pending} className={confirm?'warn':''}
        onClick={()=>confirm?commit({archived:true}):confirmMove(true)}>{confirm?'确认移出':'移出'}</Button>
      <span className="spacer"/>
      <Button disabled={pending} onClick={()=>confirm?confirmMove(false):done()}>取消</Button>
      {!confirm&&<Button type="submit" disabled={pending} kind="solid">保存</Button>}
    </div>
  </form>
}
function MediaEntry({item,editing,listen,present,change,add,pending,groups,expanded}){
  const busy=item.archived||item.missing
  const sound=item.type==='audio',active=listen===item.key
  const detail=(item.group||names[item.type])+(item.duration?' · '+time(item.duration):'')
  const info=item.name+'　'+detail
  const place=(e,binOnly=false)=>{releasePointer(e,expanded);add(item,binOnly)}
  return <div className={'shelfRow'+(sound?' soundRow':'')+(editing?' selected':'')} title={info}>
    <div className="entryTop">
      <button className="shelfAsset" aria-label={(sound?'试听「':'加入合成「')+(item.basis?tr(item.name):item.name)+'」'} disabled={busy}
        draggable={!busy} onDragStart={e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData(shelfDrag,item.key)}}
        onDragEnd={e=>{if(!expanded&&e.dataTransfer.dropEffect==='copy')e.currentTarget.blur()}}
        onClick={e=>sound?change('listen',active?'':item.key):place(e)}>
        {sound?<span className="shelfPlay">{active?<Headphones size={16}/>:<Play size={15}/>}</span>:
          <span className="shelfThumb">{item.basis?<ArtPreview item={item}/>:item.preview?.startsWith('data:image/webp;base64,')?
            <img draggable="false" loading="lazy" src={item.preview} alt=""/>:item.type==='model'?<Box size={22}/>:<ImageIcon size={20}/>}
            {item.type==='video'&&<small>{time(item.duration)}</small>}
          </span>}
        <span className="entryName"><strong translate={item.basis?undefined:"no"}>{item.name}</strong>
          {sound&&!busy&&<Peaks preview={item.preview}/>}
          {!item.basis&&<small>{item.missing?'库内文件缺失':detail}</small>}
        </span>
      </button>
      <div className="shelfOps">
        {item.archived?<Button icon={ArchiveRestore} tip={'还原「'+(item.basis?tr(item.name):item.name)+'」'} size={15} disabled={pending}
          onClick={()=>changeShelf(item,{archived:false})}/>:<>
          {!item.basis&&<Button icon={Star} active={item.pinned} className="shelfStar" size={14} aria-pressed={item.pinned}
            tip={(item.pinned?'取消收藏「':'收藏「')+(item.basis?tr(item.name):item.name)+'」'} disabled={pending} onClick={()=>changeShelf(item,{pinned:!item.pinned})}/>}
          {!item.basis&&<Button icon={Ellipsis} size={16} tip={'管理「'+(item.basis?tr(item.name):item.name)+'」'} aria-expanded={editing}
            onClick={()=>change('edit',editing?'':item.key)}/>}
          {!item.missing&&<Button icon={present?Check:FolderInput} size={14} tip={present?'已在项目素材中':'添加到项目素材「'+(item.basis?tr(item.name):item.name)+'」'}
            className="binOnly" disabled={present} onClick={e=>place(e,true)}/>}
          {!item.missing&&<Button className="entryAdd" icon={Plus} size={15} tip={'在播放头添加「'+(item.basis?tr(item.name):item.name)+'」'}
            onClick={e=>place(e)}/>}
        </>}
      </div>
    </div>
    {active&&<ShelfPlayer item={item} done={()=>change('listen','')}/>}
    {editing&&<ShelfEdit {...{item,groups}} done={()=>change('edit','')}/>}
  </div>
}
export function ShelfPane({mode,expanded=false}){
  const s=useStudio('shell'),db=useShelf()
  const base=mode==='basis',sound=mode==='sound'
  const title=modes.find(([id])=>id===mode)?.[2]||'我的素材库'
  const [query,search]=useState(''),[filter,choose]=useState('all'),[listen,hear]=useState(''),[edit,manage]=useState('')
  const [notice,note]=useState(''),[over,drag]=useState(false)
  const open=expanded||!s.modal
  const last=useRef(null)
  const list=base?basisItems:db.items.filter(item=>(item.type==='audio')===sound)
  const groups=base?basisGroups:Array.from(new Set(list.map(it=>it.group).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh'))
  const count=list.filter(t=>!t.archived).length
  const current=filter.startsWith('g:')&&!groups.includes(filter.slice(2))?'all':filter
  const showing=list.filter(it=>{
    if(!!it.archived!==(current==='archive'))return false
    if(current==='pinned'&&!it.pinned||current==='none'&&it.group||current.startsWith('g:')&&it.group!==current.slice(2))return false
    return searchLabel(it.name+' '+it.group+' '+names[it.type],query)
  })
  if(!base)showing.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.created-a.created||a.name.localeCompare(b.name,'zh'))
  useEffect(()=>{
    if(!open||base)return
    refreshShelf()
    window.addEventListener('focus',refreshShelf)
    return ()=>window.removeEventListener('focus',refreshShelf)
  },[open,base])
  useEffect(()=>{if(!open||s.playing)hear('')},[open,s.playing])
  useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>note(''),2600)
    return ()=>clearTimeout(timer)
  },[notice])
  const closeEdit=()=>{
    manage('')
    requestAnimationFrame(()=>{if(last.current?.isConnected)last.current.focus()})
  }
  const change=(what,key)=>{
    if(what==='listen'){hear(key);manage('')}
    else{
      hear('')
      if(!key)return closeEdit()
      last.current=document.activeElement;manage(key)
    }
  }
  const add=(item,binOnly)=>{
    hear('')
    insertShelf(item,get().frame,binOnly).then(()=>{
      if(expanded)note(get().notice||'已添加「'+(item.basis?tr(item.name):item.name)+'」')
    })
  }
  const collect=async files=>{
    hear('');manage('')
    const result=await collectFiles(sound,current.startsWith('g:')?current.slice(2):'',files)
    if(result?.ok||result?.skipped){
      search('');if(!current.startsWith('g:')||result.skipped)choose('all')
    }
  }
  const reset=()=>{hear('');manage('');clearShelfNote()}
  const status=notice||db.status
  const dragOK=e=>!base&&(e.dataTransfer.types.includes('Files')||e.dataTransfer.types.includes('asset'))
  return <div className={'shelfPane'+(expanded?' isBig':'')+(over?' overShelf':'')} data-shelf={mode}
    onDragOver={e=>{if(dragOK(e)){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';drag(true)}}}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))drag(false)}}
    onDrop={e=>{
      drag(false)
      if(!dragOK(e))return
      e.preventDefault();e.stopPropagation()
      if(db.pending)return
      if(e.dataTransfer.files.length)return collect(Array.from(e.dataTransfer.files))
      const a=s.p.assets.find(a=>a.id===e.dataTransfer.getData('asset'))
      if(a&&canCollect(a)&&sound===(a.type==='audio'))collectAsset(a)
    }}>
    <div className="shelfTools">
      <div className="shelfBar">
        <label className="shelfGroups">
          <select aria-label={title+'分类'} value={current} onChange={e=>{reset();choose(e.target.value)}}>
            <option value="all">全部 · {count}</option>
            {!base&&<><option value="pinned">已收藏</option><option value="none">未分类</option></>}
            {groups.map(k=><option key={k} value={'g:'+k}>{k}</option>)}
            {!base&&<option value="archive">已移出</option>}
          </select>
          <ChevronDown size={12} aria-hidden="true"/>
        </label>
        {!base&&<Button icon={Upload} size={14} kind="solid" className="shelfImport" disabled={db.pending}
          onClick={()=>collect()}>{sound?'存入音效':'存入素材'}</Button>}
        {!expanded&&<Button icon={Maximize2} size={15} tip="展开素材库" onClick={()=>{hear('');modal('mediaShelf')}}/>}
        {expanded&&!base&&<Button icon={RefreshCw} size={14} tip="刷新用户库" onClick={refreshShelf} disabled={db.pending}/>}
      </div>
      <label className="search shelfSearch"><Search size={14}/><input aria-label={'搜索'+title} placeholder={'搜索'+title} value={query}
        onChange={e=>{reset();search(e.target.value)}}/>
        {query&&<Button icon={X} tip="清空素材搜索" size={13} onClick={()=>{reset();search('')}}/>}
      </label>
    </div>
    {(!base&&db.error||status&&(!base||notice))&&<div className="shelfNote">
      <span role={db.error?'alert':'status'}>{db.error||status}</span>
      {db.pending?<Button tip="停止批量存入" icon={X} size={14} onClick={stopCollecting}/>:<>
        {db.error&&<Button icon={RefreshCw} size={14} tip="刷新列表" onClick={refreshShelf}/>}
        <Button tip="关闭提示" icon={X} size={14} onClick={()=>{clearShelfNote();note('')}}/>
      </>}
    </div>}
    {!base&&db.broken>0&&<p className="shelfBroken" role="alert">{db.broken} 条记录无法读取，文件仍保留在库中。请检查备份。</p>}
    <div className="shelfScroll scroll" key={current+query}>
      {showing.length?<div className={'shelfItems '+(base?'artItems':sound?'soundItems':'userItems')}>
        {showing.map(item=><MediaEntry key={item.key} {...{item,groups,expanded,add,change}}
          editing={edit===item.key} listen={open?listen:''} pending={db.pending} present={!!inProject(s.p,item)}/>)}
      </div>:<div className="shelfEmpty">
        {sound?<Headphones size={24} strokeWidth={1.4}/>:<FolderInput size={24} strokeWidth={1.4}/>}
        {!db.loaded&&!base?<b>正在读取…</b>:query||current!=='all'?<>
          <b>{query?'没有匹配的素材':current==='archive'?'没有已移出的项目':'这个分类暂时为空'}</b>
          <Button kind="soft" onClick={()=>{reset();search('');choose('all')}}>查看全部</Button>
        </>:<>
          <b>{sound?'把常用音效存在这里':'把常用素材存在这里'}</b>
          <span>{sound?'拖入音频文件，或从项目素材存入。':'可拖入图片、视频或独立 GLB 文件。'}<br/>本机保存，所有工程都能使用。</span>
        </>}
      </div>}
      {expanded&&<p className="shelfFoot">{base?'选中即可加入合成。透明素材会按合成比例生成。':
        '库内保留独立副本。移出后可还原，不会删除文件。'+(db.directory?' 备份目录 '+db.directory:' 数据保存在当前浏览器的本地存储中。')}</p>}
    </div>
  </div>
}
export function ShelfDialog({s}){
  const mode=['mine','sound'].includes(s.shelf)?s.shelf:'basis'
  return <><ShelfTabs mode={mode} expanded/><ShelfPane key={mode} mode={mode} expanded/></>
}
