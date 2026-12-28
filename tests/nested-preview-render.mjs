import {launch} from './browser.mjs'
import assert from 'node:assert/strict'

// Small, synthetic compositions. Both paths consume the same sources.
// Compare full premultiplied RGBA, including the pixels outside a moving ROI.
const {page,url,errors,close}=await launch()
try{
  await page.goto(url+'/tests/render.html')
  const report=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {empty,layer,key}=await import('/src/project.mjs')
    const {compLayer}=await import('/src/comps.mjs')
    const {addFx}=await import('/src/catalog.mjs')
    const quick=new Renderer(document.createElement('canvas'),()=>null)
    const ref=new Renderer(document.createElement('canvas'),()=>null)
    const out=[],proof={}
    const comp=(width=416,height=224)=>({...empty(),width,height,fps:60,frames:80,blurSamples:4})
    const parent=child=>{
      const p=comp()
      p.comps.inner=child
      p.layers=[compLayer(p,'inner')]
      return p
    }
    let revision=1
    const sample=(name,p,f,options={})=>{
      const common={transparent:true,noDisplay:true,playing:false,onDemand:true,onDemandRevision:revision,...options}
      function pixels(r,settings){
        r.render(p,f,settings)
        const data=new Uint8Array(r.w*r.h*4)
        r.read(data)
        if(r.gl.getError()||r.gl.isContextLost())throw Error('Invalid GL state '+name)
        return data
      }
      const a=pixels(quick,common)
      const b=pixels(ref,{...common,referencePath:true,uncachedChildren:true})
      let changes=0,max=0,visible=0
      for(let i=0;i<a.length;i++){
        if(a[i]!==b[i]){changes++;max=Math.max(max,Math.abs(a[i]-b[i]))}
        if(i%4===3&&a[i])visible++
      }
      out.push([name,f,changes,max,visible])
    }
    const inner=comp(768,448),masked=parent(inner)
    const src=layer(inner,'shape',2,{end:61,w:194,h:87,hidden:true,three:true,fill:'#fff0ca'})
    const card=layer(inner,'shape',0,{w:82,h:54,motionBlur:true,three:true,fill:'#bad5f3',rz:12,matteSource:src.id})
    key(card,'position',0,[93,172,0]);key(card,'position',53,[602,242,-30])
    inner.layers=[src,card]
    const bottom=layer(inner,'shape',0,{w:21,h:19,x:341,y:180,fill:'#ef6c62'})
    inner.layers.push(bottom)
    for(const f of [24,3,16,0,29,40,52,61,30]){
      sample('moving ROI',masked,f)
      const sub=quick.compSurfaces.slots.get('comp:inner')?.engine
      if(sub?.exposure?.rect&&sub.exposure.width*sub.exposure.height<sub.w*sub.h)proof.crop=true
    }
    const copy=compLayer(masked,'inner',5)
    copy.x+=48
    masked.layers.push(copy)
    revision++
    sample('offset sibling',masked,29)
    proof.siblings=quick.compSurfaces.slots.size
    copy.start=copy.origin=0
    revision++
    sample('same time sibling',masked,29)
    proof.shared=quick.compSurfaces.slots.size
    for(const patch of [{matteMode:'alphaInvert'},{matteMode:'luma',matteBlur:3},
      {matteMode:'alpha',matteBlur:0,matteBlack:12,matteWhite:71},{matteBlack:0,matteWhite:100,matteMix:45}]){
      revision++;Object.assign(card,patch)
      sample('matte '+JSON.stringify(patch),masked,30)
    }
    inner.layers.unshift(layer(inner,'light',0,{x:337,y:90,z:-120,lightType:'point'}))
    revision++
    sample('3D light',masked,26)
    const textDoc=comp(524,372)
    const title=layer(textDoc,'text',0,{end:52,size:12,tracking:7,leading:1.8,font:'Arial',weight:400,
      text:Array.from({length:7},(_,i)=>'A VIEW OF THE NIGHT    '+i+'    XYZ').join('\n'),
      fill:'#ffffff',out:'fade',outDur:.25,motionBlur:true})
    textDoc.layers=[title]
    const titles=parent(textDoc)
    revision++
    sample('cold seek into fade',titles,44)
    proof.fade=!!quick.compSurfaces.slots.get('comp:inner')?.engine.cache.get(title.id)?.fade
    for(const f of [10,18,36,37,38,41,48,51,52,44,7])sample('title',titles,f)
    title.fill='#ffeedd'
    revision++
    sample('edited colour',titles,45)
    title.reveal=27
    revision++
    sample('reveal',titles,45)
    title.reveal=83
    revision++
    sample('reveal expanded',titles,45)
    title.reveal=100
    title.tracking=-2;title.stroke=1
    revision++
    sample('overlapping glyphs',titles,45)
    const glow=comp(365,193)
    const light=layer(glow,'shape',0,{shape:'ellipse',w:61,h:84,motionBlur:true})
    key(light,'position',0,[20,50,0]);key(light,'position',23,[327,91,0])
    addFx(light,'deepGlow',[95,64,40,38,0,0,0])
    const flat=layer(glow,'shape',0,{w:375,h:49,opacity:35,y:163})
    addFx(flat,'blur',[3])
    glow.layers=[light,flat]
    revision++
    for(const f of [0,4,15,23])sample('packed glow',glow,f)
    proof.tiles=!!quick.glowTiles
    glow.blurSamples=16
    revision++
    sample('16 taps',glow,18)
    light.fill='#ffa678'
    revision++
    sample('nonwhite glow',glow,18)
    // Opaque top-level passes rotate four RGBA8 attachments at full
    // shutter quality. Exercise both sides of the sample-count threshold
    // and an opaque-to-transparent switch on the same context.
    glow.bg='#643669'
    const cut=layer(glow,'shape',0,{w:128,h:97,hidden:true,x:149,y:75,fill:'#ffd7c4'})
    flat.matteSource=cut.id
    glow.layers.unshift(cut)
    for(const n of [4,8,16,32,12,16]){
      glow.blurSamples=n
      revision++
      sample('opaque '+n,glow,7,{transparent:false})
      sample('opaque second '+n,glow,9,{transparent:false})
      sample('transparent '+n,glow,8)
    }
    proof.four=!!quick.exposure?.four||navigator.deviceMemory<8
    // A fitted cache uses rounded child dimensions. Its idle glyph upload
    // must match the render signature at that exact scale. Changing an
    // attribute before the frame is requested must skip the stale upload.
    await document.fonts.ready
    const labelDoc=comp(723,407)
    const label=layer(labelDoc,'text',0,{text:'SAMPLE 02',size:37,anim:'none',out:'none',fill:'#ffd3a2'})
    labelDoc.layers=[label]
    const fitted=parent(labelDoc)
    const options={preview:true,onDemand:false,width:273,height:147,transparent:false}
    for(const edit of [false,true]){
      revision++
      quick.compSurfaces?.dispose()
      quick.prepareType(fitted,()=>true,options.width/fitted.width)
      const start=performance.now()
      while(!quick.typeSources.entries.size&&performance.now()-start<1200)await new Promise(resolve=>setTimeout(resolve,15))
      const entry=[...quick.typeSources.entries][0]
      if(!entry)throw Error('Missing idle text upload')
      if(edit)label.text='UPDATED 03'
      sample(edit?'changed while loading':'fitted idle text',fitted,17,options)
      const used=quick.compSurfaces.slots.get('comp:inner')?.engine.cache.get(label.id)
      if(!used||(!edit)!==(used.texture===entry.texture))throw Error('Idle texture selected incorrectly: '+edit)
      quick.typeSources.clear()
    }
    quick.dispose();ref.dispose()
    return {out,proof}
  })
  const changed=report.out.filter(v=>v[2])
  console.log('Nested preview frames',report.out.length,'coverage',report.proof,'differences',changed)
  assert.ok(report.out.some(v=>v[4]>2000))
  assert.deepEqual(report.proof,{crop:true,siblings:2,shared:1,fade:true,tiles:true,four:true})
  assert.deepEqual(changed,[])
  assert.deepEqual(errors,[])
}finally{await close()}
