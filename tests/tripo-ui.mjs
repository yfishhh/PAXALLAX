import assert from 'node:assert/strict'
import {launch} from './browser.mjs'
const {page,url,close,errors}=await launch(undefined,{width:1460,height:896})
const by=(name,l=page)=>l.getByRole('button',{name,exact:true})
const panel=page.locator('dialog.tripo')
const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
const rpc=async(name,args={},bad=false)=>{
  const res=await page.evaluate(async ([name,args])=>{
    const reply=await testStudio.handleMcpMessage(JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/call',params:{name,arguments:args}}))
    return JSON.parse(reply).result
  },[name,args])
  const data=res.content[0].text
  assert.equal(res.isError,bad,name+' '+data.slice(0,300))
  return bad?data:JSON.parse(data)
}
const read=()=>page.evaluate(()=>testStudio.selected())
const undo=async()=>{await page.keyboard.press('Control+z');await settle()}
const shot=async name=>{await settle();await page.screenshot({path:'build/layer-tripo/tripo-'+name+'.png'})}
const posted=()=>page.evaluate(()=>window.submissions.length)
try{
  page.setDefaultTimeout(7000)
  await page.goto(url+'/build/test-ui/index.html')
  await page.waitForFunction(()=>window.testStudio&&!testStudio.get().loading)
  await page.evaluate(async()=>{
    const s=testStudio
    await s.openProject({...s.empty(),width:960,height:540,fps:30,frames:120,title:'Tripo QA'})
    const files={name:'Quartz.glb',type:'model',path:'D:/qa/Quartz.glb',url:'/tests/fixtures/Quartz.glb'}
    window.submissions=[]
    let configured=false
    const bridge=async req=>{
      if(req.op==='info')return {configured}
      if(req.op==='configure'){configured=true;return {configured}}
      if(req.op==='balance')return {balance:80.5,frozen:4}
      if(req.op==='forget'){configured=false;return {configured}}
      if(req.op==='submit'){window.submissions.push(req);return {taskId:'test-task-'+window.submissions.length}}
      if(req.op==='status')return {taskId:req.taskId,status:'success',downloadable:true,type:'animate_retarget',credits:2,model_url:'https://no-export'}
      if(req.op==='download')return files
      throw Error('Mock unexpected network call')
    }
    Object.assign(s.tripo,s.makeTripoQueue(bridge,localStorage))
  })
  await by('建模').click()
  const tools=await page.evaluate(async()=>JSON.parse(await testStudio.handleMcpMessage('{"jsonrpc":"2.0","id":1,"method":"tools/list"}')).result.tools)
  for(const key of ['model_create','model_inspect','model_mesh','model_edit','model_animate','tripo_request','tripo_status','tripo_import'])assert.ok(tools.some(t=>t.name===key))
  await by('Tripo 3D',page.locator('.meshShelf')).click()
  await panel.waitFor()
  await shot('initial')
  await by('Tripo 连接设置',panel).click()
  await panel.getByLabel('Tripo API Key').fill('testing-only-credential')
  await by('保存并验证密钥',panel).click()
  await panel.getByText('80.5').waitFor()
  assert.equal(await panel.getByLabel('Tripo API Key').inputValue(),'')
  await by('返回 Tripo 任务',panel).click()
  await panel.getByLabel('模型描述').fill('a ceramic star')
  await by('核对提交内容',panel).click()
  assert.equal(await posted(),0)
  await by('取消本次提交',panel).click()
  assert.equal(await panel.getByLabel('模型描述').inputValue(),'a ceramic star')
  await by('关闭',panel).click()
  await rpc('tripo_request',{action:'text',prompt:'example',path:'D:/bad.png'},true)
  const intent=await rpc('tripo_request',{action:'text',prompt:'a small toy robot',faceLimit:40000})
  assert.equal(intent.status,'awaiting_confirmation')
  await panel.getByText('助手请求确认').waitFor()
  await panel.getByText('a small toy robot').waitFor()
  assert.equal(await posted(),0)
  await shot('review')
  await rpc('tripo_request',{action:'text',prompt:'duplicate'},true)
  await rpc('tripo_confirm',{jobId:intent.jobId},true)
  await by('确认提交到 Tripo',panel).click()
  await page.waitForFunction(()=>window.submissions.length===1)
  assert.equal(await posted(),1)
  const result=await rpc('tripo_status',{jobId:intent.jobId,refresh:true})
  assert.equal(result.status,'success')
  assert.ok(!JSON.stringify(result).includes('no-export'))
  await by('导入为新模型图层',panel).waitFor()
  await shot('success')
  await by('关闭',panel).click()
  const imported=await rpc('tripo_import',{jobId:intent.jobId})
  assert.ok(imported.bones>=20)
  assert.ok(imported.clips>0)
  assert.doesNotMatch(JSON.stringify(imported),/path|url|Quartz/)
  const id=imported.layerId
  assert.equal((await rpc('tripo_status',{jobId:intent.jobId})).layerId,id)
  assert.equal((await rpc('tripo_status',{jobId:intent.jobId,refresh:true})).layerId,id)
  await rpc('tripo_status',{jobId:0},true)
  await rpc('tripo_status',{jobId:intent.jobId,refresh:'yes'},true)
  await rpc('tripo_import',{jobId:''},true)
  assert.equal((await rpc('tripo_import',{jobId:intent.jobId})).layerId,id)
  const info=await rpc('model_inspect',{layerId:id})
  assert.equal(info.bones.length,21)
  const joint=info.bones.find(b=>b.name==='Forearm.L')
  assert.ok(joint)
  const pose=await rpc('model_animate',{layerId:id,playback:{mode:'loop',speed:.5,clip:0,offset:.2,weight:84,inPlace:true},poses:[
    {bone:joint.index,frame:2,rotation:[0,0,0],ease:'linear'},
    {bone:joint.index,frame:32,rotation:[12,25,-30],translation:[0,1,0]},
    {bone:joint.index,frame:62,rotation:[0,0,0]}]})
  assert.equal(pose.keysWritten,4)
  const prop='j'+joint.index+'R'
  const updated=await read()
  assert.equal(updated.rigRate,.5);assert.equal(updated.rigInPlace,true)
  assert.deepEqual(updated.k[prop].map(k=>k.f),[2,32,62])
  await page.evaluate(()=>testStudio.seek(32));await settle()
  assert.deepEqual((await rpc('model_inspect',{layerId:id})).bones.find(b=>b.index===joint.index).rotation,[12,25,-30])
  await page.locator('.rigDock .keyRow[data-property="'+prop+'"] .keyPoint').first().waitFor()
  await shot('posed')
  await rpc('model_animate',{layerId:id,poses:[{frame:3,bone:joint.index,scale:[120,120,120]},{frame:7,bone:9000,rotation:[0,5,0]}]},true)
  assert.deepEqual((await read()).k,updated.k,'invalid batch must not partially apply')
  await undo()
  assert.equal((await read()).k[prop],undefined)
  await page.keyboard.press('Control+y');await settle()
  assert.deepEqual((await read()).k,updated.k)
  const animated=await rpc('tripo_request',{action:'animate',taskId:result.taskId,motion:'jump',inPlace:true})
  await by('确认提交到 Tripo',panel).click()
  await page.waitForFunction(()=>window.submissions.length===2)
  await by('导入为新模型图层',panel).first().waitFor()
  await rpc('tripo_status',{jobId:animated.jobId,refresh:true})
  await by('导入为新模型图层',panel).first().click()
  await panel.waitFor({state:'hidden'})
  const again=await read()
  assert.notEqual(again.id,id);assert.equal(again.asset,imported.assetId)
  await undo()
  assert.equal(await page.evaluate(()=>testStudio.get().p.layers.length),1)
  const cube=await rpc('model_create',{kind:'cube',properties:{position:[444,222,100],bevel:0,fill:'#906633',metallic:60}})
  const l=cube.layerId
  const initial=await rpc('model_inspect',{layerId:l,faceOffset:0})
  assert.equal(initial.triangles,12)
  assert.deepEqual(initial.position,[444,222,100])
  await rpc('model_mesh',{operation:'extrude',layerId:l,part:0,faces:[0,1],inset:8,amount:44})
  const extruded=await rpc('model_inspect',{layerId:l,faceOffset:0})
  assert.ok(extruded.triangles>12)
  await rpc('model_mesh',{operation:'vertex',layerId:l,vertex:0,delta:[8,2,5]})
  assert.equal((await read()).edits.length,2)
  await rpc('model_edit',{layerId:l,part:0,properties:{roughness:26,fill:'#090908'}})
  await rpc('model_edit',{layerId:l,properties:{twist:20,breakOn:true,breakMode:'local',breakCenter:[70,60,0]}})
  await rpc('model_animate',{layerId:l,keys:[{property:'position',value:[444,222,100],frame:1},{property:'position',value:[474,272,110],frame:32},{property:'breakProgress',value:0,frame:0},{property:'breakProgress',value:80,frame:75}]})
  const current=await read()
  assert.deepEqual(current.k.position.map(x=>x.v),[[444,222,100],[474,272,110]])
  assert.equal(current.materials[0].roughness,26)
  assert.equal(current.breakX,70)
  await rpc('model_edit',{layerId:l,properties:{subdiv:3}},true)
  await rpc('model_mesh',{layerId:l,operation:'vertex',vertex:900000,delta:[1,1,1]},true)
  await rpc('model_animate',{layerId:l,poses:[{bone:0,frame:1,rotation:[1,2,3]}]},true)
  const saved=await page.evaluate(()=>JSON.stringify(testStudio.get().doc))
  assert.doesNotMatch(saved,/testing-only-credential|a small toy robot|test-task-1|no-export/)
  const validated=await page.evaluate(()=>testStudio.normalize(JSON.parse(JSON.stringify(testStudio.get().doc))))
  assert.deepEqual(validated.layers.find(v=>v.id===l).k.position,current.k.position)
  assert.deepEqual(validated.layers.find(v=>v.id===id).k[prop],updated.k[prop])
  const store=await page.evaluate(()=>JSON.stringify(localStorage))
  assert.doesNotMatch(store,/testing-only-credential|a small toy robot|no-export/)
  assert.equal(await posted(),2)
  await page.evaluate(()=>testStudio.selectLanguage('en'))
  await by('Tripo 3D',page.locator('.meshShelf')).click()
  await panel.getByText('Task history').waitFor()
  await page.setViewportSize({width:1130,height:720});await settle()
  await shot('en')
  assert.deepEqual(await panel.locator('input,button,.trHistory,.trMain,.trForm').evaluateAll(els=>els.filter(el=>el.scrollWidth>el.clientWidth+3).map(el=>[el.tagName,el.className,el.innerText])),[])
  assert.deepEqual(errors,[])
  console.log('MCP tools, manual consent, independent key storage, two GLB imports, mesh, rig, keys, undo, validation and EN interface OK')
}catch(e){await shot('fail');throw e}finally{await close()}
