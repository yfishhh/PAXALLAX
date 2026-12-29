(async()=>{
  // A single synthetic shot exercises the same scene through both project
  // renderers. Compare whole premultiplied RGBA frames and repeated seeks.
  const t=window.testStudio,rows=[],wait=ms=>new Promise(r=>setTimeout(r,ms))
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  const note=async msg=>{window.testStatus=msg;await wait(350)}
  const p={...t.empty(),title:'Mirror',width:960,height:540,fps:30,frames:90}
  const layer=(type,params)=>{const l=t.layer(p,type,0,params);p.layers.push(l);return l}
  const a=layer('camera',{name:'Rail',dof:true,aperture:12,handheld:18,breathing:11,railEase:150,
    rail:{points:[{p:[0,0,0]},{p:[110,50,-10]},{p:[-90,-30,160]}]}})
  const b=layer('camera',{name:'Prime',focal:48,x:515,y:285})
  t.railTiming(a,0,88)
  t.switchCamera(p,42,b.id);t.switchCamera(p,65,a.id)
  const control=layer('null',{three:true,controls:[{name:'Impact',prop:'ctl_impact'}],ctl_impact:0})
  check(t.setParent(p,a,control.id,0),'Camera rig')
  t.key(control,'ry',0,0);t.key(control,'ry',70,6)
  t.key(control,'ctl_impact',0,0);t.key(control,'ctl_impact',68,100)
  const title=layer('text',{text:'P A X A L L A X   /   0 3   ',size:40,three:true})
  const guide=layer('shape',{shape:'ellipse',w:430,h:245,stroke:2,outline:'#cccccc',three:true,hollow:true})
  const field=layer('particles',{three:true,count:68,particleSize:4,spreadZ:96,pGlow:0,pSizeVar:30,pTwinkle:10})
  const poly=t.layer(p,'shape',0,{shape:'star',sides:7,innerRadius:70,w:480,h:260})
  guide.morph=t.matchMorph(t.shapePaths(guide),t.shapePaths(poly))
  guide.morphAmount=0;t.animateVector(guide,'dashOffset',0,87)
  t.attachPath(title,guide,'glyph',[title.x,title.y,title.z])
  title.pathFollow.fit=true;title.followNormal=-38
  t.attachPath(field,guide,'emit',[field.x,field.y,field.z])
  field.pathFollow.fit=true;field.pathFollow.depth=true
  for(const [l,k,start,end] of [[guide,'morphAmount',0,100],[field,'followProgress',0,30],[title,'followProgress',0,40],[a,'focal',34,39]]){
    check(t.addLink(l,control.id,'ctl_impact',k),'Binding '+k)
    Object.assign(l.links.at(-1),{mode:'set',a:start,b:end})
  }
  const box=layer('shape',{shape:'rect',x:525,y:249,w:100,h:177})
  const round=layer('shape',{shape:'ellipse',x:485,y:260,w:168,h:168})
  const crescent=t.combineShapes(t.sceneAt(p,0),[box,round],'difference')
  box.hidden=true;round.hidden=true;crescent.three=true;crescent.z=60
  a.focusTarget=crescent.id;a.target=crescent.id;a.nodeMode='two';p.layers.push(crescent)
  for(let i=0;i<34;i++)layer('shape',{hidden:true})
  await t.openProject(structuredClone(p))
  check(t.get().p.title==='Mirror','Reopen')
  const area=await t.call('dxOpen'),gl=new t.CommandDevice(area.layout)
  const web=new t.Renderer(document.createElement('canvas'),t.sourceOf)
  const dx=new t.Renderer(null,t.sourceOf,gl)
  const pixels=new Uint8Array(p.width*p.height*4)
  async function render(p,label,f){
    const opts={onDemand:true,playing:false,noDisplay:true,transparent:true}
    web.render(p,f,opts);web.read(pixels)
    gl.begin(area.view)
    dx.render(p,f,opts)
    const bytes=gl.end(dx.stages[dx.output].texture)
    const ack=await t.call('dxFrame',{ticket:area.ticket,bytes,mode:2,left:5,top:5,width:p.width,height:p.height})
    let sum=0,diff=0,n=0
    for(let i=0;i<pixels.length;i++){
      const e=Math.abs(area.view[i]-pixels[i]);sum+=e
      if(e>6)diff++
      if(i%4===3&&area.view[i]>100)n++
    }
    const mae=sum/pixels.length
    rows.push([label,+mae.toFixed(5),diff,n,ack.stats.draws])
    check(n>500&&mae<1.5&&diff<pixels.length*.008,'DX mismatch '+JSON.stringify(rows))
    return area.view.slice(0,pixels.length)
  }
  const error=(a,b)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length
  try{
    const doc=t.get().p
    const first=await render(doc,'start',0),mid=await render(doc,'rail',25),before=await render(doc,'precut',41),after=await render(doc,'cut',42)
    check(error(first,mid)>1&&error(before,after)>1,'Expected changing frame and camera cut')
    await render(doc,'prime',58)
    await render(doc,'return',70)
    const repeat=await render(doc,'seek',25)
    check(error(mid,repeat)<.001,'Random seek is not deterministic')
    const target={...t.empty(),width:p.width,height:p.height,frames:120,fps:30,bpm:150,title:'Nest'}
    const plan=t.planShot(target,t.createShot(doc,null,'Overture'),{mode:'beats',beats:5,start:10})
    t.insertShot(target,plan)
    await render(target,'nested',35)
    await render(target,'nested cut',45)
    await note(area.adapter+' '+JSON.stringify(rows)+' repeat '+error(mid,repeat))
  }finally{
    web.dispose()
    await t.call('dxClose',{ticket:area.ticket})
    chrome.webview.releaseBuffer(area.view.buffer)
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
