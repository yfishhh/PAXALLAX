(async()=>{
  const t=window.testStudio,wait=ms=>new Promise(done=>setTimeout(done,ms))
  const check=(ok,m)=>{if(!ok)throw Error(m)}
  const note=async m=>{window.testStatus=m;await wait(440)}
  t.setNativeLive?.(false)
  const width=640,height=360,fps=24,frames=24
  await t.openProject({...t.empty(),title:'Sync',width,height,fps,frames})
  t.patch({quality:1,mute:true,showHandles:false})
  const a=await t.makeAsset(await t.call('resolve',{path:window.testDir+'\\probe.mp4'}))
  t.edit(p=>p.assets.push(a))
  t.addMedia(a,0)
  let comp
  t.edit(p=>{
    const v=p.layers[0],title=t.layer(p,'text',0,{text:'ORBIT',size:70,name:'V',end:frames})
    t.addFx(v,'exposure')
    t.changeLetters(title,[2],'turn',0,true,t.id,-25)
    t.changeLetters(title,[2],'turn',23,true,t.id,30)
    t.key(title,'opacity',0,60);t.key(title,'opacity',20,100)
    p.layers.unshift(title)
    comp=t.precompose(p,[v.id,title.id],{name:'Video',trim:false})
  })
  const p=t.get().p,child=comp.compId
  check(p.comps[child].frames===frames,'fixture duration')
  const signal=new AbortController().signal,points=[0,1,4,12,17,22,23,3],baseline=[]
  const sample=async(skip)=>{
    const m=new t.AheadMedia(true),r=new t.Renderer(document.createElement('canvas'),l=>m.source(l))
    const errors=[]
    try{
      for(const f of points){
        await m.prepare(p,f,signal)
        check(m.readers.size===(skip?0:1),'Video readers at '+f+' '+m.readers.size)
        const b=new Uint8Array(width*height*4)
        r.render(p,f,{onDemand:true,playing:false,noDisplay:true,inputFor:l=>m.source(l),transparent:true})
        r.read(b)
        if(skip){
          const a=baseline[errors.length]
          const error=b.reduce((total,v,i)=>total+Math.abs(a[i]-v),0)/b.length
          errors.push(+error.toFixed(4))
        }else baseline.push(b)
      }
    }finally{m.clear();r.dispose()}
    return errors
  }
  await sample(false)
  check(baseline[0].some((a,i)=>Math.abs(a-baseline[6][i])>50),'No motion')
  const start=performance.now()
  const book=await t.freezeComp(p,child,0,frames,signal)
  check(book.rendered===frames,'missing frozen frames '+book.rendered)
  t.frozen.commit(p,child,book)
  const errors=await sample(true)
  await note('Original '+width+'x'+height+' '+frames+' frames, '+book.bytes+' bytes. MAE '+JSON.stringify(errors)+' '+Math.round(performance.now()-start)+'ms')
  check(errors.length===points.length&&Math.max(...errors)<.15,'Cached frame mismatch '+JSON.stringify(errors))
  let exports=0,fromCache=0
  const draw=t.Renderer.prototype.render
  t.Renderer.prototype.render=function(p,f,opts){
    const before=t.frozen.hits,result=draw.call(this,p,f,opts)
    if(t.get().working&&opts?.noDisplay&&!opts.onDemand&&p.layers[0]?.type==='comp'){
      exports++
      if(t.frozen.hits!==before)fromCache++
    }
    return result
  }
  await t.renderMovie({format:'mp4',width,height,crf:15,fps,transparent:false,sound:false,start:0,end:frames})
  const done=t.get().modal
  check(done?.type==='done'&&done.frames===frames,'export '+JSON.stringify(done)?.slice(0,220))
  check(exports===frames&&!fromCache,'Export should draw from source '+[exports,fromCache])
  await note('Exported '+done.frames+' frames from original video. Frozen hits in export '+fromCache)
  t.patch({modal:null})
  t.edit(doc=>{doc.comps[child].layers[0].text='XYZ'})
  check(!t.frozen.entries.size,'Editing child did not thaw')
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
