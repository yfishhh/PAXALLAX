(async()=>{
  const t=window.testStudio,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>performance.now()
  const check=(b,m)=>{if(!b)throw Error(m)}
  const note=async m=>{window.testStatus=m;await wait(480)}
  const width=1920,height=1080,frames=36,p={...t.empty(),width,height,fps:30,frames,title:'PAXALLAX'}
  for(let i=0;i<16;i++){
    const x=width*.5+Math.cos(i*Math.PI/8)*540,y=height*.5+Math.sin(i*Math.PI/8)*335
    const l=t.layer(p,i%4?'shape':'text',0,{end:frames,name:'Orbit '+(i+1),x,y,w:325,h:115,text:'ORBIT '+i,size:78,fill:i%2?'#7e7e7e':'#e5e4e1'})
    t.key(l,'position',0,[x-50,y-30,0]);t.key(l,'position',frames-1,[x+50,y+30,0])
    t.key(l,'rz',0,i*22.5+67);t.key(l,'rz',frames-1,i*22.5+95)
    if(l.type==='text'){
      t.changeLetters(l,[2],'pos',0,true,t.id,[0,25])
      t.changeLetters(l,[2],'pos',frames-1,true,t.id,[0,-22])
    }
    t.addFx(l,i%3?'blur':'deepGlow');t.addFx(l,'exposure')
    p.layers.push(l)
  }
  const comp=t.precompose(p,p.layers.map(l=>l.id),{name:'Orbit',trim:false})
  const ctrl=new AbortController(),start=now()
  const book=await t.freezeComp(p,comp.compId,0,frames,ctrl.signal)
  const prepare=Math.round(now()-start)
  t.frozen.commit(p,comp.compId,book)
  check(book.rendered===frames,'Freeze coverage')
  const area=await t.call('dxOpen'),gl=new t.CommandDevice(area.layout)
  const dx=new t.Renderer(null,t.sourceOf,gl)
  const run=async(f,orig)=>{
    const start=now()
    gl.begin(area.view)
    dx.render(p,f,{onDemand:true,playing:true,noDisplay:true,originals:orig})
    const bytes=gl.end(dx.stages[dx.output].texture)
    const packet=now()
    const stat=await t.call('dxFrame',{ticket:area.ticket,bytes,mode:2})
    const end=now()
    check(stat.stats.width===width&&stat.stats.height===height,'Scale changed')
    return {frame:f,ms:end-start,dispatch:packet-start,draws:stat.stats.draws,bytes}
  }
  const timing=list=>{
    const metric=(name,q=.5)=>+list.map(s=>s[name]).sort((a,b)=>a-b)[Math.floor(q*(list.length-1))].toFixed(2)
    return {n:list.length,median:metric('ms'),p95:metric('ms',.95),packet:metric('dispatch'),draws:metric('draws'),size:metric('bytes')}
  }
  try{
    const difference=[],live=[],cached=[]
    for(const f of [0,14,31]){
      await run(f,true)
      const source=area.view.slice(0,width*height*4)
      await run(f,false)
      const error=source.reduce((a,x,i)=>a+Math.abs(x-area.view[i]),0)/source.length
      difference.push(+error.toFixed(5))
      check(error<.7,'Incorrect frame '+f+' diff '+error)
    }
    for(let pass=0;pass<2;pass++){
      for(const originals of (pass?[false,true]:[true,false])){
        for(let f=0;f<frames;f++){
          const r=await run(f,originals)
          if(f>=4)(originals?live:cached).push(r)
        }
      }
    }
    check(cached.every(s=>s.draws<live[0].draws),'Skipping nested rendering failed')
    await note(JSON.stringify({adapter:area.adapter,width,height,prepare,bytes:book.bytes,difference,live:timing(live),cached:timing(cached)}))
  }finally{
    t.frozen.clear()
    await t.call('dxClose',{ticket:area.ticket})
    chrome.webview.releaseBuffer(area.view.buffer)
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
