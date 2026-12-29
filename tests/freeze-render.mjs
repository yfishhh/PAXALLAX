import {runner} from './pv31.mjs'
import assert from 'node:assert/strict'
await runner('freeze-render',async({page,url})=>{
  await page.goto(url+'/tests/render.html')
  const result=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {layer,empty,key,shiftLayer}=await import('/src/project.mjs')
    const {precompose,compLayer}=await import('/src/comps.mjs')
    const {addFx}=await import('/src/catalog.mjs')
    const {freezeComp,inspectFrame}=await import('/src/render-jobs.mjs')
    const {frozen}=await import('/src/frozen-frames.mjs')
    const {frameCache}=await import('/src/frame-cache.mjs')
    const p={...empty(),width:518,height:291,fps:24,frames:14,blurSamples:4}
    const a=layer(p,'shape',0,{w:90,h:52,fill:'#da5cfa',opacity:55})
    const b=layer(p,'shape',0,{w:64,h:36,x:72,y:78,fill:'#ff243f',opacity:90})
    key(a,'position',0,[184,48,0]);key(a,'position',10,[294,198,0])
    addFx(a,'blur');addFx(a,'exposure')
    p.layers=[a,b]
    const inner=precompose(p,[a.id,b.id],{name:'Inner'})
    const outer=precompose(p,[inner.id],{name:'Outer'})
    outer.rz=18;outer.scale=89
    const copy=compLayer(p,outer.compId,3);copy.x-=70;copy.opacity=57;p.layers.push(copy)
    const r=new Renderer(document.querySelector('canvas'),()=>null)
    function render(p,f,preview){
      r.render(p,f,{preview,transparent:true,noDisplay:true})
      const buf=new Uint8Array(p.width*p.height*4)
      r.read(buf)
      return buf
    }
    const frames=[0,2,4,8,13,7,3,8,0],ref=frames.map(f=>render(p,f,false))
    const ac=new AbortController(),id=outer.compId
    const before=await inspectFrame(p,7,ac.signal)
    const book=await freezeComp(p,id,0,p.frames,ac.signal)
    const originalLimit=frameCache.limit
    frozen.commit(p,id,book)
    const use=originalLimit-frameCache.limit
    const after=await inspectFrame(p,7,ac.signal)
    const compare=(p,preview)=>frames.map((f,i)=>{
      const bytes=render(p,f,preview)
      return bytes.reduce((n,v,k)=>Math.max(n,Math.abs(v-ref[i][k])),0)
    })
    const preview=compare(p,true),hits=frozen.hits
    const exported=compare(p,false),ignore=frozen.hits===hits
    const p2=structuredClone(p);p2.layers[0].x-=20
    frozen.sync(p,p2)
    const valid=!!frozen.get(p2,id)
    const p3=structuredClone(p2);p3.comps[inner.compId].layers[0].opacity=12
    frozen.sync(p2,p3)
    const released=!frozen.get(p3,id)&&frameCache.limit===originalLimit
    r.dispose()
    const abort=new AbortController()
    let cancelled=false
    try{await freezeComp(p,id,0,p.frames,abort.signal,()=>abort.abort())}catch(e){cancelled=e.name==='AbortError'}
    const compact=n=>({kind:n.kind,id:n.id,ms:n.ms,frozen:n.frozen,children:n.children.map(compact)})
    return {preview,exported,ignore,hits,valid,released,use,saved:p.frames*p.width*p.height*4-book.bytes,
      cancelled,budget:frameCache.limit===originalLimit,timer:before.report.timer,trace:compact(before.report),after:compact(after.report)}
  })
  console.log(JSON.stringify(result))
  assert.ok(result.preview.every(n=>n===0)&&result.exported.every(n=>n===0)&&result.ignore&&result.hits>0)
  assert.ok(result.valid&&result.released&&result.use>0&&result.saved>0&&result.budget&&result.cancelled)
  assert.ok(result.trace.children.length===2&&JSON.stringify(result.trace).includes('"effect"')&&result.trace.ms>0)
  assert.ok(result.after.children.every(n=>n.frozen&&!n.children.length))
})
