import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,sceneAt,normalize} from '../src/project.mjs'
import {particlesAt,projectParticles} from '../src/particles.mjs'
import {particlePresets,applyParticlePreset,maxParticles,emitters,particleShapes} from '../src/particle-spec.mjs'
import {triggerTimes} from '../src/particle-field.mjs'

function init(opts={}){
  const p={...empty(),width:1280,height:720,fps:30,frames:600,markers:[0,9,17,29],beatTracks:[{beats:[0,9,29],accents:[0,29]}]}
  const l=layer(p,'particles',0,opts)
  p.layers=[l]
  return {p,l}
}
test('all particle recipes keep user animation & shape distributions deterministic across reload and time jumps',()=>{
  const {p,l}=init()
  delete p.beatTracks
  key(l,'spread',0,[500,400,860]);key(l,'spread',60,[600,900,300])
  key(l,'pNoise',0,2);key(l,'pNoise',60,44)
  const before=structuredClone(l.k)
  assert.ok(particlePresets.length>=18)
  for(const [name] of particlePresets){
    applyParticlePreset(l,p,name)
    assert.deepEqual(l.k,before)
    const read=doc=>{
      const scene=sceneAt(doc,13.5)
      return projectParticles(scene,scene.map.get(l.id)).slice(0,50)
    }
    const dots=read(p)
    if(name!=='impact')assert.ok(dots.length>0,name)
    for(const dot of dots)for(const n of Object.values(dot))assert.ok(Number.isFinite(n),name)
    sceneAt(p,201)
    assert.deepEqual(read(normalize(JSON.parse(JSON.stringify(p)))),dots)
  }
})
test('shell spans a true three-dimensional ellipsoid and the ring respects its thickness',()=>{
  const {p,l}=init({wind:0,flow:0,count:96})
  for(const emitter of Object.keys(emitters)){
    Object.assign(l,{emitter,pWidth:5,pRadius:90})
    const dots=particlesAt(l,0,p)
    for(const q of dots){
      const [x,y,z]=[q.x/l.spreadX,q.y/l.spreadY,q.z/l.spreadZ].map(n=>n/.45)
      assert.ok(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<=1.000001)
      if(emitter==='shell')assert.ok(Math.abs(Math.hypot(x,y,z)-1)<1e-6)
      if(emitter==='ring')assert.ok(Math.hypot(x,y)>=.95&&Math.abs(z)<=.05)
      if(emitter==='point')assert.equal(Math.hypot(x,y,z),0)
    }
  }
  for(const particle of Object.keys(particleShapes))assert.ok(particlesAt({...l,particle},0,p).every(q=>q.shape>=0&&q.shape<=10))
})
test('overlapping marker waves, strong beats, finite burst, pre-roll and bounded instance count',()=>{
  const {p,l}=init({emissionMode:'markers',pLife:1,count:130,wind:0,flow:0})
  assert.equal(particlesAt(l,1,p).length,390)
  assert.deepEqual(triggerTimes(l,p,18,1),[1/30,9/30,18/30])
  assert.equal(particlesAt({...l,emissionMode:'accents'},1,p).length,130)
  assert.ok(particlesAt({...l,count:maxParticles},.99,p).length<=maxParticles)
  assert.equal(particlesAt({...l,emissionMode:'burst'},1,p).length,0)
  assert.equal(particlesAt({...l,emissionMode:'stream',pWarm:false},0,p).length,0)
  assert.equal(particlesAt({...l,emissionMode:'stream'},0,p).length,130)
  assert.equal(particlesAt({...l,start:10},.58,p).length,130)
})
test('ballistic integration, acceleration, drag and shutter trails are independent of render cadence',()=>{
  const {p,l}=init({emissionMode:'burst',emitter:'point',pLife:3,pTrail:40,pLaunch:0,wind:0,flow:0,pGravity:700})
  const a=particlesAt(l,.5,p)[0]
  assert.equal(a.y,87.5);assert.equal(a.dy,14)
  assert.ok(particlesAt({...l,pDrag:38},.5,p)[0].y<a.y)
  const b=particlesAt(l,1,p)[0]
  assert.equal(b.y,350)
  assert.deepEqual(particlesAt(l,.5,p)[0],a)
})
