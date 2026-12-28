import test from 'node:test'
import assert from 'node:assert/strict'
import {outputRates,outputPlan,exposurePlan} from '../src/output.mjs'
import {layer,empty,sceneAt,key} from '../src/project.mjs'
import {mediaTracks,childFrame,precompose} from '../src/comps.mjs'
import {LINEAR} from '../src/keyframes.mjs'

test('even cadence preserves work range, beats and single-frame cut duration',()=>{
  const p={...empty(),fps:60,frames:700}
  const plan=outputPlan(p,42,643,120)
  assert.deepEqual(outputRates(p),[60,120])
  assert.equal(plan.frames,1202)
  assert.equal(plan.at(0),42);assert.equal(plan.at(1201),642.5)
  assert.equal(plan.frames/plan.fps,601/60)
  const l=layer(p,'adjust',65,{end:66})
  p.layers=[l]
  assert.deepEqual([45,46,47,48].map(i=>sceneAt(p,plan.at(i)).order.length),[0,1,1,0])
  assert.throws(()=>outputPlan(p,0,1,90))
})
test('nested high frame rate motion evaluates fractional keys, audio uses original seconds',()=>{
  const p=empty(),v=layer(p,'video',1,{asset:'m'}),a=layer(p,'audio',1,{asset:'n'})
  key(v,'position',1,[0,0,0],LINEAR);key(v,'position',11,[100,0,0],LINEAR)
  p.layers=[v,a]
  const sub=precompose(p,[v.id,a.id],{name:'inner'})
  const t=childFrame(p,sub,1.5,true)
  assert.equal(t,.5)
  assert.equal(sceneAt(p.comps[sub.compId],t).map.get(v.id).x,5)
  assert.equal(mediaTracks(p,1.5,true)[0].sampleFrame,1.5)
  assert.equal(mediaTracks(p,1.5,true)[1].origin,1)
})
test('smooth shutter follows output time without changing saved settings',()=>{
  const p={...empty(),fps:60,blurSamples:4}
  const l=layer(p,'shape',0,{motionBlur:false});p.layers=[l]
  const {scene,angle}=exposurePlan(p,{outputFps:120,smooth:true})
  assert.equal(angle,180);assert.equal(scene.blurSamples,8)
  assert.ok(scene!==p&&scene.layers[0].motionBlur===true&&l.motionBlur===false&&p.layers[0].motionBlur===false)
  assert.equal(exposurePlan(p,{outputFps:120}).angle,90)
  assert.equal(exposurePlan(p,{outputFps:60,smooth:true}).angle,360)
})
