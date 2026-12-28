import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,setParent,normalize,sceneAt} from '../src/project.mjs'
import {exposureTimes,sampleCount,sampleCounts} from '../src/motion-blur.mjs'

test('sampling remains centred, bounded and independent of preview quality',()=>{
  for(const n of sampleCounts)for(const angle of [1,90,180,270,360]){
    const times=exposureTimes(20,angle,n)
    assert.equal(times.length,n)
    assert.ok(times[0]>19.5&&times.at(-1)<20.5)
    assert.ok(Math.abs(times.reduce((a,b)=>a+b,0)/n-20)<1e-10)
    assert.ok(Math.abs((times[1]-times[0])*n-angle/360)<1e-10)
  }
})
test('frame boundaries keep camera cuts, one-frame overlays and hold keys intact',()=>{
  const p=empty(),old=layer(p,'camera',0,{end:5}),active=layer(p,'camera',5)
  const flash=layer(p,'adjust',5,{end:6}),l=layer(p,'shape')
  key(l,'position',0,[5,6,7],'hold');key(l,'position',5,[55,66,77],'hold')
  p.layers=[old,active,flash,l]
  for(const f of [4,5,6]){
    const centre=sceneAt(p,f)
    for(const t of exposureTimes(f,360,16)){
      const s=sceneAt(p,t,undefined,centre)
      assert.equal(s.camera.id,centre.camera.id)
      assert.equal(s.order.includes(flash),f===5)
      assert.equal(s.map.get(l.id).x,f<5?5:55)
    }
  }
})
test('static shots skip accumulation, parent and camera movement activate it and layer opt-in persists',()=>{
  const p=empty(),l=layer(p,'shape',0,{motionBlur:true,three:true}),rig=layer(p,'null',0,{three:true}),cam=layer(p,'camera')
  p.layers=[cam,rig,l]
  const n=playing=>sampleCount(p,sceneAt(p,8),playing)
  assert.equal(n(),1)
  key(rig,'rx',0,0);key(rig,'rx',30,80)
  assert.equal(n(),1)
  setParent(p,l,rig.id,0)
  assert.equal(n(),16);assert.equal(n(true),4)
  setParent(p,l,'',0)
  key(cam,'z',0,-1200);key(cam,'z',30,-1800)
  assert.equal(n(),16)
  l.motionBlur=false
  assert.equal(n(),1)
  l.motionBlur=true
  const old=structuredClone(p)
  delete old.blurLayers;delete old.layers[2].motionBlur;old.motionBlur=true;old.shutterAngle=999;old.blurSamples=500
  normalize(old)
  assert.deepEqual([old.shutterAngle,old.blurSamples,old.layers[2].motionBlur,old.motionBlur],[180,16,true,undefined])
  const excluded=structuredClone(p)
  delete excluded.blurLayers;excluded.motionBlur=true;excluded.layers[2].motionBlur=false
  normalize(excluded)
  assert.equal(excluded.layers[2].motionBlur,false)
  const legacyOff=structuredClone(p)
  delete legacyOff.blurLayers;legacyOff.motionBlur=false
  normalize(legacyOff)
  assert.equal(legacyOff.layers[2].motionBlur,false)
  const fresh=empty(),a=layer(fresh,'shape',0,{motionBlur:true}),b=layer(fresh,'shape')
  fresh.layers=[a,b];normalize(fresh)
  assert.deepEqual([fresh.layers[0].motionBlur,fresh.layers[1].motionBlur],[true,false])
})
