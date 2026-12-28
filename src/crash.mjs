import {tr,uiLanguage} from './locale/i18n.mjs'
import {call,native} from './bridge.mjs'

import {rescueNow,saveRescueCopy} from './recovery.mjs'
let context=()=>null
export function connectWorkspace(fn){context=fn}
function scrub(value){
  return String(value??'').replace(/(Bearer\s+|(?:access_token|api[-_]?key|authorization|token|password|secret)["']?\s*[:=]\s*["']?(?:Bearer\s+)?)[^\s&"']+/gi,'$1[隐藏]').replace(/\bsk-[A-Za-z0-9_-]{10,}/g,'[隐藏]').slice(0,30000)
}
const recent=new Map()
let popup=null,keyHandler=null

export function classifyError(error,kind='界面脚本错误'){
  const name=error?.name||'Error'
  const message=scrub(error?.message??error??'未知错误').trim()||'未知错误'
  const lower=(name+' '+message).toLowerCase()
  let cause='脚本运行错误'
  let advice='返回编辑后可以重试。如果问题反复出现，请先另存工程，再重新载入界面。'
  if(/out of memory|allocation failed|array buffer|内存不足/.test(lower)){
    cause='内存不足';advice='关闭占用内存的其他程序，减少同时加载的大素材，或在「预览缓存」中调低缓存上限后重新载入界面。'
  }else if(name==='RangeError'&&/call stack|too much recursion|递归/.test(message)){
    cause='脚本递归过深';advice='检查表达式或脚本是否出现无限递归，再重新载入界面。'
  }else if(/webgl|context lost|framebuffer|shader|gpu/.test(lower)){
    cause='图形渲染错误';advice='尝试重新载入界面；若反复出现，请降低预览精度与缓存上限，或更新显卡驱动。'
  }else if(/磁盘|空间不足|quotaexceeded|no space|disk full/.test(lower)){
    cause='存储空间不足';advice='请释放磁盘空间，或把工程另存到有足够空间的磁盘。'
  }else if(/unauthorized|权限|permission denied|拒绝访问/.test(lower)){
    cause='文件访问受限';advice='请把工程另存到允许写入的文件夹。'
  }else if(name==='TypeError'){
    cause='脚本类型错误';advice='界面读取了缺失或异常的数据；可返回编辑重试，或重新载入界面。'
  }else if(name==='ReferenceError'){
    cause='脚本引用错误';advice='界面访问了不存在的对象；请重新载入界面。'
  }else if(name==='SyntaxError'){
    cause='脚本语法错误';advice='请重新载入界面；若仍出现，可能是安装文件损坏。'
  }else if(/decode|image|video|media|audio/.test(lower)){
    cause='素材解码或媒体错误';advice='检查素材是否损坏或格式是否受支持，尝试转为 H.264 / PNG 后重新导入。'
  }
  return {kind,cause,reason:message,advice,errorName:name}
}

export function describeCrash(error,kind='界面脚本错误',source=''){
  const err=error instanceof Error?error:new Error(typeof error==='string'?error:String(error?.message??error??'未知错误'))
  const info=classifyError(err,kind)
  const lines=[]
  lines.push(tr('时间：')+' '+new Date().toLocaleString(uiLanguage(),{hour12:false}))
  lines.push(tr('版本：PAXALLAX3.0'))
  lines.push(tr('崩溃类型：')+' '+tr(kind))
  lines.push(tr('原因分类：')+' '+tr(info.cause))
  lines.push(tr('出错原因：')+' '+tr(info.reason))
  if(source)lines.push(tr('发生位置：')+' '+source)
  lines.push(tr('堆栈信息：\n')+(err.stack||err.name+': '+err.message))
  info.detail=scrub(lines.join('\n'))
  return info
}

export function crashText(info){
  return ['崩溃类型：'+info.kind,'原因分类：'+info.cause,'出错原因：'+info.reason,'处理建议：'+info.advice,'',info.detail].join('\n')
}

export function copyText(text){
  let ok=false
  try{
    const ta=document.createElement('textarea')
    ta.value=text;ta.setAttribute('readonly','')
    ta.style.position='fixed';ta.style.left='-9999px';ta.style.top='0';ta.style.opacity='0'
    ;(popup||document.body).appendChild(ta);ta.select()
    ok=document.execCommand('copy')
    ta.remove()
  }catch{ok=false}
  try{if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).catch(()=>{})}catch{}
  return ok
}

