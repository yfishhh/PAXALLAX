import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,sceneAt,normalize,blends,matteModes} from '../src/project.mjs'
import {bakeExpression,validateExpression} from '../src/expressions.mjs'
import {related,precompose} from '../src/comps.mjs'
import {sampleCount} from '../src/motion-blur.mjs'

test('expressions: wiggle, time, multi-line variables, vector arithmetic and subframe continuity',()=>{
  const p=empty()
  const l=layer(p,'shape',0,{three:false,x:960,y:540,z:0,rz:10})
  l.expr={
    position:'freq = 3; amp = 40;\nwiggle(freq, amp)',
    rz:'value + time * 90'
  }
  p.layers=[l]
  const s0=sceneAt(p,0).map.get(l.id)
  const s15=sceneAt(p,15).map.get(l.id)
  const s15Sub=sceneAt(p,15.05).map.get(l.id)
  assert.equal(s0.rz,10)
  assert.ok(Math.abs(s15.rz-55)<1e-6)
  // 2D layer wiggle keeps Z untouched while smoothly varying X and Y
  assert.equal(s15.z,0)
  assert.ok(s15.x!==960||s15.y!==540)
  // Subframe continuity for motion blur
  assert.ok(Math.hypot(s15Sub.x-s15.x,s15Sub.y-s15.y)<8)
  // Determinism across repeated calls
  assert.deepEqual(sceneAt(p,15).map.get(l.id),s15)
})

test('expressions: elastic overshoot, bounce, loopOut, pulse, posterizeTime and bakeExpression',()=>{
  const p=empty()
  const a=layer(p,'shape',0,{x:200,y:540,scale:100})
  key(a,'x',0,200)
  key(a,'x',15,800)
  a.expr={position:'elastic(0.08, 2.5, 4)'}
  p.layers=[a]
  // Right after keyframe at f=15, positive incoming velocity causes overshoot > 800, then decays back to 800
  const at17=sceneAt(p,17).map.get(a.id).x
  const at90=sceneAt(p,90).map.get(a.id).x
  assert.ok(at17>805,`expected elastic overshoot > 805, got ${at17}`)
  assert.ok(Math.abs(at90-800)<1)

  // Physical bounce stays <= 800 (bounces back toward approach side)
  a.expr={position:'bounce(0.65, 2200)'}
  const b17=sceneAt(p,17).map.get(a.id).x
  assert.ok(b17<799,`expected bounceback < 799, got ${b17}`)

  // loopOut pingpong
  key(a,'scale',0,100)
  key(a,'scale',10,160)
  a.expr={scale:'loopOut("pingpong")'}
  assert.ok(Math.abs(sceneAt(p,15).map.get(a.id).scale-130)<5)
  assert.ok(Math.abs(sceneAt(p,20).map.get(a.id).scale-100)<1e-4)

  // posterizeTime quantizes motion
  a.expr={scale:'posterizeTime(5); time * 100'}
  assert.equal(sceneAt(p,1).map.get(a.id).scale,sceneAt(p,5).map.get(a.id).scale)
  assert.notEqual(sceneAt(p,1).map.get(a.id).scale,sceneAt(p,7).map.get(a.id).scale)

  // Bake expression into editable keyframes
  a.end=30
  a.expr={rz:'time * 60'}
  const expected=Array.from({length:30},(_,f)=>sceneAt(p,f).map.get(a.id).rz)
  assert.ok(bakeExpression(p,a,'rz'))
  assert.equal(a.expr.rz,undefined)
  expected.forEach((v,f)=>assert.ok(Math.abs(sceneAt(p,f).map.get(a.id).rz-v)<1e-3))

  // Invalid syntax reports readable diagnostic without crashing sceneAt
  const bad=validateExpression('wiggle(3, ','rz',a,0,p)
  assert.equal(bad.ok,false)
})

test('track matte, 24 blend modes, motion blur activation and precompose links',()=>{
  assert.equal(Object.keys(blends).length,24)
  assert.deepEqual(Object.keys(matteModes),['alpha','alphaInvert','luma','lumaInvert','red','redInvert','green','greenInvert','blue','blueInvert'])
  const p={...empty()}
  const matte=layer(p,'text',0,{name:'遮罩字',hidden:true})
  const fill=layer(p,'shape',0,{name:'底图',blend:'screen',matteSource:matte.id,matteMode:'alpha',motionBlur:true})
  matte.expr={position:'wiggle(4, 30)'}
  p.layers=[matte,fill]
  // normalize round-trip preserves blend, matteSource, matteMode and expr
  const copy=normalize(JSON.parse(JSON.stringify(p)))
  assert.equal(copy.layers[1].matteSource,matte.id)
  assert.equal(copy.layers[1].blend,'screen')
  assert.equal(copy.layers[0].expr.position,'wiggle(4, 30)')
  // Motion blur detects animated hidden Track Matte source
  assert.equal(sampleCount(p,sceneAt(p,10),false),16)
  // Precompose dependency detection includes matteSource
  assert.deepEqual(related(p,[fill.id]),[matte.id,fill.id])
  // Precomposing only fill clears broken cross-comp matteSource
  precompose(p,[fill.id],{name:'子合成',trim:true,leave:false,frame:0})
  assert.equal(Object.values(p.comps)[0].layers[0].matteSource,'')
})
