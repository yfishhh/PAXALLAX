import React,{useState} from 'react'
import {ChevronRight,ChevronDown,Eye,EyeOff,Lock,LockOpen,Folder,FolderOpen,Ellipsis,FolderMinus,FolderPlus,Check} from 'lucide-react'
import {get,edit,patch,modal,toast,selected} from './state.mjs'
import {changeFolder,groupLayers,moveToFolder,folderTree,tags} from './folders.mjs'
import {Button,Drop,Row} from './ui.jsx'
import {id} from './project.mjs'
import {tr} from './locale/i18n.mjs'

export function openFolder(id){
  const s=get()
  if(!id&&!s.layerIds.length)return toast('先选择要整理的图层')
  modal('folders',{folder:id||''})
}
export function ungroup(folder=selected()?.folders?.at(-1)?.id){
  if(!folder)return toast('先选择文件夹中的图层')
  edit(p=>changeFolder(p,folder,null),'',{modal:null,layerMenu:null})
}
export function FolderDialog({s,Foot}){
  const list=folderTree(s.p.layers),record=list.get(s.modal.folder)
  const [target,pick]=useState('new'),[name,set]=useState(record?.name||tr('文件夹')+' '+(list.size+1))
  const [tag,color]=useState(record?.tag||''),[error,warn]=useState('')
  const create=target==='new',count=record?.ids.length||s.layerIds.length
  const options=[...list.values()].map(f=>[f.id,f.path.map(x=>x.name).join(' / ')])
  const apply=()=>{
    if(create&&!name.trim())return warn('请输入文件夹名称')
    const data={name:name.trim(),tag}
    const ok=edit(p=>record?changeFolder(p,record.id,data):create?groupLayers(p,s.layerIds,{...data,id:id()}):moveToFolder(p,s.layerIds,target),'',{modal:null,folded:{...s.folded,[target]:false}})
    if(!ok)warn('请先减少嵌套层级再试')
  }
  return <div className="v31">
    {!record&&!!list.size&&<Row title="所选图层"><Drop tip="整理方式" value={target} rawLabels options={[[ 'new',tr('新建文件夹')],['',tr('移到最外层')],...options]} onChange={pick}/></Row>}
    {create&&<>
      <Row title="名称"><input className="textInput" aria-label="文件夹名称" autoFocus value={name} maxLength={96} onFocus={e=>e.target.select()} onChange={e=>{set(e.target.value);warn('')}}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)apply()}}/></Row>
      <Row title="色标"><div className="v31Swatches">{tags.map((t,i)=><button key={i} type="button" aria-pressed={t===tag} aria-label={['默认','珊瑚','杏黄','雾蓝','淡紫','浅青'][i]} style={{'--tag':t||'var(--n21)'}} onClick={()=>color(t)}>{t===tag&&<Check size={14}/>}</button>)}</div></Row>
    </>}
    <p className="hint">{count===1?'1 个图层 · 保持原有叠放顺序':<>{count} 个图层 · 保持原有叠放顺序</>}</p>
    {error&&<p className="dangerText" role="alert">{error}</p>}
    <Foot label={record?'保存':create?'创建文件夹':'移动图层'} action={apply} extra={record&&<Button icon={FolderMinus} onClick={()=>ungroup(record.id)}>解散</Button>}/>
  </div>
}
export function FolderActions({l}){
  const f=l.folders?.at(-1)
  return <>
    <button onClick={()=>openFolder()}><FolderPlus size={15}/>整理到文件夹…</button>
    {f&&<button onClick={()=>openFolder(f.id)}><FolderOpen size={15}/>编辑文件夹…</button>}
  </>
}
export function FolderRow({row,s,px}){
  const {id,name,ids,tag,start,end,hidden,locked,depth}=row
  const shut=!!s.folded?.[id]
  const chosen=ids.length===s.layerIds.length&&ids.includes(s.selected)?new Set(s.layerIds):null
  const all=!!chosen&&ids.every(i=>chosen.has(i))
  const flip=()=>patch({folded:{...s.folded,[id]:!shut},keySel:null})
  const batch=k=>edit(p=>changeFolder(p,id,{[k]:!row[k]}))
  return <div className="trackRow folderRow v31" data-folder={id} style={{'--tag':tag||'var(--n19)'}} onContextMenu={e=>{e.preventDefault();openFolder(id)}}>
    <div className="trackLabel" style={{paddingInlineStart:5+Math.min(depth,4)*6}}>
      <Button tip={hidden?'显示文件夹':'隐藏文件夹'} icon={hidden?EyeOff:Eye} size={14} onClick={()=>batch('hidden')}/>
      <Button tip={locked?'解锁文件夹':'锁定文件夹'} icon={locked?Lock:LockOpen} size={13} onClick={()=>batch('locked')}/>
      <Button tip={shut?'展开文件夹':'收起文件夹'} aria-expanded={!shut} icon={shut?ChevronRight:ChevronDown} size={14} onClick={flip}/>
      <button className="folderName" aria-pressed={all} title={name} onClick={()=>patch({selected:ids[0],layerIds:ids,layerAnchor:ids[0],keySel:null})}>
        {shut?<Folder size={15}/>:<FolderOpen size={15}/>}<b translate="no">{name}</b><span>{ids.length}</span>
      </button>
      <Button tip="编辑文件夹" icon={Ellipsis} size={15} onClick={()=>openFolder(id)}/>
    </div>
    <div className="tlLane"><div className="folderSpan" style={{left:start*px,width:Math.max(3,(end-start)*px)}}/></div>
  </div>
}
