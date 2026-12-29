(async()=>{
  const t=testStudio
  const ok=(cond,msg)=>{if(!cond)throw Error(msg)}
  const wait=async fn=>{
    for(let i=0;i<800;i++){if(fn())return;await new Promise(r=>setTimeout(r,25))}
    throw Error('Collection timed out '+document.querySelector('dialog')?.textContent)
  }
  const text=()=>document.querySelector('dialog.package .modalBody')?.textContent||''
  const run=async()=>{
    t.modal('package')
    await wait(()=>document.querySelector('dialog.package button.solid'))
    const start=document.querySelector('dialog.package button.solid')
    ok(!start.disabled,text())
    start.click()
    await wait(()=>document.querySelector('dialog.package [role=alert]')||document.querySelector('dialog.package .modalBody p[translate=no]:not([role])'))
    ok(!document.querySelector('dialog.package [role=alert]'),text())
    t.patch({modal:null})
    await wait(()=>!document.querySelector('dialog.package'))
  }
  if(!window.relocated){
    const p={...t.empty(),width:640,height:360,title:'收纳 Test',notes:'x'.repeat(1100000)}
    const rows=['A\\art.png','B\\art.png','A\\art.png','beep.wav','clip.mp4','satin.obj','tiles.gltf']
    for(const [i,file] of rows.entries()){
      const path=window.testDir+file
      p.assets.push({id:'s'+i,name:file.split('\\').pop(),path,type:['image','image','image','audio','video','model','model'][i]})
    }
    p.assets.push({id:'builtin',basis:'corners',name:'Corners',type:'image',width:400,height:300})
    p.comps.c={title:'Child',width:640,height:360,bg:p.bg,frames:90,fps:30,layers:[t.layer(p,'image',0,{asset:'s0',w:200,h:200})],markers:[],bpm:120,beatOffset:0}
    p.layers=[t.layer(p,'comp',0,{compId:'c',w:640,h:360}),t.layer(p,'video',0,{asset:'s4',w:640,h:360}),t.layer(p,'audio',0,{asset:'s3'})]
    await t.openProject(p)
    ok(t.get().missing.length===0,'missing '+JSON.stringify(t.get().missing))
    const before=JSON.stringify(t.get().doc)
    await run()
    ok(JSON.stringify(t.get().doc)===before,'Current project mutated')
    await run()
    let denied=false
    try{await t.call('packProject',{ticket:'test',name:'unsafe',files:[{path:p.assets[0].path,dest:'./Media/../bad.png'}],json:'{}'})}catch{denied=true}
    ok(denied,'Invalid path accepted')
  }else{
    const path=window.testDir+'Moved\\收纳 Test.pvx'
    const reload=async()=>{
      const data=await t.projectCall('resolve',{path})
      const encoded=String(data.project)
      ok(!encoded.includes('test-profile')&&!encoded.includes('collected')&&!encoded.includes('Moved')&&encoded.includes('./Media/Images/'),'Absolute file path stored')
      await t.openProject(data.project,data.path)
      ok(t.get().missing.length===0,'Relink '+JSON.stringify(t.get().missing))
      const p=t.get().doc
      ok(p.assets.filter(a=>a.path?.includes('Moved\\Media\\')).length===7,'Wrong absolute path')
      ok(p.assets[0].path===p.assets[2].path&&p.assets[0].path!==p.assets[1].path,'Collision/dedup')
      ok(p.comps.c.layers[0].asset==='s0'&&p.notes.length===1100000,'Child or large data missing')
      for(const i of ['s5','s6'])ok(t.resources.get(i)?.asset.hasTexture,'Model texture missing '+i)
    }
    await reload()
    ok(await t.save(),'Package save')
    await reload()
    // A recovery draft deliberately has absolute paths. Auto-save must
    // keep the portable paths even when a verified draft exists.
    t.setAutoSave({enabled:true,minutes:7})
    t.edit(p=>{p.title='自动保存 · package'})
    await t.flushDraft()
    ok(t.draftReceipt(t.get().doc),'Missing package receipt')
    ok(await t.save(false,true),'Package auto-save '+t.get().autoSaveError)
    ok(!t.get().dirty&&t.get().autoSavedAt,'Package remained dirty')
    ok(!await t.call('hasDraft'),'Portable save offered an obsolete absolute-path draft')
    await reload()
    ok(t.get().doc.title==='自动保存 · package','Lost automatic change after re-open')
    t.edit(p=>{p.title='第二次 · package'})
    await t.flushDraft()
    const newer=JSON.stringify({...t.get().doc,title:'other session'})
    await t.call('backup',{json:newer})
    ok(await t.save(false,true),'Second portable save')
    ok(await t.call('recover')===newer,'Another session lost its recovery draft')
    await reload()
    ok(t.get().doc.title==='第二次 · package','Wrong snapshot saved')
    let denied=false
    try{await t.call('packResolve',{project:path,file:'./Media/../../A/art.png'})}catch{denied=true}
    ok(denied,'Outside package path accepted')
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
