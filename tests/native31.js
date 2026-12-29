(async()=>{
  const t=window.testStudio,rows=[],wait=ms=>new Promise(r=>setTimeout(r,ms))
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  const timeout=async pred=>{for(let i=0;i<400;i++){if(pred())return;await wait(20)}throw Error('Timeout '+String(pred))}
  const note=async msg=>{window.testStatus=msg;await wait(480)}
  await t.openProject({...t.empty(),title:'v31',width:640,height:360,fps:30,frames:40})
  const resolve=name=>t.call('resolve',{path:window.testDir+'\\'+name+'.psd'})
  const psd=await resolve('layered')
  check(psd.type==='image','type')
  const job=t.importArtwork(psd,null,()=>true,()=>{})
  await timeout(()=>t.get().modal?.type==='psd')
  t.get().modal.respond({merged:false,scaleMode:'actual'})
  await job
  let d=t.get().doc
  check(d.layers.length===4&&d.assets.length===4,'PSD layers')
  check(d.assets.every(a=>a.psd&&!a.psd.png&&a.path===psd.path),'linked psd assets')
  check(d.layers[0].folders.length===2&&d.layers[1].blend==='screen'&&d.layers[2].hidden,'PSD folder/opacity')
  const original=JSON.parse(JSON.stringify(d))
  await t.openProject(original)
  await timeout(()=>!t.get().loading)
  check(!t.get().missing?.length&&t.resources.size===4,'PSD reopen '+JSON.stringify(t.get().missing))
  t.edit(p=>{const l=p.layers[0];t.key(l,'position',0,[300,180,0]);t.key(l,'position',10,[380,180,0])})
  const saved=t.get().p
  const changed=await resolve('revision')
  await t.importArtwork(changed,saved.assets[0],()=>true,()=>{})
  d=t.get().doc
  check(d.layers[0].x===310&&d.layers[0].k.position[1].v[0]===390&&d.assets.every(a=>a.path===changed.path),'PSD refresh')
  await note('Layered PSD, reopen and update passed')
  const area=await t.call('dxOpen'),gl=new t.CommandDevice(area.layout)
  const web=new t.Renderer(document.createElement('canvas'),t.sourceOf)
  const dx=new t.Renderer(null,t.sourceOf,gl)
  const p=structuredClone(d)
  const pixels=new Uint8Array(p.width*p.height*4)
  async function render(label,f,opt={}){
    const opts={onDemand:true,playing:false,noDisplay:true,...opt}
    web.render(p,f,opts);web.read(pixels)
    gl.begin(area.view)
    dx.render(p,f,opts)
    const bytes=gl.end(dx.stages[dx.output].texture)
    const ack=await t.call('dxFrame',{ticket:area.ticket,bytes,mode:2,left:5,top:5,width:p.width,height:p.height})
    let sum=0,max=0,diff=0,n=0,center=0
    for(let i=0;i<pixels.length;i++){
      const a=area.view[i],b=pixels[i],e=Math.abs(a-b)
      if(e>6)diff++
      max=Math.max(e,max);sum+=e
      if(i%4===3&&a>100){n++;center+=Math.floor((i/4)%p.width)}
    }
    const mae=sum/pixels.length
    rows.push([label,+mae.toFixed(4),max,diff,ack.stats.draws])
    check(n>0&&mae<1.5&&diff<pixels.length*.008,'DX mismatch '+JSON.stringify(rows))
    return [center/n,area.view.slice(0,pixels.length)]
  }
  try{
    await render('psd',3)
    const a=p.layers[0]
    p.layers=[a];a.scale=225
    t.addPin(a,-38,0,'hold','pp1001')
    t.addPin(a,25,0,'move','pp1002')
    a.pp1002_size=55
    const [initial]=await render('pins',0,{transparent:true})
    a.pp1002_pos=[14,-8]
    const [moved]=await render('deform',0,{transparent:true})
    check(Math.abs(moved-initial)>1,'static DX pins')
    t.addFx(a,'blur')
    a.three=true;a.rx=-7;a.ry=19
    await render('3d blur',5,{transparent:true})
    const title=t.layer(p,'text',0,{text:'PAXALLAX 3.1',size:35,y:278})
    t.changeLetters(title,[0,3,4],'tint',0,false,t.id,[46,169,255])
    t.changeLetters(title,[1],'turn',0,false,t.id,26)
    t.changeLetters(title,[2],'soft',0,false,t.id,2)
    p.layers.push(title)
    await render('letters',8)
    p.frames=12;a.end=12;title.end=12
    const comp=t.precompose(p,[a.id,title.id],{name:'Frozen'})
    const [,source]=await render('comp',1,{transparent:true})
    const signal=new AbortController().signal
    const book=await t.freezeComp(p,comp.compId,0,p.frames,signal)
    t.frozen.commit(p,comp.compId,book)
    const [,frozen]=await render('cached',1,{transparent:true})
    await render('cached later',10)
    await render('cached back',1)
    const mae=frozen.reduce((sum,v,i)=>sum+Math.abs(v-source[i]),0)/frozen.length
    check(mae<1.5&&t.frozen.hits>=6,'Frozen mismatch '+mae)
    const report=await t.inspectFrame(p,1,signal)
    check(report.report.children[0].frozen&&report.wall>=0,'trace')
    t.frozen.clear()
    await note(area.adapter+' '+JSON.stringify(rows)+'; freeze MAE '+mae.toFixed(4)+'; profiler '+report.report.timer)
  }finally{
    web.dispose()
    await t.call('dxClose',{ticket:area.ticket})
    chrome.webview.releaseBuffer(area.view.buffer)
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
