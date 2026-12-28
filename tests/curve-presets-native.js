// Real WebView2 profile, three independent processes. No file picker, native
// clipboard or real account. The last run reads the built-in draft format.
window.testStatus='Curve library restart '+window.curveStage
;(async()=>{
  const t=testStudio,stage=window.curveStage,label='逆光 · 起落 02'
  const panel=()=>document.querySelector('.curveShelf')
  const button=()=>Array.from(panel().querySelectorAll('.myCurves .curveThumb')).find(el=>el.textContent===label)
  const pause=ms=>new Promise(r=>setTimeout(r,ms))
  const ok=(pass,msg)=>{if(!pass)throw Error(msg)}
  const eq=(a,b,msg)=>ok(JSON.stringify(a)===JSON.stringify(b),msg)
  const until=async(f,ms=4000)=>{
    const end=performance.now()+ms
    while(!f()){ok(performance.now()<end,'Timed out '+f.toString());await pause(30)}
  }
  ok(t.uiLanguage()===(stage===2?'en':'zh-CN'),'Expected interface language')
  const props=['scale','opacity']
  function prepare(origin){
    const p={...t.empty(),title:origin?'PV 原段':'PV 延展',fps:origin?24:60,frames:300,width:768,height:432}
    const values=origin?[[62,130,71],[83,21,88]]:[[158,49,171],[14,71,32]]
    const times=origin?[[0,16,42],[8,25,75]]:[[29,102,233],[2,32,153]]
    const curves=[[[.17,.92,.24,1],[.92,0,.96,.22]],[[.5,.1,.79,.21],[.2,1.35,.32,1]]]
    for(const [i,prop] of props.entries()){
      const l=t.layer(p,'shape',0,{name:prop,id:(origin?'a':'b')+i,w:200,h:140})
      for(const [j,f] of times[i].entries())t.key(l,prop,f,values[i][j],t.LINEAR)
      if(origin)for(let j=0;j<2;j++){
        // An actual edited handle stores property offsets in source units.
        const [x1,y1,x2,y2]=curves[i][j],a=l.k[prop][j],d=values[i][j+1]-a.v
        a.mode='ease';a.h={0:[x1,d*y1,x2,d*(y2-1)]}
      }
      p.layers.push(l)
    }
    return p
  }
  const from=prepare(true),to=prepare(false)
  const read=p=>props.map((name,i)=>p.layers[i].k[name])
  const endpoint=ks=>ks.map(keys=>keys.map(k=>[k.f,k.v]))
  const tracks=()=>read(t.get().p)
  function verify(){
    const actual=tracks()
    eq(endpoint(actual),endpoint(read(to)),'Times or values moved')
    ok(t.get().p.fps===60&&t.get().p.title===to.title,'Not the destination document')
    let checked=0
    for(const [i,src] of read(from).entries())for(let j=0;j<2;j++)for(let u=0;u<=20;u++){
      const rel=ks=>(t.sample(ks[j],ks[j+1],0,u/20)-ks[j].v)/(ks[j+1].v-ks[j].v)
      ok(Math.abs(rel(src)-rel(actual[i]))<1e-7,'Lost normalized curve '+[i,j,u])
      checked++
    }
    return checked
  }
  const json=stage===3?await t.call('recover'):JSON.stringify(stage===1?from:to)
  ok(json&&await t.openProject(json),'Could not read the project')
  const layers=t.get().p.layers,refs=[]
  for(const [i,prop] of props.entries())for(const k of layers[i].k[prop])refs.push({id:layers[i].id,prop,f:k.f})
  t.patch({selected:layers[0].id,expanded:Object.fromEntries(layers.map(l=>[l.id,true])),
    graph:'value',graphLinked:true,graphProp:'scale',keySelection:refs,curvePanel:true})
  await until(()=>panel()&&document.querySelectorAll('.groupedPlot').length===2)
  await pause(200)
  const ops=panel().querySelectorAll('.curveOperations button')
  ok(ops[1].disabled,'Clipboard leaked from previous process')
  let checked=0
  if(stage===1){
    ok(!button(),'Test profile was not new')
    ops[0].click()
    await until(()=>!ops[1].disabled)
    const field=panel().querySelector('.curveSave input')
    field.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,label)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    await pause(80)
    panel().querySelector('.curveSave button').click()
    await until(button)
    ok(panel().querySelectorAll('.myCurves .curveThumb').length===1,'Duplicate entry')
  }else if(stage===2){
    await until(button)
    const pristine=structuredClone(tracks())
    const clicked=button()
    clicked.click()
    await pause(100)
    eq(tracks(),pristine,'Single click changed the animation')
    clicked.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,detail:2}))
    await until(()=>tracks()[0][0].mode==='ease')
    checked+=verify()
    t.undo()
    eq(tracks(),pristine,'Undo did not restore both tracks')
    t.undo(true)
    checked+=verify()
    await until(()=>panel().querySelectorAll('.curveSave button').length===2)
    panel().querySelectorAll('.curveSave button')[1].click()
    await until(()=>panel().querySelector('.curveRemove'))
    panel().querySelector('.curveRemove button:last-child').click()
    await until(()=>!button())
    checked+=verify()
    const documentText=JSON.stringify(t.get().doc)
    ok(!documentText.includes(label),'Unexpected reference to the preset')
    await t.call('backup',{json:documentText})
    ok(await t.call('hasDraft'),'No draft')
  }else{
    ok(!button()&&!panel().querySelector('.myCurves'),'Deleted preset returned after restart')
    checked+=verify()
  }
  window.testStatus='Preset pass '+JSON.stringify({stage,language:t.uiLanguage(),fps:t.get().p.fps,tracks:tracks().length,points:refs.length,checks:checked})
  await pause(510)
  window.testStatus='ok'
})().catch(err=>window.testStatus='ERR '+err.message+' '+err.stack)
