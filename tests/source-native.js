(async()=>{
  const t=testStudio,sleep=n=>new Promise(r=>setTimeout(r,n))
  const assert=(v,msg)=>{if(!v)throw Error(msg)}
  async function until(fn,label){
    for(let i=0;i<300;i++){
      const result=fn()
      if(result)return result
      await sleep(25)
    }
    throw Error('Timeout: '+label)
  }
  await t.openProject({...t.empty(),width:640,height:360,fps:30,frames:60})
  t.setDirectX(false)
  const files=[]
  for(const path of window.sources)files.push(await t.makeAsset(await t.call('resolve',{path})))
  t.edit(p=>{p.assets.push(...files)})
  t.addMedia(files[0],0)
  t.edit((p,l)=>{
    l.name='Edited layer';l.mirrorX=true
    t.key(l,'position',0,[325,174,0],t.LINEAR)
    t.key(l,'position',27,[310,188,0],t.LINEAR)
  })
  t.seek(14)
  const original=JSON.stringify(t.selected())
  const area=await t.call('dxOpen'),media=new t.AheadMedia(true),controller=new AbortController()
  media.directVideo=true
  const pixels=[]
  let port
  try{
    await new Promise((resolve,reject)=>{port=new t.FramePort(area,resolve,reject)})
    const check=async n=>{
      const {p,frame,revision}=t.get(),asset=files[n].id
      assert(frame===14&&t.selected().asset===asset,'wrong timestamp or asset')
      assert(JSON.stringify({...t.selected(),asset:files[0].id})===original,'lost layer properties')
      await media.prepare(p,frame,controller.signal)
      const packet=await port.encode({p,frame,revision},media)
      await t.call('dxFrame',{ticket:area.ticket,mode:2,bytes:packet.bytes})
      const capture=await port.read(p.width*p.height*4),o=(180*p.width+320)*4
      const rgba=Array.from(capture.pixels.slice(o,o+4))
      pixels.push(rgba)
      assert(rgba[n*2]>200&&rgba[(1-n)*2]<40&&rgba[3]===255,'stale D3D source '+JSON.stringify(pixels))
      await t.seekExact(p,frame,false,AbortSignal.timeout(5000))
      const v=t.sourceOf(t.selected())
      assert(v?.readyState>=2&&v.src===t.resources.get(asset).url,'lost paused/export decoder')
    }
    await check(0)
    const launch=await until(()=>document.querySelector('.inspector .layerSource button'),'inspector')
    launch.click()
    const item=await until(()=>document.querySelector('dialog.sourcePicker[open] [role="option"]'),'source list')
    assert(item.textContent.includes('blue.mp4'),'wrong candidate')
    item.click()
    const accept=await until(()=>document.querySelector('dialog.sourcePicker .modalFoot button.solid:enabled'),'apply')
    accept.click()
    await until(()=>!t.get().modal,'close')
    await check(1)
    for(let i=0;i<3;i++){
      t.undo();await check(0)
      t.undo(true);await check(1)
    }
    assert(files.every(a=>t.resources.get(a.id)?.el.src),'library decoder released')
    window.testStatus='Source proof '+JSON.stringify(pixels)
    await sleep(450)
  }finally{
    media.clear();port?.close();t.closeDirectArea(area)
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
