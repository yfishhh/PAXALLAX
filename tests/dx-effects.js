(async()=>{
  const t=window.testStudio,area=await t.call('dxOpen'),gl=new t.CommandDevice(area.layout)
  const [w,h]=[160,90]
  const tex=document.createElement('canvas')
  tex.width=w;tex.height=h
  const g=tex.getContext('2d'),ramp=g.createLinearGradient(0,0,w,h)
  ;['#f68b34','#cbecfc','#6b3cba','#2d1b65','#161a25'].forEach((c,i)=>ramp.addColorStop(i/4,c))
  g.fillStyle=ramp;g.fillRect(0,0,w,h);g.fillStyle='white';g.font='bold 37px Arial';g.fillText('PV',10,50)
  g.clearRect(17,58,40,19)
  for(let i=0;i<11;i++){g.fillStyle=i%2?'#ea3562':'#141820';g.fillRect(w-6*(i+1),10,3,70)}
  const web=new t.Renderer(document.createElement('canvas'),()=>tex)
  const gpu=new t.Renderer(null,()=>tex,gl)
  const p={...t.empty(),width:w,height:h,frames:90,fps:30}
  const l=t.layer(p,'image',0,{w,h,asset:'item',x:w/2,y:h/2})
  p.layers=[l];p.assets=[{type:'image',id:'item',name:'color'}]
  const pixels=new Uint8Array(w*h*4),results=[]
  const opts={onDemand:true,playing:false,noDisplay:true,transparent:true}
  let visited=0
  for(const type of Object.keys(t.specs)){
    l.fx=[]
    try{
      t.addFx(l,type)
      web.render(p,12,opts);web.read(pixels)
      if(web.gl.getError())throw Error('WebGL draw')
      gl.begin(area.view);gpu.render(p,12,opts)
      const len=gl.end(gpu.stages[gpu.output].texture)
      await t.call('dxFrame',{ticket:area.ticket,bytes:len,mode:2})
      let sum=0,max=0,outliers=0
      for(let i=0;i<pixels.length;i++){
        const d=Math.abs(pixels[i]-area.view[i])
        sum+=d;if(d>5)outliers++
        max=Math.max(max,d)
      }
      results.push([type,+(sum/pixels.length).toFixed(5),max,outliers])
    }catch(e){throw Error(type+' '+e.message+' '+e.stack)}
    if(++visited%80===0)window.testStatus='FX '+visited
  }
  await t.call('dxClose',{ticket:area.ticket})
  chrome.webview.releaseBuffer(area.view.buffer)
  results.sort((a,b)=>b[1]-a[1])
  const summary={
    cases:results.length,exact:results.filter(v=>!v[2]).length,over1:results.filter(v=>v[1]>1).length,
    worst:results.slice(0,28)
  }
  if(visited!==Object.keys(t.specs).length||results.some(q=>q[1]>.3||q[3]>w*h*.005))
    throw Error('Rendering difference '+JSON.stringify(summary.worst.slice(0,4)))
  window.testStatus=JSON.stringify(summary)
  await new Promise(r=>setTimeout(r,450))
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
