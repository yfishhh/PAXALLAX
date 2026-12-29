import {runner} from './pv31.mjs'
import assert from 'node:assert/strict'
await runner('puppet-render',async({page,url})=>{
  await page.goto(url+'/tests/render.html')
  const out=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {layer,empty,key}=await import('/src/project.mjs')
    const {addPin}=await import('/src/puppet.mjs')
    const {precompose}=await import('/src/comps.mjs')
    const {addFx}=await import('/src/catalog.mjs')
    const a=document.createElement('canvas')
    a.width=256;a.height=144
    const g=a.getContext('2d')
    g.fillStyle='#ff0000';g.fillRect(65,65,14,14)
    g.fillStyle='#00ff00';g.fillRect(185,65,14,14)
    const r=new Renderer(document.querySelector('canvas'),()=>a)
    const p={...empty(),width:256,height:144}
    const l=layer(p,'image',0,{w:256,h:144,asset:'test',end:70})
    p.layers=[l]
    addPin(l,-56,0,'hold','pp1001')
    addPin(l,64,0,'move','pp1002')
    l.pp1002_size=110
    key(l,'pp1002_pos',0,[0,0])
    key(l,'pp1002_pos',24,[10,25])
    function sample(f){
      const data=new Uint8Array(256*144*4)
      r.render(p,f,{transparent:true,noDisplay:true})
      r.read(data)
      const center=i=>{
        let x=0,y=0,n=0
        for(let j=i;j<data.length;j+=4){const w=data[j];n+=w;x+=((j>>2)%256+.5)*w;y+=((j>>10)+.5)*w}
        return [x/n,y/n]
      }
      return [...center(0),...center(1),r.gl.getError()]
    }
    const first=sample(0),last=sample(24)
    addFx(l,'blur')
    const blur=sample(24)
    l.three=true
    const projected=sample(24)
    precompose(p,[l.id],{name:'Pin'})
    const comp=sample(24)
    r.dispose()
    return {first,last,blur,projected,comp}
  })
  console.log(out)
  for(const [name,a] of Object.entries(out)){
    const expect=name==='first'?[72,72,192,72,0]:[72,72,202,97,0]
    assert.equal(a[4],0)
    assert.ok(a.every((v,i)=>Number.isFinite(v)&&Math.abs(v-expect[i])<1),name)
  }
})
