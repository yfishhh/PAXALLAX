(async()=>{
  const t=window.testStudio,area=await t.call('dxOpen'),gl=new t.CommandDevice(area.layout)
  const tex=document.createElement('canvas')
  tex.width=80;tex.height=80
  const pen=tex.getContext('2d')
  pen.fillStyle='#f05629';pen.fillRect(0,0,80,39)
  pen.fillStyle='#aabbcc';pen.fillRect(24,37,20,40)
  pen.fillStyle='rgba(20,120,255,.6)';pen.fillRect(10,10,32,46)
  const web=new t.Renderer(document.createElement('canvas'),()=>tex)
  const gpu=new t.Renderer(null,()=>tex,gl)
  const p={...t.empty(),width:480,height:320,frames:90,blurSamples:8}
  const pixels=new Uint8Array(p.width*p.height*4),results=[]
  const image=t.layer(p,'image',0,{w:80,h:80,asset:'tex',x:240,y:160})
  const text=t.layer(p,'text',0,{text:'PAXALLAX  /  光 影',fontSize:29,x:240,y:160,fill:'#fedacc'})
  const shape=t.layer(p,'shape',0,{w:110,h:140,x:270,y:140,fill:'#0cbdfe',opacity:75,rz:20})
  let step='start'
  try{
    async function render(name,frame=0,opt={}){
      step=name
      const opts={onDemand:true,playing:false,noDisplay:true,...opt}
      web.render(p,frame,opts);web.read(pixels)
      gl.begin(area.view)
      gpu.render(p,frame,opts)
      const len=gl.end(gpu.stages[gpu.output].texture)
      const ret=await t.call('dxFrame',{ticket:area.ticket,bytes:len,mode:name==='card'?3:2,left:45,top:60,width:480,height:320})
      let sum=0,big=0,max=0
      for(let i=0;i<pixels.length;i++){
        const d=Math.abs(pixels[i]-area.view[i]);sum+=d
        if(d>5)big++
        max=Math.max(max,d)
      }
      const mae=sum/pixels.length
      const row=[name,+mae.toFixed(4),max,big,ret.stats.draws]
      results.push(row)
      if(!Number.isFinite(mae)||mae>1)throw Error('Pixel mismatch '+JSON.stringify(row)+' '+JSON.stringify([pixels.slice(0,4),area.view.slice(0,4)]))
    }
    await render('empty')
    p.layers=[image];await render('card')
    image.rz=-38;await render('rotate',1,{transparent:true})
    p.layers=[text,image,shape];await render('type')
    p.layers=[shape,image];shape.three=image.three=true
    image.rx=-22;image.ry=11;image.z=-50
    await render('perspective')
    image.matteSource=shape.id;shape.hidden=true
    await render('track')
    image.matteSource='';shape.hidden=false
    t.addFx(image,'tile',[50,50,100,100,500,300,0,0,0])
    await render('tiles')
    image.fx=[];image.three=false
    for(const fx of ['exposure','mono','invert','tint'])t.addFx(image,fx)
    await render('color')
    image.fx=[];t.addFx(image,'deepGlow')
    await render('glow')
    image.fx=[];image.motionBlur=true
    t.key(image,'position',0,[0,120,0]);t.key(image,'position',10,[420,140,0])
    await render('shutter',4)
    p.layers=[t.layer(p,'model')];p.layers[0].w=p.layers[0].h=p.layers[0].d=100
    await render('model')
    p.layers.unshift(t.layer(p,'light'));await render('light')
    p.layers=[t.layer(p,'particles',0,{count:55})];await render('particles',20)
    window.testStatus=area.adapter+' '+JSON.stringify(results)
    await new Promise(r=>setTimeout(r,360))
  }catch(e){throw Error(step+' '+e.message+' '+e.stack+' results '+JSON.stringify(results))}
  finally{await t.call('dxClose',{ticket:area.ticket});chrome.webview.releaseBuffer(area.view.buffer)}
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
