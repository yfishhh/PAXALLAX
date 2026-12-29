(async()=>{
  const t=testStudio,s=t.get
  const wait=async (fn,name,max=6000)=>{
    const until=performance.now()+max
    while(performance.now()<until){if(fn())return;await new Promise(r=>setTimeout(r,60))}
    throw Error(name+' '+s().autoSaveError)
  }
  const assert=(v,message)=>{if(!v)throw Error(message)}
  const writes=[],bridge=window.chrome.webview,send=bridge.postMessage.bind(bridge)
  bridge.postMessage=msg=>{
    if(msg.cmd==='save'&&msg.automatic)writes.push([!!msg.fromDraft,msg.json?.length||msg.projectBytes||0])
    send(msg)
  }
  t.setAutoSave({enabled:false,minutes:5})
  await t.openProject(t.empty())
  t.edit(p=>{p.title='before'})
  assert(await t.save(true),'Manual save')
  t.modal('prefs')
  const toggle=()=>document.querySelector('[aria-label="自动保存工程"]')
  await wait(toggle,'Switch')
  toggle().click()
  const interval=()=>document.querySelector('button[aria-label="自动保存间隔"]')
  await wait(interval,'Interval')
  interval().click()
  const field=()=>document.querySelector('dialog input[aria-label="自动保存间隔"]')
  await wait(field,'Minute field')
  field().focus();field().value='1'
  field().dispatchEvent(new Event('input',{bubbles:true}))
  field().dispatchEvent(new FocusEvent('focusout',{bubbles:true}))
  window.testStatus='interval '+JSON.stringify(s().autoSave)+' '+field()?.outerHTML
  await wait(()=>s().autoSave.minutes===1,'Set minute')
  assert(JSON.parse(localStorage.getItem('pax-autosave-v1')).enabled,'Preference not persisted')
  t.patch({modal:null})
  const start=performance.now()
  t.edit(p=>{p.title='intermediate'})
  await wait(()=>s().backupAt,'Recovery draft')
  assert(s().dirty&&!s().autoSavedAt,'Should wait for interval')
  t.edit(p=>{p.title='automatic'})
  await wait(()=>s().autoSavedAt&&!s().saving,'Timed project save',69000)
  assert(performance.now()-start>=59800,'Ran early')
  assert(!s().dirty,'Auto save did not set clean flag')
  assert(writes.length===1&&writes[0][0]&&!writes[0][1],'Repeated serialization '+JSON.stringify(writes))
  const path=s().path
  const data=await t.call('recent',{path})
  assert(JSON.parse(data.project).title==='automatic','On-disk mismatch')
  t.edit(p=>{p.largeProbe='A'.repeat(12*1024*1024-1)+'🎬画面\n"\\'})
  let draftStart=performance.now(),draftBeat=draftStart,draftGap=0
  const draftTimer=setInterval(()=>{const at=performance.now();draftGap=Math.max(draftGap,at-draftBeat);draftBeat=at},4)
  await t.flushDraft()
  clearInterval(draftTimer)
  const draftMs=performance.now()-draftStart
  const check=await t.call('recover')
  assert(check===JSON.stringify(s().doc),'Draft must exactly match the current project')
  const digest=t.draftReceipt(s().doc)
  assert(digest,'Missing snapshot receipt')
  const startLarge=performance.now()
  let beat=startLarge,worst=0
  const timer=setInterval(()=>{const at=performance.now();worst=Math.max(worst,at-beat);beat=at},4)
  assert(await t.save(false,true),'Large auto-save')
  clearInterval(timer)
  const elapsed=performance.now()-startLarge
  assert(writes.at(-1)[0]&&!writes.at(-1)[1],'Resent large project')
  const large=await t.call('recent',{path})
  assert(large.project===check,'Incomplete large project')
  window.testStatus='Large auto-save '+JSON.stringify({elapsed,worst,draftMs,draftGap,webBytes:writes.at(-1)[1]})
  await new Promise(r=>setTimeout(r,320))
  t.edit(p=>{delete p.largeProbe;p.title='automatic'})
  await t.flushDraft()
  // A different window may have replaced the rolling recovery file.
  await t.call('backup',{json:JSON.stringify({...s().doc,title:'different draft'})})
  const count=writes.length
  assert(await t.save(false,true),'Stale draft fallback')
  assert(writes.length===count+2&&writes[count][0]&&!writes[count+1][0]&&writes[count+1][1]>0,'Wrong stale draft handling')
  assert(JSON.parse((await t.call('recent',{path})).project).title==='automatic','Wrong recovery draft in project')
  window.testStatus='external'
  await new Promise(r=>setTimeout(r,2000))
  t.edit(p=>{p.title='do not overwrite'})
  assert(!await t.save(false,true),'External overwrite allowed')
  assert(s().dirty&&s().autoSaveError,'Missing external edit notice')
  t.setAutoSave({enabled:false})
  assert(!await t.save(false,true),'Disabled save')
  t.setAutoSave({enabled:true})
  await t.openProject(t.empty())
  t.edit(p=>{p.title='unnamed'})
  assert(!await t.save(false,true)&&s().dirty&&!s().path,'Untitled project opened a save dialog')
  await t.flushDraft()
  assert(s().backupAt,'No fallback recovery')
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
