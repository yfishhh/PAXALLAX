window.testStatus='native queue'
;(async()=>{
  const t=window.testStudio,wait=ms=>new Promise(ok=>setTimeout(ok,ms)),q=s=>document.querySelector(s)
  const log=async m=>{window.testStatus=m;await wait(m.startsWith('Capture ')?600:290)}
  function check(ok,message){if(!ok)throw Error(message)}
  async function until(condition,message,ms=16000){
    const start=performance.now()
    do{
      const result=await condition()
      if(result)return result
      await wait(40)
    }while(performance.now()-start<ms)
    throw Error(message+' '+(q('dialog[open]')?.innerText||'').slice(-400))
  }
  const act=(action,key)=>t.call('queueAction',{action,key}),list=async()=> (await t.call('queueList')).items
  const row=async key=>(await list()).find(r=>r.key===key)
  const byName=async title=>(await list()).find(r=>r.title===title)
  const state=async (key,state)=>until(async()=>{
    const r=await row(key)
    if(r?.state==='failed'&&state!=='failed')throw Error(r.title+' '+r.error)
    return r?.state===state&&r
  },'Expected '+state,40000)
  const button=text=>[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent.trim()===text||b.getAttribute('aria-label')===text)
  const click=async text=>{const b=await until(()=>button(text)&&!button(text).disabled&&button(text),'Button '+text,3000);b.click();await wait(80)}
  const opts=(format,frames=18)=>({width:480,height:270,crf:16,encoder:'x264',format,start:0,end:frames,fps:30,transparent:['mov','png','pngseq'].includes(format),sound:!format.startsWith('png')})
  const doc=(title,frames=60)=>({...t.empty(),title,width:480,height:270,frames,fps:30,bpm:132})
  const shot=doc('Orbit',420)
  const guide=t.layer(shot,'null',0,{name:'CONTROL',controls:[{prop:'ctl_orbit',name:'Orbit'}],ctl_orbit:0})
  const hero=t.layer(shot,'shape',0,{name:'Disk',shape:'ellipse',x:64,y:135,w:88,h:88,fill:'#ffffff'})
  t.key(guide,'ctl_orbit',0,0);t.key(guide,'ctl_orbit',419,100)
  check(t.addLink(hero,guide.id,'ctl_orbit','x'),'Link not added')
  Object.assign(hero.links[0],{mode:'set',a:64,b:416})
  shot.layers=[hero,guide]
  await t.openProject(shot)
  await act('stop')
  t.modal('export')
  await until(()=>button('加入渲染队列'),'Queue action missing')
  await log('Capture export32-zh')
  await click('加入渲染队列')
  const first=await until(()=>byName('Orbit'),'First snapshot')
  check(first.state==='queued','Queue was not stopped')
  await until(()=>q('.p32Job'),'Queue did not open')
  await log('Capture queue32-zh')
  await click('继续编辑')
  check(!t.get().working&&!t.get().modal,'Editor still blocked')
  // The application must finish the OLD linked animation despite a new edit
  // and switching to another project before rendering even starts.
  t.edit(p=>{p.title='Revised';p.layers[0].hidden=true})
  const alpha=doc('Soft edge % alpha')
  const a=t.layer(alpha,'shape',0,{shape:'ellipse',x:70,y:135,w:84,h:84,fill:'#ffffff'})
  t.key(a,'x',0,70);t.key(a,'x',17,409)
  alpha.layers=[a]
  await t.openProject(alpha)
  await t.enqueue(t.get().p,opts('pngseq'))
  const seq=await byName(alpha.title)
  check(seq?.state==='queued','PNG sequence not queued')
  await act('pause',seq.key)
  await state(seq.key,'held')
  await log('Native queue · delayed PNG sequence')
  t.selectLanguage('en');await wait(120);t.modal('export')
  await wait(200);await log('Capture export32-en')
  t.modal('renderQueue32');await wait(230);await log('Capture queue32-en')
  t.patch({modal:null});t.selectLanguage('zh-CN');await wait(150)
  await act('start')
  await until(async()=>{
    const r=await row(first.key)
    if(r.state==='failed')throw Error(r.title+' '+r.error)
    return r.done>0
  },'No frames',30000)
  await act('pause',first.key)
  await wait(220)
  const before=await state(first.key,'paused')
  t.modal('renderQueue32')
  await wait(120);await log('Capture queue32-run')
  check((await row(first.key)).done===before.done,'Paused frame counter advanced')
  check(t.get().p.title===alpha.title&&!t.get().working,'Background affected editor')
  t.patch({modal:null})
  await act('resume',first.key)
  await log('Resume '+before.done+'/'+before.total)
  const captured=t.renderSnapshot(t.get().p)
  const add=async(title,format,snapshot=captured,end=18)=>{
    const settings=opts(format,end)
    const json=JSON.stringify({...snapshot,title})
    const result=await t.call('queueAdd',{title,settings,json})
    return result.items.find(r=>r.title===title)
  }
  // Freeze dispatch while verifying ordering. The previous job can finish
  // during the large snapshot transfer, starting the promoted job immediately.
  await act('stop')
  const intermediate=await add('Master','prores'),rgba=await add('Alpha','mov')
  const large=await add('Large','png',{...captured,qaExtra:'X'.repeat(1180000)},1)
  await act('up',large.key)
  check((await list()).filter(r=>r.state==='queued')[0]?.title==='Large','Queue reorder failed')
  await act('cancel',rgba.key)
  await state(rgba.key,'cancelled')
  await act('retry',rgba.key)
  await act('resume',seq.key)
  await act('start')
  await log('Queue · retry cancelled task and reordered large transfer')
  const content=doc('Sources')
  await t.openProject(content)
  for(const name of ['ocean.mp4','still.png']){
    const asset=await t.makeAsset(await t.call('resolve',{path:window.testDir+name}))
    t.edit(p=>p.assets.push(asset));t.addMedia(asset,0)
    if(asset.type==='image')t.assign({scale:12,x:200,y:120})
  }
  await wait(200)
  const template=t.createShot(t.get().p,null,'Portable'),id=await t.saveShot(template)
  const meta=(await t.listShots()).find(r=>r.id===id)
  check(meta&&template.assets.length===2,'Media template save failed')
  await t.archiveShot(meta,true)
  check((await t.listShots()).find(r=>r.id===id).archived,'Archive failed')
  await t.archiveShot(meta,false)
  // A real nested source passes through serialization, the detached worker,
  // ProRes encoding and a subsequent decode in queue32-verify.mjs.
  const puppet=doc('Puppet'),rest=t.layoutPoints('full',{x:-240,y:-135,w:480,h:270})
  const markers=[['rHand','#ffffff'],['lFoot','#464646'],['head','#999999']]
  puppet.layers=markers.map(([name,fill])=>t.layer(puppet,'shape',0,{name,shape:'ellipse',fill,w:16,h:16,x:240+rest[name][0],y:135+rest[name][1]}))
  t.precompose(puppet,puppet.layers.map(l=>l.id),{name:'Cutout',trim:false,width:480,height:270})
  const body=puppet.layers[0]
  let control=1000
  check(body.type==='comp'&&t.installFigure(body,'full',rest,()=>'pp'+control++),'Precomp rig setup')
  const lift=t.dragControls(body,t.figureState(body),'rHand',[0,-51])
  t.applyControls(body,lift,17)
  const rig=await add('Puppet','mov',t.renderSnapshot(puppet),18)
  const media=structuredClone(template)
  media.assets.find(a=>a.type==='image').path=window.testDir+'recover.png'
  const fail=await add('Recover','png',media,1)
  await t.openProject(doc('Edited later'))
  const library=await t.readShot(id,()=>true)
  check(library.doc.assets.every(a=>a.path.startsWith('./Media/')),'Template did not collect media')
  await t.placeShot(library,{mode:'original'})
  const placed=t.get().p
  check(placed.layers[0]?.type==='comp'&&placed.assets.every(a=>a.path.includes('Shots32')),'Media relink failed')
  await t.enqueue(placed,opts('mp4',30))
  const av=await byName('Edited later')
  await log('Template · collected and restored linked A/V')
  const finished=await state(first.key,'done')
  check(finished.done===420&&finished.total===420,'Frame count mismatch')
  for(const j of [large,seq,intermediate,rgba,av,rig]){const ok=await state(j.key,'done');await log(ok.title+' '+ok.done+' '+ok.state)}
  check((await state(fail.key,'failed')).error,'Missing media did not fail')
  await until(()=>q('.p32JobStatus')?.textContent.includes('失败'),'Missed error notification')
  const cancel=await add('Cancel active','mp4',t.renderSnapshot(shot),420)
  await until(async()=>{const r=await row(cancel.key);return r.done>0&&r.state==='rendering'},'No cancellable render')
  await act('cancel',cancel.key);await state(cancel.key,'cancelled')
  await act('remove',cancel.key)
  check(!await row(cancel.key),'Removal failed')
  await act('stop')
  await add('Interrupted','png',captured,1)
  await log('Queue · cancellation cleaned up and a queued job saved')
  window.testStatus='ok'
})().catch(e=>window.testStatus='ERR '+e.message+' '+e.stack)
