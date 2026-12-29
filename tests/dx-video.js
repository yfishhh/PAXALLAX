// Compare the actual native texture, including reordered pictures and a
// non-sequential request, with the established decoder at the same PTS.
(async()=>{
  const t=window.testStudio,rows=[]
  const assert=(v,err)=>{if(!v)throw Error(err)}
  const file=await t.call('resolve',{path:window.fixture})
  await t.openProject({...t.empty(),fps:60,title:'Video'})
  t.setDirectX(false)
  const a=await t.makeAsset(file),w=a.width,h=a.height
  t.edit(doc=>{doc.width=w;doc.height=h;doc.frames=600;doc.assets.push(a)})
  t.addMedia(a,0)
  await new Promise(r=>setTimeout(r,230))
  const {p}=t.get(),signal=new AbortController().signal
  const area=await t.call('dxOpen'),media=new t.AheadMedia(true)
  media.directVideo=true
  const source=l=>media.source(l)
  const ref=new t.Renderer(document.createElement('canvas'),source)
  const original=new Uint8Array(w*h*4)
  let port
  try{
    await new Promise((resolve,reject)=>{port=new t.FramePort(area,resolve,reject)})
    const frames=window.framesToTest||[0,1,2,3,4,6,7,8,9,10,11,12,14,16,25,40,6,7,8,9,12,15]
    for(const frame of frames){
      await media.prepare(p,frame,signal)
      const packet=await port.encode({p,frame,revision:4},media)
      const info=await t.call('dxFrame',{ticket:area.ticket,mode:2,bytes:packet.bytes})
      const {pixels}=await port.read(original.length)
      ref.render(p,frame,{width:w,height:h,onDemand:true,noDisplay:true,inputFor:source})
      ref.read(original)
      let sum=0,max=0,over=0
      for(let i=0;i<pixels.length;i++){
        const d=Math.abs(pixels[i]-original[i]);sum+=d
        if(d>1)over++
        if(d>max)max=d
      }
      const row=[frame,packet.video?.state,!!packet.video?.used,packet.video?.error,info.stats.bytes,
        +(sum/pixels.length).toFixed(6),max,over]
      rows.push(row)
      assert(over===0&&sum/pixels.length<.03,'Incorrect video texture '+JSON.stringify(row))
    }
    assert(rows.filter(x=>x[2]).length>=Math.floor(frames.length*.66),'Decoder bypass '+JSON.stringify(rows.slice(0,6)))
    window.testStatus='Video proof '+JSON.stringify({w,h,rows})
    await new Promise(r=>setTimeout(r,400))
  }finally{
    media.clear();ref.dispose();port?.close();t.closeDirectArea(area)
  }
  window.testStatus='ok'
})().catch(e=>{window.testStatus='ERR '+e.message+' '+e.stack})
