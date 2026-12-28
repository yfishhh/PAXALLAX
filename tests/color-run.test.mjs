import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,normalize} from '../src/project.mjs'
import {precompose,compView} from '../src/comps.mjs'
import {pointColor,maxColors,colorEnd,colorOrder} from '../src/color-run.mjs'
import {colorFragment,fxTypes} from '../src/shaders.mjs'
import {specs} from '../src/catalog.mjs'

test('New compositions keep floating color precision. Existing documents preserve per-pass quantization.',()=>{
  const p=empty()
  assert.ok(p.floatColors)
  const l=layer(p,'shape')
  p.layers.push(l)
  precompose(p,[l.id],{name:'clip'})
  const key=Object.keys(p.comps)[0]
  const fresh=normalize(structuredClone(p))
  assert.ok(fresh.floatColors&&compView(fresh,key).floatColors)
  delete p.floatColors
  delete p.comps[key].floatColors
  const old=normalize(structuredClone(p))
  assert.equal(old.floatColors,false)
  assert.equal(compView(old,key).floatColors,false)
  p.floatColors=true
  assert.equal(compView(normalize(p),key).floatColors,false)
})

test('Color passes preserve order and break at spatial or unknown effects. Uniform limits do not strand a single pass.',()=>{
  const runs=fx=>{
    const groups=[]
    for(let i=0;i<fx.length;){
      const end=colorEnd(fx,i)
      assert.ok(end>i&&end<=fx.length&&end-i<=maxColors)
      groups.push(colorOrder(fx,i,end))
      i=end
    }
    return groups
  }
  const list=['tint','blur','exposure','vibrance','levels','deepGlow','invert','color','unknown']
  assert.deepEqual(runs(list.map(type=>({type}))),['tint','blur','exposure,vibrance,levels','deepGlow','invert,color','unknown'])
  for(let n=2;n<300;n++){
    const fx=Array.from({length:n},(_,i)=>({type:i%2?'tint':'hsl'}))
    const result=runs(fx)
    assert.ok(result.every(s=>s.includes(',')))
    assert.deepEqual(result.join(',').split(','),fx.map(t=>t.type))
  }
  assert.throws(()=>colorFragment('blur,color'))
  assert.throws(()=>colorFragment(Array(maxColors+1).fill('color').join(',')))
})
test('The linear color pass reads one texel and includes every approved equation',()=>{
  const order=Array.from(pointColor)
  const shader=colorFragment(order.join(','))
  const main=shader.slice(shader.indexOf('vec4 stage'))
  assert.equal((main.match(/texelFetch\(/g)||[]).length,1)
  assert.equal((main.match(/outColor\s*=/g)||[]).length,1)
  assert.doesNotMatch(main,/\b(at|texture|textureLod|atMirror|edgeMag|atClamp|textureGrad)\s*\(/)
  for(const type of order){
    assert.ok(specs[type][2].length<=8)
    assert.ok(main.includes('z=stage'+fxTypes.indexOf(type)+'('),type)
  }
})