export async function logCrash(info){
  if(!native)return ''
  try{return await call('crash',{kind:info.kind,cause:info.cause,reason:scrub(info.reason),advice:info.advice,detail:scrub(info.detail),popup:false,withPath:true})}
  catch{return ''}
}

function el(tag,cls,text){
  const node=document.createElement(tag)
  if(cls)node.className=cls
  if(text!=null)node.textContent=tag==='pre'?text:tr(text)
  return node
}

export function showCrashPopup(info,options={}){
  if(typeof document==='undefined'||!document.body)return null
  if(popup){
    // A fatal renderer exception must supersede a recoverable import or
    // save warning, otherwise the emergency snapshot never starts.
    if(!options.issue&&popup.classList.contains('issueBackdrop'))popup.dismiss?.()
    else{
      if(options.onClose)popup.afterDismiss=options.onClose
      return popup
    }
  }
  const signature=info.kind+'|'+info.reason
  const was=document.activeElement,issue=!!options.issue
  const back=el('dialog','crashBackdrop'+(issue?' issueBackdrop':''))
  const dialog=el('div','crashDialog')
  const title=tr(options.title||'程序遇到问题')
  back.setAttribute('role','alertdialog');back.setAttribute('aria-modal','true')
  back.setAttribute('aria-label',title);back.setAttribute('aria-describedby','errorExplanation')
  back.afterDismiss=options.onClose
  const head=el('div','crashHead')
  head.append(el('h2',null,title))
  const x=el('button','crashClose','×');x.type='button';x.setAttribute('aria-label',tr('关闭弹窗'))
  head.append(x)
  const body=el('div','crashBody')
  const fields=el('div','crashFields')
  fields.id='errorExplanation'
  if(!issue)fields.append(el('span',null,'崩溃类型'),el('strong','crashKind',info.kind),el('span',null,'原因分类'),el('strong',null,info.cause))
  fields.append(el('span',null,issue?'问题':'出错原因'),el('p',null,scrub(info.reason).slice(0,750)),el('span',null,issue?'建议':'处理建议'),el('p',null,info.advice))
  body.append(fields)
  const details=el('details','crashDetail')
  const log=el('p','crashLogHint')
  details.append(el('summary',null,'查看详细错误信息'),el('pre',null,scrub(info.detail)))
  if(native&&options.log){
    details.append(log)
    options.log.then(path=>log.textContent=path?tr('诊断日志位于 ')+path:tr('写入诊断日志失败，可以复制错误详情。'))
  }
  const actions=el('div','crashActions')
  const action=(label,fn,cls='')=>{
    const btn=el('button',('btn '+cls).trim(),label);btn.type='button';btn.onclick=fn;actions.append(btn)
    return btn
  }
  const closePopup=()=>{
    if(!popup||popup!==back)return
    window.removeEventListener('keydown',keyHandler,true);keyHandler=null
    popup=null
    recent.delete(signature)
    try{back.close()}catch{}
    back.remove()
    if(was?.isConnected)try{was.focus({preventScroll:true})}catch{}
    back.afterDismiss?.()
  }
  back.dismiss=closePopup
  const copy=action('复制错误详情',async()=>{
    const data=scrub(crashText(info))
    let ok=copyText(data)
    if(!ok)try{await navigator.clipboard.writeText(data);ok=true}catch{}
    copy.textContent=ok?tr('已复制'):tr('请手动复制')
    if(!ok){details.open=true;const range=document.createRange();range.selectNodeContents(details.querySelector('pre'));document.getSelection().removeAllRanges();document.getSelection().addRange(range)}
  })
  const status=el('div','rescueStatus')
  status.setAttribute('role','status')
  let safe=true
  const pending=!issue?context():null,doc=pending?.dirty&&pending.doc
  if(doc){
    safe=false;body.append(status)
    status.textContent=tr('正在保护未保存的编辑…')
    rescueNow(doc).then(()=>{
      safe=true
      if(!status.dataset.manual)status.textContent=tr('已保存「')+doc.title+tr('」的恢复副本。重新载入后可从主页恢复。')
    }).catch(err=>{
      if(!status.dataset.manual){
        status.classList.add('warning')
        status.textContent=tr('自动保护失败。请先另存工程。')+scrub(err?.message)
      }
    }).finally(()=>{reload.disabled=false})
    const save=action('另存恢复副本',async()=>{
      save.disabled=true
      try{
        const path=await saveRescueCopy(doc)
        if(path){safe=true;status.dataset.manual='1';status.classList.remove('warning');status.textContent=native?tr('已另存到 ')+path:tr('已请求下载工程副本，请确认文件保存成功。')}
      }catch(err){status.classList.add('warning');status.textContent=tr('另存失败。')+scrub(err?.message)}
      finally{save.disabled=false}
    },'saveRescue')
  }
  body.append(details)
  const reload=!issue&&action('重新载入界面',async()=>{
    if(!safe&&!reload.dataset.confirm){
      status.classList.add('warning')
      status.textContent=tr('当前编辑还没有保护。继续重新载入会丢失未保存的更改。')
      reload.dataset.confirm='1';reload.textContent=tr('放弃更改并载入');return
    }
    try{sessionStorage.setItem('pax-retry','1')}catch{}
    if(pending?.working&&native)await call('abort').catch(()=>{})
    location.reload()
  })
  if(reload)reload.disabled=Boolean(doc)
  for(const [label,fn] of options.actions||[])action(label,()=>{closePopup();fn()})
  const close=action(options.closeText||(!issue&&pending?.doc?'返回编辑':'关闭'),closePopup,'solid')
  x.onclick=closePopup
  keyHandler=e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closePopup();return}
    if((e.ctrlKey||e.metaKey)&&!['c','a'].includes(e.key.toLowerCase()))e.preventDefault()
    e.stopImmediatePropagation()
  }
  window.addEventListener('keydown',keyHandler,true)
  back.oncancel=e=>{e.preventDefault();closePopup()}
  body.append(actions);dialog.append(head,body);back.append(dialog);document.body.appendChild(back)
  popup=back
  try{back.showModal()}catch{back.setAttribute('open','')}
  try{close.focus()}catch{}
  return back
}
export function problem(title,error,advice,actions=[],closeText,onClose){
  const info=describeCrash(error,title)
  if(advice)info.advice=advice
  return showCrashPopup(info,{issue:true,title,actions,closeText,onClose})
}

