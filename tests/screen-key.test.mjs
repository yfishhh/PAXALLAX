import test from 'node:test'
import assert from 'node:assert/strict'
import {keySpec,keyColors,dominantScreen,toHex} from '../src/screen-key.mjs'
import {addFx,specs,fxKey} from '../src/catalog.mjs'
import {layer,empty,normalize,key,value} from '../src/project.mjs'

function picture(fill){
  const w=80,h=64,p=new Uint8ClampedArray(w*h*4)
  for(let i=0;i<w*h;i++){
    const [r,g,b,a=255]=fill(i%w/(w-1),Math.floor(i/w)/(h-1),i)
    p.set([r,g,b,a],4*i)
  }
  return dominantScreen(p,w,h)
}
const rgb=h=>h.slice(1).match(/../g).map(k=>parseInt(k,16))
test('all one-click screens and custom hues win even when a subject fills the center',()=>{
  for(const [,h] of [...keyColors,['custom','#129abb'],['gray','#8e8e8e'],['orange','#ec5d17']]){
    const picked=picture((x,y)=>x>.11&&x<.89&&y>.08&&y<.94?[56,26,102]:rgb(h))
    assert.equal(picked,h)
  }
  assert.equal(picture(()=>[0,0,0,0]),null)
  assert.equal(picture((x,y)=>x<=.84?[1,5,5,20]:[255,0,0,255]),'#ff0000')
  assert.equal(toHex([.3,56.72,300]),'#0039ff')
})
test('uneven lights and foreground occlusion still choose the hue of the cloth',()=>{
  const color=picture((x,y,i)=>x>.29&&x<.72&&y>.1?[242,174,115]:[19+3*Math.sin(i),128+79*x+22*y,27+4*Math.cos(i)])
  const [r,g,b]=rgb(color)
  assert.ok(r>=16&&r<=22&&g>=128&&g<230&&b>=23&&b<=31,color)
  assert.equal(picture((x,y,i)=>i%17===0?[26,132,211]:[17,123,194]),'#117bc2')
})
test('screen keys, user swatches and animated edge controls survive project normalization',()=>{
  assert.equal(specs.screenKey,keySpec)
  const p=empty(),l=layer(p,'shape',0)
  const fx=addFx(l,'screenKey',[],['#bb7755'])
  p.layers=[l]
  assert.equal(l[fxKey(fx,6)],8)
  key(l,fxKey(fx,4),3,-.25);key(l,fxKey(fx,4),10,1.25)
  const copy=normalize(JSON.parse(JSON.stringify(p))).layers[0]
  assert.equal(copy.fx[0].type,'screenKey')
  assert.equal(copy.fx[0].colors[0],'#bb7755')
  assert.equal(value(copy,fxKey(fx,4),10),1.25)
})
