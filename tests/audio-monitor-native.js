window.testStatus='Testing muted preview signal'
;(async()=>{
  const t=testStudio,wait=ms=>new Promise(r=>setTimeout(r,ms))
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  const taps=[]
  // Hook the normal preview graph before its destination. A gain of
  // zero and the host's own mute both prevent output on real speakers.
  const connect=MediaElementAudioSourceNode.prototype.connect
  MediaElementAudioSourceNode.prototype.connect=function(dest,...args){
    if(dest!==this.context.destination)return connect.call(this,dest,...args)
    const analyser=this.context.createAnalyser(),mute=this.context.createGain()
    mute.gain.value=0
    analyser.fftSize=2048
    analyser.connect(mute);mute.connect(dest)
    connect.call(this,analyser)
    taps.push({analyser,el:this.mediaElement})
    return dest
  }
  const file=await t.call('resolve',{path:window.testDir+'\\monitor-qa.wav'})
  const report=[]
  t.setNativeLive(true,1,false)
  await t.openProject({...t.empty(),width:640,height:360,fps:60,frames:360,title:'Monitor test'})
  const asset=await t.makeAsset(file)
  check(asset.type==='audio','Missing test signal')
  t.edit(p=>p.assets.push(asset));t.addMedia(asset,0)
  t.patch({mute:false,loop:false})
  async function play(start,volume){
    t.assign({volume,muted:false})
    t.seek(start)
    await wait(120)
    t.play()
    let max=0,heard=0,drift=[],n=0
    const samples=new Float32Array(2048),begin=performance.now()
    while(performance.now()-begin<1200){
      await wait(23)
      const tap=taps.at(-1)
      if(!tap)continue
      const {el,analyser}=tap
      analyser.getFloatTimeDomainData(samples)
      const peak=samples.reduce((a,x)=>Math.max(a,Math.abs(x)),0)
      if(performance.now()-begin>260){
        // The previous analyser retains its last block while the device reopens.
        max=Math.max(max,peak)
        if(peak>.001)heard++
        n++
        if(!el.seeking)drift.push(Math.abs(t.get().frame/60-el.currentTime)*1000)
      }
    }
    const frame=t.get().frame
    t.pause()
    drift.sort((a,b)=>a-b)
    const p95=drift[Math.floor(.95*drift.length)]
    const result={start,volume,advance:frame-start,n,heard,peak:+max.toFixed(4),p95:Math.round(p95),routes:taps.length}
    report.push(result)
    check(frame>=start+40&&n>=8&&heard>=n*.9&&p95<80,'Signal or clock '+JSON.stringify(result))
    await wait(475)
    check(taps.at(-1).el.paused,'Preview kept playing')
  }
  await play(0,80)
  await play(160,20)
  const ratio=report[0].peak/report[1].peak
  check(ratio>3.7&&ratio<4.3,'Gain ratio '+JSON.stringify(report))
  if(window.testMix){
    const carrier=await t.call('resolve',{path:window.testDir+'\\monitor-mix.mp4'})
    // Compare the native packet path with the generated source bytes.
    // Mix concurrent reads from the same bucket, a short tail and a
    // failed request. A previous read must never leak into a later reply.
    const raw=new Uint8Array(await (await fetch(carrier.url)).arrayBuffer())
    check(raw.length>8192,'Test carrier too short')
    const ranges=[[9,845],[831,847],[1,4096],[819,1],[5,16385],[0,65536],[123,130001],[0,2097152],[raw.length-9,16384]]
    const signal=new AbortController().signal
    async function sample([start,size]){
      const bytes=new Uint8Array(await t.previewRange(carrier.url,start,size,signal))
      const reference=raw.subarray(start,start+size)
      check(bytes.length===reference.length&&bytes.every((x,i)=>x===reference[i]),'Packet mismatch '+start+' / '+size)
    }
    await Promise.all(ranges.map(sample))
    let rejected=false
    try{await t.previewRange(carrier.url,raw.length+3,4096,signal)}catch{rejected=true}
    check(rejected,'Read past the end was accepted')
    for(const span of ranges.reverse())await sample(span)
    report.push({packetChecks:ranges.length*2,shortTail:true,rejected})
    // Two copies of a nested video overlap on a separate, continuous bed.
    // The copies must share the device, preserve both gains, then release it.
    const video=await t.makeAsset(carrier)
    check(video.type==='video'&&video.hasAudio===true,'Missing AAC source')
    t.edit(p=>{
      p.assets.push(video)
      const c={...t.empty(),width:640,height:360,fps:60,frames:360,title:'Nested'}
      delete c.assets;delete c.comps
      c.layers=[t.layer({...c,assets:p.assets},'video',0,{asset:video.id,w:320,h:180,speed:1,volume:100,end:360})]
      p.comps={q:c}
      p.layers.unshift(...[40,25].map(volume=>t.layer(p,'comp',30,{compId:'q',volume,w:640,h:360,end:360})))
    })
    t.seek(0)
    await wait(350)
    t.play()
    await wait(1950)
    const stats=t.packetAudioStats()
    const start=t.get().frame
    t.pause()
    const result={start,active:stats.active,held:stats.held,level:stats.level,blocks:stats.blocks,
      underruns:stats.underruns,lateSamples:stats.lateSamples,error:stats.error}
    report.push(result)
    check(start>75&&stats.active&&stats.held&&stats.blocks>25&&!stats.error&&Math.abs(stats.level-.65)<.0001,
      'Shared sound '+JSON.stringify(result))
    await wait(400)
    check(!t.packetAudioStats().active,'Shared mixer not released')
  }
  window.testStatus='Signal pass '+JSON.stringify(report)
  await wait(600);window.testStatus='ok'
})().catch(e=>window.testStatus='ERR '+e.message+' '+e.stack)
