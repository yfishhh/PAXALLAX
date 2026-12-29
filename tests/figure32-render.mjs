import assert from 'node:assert/strict'
import {runner} from './pv32.mjs'
await runner('figure-render',async({page,url})=>{
  await page.goto(url+'/tests/render.html')
  const result=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {layer,empty,sceneAt}=await import('/src/project.mjs')
    const {precompose}=await import('/src/comps.mjs')
    const {addFx}=await import('/src/catalog.mjs')
    const t=await import('/src/figure.mjs')
    const n=512,source=document.createElement('canvas')
    source.width=source.height=n
    const g=source.getContext('2d')
    const p={...empty(),width:n,height:n,frames:120}
    const l=layer(p,'image',0,{w:n,h:n,asset:'cutout'})
    p.layers=[l]
    const base=t.layoutPoints('full',t.figureBounds(l))
    let id=1000
    t.installFigure(l,'full',base,()=>'pp'+id++)
    g.translate(n/2,n/2)
    for(const [r,color] of [['rHand','#f00'],['rElbow','#0f0'],['lFoot','#00f']]){
      g.beginPath();g.arc(...base[r],7,0,Math.PI*2);g.fillStyle=color;g.fill()
    }
    const r=new Renderer(document.querySelector('canvas'),()=>source)
    const out=[],pix=new Uint8Array(n*n*4)
    function sample(f,key,expected){
      r.render(p,f,{transparent:true,noDisplay:true})
      r.read(pix)
      const center=i=>{
        let x=0,y=0,w=0
        for(let j=i;j<pix.length;j+=4){
          const a=pix[j]
          x+=((j>>2)%n+.5)*a;y+=(Math.floor((j>>2)/n)+.5)*a;w+=a
        }
        return [x/w-n/2,y/w-n/2,w/255]
      }
      const delta=(r,i)=>{
        const [x,y,a]=center(i),point=expected[r]
        return {error:Math.hypot(x-point[0],y-point[1]),area:a}
      }
      out.push({key,f,pins:[delta('rHand',0),delta('rElbow',1),delta('lFoot',2)],error:r.gl.getError()})
    }
    const controls=t.dragControls(l,t.figureState(l),'rHand',[0,-87])
    t.applyControls(l,controls,24)
    const at=f=>t.figureState(sceneAt(p,f).map.get(l.id)).points
    for(const f of [0,24,9,17,24,0,13,24])sample(f,'pose',at(f))
    l.puppet.enabled=false;sample(24,'off',base);l.puppet.enabled=true
    addFx(l,'blur')
    sample(24,'effect',at(24))
    l.three=true
    const target=at(24)
    sample(24,'3D card',target)
    precompose(p,[l.id],{name:'Puppet'})
    sample(24,'precomp',target)
    r.dispose()
    return out
  })
  for(const {key,f,pins,error} of result){
    assert.equal(error,0)
    for(const {error,area} of pins){
      assert.ok(Number.isFinite(error)&&error<1.7,key+' frame '+f+': '+JSON.stringify(pins))
      assert.ok(area>70&&area<240,key+' frame '+f+' area '+area)
    }
  }
  assert.deepEqual(result[1],result[4])
  assert.deepEqual(result[0],result[5])
  console.log(result.length+' frames, maximum joint error '+Math.max(...result.flatMap(x=>x.pins.map(k=>k.error))).toFixed(3)+' px')
})
