(async()=>{
  const t=window.testStudio,metric=t.directMetrics,read=t.get,c=t.frameCache
  const assert=(ok,text)=>{if(!ok)throw Error(text)}
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  async function until(cond,text,limit=8000){
    const end=performance.now()+limit
    do{
      assert(!document.querySelector('.errorStage,.crashBackdrop'),'Monitor error')
      if(cond())return
      await wait(12)
    }while(performance.now()<end)
    throw Error(text+' '+JSON.stringify([read().frame,read().playing,metric()]))
  }
  const paused=f=>until(()=>!read().playing&&metric()?.frame===f&&!metric().busy&&metric().backend==='WebGL 2','Pause '+f)
  const active=async()=>{
    await until(()=>metric()?.nativeReady,'Native renderer startup')
    t.play()
    await until(()=>metric()?.nativeFrames>=8&&metric().backend==='Direct3D 11','Show current frame')
    const {nativeStats:q,width,height,nativeError,failed}=metric()
    assert(q.isolated&&q.draws>1&&!failed&&!nativeError,'Missing isolated commands')
    assert(width===960&&height===540&&q.width===960&&q.height===540,'Scaled display')
    assert(!c.frames.size&&!c.horizon&&!c.live.size&&!c.inFlight.size,'Unexpected look-ahead')
    assert(!document.querySelector('.ramBar i'),'Stray cache bars')
  }
  const p={...t.empty(),fps:60,width:960,height:540,frames:600}
  const title=t.layer(p,'text',0,{text:'IN MOTION / 光影',fontSize:48,fill:'#fd7f56',end:600})
  const shape=t.layer(p,'shape',0,{x:480,y:270,w:183,h:65,three:true,rx:18,ry:-12,end:600})
  t.key(title,'position',0,[240,205,0]);t.key(title,'position',500,[650,365,0])
  t.key(shape,'rz',0,0);t.key(shape,'rz',500,468)
  t.addFx(shape,'deepGlow')
  p.layers=[title,shape]
  await t.openProject(p)
  t.setDirectX(true)
  t.setNativeLive(true)
  t.patch({mute:true})
  await paused(0)
  await active()
  const first=metric().adapter
  // Hold one worker acknowledgment. The native packet must not be reused
  // until it is released, but the visible timeline must still advance.
  const port=t.FramePort.prototype,encode=port.encode
  let release,stuck
  port.encode=async function(req,...args){
    const frame=await encode.call(this,req,...args)
    port.encode=encode
    stuck=req.frame
    return new Promise(resolve=>{release=()=>resolve(frame)})
  }
  await until(()=>release,'Hold one packet')
  await until(()=>metric().nativeDelays>0&&metric().frame>stuck+3&&metric().backend==='WebGL 2','Stalled GPU blocked display',1600)
  const recovered=metric().frame
  release()
  await until(()=>metric().backend==='Direct3D 11'&&metric().frame>recovered,'Return from delayed GPU')
  assert(!metric().nativeError&&!metric().failed&&!c.frames.size,'Late packet corrupted compositor')
  const before=document.querySelector('button.tc').textContent
  await until(()=>document.querySelector('button.tc').textContent!==before,'Clock stuck')
  t.patch({reviewPopup:true})
  await until(()=>metric().backend==='WebGL 2','Review overlay')
  t.patch({reviewPopup:false})
  await until(()=>metric().backend==='Direct3D 11','Review return')
  t.pause();t.seek(130)
  await paused(130)
  await wait(110)
  assert(metric().frame===130&&document.querySelector('button.tc').textContent==='00:00:02:10','Stale pause frame')
  t.setDirectX(false)
  await paused(130)
  t.play()
  await until(()=>metric().frame>=141,'Compatibility renderer stopped')
  assert(!metric().nativeReady&&!metric().nativeFrames,'Direct3D switch ignored')
  t.pause()
  for(let i=0;i<4;i++){
    t.setDirectX(true)
    await wait(i%2?36:14)
    t.setDirectX(false)
    await wait(20)
  }
  t.setDirectX(true)
  await active()
  await until(()=>metric().busy,'No pending frame')
  t.setDirectX(false)
  await wait(17)
  t.setDirectX(true)
  t.seek(268)
  await paused(268)
  await active()
  t.pause();t.seek(304)
  await paused(304)
  t.edit(doc=>{doc.layers[0].text='UPDATED'})
  await until(()=>read().p.layers[0].text==='UPDATED','Edit lost')
  await active()
  t.pause()
  await paused(read().frame)
  assert(!metric().failed&&!metric().nativeError,'Unexpected renderer failure')
  window.testStatus='Live transport, UI timecode, native switches, in-flight pause and edits passed on '+first
  await wait(410)
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
