import React,{useEffect,useMemo,useState} from 'react'
import {Archive,ArchiveRestore,BookmarkPlus,Plus,Clapperboard,ChevronLeft} from 'lucide-react'
import {get,patch,toast} from './state.mjs'
import {Row,Button,NumberField,CheckBox,Drop} from './ui.jsx'
import {createShot,shotLength,shotSelection,shotFields} from './shot.mjs'
import {listShots,readShot,saveShot,placeShot,archiveShot} from './shot-store.mjs'
import {round,timecode} from './math.mjs'
import {tr} from './locale/i18n.mjs'

function Lanes({row}){
  return <svg className="p32Lanes" aria-hidden="true" viewBox="0 0 106 54">
    <path stroke="currentColor" opacity=".25" d="M2 4h102M2 1v7m20-7v7m20-7v7m20-7v7m20-7v7m20-7v7"/>
    {row.lanes?.map(([a,b],i)=><rect key={i} x={a*100+2} width={Math.max(1,(b-a)*100)} y={11+i*6} height="4" rx="1" fill="currentColor" opacity={.96-i*.092}/>)}
  </svg>
}
export function ShotPanel({s,m,Foot}){
  const {p,layerIds,frame}=s
  const [list,setList]=useState(null),[query,search]=useState(''),[archived,see]=useState(false)
  const [page,show]=useState(m.save?'save':'list'),[snapshot,load]=useState(null)
  const [busy,status]=useState(''),[error,fail]=useState(''),[name,rename]=useState(p.title.slice(0,84))
  const [only,subset]=useState(!!m.save&&layerIds.length>0),[camera,withCamera]=useState(true)
  const [mode,setMode]=useState('original'),[beats,setBeats]=useState(4),[fit,setFit]=useState(true)
  const [fields,setFields]=useState({}),[replace,setReplace]=useState({})
  const selected=useMemo(()=>page==='save'&&only?shotSelection(p,layerIds,camera):[],[p,only,camera,layerIds,page])
  const texts=useMemo(()=>snapshot?shotFields(snapshot.doc):[],[snapshot])
  const active=()=>get().modal===m
  async function work(message,fn){
    if(busy)return
    status(message);fail('')
    try{await fn()}catch(e){fail(e.message||String(e))}
    finally{status('')}
  }
  const refresh=async()=>setList(await listShots())
  useEffect(()=>{refresh().catch(e=>fail(e.message))},[])
  const rows=(list||[]).filter(r=>!!r.archived===archived&&r.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  function open(row){
    work('正在读取模板',async()=>{
      const result=await readShot(row.id,active)
      if(!result.doc||!active())return
      load(result);setFields({});setReplace({});show('insert')
    })
  }
  function save(){
    work('正在收集镜头和素材',async()=>{
      const doc=createShot(p,only?layerIds:null,name.trim(),camera)
      await saveShot(doc)
      if(active()){await refresh();see(false);search('');show('list')}
    })
  }
  const doc=snapshot?.doc
  let frames=0,problem=''
  if(doc)try{frames=shotLength(p,doc,mode,beats)}catch(e){problem=e.message}
  const insert=()=>work('正在准备模板素材',async()=>{
    const ok=await placeShot(snapshot,{mode,beats,fit,fields,replace},n=>status(tr('读取素材')+' · '+n))
    if(ok)toast('已作为独立预合成插入')
  })
  return <div className="p32 shotLibrary" aria-busy={!!busy}>
    {page!=='list'&&<div className="p32Bar"><Button disabled={!!busy} icon={ChevronLeft} onClick={()=>{fail('');show('list');load(null)}}>返回模板库</Button>
      <span className="p32Ellipsis" translate="no">{page==='insert'?doc.title:''}</span></div>}
    {busy&&<p role="status">{busy}</p>}{error&&<p className="p32Problem" role="alert">{error}</p>}
    <fieldset disabled={!!busy} className="p32Parts">
      {page==='list'?<>
        <div className="p32Bar">
          <input type="search" aria-label="搜索镜头模板" placeholder="搜索镜头模板" value={query} onChange={e=>search(e.target.value)}/>
          <Button active={archived} icon={Archive} tip="查看已归档模板" onClick={()=>see(!archived)}/>
          <Button icon={BookmarkPlus} kind="soft" disabled={!p.layers.length} onClick={()=>{fail('');show('save')}}>保存镜头</Button>
        </div>
        <div className="p32Shots">{rows.map(row=><div className="p32Shot" key={row.id}>
          <button disabled={archived} onClick={()=>open(row)} title={row.name}>
            <Lanes row={row}/><span><b className="p32Ellipsis" translate="no">{row.name}</b>
            <small>{row.width} × {row.height}　{round(row.frames/row.fps)} s　{row.bpm} BPM</small>
            <small>{row.layers} 层　{row.assets} 个素材</small></span>
          </button>
          <Button icon={archived?ArchiveRestore:Archive} tip={archived?'恢复此模板':'归档此模板'} onClick={()=>work('正在更新模板库',async()=>{await archiveShot(row,!archived);await refresh()})}/>
        </div>)}</div>
        {!rows.length&&!busy&&!error&&<div className="p32Empty"><Clapperboard size={27} strokeWidth={1.4}/>
          <b>{!list?'正在读取模板':query?'未找到匹配的模板':archived?'没有归档的模板':'还没有镜头模板'}</b>
          {list&&!archived&&!query&&<span>在时间轴选中一段图层，右键保存镜头模板，或在这里保存整个合成。</span>}</div>}
        {archived&&<p className="hint">归档只隐藏模板，已有工程仍可使用素材。</p>}
      </>:page==='save'?<>
        <Row title="模板名称"><input className="textInput" aria-label="模板名称" maxLength={84} value={name} onChange={e=>rename(e.target.value)}/></Row>
        <Row title="保存范围"><Drop tip="模板保存范围" value={only?'part':'whole'} onChange={k=>subset(k==='part')} options={{whole:'当前合成',...(layerIds.length?{part:'所选和关联图层'}:{})}}/></Row>
        {only&&<CheckBox checked={camera} onChange={withCamera}>包含合成中的摄像机和灯光</CheckBox>}
        <p className="hint">{only?selected.length:p.layers.length} 层　{p.width} × {p.height}　{p.fps} fps　{p.bpm} BPM</p>
        <p>将用到的素材复制到本机模板库。模板可跨工程使用，插入时可以替换文字和素材。</p>
        <Foot action={save} icon={BookmarkPlus} label="保存模板" disabled={!!busy||!name.trim()||!p.layers.length||only&&!selected.length}/>
      </>:<>
        <Row title="时间适配"><Drop tip="模板时间适配" value={mode} onChange={setMode} options={{original:'原始时长',bpm:'跟随工程 BPM',beats:'指定拍数'}}/>
          {mode==='beats'&&<NumberField tip="指定拍数" min={.125} step={.25} precision={3} max={1024} n={beats} onChange={setBeats}/>}</Row>
        <Row title="插入位置"><span>{timecode(frame,p.fps)}　{frames} 帧 · {round(frames/p.fps,3)} s</span></Row>
        <CheckBox checked={fit} onChange={setFit}>等比适配画面</CheckBox>
        <div className="p32Slots">
          {texts.map(t=><label key={t.slot}><span className="p32Ellipsis" title={t.where} translate="no">{t.name}</span><textarea aria-label={tr('替换文字')+' '+t.name} rows="2" value={fields[t.slot]??t.value} maxLength={3000}
            onChange={e=>setFields({...fields,[t.slot]:e.target.value})}/></label>)}
          {doc.assets.filter(a=>['image','video','audio'].includes(a.type)).map(a=><div key={a.id}><span className="p32Ellipsis" title={a.name} translate="no">{a.name}</span><Drop value={replace[a.id]||''} tip={tr('模板素材')+' '+a.name} options={[''].map(k=>[k,'保留模板原素材']).concat(p.assets.filter(v=>v.type===a.type).map(v=>[v.id,v.name,true]))} onChange={v=>setReplace({...replace,[a.id]:v})}/></div>)}
        </div>
        <p className="hint">每次插入都创建独立预合成。调整时长只修改外层时间映射，内部动画保持原样。</p>
        {problem&&<p role="alert">{problem}</p>}
        <Foot label="插入镜头" icon={Plus} action={insert} disabled={!!busy||!!problem}/>
      </>}
    </fieldset>
  </div>
}
