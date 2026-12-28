import React,{useState} from 'react'
import {native,call} from './bridge.mjs'
import {frameCache as cache} from './frame-cache.mjs'
import {DISK_GB} from './preview-archive.mjs'
import {MEMORY_MB} from './preview-store.mjs'
import {Button,Row,Drop} from './ui.jsx'
const size=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GiB':(n/1048576).toFixed(1)+' MiB'
const cleanNames={session:'本次会话',project:'当前工程',all:'全部工程'}
export function CacheStorage(){
  const store=cache.store,disk=store.archive,info=disk.info,usage=store.details()
  const [busy,setBusy]=useState(false),[mode,setMode]=useState(disk.keep?'keep':'once')
  const [quota,pick]=useState(disk.quota||5),[clean,setClean]=useState(null),[error,setError]=useState('')
  const operation=async (fn)=>{
    if(busy)return
    setError('');setBusy(true)
    try{await fn()}catch(e){setError(e.message)}finally{setBusy(false);cache.notify()}
  }
  const inspect=()=>operation(()=>disk.infoOnly())
  const confirmClear=()=>operation(async()=>{
    try{await store.clear(clean)}finally{setClean(null)}
  })
  const active=disk.quota>0,changed=quota!==disk.quota||(mode==='keep')!==disk.keep
  return <details className="cacheDetails cacheStorage" onToggle={e=>{if(e.currentTarget.open&&native&&!info)inspect()}}>
    <summary>扩展缓存 · 试验功能</summary>
    <p className="hint">默认关闭。仅在空闲时备份高开销画面。灰色虚线表示有副本，传回显卡后才会变蓝。</p>
    <Row title="系统内存"><Drop tip="系统内存缓存" value={store.memoryMB} disabled={busy}
      options={MEMORY_MB.map(v=>[v,v?v+' MiB':'关闭'])} onChange={v=>store.setMemory(+v)}/></Row>
    {!!store.memoryMB&&<p className="hint">{usage.count} 帧　{size(usage.bytes)} / {size(usage.limit)}，切换工程后释放。</p>}
    {native&&<>
      <div className="storageHeader"><strong>本地硬盘</strong><span>{active?(disk.keep?'跨会话保留':'仅本次会话'):'关闭'}</span></div>
      <p className="hint">开启后本机会保留可恢复的画面副本。仅本次会话的文件在正常退出时清理。跨会话保存需要验证素材，未能完整验证的画面仅供本次使用。</p>
      <Row title="保存期限"><Drop tip="硬盘保存期限" value={mode} disabled={busy} options={{once:'仅本次会话',keep:'跨会话保留'}} onChange={setMode}/></Row>
      <Row title="硬盘配额"><Drop tip="硬盘缓存配额" value={quota} disabled={busy} options={DISK_GB.filter(Boolean).map(n=>[n,n+' GiB'])} onChange={v=>pick(+v)}/></Row>
      {!!info&&<div className="cachePath"><div>{info.location}</div>
        <span>已用 {size(info.used)}　剩余 {size(info.space)}　保留 {size(info.reserve)}</span></div>}
      {info?.warning&&<p role="status" className="hint">{info.warning}</p>}
      <div className="cacheActions">
        <Button disabled={busy||active&&!changed} kind="solid" onClick={()=>operation(()=>store.setArchive(quota,mode==='keep'))}>{active?'应用设置':'开启硬盘缓存'}</Button>
        {active&&<Button disabled={busy} onClick={()=>operation(()=>store.setArchive(0,false))}>关闭硬盘缓存</Button>}
        <Button disabled={busy} onClick={()=>operation(()=>disk.choose())}>更改目录</Button>
        <Button disabled={busy||!info} onClick={()=>operation(()=>call('previewReveal'))}>打开目录</Button>
      </div>
      <p className="hint">更改目录不会迁移已有副本。关闭硬盘缓存会停止读写，已保存的跨会话副本需单独清理。</p>
      <div className="cacheActions">
        {Object.keys(cleanNames).map(scope=><Button key={scope} disabled={busy} onClick={()=>setClean(scope)}>清理{cleanNames[scope]}</Button>)}
      </div>
      {clean&&<div className="cacheConfirm">
        <p>清理{cleanNames[clean]}的本地预览及本次内存副本？工程和原始素材将保留。</p>
        <div className="cacheActions"><Button disabled={busy} onClick={()=>setClean(null)}>取消</Button><Button disabled={busy} kind="solid" onClick={confirmClear}>确认清理</Button></div>
      </div>}
    </>}
    {store.enabled&&<>
      <div className="cacheActions"><Button kind="soft" disabled={busy||store.force||!cache.frames.size} onClick={()=>{store.request();cache.notify()}}>备份工作区已完成帧</Button>
        {store.force&&<Button onClick={()=>{store.cancel();cache.notify()}}>停止备份</Button>}</div>
      <p className="hint">读回缓冲 {size(usage.pbo)}　正在复制 {usage.writing} 帧　等待还原 {usage.restoring} 帧</p>
    </>}
    {(error||usage.message)&&<p className="hint" role="status">{error||usage.message}</p>}
  </details>
}
