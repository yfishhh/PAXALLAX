import React,{useEffect,useMemo,useRef,useState} from 'react'
import {FolderInput,FolderOpen} from 'lucide-react'
import {call,native,on} from './bridge.mjs'
import {resources} from './media.mjs'
import {collectPlan} from './portable-project.mjs'
import {encodeProject} from './project-encode.mjs'
import {Button} from './ui.jsx'
import {id} from './project.mjs'

export function PackageDialog({s,close}){
  const plan=useMemo(()=>collectPlan(s.doc,resources),[s.doc,s.revision])
  const [status,setStatus]=useState(null),[done,finish]=useState(null),[error,warn]=useState('')
  const busy=useRef(null),preparing=useRef(false)
  const cancel=()=>{
    if(preparing.current){busy.current=null;return}
    if(busy.current)call('packCancel',{ticket:busy.current}).catch(()=>{})
    else close()
  }
  useEffect(()=>{
    on('packProgress',e=>{if(busy.current===e.ticket)setStatus(e)})
    window.addEventListener('cancelCollection',cancel)
    return ()=>{
      on('packProgress',null)
      window.removeEventListener('cancelCollection',cancel)
      if(busy.current)call('packCancel',{ticket:busy.current}).catch(()=>{})
      busy.current=null
    }
  },[])
  async function start(){
    if(busy.current||plan.missing.length)return
    const ticket=busy.current=id()
    preparing.current=true;setStatus({percent:0});warn('')
    try{
      // Let the dialog paint before preparing a large project for transfer.
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
      if(busy.current!==ticket)return
      const json=await encodeProject(plan.project)
      if(busy.current!==ticket)return
      preparing.current=false
      const result=await call('packProject',{ticket,name:plan.name,files:plan.files,json})
      if(result)finish(result)
    }catch(e){warn(e.message)}
    finally{preparing.current=false;busy.current=null;setStatus(null)}
  }
  const en=s.uiLanguage==='en'
  return <>
    <div className="modalTitle"><h2>{done?'工程已打包':'打包工程'}</h2></div>
    <div className="modalBody">
      <strong translate="no">{plan.name}.pvx</strong>
      {done?<><p translate="no" style={{overflowWrap:'anywhere'}}>{done.path}</p>
        <div className="summary">{done.files} {en?'files':'个文件'}　{(done.bytes/1048576).toFixed(2)} MB</div>
        <p className="hint">移动时请带上整个文件夹，保留其中的 Media 目录。</p></>:
        <>
          <p>在所选目录中新建工程文件夹，收集项目中的素材、音频、模型和外部贴图。原文件与当前工程保持不变。</p>
          <div className="summary">{plan.files.length} {en?'source files':'个源文件'}　{plan.embedded} {en?'built-in assets':'个内置素材'}　{Object.keys(s.doc.comps||{}).length} {en?'precomps':'个预合成'}</div>
          <p className="hint">内置图形和绘画记录保存在工程中。系统字体需在目标电脑上安装。</p>
          {!!plan.missing.length&&<><strong>以下素材未链接，请先重新链接。</strong><p translate="no" style={{whiteSpace:'pre-wrap'}}>{plan.missing.join('\n')}</p></>}
          {status&&<><progress max="100" value={status.percent}/><p role="status" translate="no">{status.percent}%　{status.file}</p></>}
          {error&&<p role="alert">{error}</p>}
        </>}
      <div className="modalFoot">
        {!native&&<span className="hint">此功能请在 PAXALLAX3.0 桌面版中使用</span>}
        <span className="spacer"/>
        <Button onClick={cancel}>{done?'完成':status?'取消打包':'取消'}</Button>
        {done?<Button icon={FolderOpen} kind="solid" onClick={()=>call('packShow').catch(e=>warn(e.message))}>打开文件夹</Button>:
          !status&&<Button icon={FolderInput} kind="solid" disabled={!native||!!plan.missing.length} onClick={start}>选择目标文件夹</Button>}
      </div>
    </div>
  </>
}