function normalizeCrash(entry){
  if(entry&&typeof entry==='object'&&(entry.kind||entry.reason)&&!entry.error&&!entry.stack&&!(entry instanceof Error)){
    const kind=entry.kind||'界面脚本错误',cause=entry.cause||'脚本运行错误',reason=String(entry.reason||'未知错误')
    const advice=entry.advice||'可以返回编辑重试，或重新载入界面；若问题反复出现，请把错误详情提供给开发者。'
    const detail=entry.detail||['时间：'+new Date().toLocaleString('zh-CN',{hour12:false}),'版本：PAXALLAX3.0','崩溃类型：'+kind,'原因分类：'+cause,'出错原因：'+reason].join('\n')
    return {kind,cause,reason,advice,detail}
  }
  if(entry instanceof Error)return describeCrash(entry,'界面脚本错误')
  if(entry&&typeof entry==='object'){
    if(entry.error)return describeCrash(entry.error,entry.kind||'界面脚本错误',entry.source||'')
    return describeCrash(new Error(String(entry.message||entry.reason||entry)),entry.kind||'界面脚本错误')
  }
  return describeCrash(new Error(String(entry??'未知错误')))
}

export function reportCrash(entry,options={}){
  let info=null
  try{
    info=normalizeCrash(entry)
    const now=Date.now()
    for(const [key,time] of recent)if(now-time>15000)recent.delete(key)
    const signature=info.kind+'|'+info.reason
    const duplicate=recent.has(signature)
    recent.set(signature,now)
    if(!duplicate||options.onClose){
      const log=logCrash(info)
      if(options.popup!==false)showCrashPopup(info,{...options,log})
    }
    return info
  }catch{return info}
}

export function installCrashHandlers(){
  if(typeof window==='undefined'||window.__overlapCrashInstalled)return
  window.__overlapCrashInstalled=true
  window.addEventListener('error',event=>{
    try{
      const message=String(event.message||'')
      if(!message||/ResizeObserver loop/i.test(message))return
      const error=event.error instanceof Error?event.error:new Error(message)
      const file=event.filename?String(event.filename).split(/[\\/]/).pop():''
      const source=file?file+':'+event.lineno+':'+event.colno:''
      reportCrash({error,kind:'界面脚本错误',source})
    }catch{}
  })
  window.addEventListener('unhandledrejection',event=>{
    try{
      const reason=event.reason
      if(reason&&(reason.name==='AbortError'||/play\(\) request was interrupted/i.test(String(reason.message||''))))return
      const error=reason instanceof Error?reason:new Error(String(reason??'未处理的异步错误'))
      reportCrash({error,kind:'未处理的异步错误'})
    }catch{}
  })
}
