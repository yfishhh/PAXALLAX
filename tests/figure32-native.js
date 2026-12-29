(async()=>{
  const t=window.testStudio,rows=[]
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  const p={...t.empty(),title:'IK 02',width:640,height:540,fps:30,frames:90}
  const l=t.layer(p,'image',0,{name:'Rig',asset:'artwork',w:480,h:510})
  p.layers=[l]
  let serial=1000
  const base=t.layoutPoints('full',t.figureBounds(l))
  check(t.installFigure(l,'full',base,()=>'pp'+serial++),'create')
  const source=document.createElement('canvas')
  source.width=l.w;source.height=l.h
  const g=source.getContext('2d')
  g.translate(l.w/2,l.h/2)
  g.lineWidth=23;g.lineJoin='round';g.lineCap='round'
  for(const chain of [['head','neck','chest','root'],['lHand','lElbow','lShoulder','chest','rShoulder','rElbow','rHand'],['lFoot','lKnee','lHip','root','rHip','rKnee','rFoot']]){
    g.beginPath()
    for(const r of chain)g.lineTo(...base[r])
    g.strokeStyle='#aaa';g.stroke()
  }
  for(const r of Object.keys(base)){
    g.beginPath();g.arc(...base[r],r==='head'?31:12,0,Math.PI*2)
    g.fillStyle=r.endsWith('Hand')?'#ff7000':'#fff';g.fill()
  }
  t.applyControls(l,t.dragControls(l,t.figureState(l),'rHand',[21,-94],true),18)
  t.applyMotion(l,t.motionPlan(l,24,45,'step',56))
  t.applyMotion(l,t.motionPlan(l,24,45,'nod',85))
  const area=await t.call('dxOpen'),gl=new t.CommandDevice(area.layout)
  const web=new t.Renderer(document.createElement('canvas'),()=>source)
  const dx=new t.Renderer(null,()=>source,gl)
  const pixels=new Uint8Array(p.width*p.height*4)
  async function render(f){
    const options={onDemand:true,playing:false,noDisplay:true,transparent:true}
    web.render(p,f,options);web.read(pixels)
    gl.begin(area.view)
    dx.render(p,f,options)
    const bytes=gl.end(dx.stages[dx.output].texture)
    const ack=await t.call('dxFrame',{ticket:area.ticket,bytes,mode:2,left:5,top:5,width:p.width,height:p.height})
    let total=0,count=0,n=0
    for(let i=0;i<pixels.length;i++){
      const d=Math.abs(area.view[i]-pixels[i])
      total+=d
      if(d>6)count++
      if(i%4===3&&area.view[i]>100)n++
    }
    const mae=total/pixels.length
    rows.push([f,+mae.toFixed(5),count,n,ack.stats.draws])
    check(n>12000&&mae<1.5&&count<pixels.length*.008,'WebGL vs. D3D11 '+JSON.stringify(rows))
    return area.view.slice(0,pixels.length)
  }
  const error=(a,b)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length
  try{
    const first=await render(0),lift=await render(18),step=await render(35)
    await render(63)
    const repeat=await render(18)
    check(error(first,lift)>1&&error(lift,step)>.4,'Arm or leg failed to move')
    check(error(lift,repeat)<.001,'Random seek')
    l.puppet.enabled=false
    const clean=await render(35)
    check(error(first,clean)<.4,'Non-neutral rig '+error(first,clean))
    l.puppet.enabled=true
    l.three=true;l.ry=16
    await render(35)
    window.testStatus=area.adapter+' '+JSON.stringify(rows)+' repeat '+error(lift,repeat)
    await new Promise(r=>setTimeout(r,400))
  }finally{
    web.dispose()
    await t.call('dxClose',{ticket:area.ticket})
    chrome.webview.releaseBuffer(area.view.buffer)
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
