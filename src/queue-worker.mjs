import {projectCall,on} from './bridge.mjs'
import {patch} from './state.mjs'
import {setUiLanguage,tr} from './locale/i18n.mjs'
import {readSnapshot,loadSnapshotMedia} from './shot-store.mjs'
import {renderMovie,cancelRender} from './export.mjs'

// Dedicated WebView. Never initialize the editor, recent list, autosave,
// remote services or preview transport in a background render process.
export async function runQueueWorker(){
  let cancelled=false,finished=false
  const finish=(error='',encoder='')=>{
    if(finished)return
    finished=true
    window.chrome.webview.postMessage({cmd:'queueFinish',error:String(error).slice(0,1500),encoder})
  }
  const active=()=>!cancelled&&!finished
  on('queueCancel',()=>{cancelled=true;cancelRender()})
  window.addEventListener('error',e=>{if(e.error)finish(e.error.message||String(e.error))})
  window.addEventListener('unhandledrejection',e=>finish(e.reason?.message||String(e.reason)))
  try{
    const {project,settings,language}=await projectCall('queueRead')
    setUiLanguage(language,false)
    const p=await readSnapshot(project,active)
    if(!active())return finish()
    if(!p)throw Error('未找到渲染快照')
    patch({p,doc:p,frame:settings.start,home:false,loading:false,dirty:false})
    await loadSnapshotMedia(p.assets,{},active)
    if(!active())return finish()
    const result=await renderMovie(settings,true)
    if(result?.type==='done')finish('',result.encoder||'')
    else finish([result?.at,result?.message||'渲染已停止'].filter(Boolean).map(v=>tr(v)).join(' · '))
  }catch(e){finish(tr(e?.message||String(e)))}
}
