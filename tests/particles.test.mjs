import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,sceneAt,setParent,key,value,normalize,resizeProject,applyShot} from '../src/project.mjs'
import {particlesAt,projectParticles,spreadOf,volume} from '../src/particles.mjs'
import {pos} from '../src/math.mjs'

test('3D seeds remain stable during scrubbing, including zero dimensions and negative flow',()=>{
  const p=empty(),l=layer(p,'particles',0,{wind:0,flow:0,flowZ:-800})
  const original=particlesAt(l,0),later=particlesAt(l,1)
  assert.equal(volume(l),true)
  assert.ok(later.some(a=>a.z>0)&&later.some(a=>a.z<0))
  assert.deepEqual(particlesAt(l,0),original)
  assert.deepEqual(original.map(a=>a.x),later.map(a=>a.x))
  assert.notDeepEqual(original.map(a=>a.z),later.map(a=>a.z))
  for(const [i,k] of ['spreadX','spreadY','spreadZ'].entries()){
    const half=particlesAt({...l,[k]:0},70)
    assert.ok(half.every(a=>a['xyz'[i]]===0))
  }
})
test('one spread key carries XYZ independently of translation, comp resize and save/load',()=>{
  const p=empty(),l=layer(p,'particles')
  p.layers=[l];key(l,'spread',0,[200,400,300]);key(l,'spreadZ',30,900);key(l,'spreadX',30,800)
  assert.deepEqual(l.k.spread.map(k=>k.v),[[200,400,300],[800,400,900]])
  assert.deepEqual(Object.keys(l.k),['spread'])
  resizeProject(p,1280,720,60,900)
  const reopened=normalize(JSON.parse(JSON.stringify(p))).layers[0]
  assert.deepEqual(value(reopened,'spread',30),[500,400,600])
  assert.deepEqual(value(reopened,'position',30),[640,360,0])
  assert.deepEqual(spreadOf({...reopened,three:false}).slice(-1),[0])
})
test('old flat particle scenes keep their framing until depth is introduced',()=>{
  const p=empty(),l=layer(p,'particles');p.layers=[l]
  for(const field of ['spreadX','spreadY','spreadZ','flowZ'])delete l[field]
  normalize(p)
  assert.equal(volume(l),false)
  assert.deepEqual(spreadOf(l),[1920,1080,0])
  l.spreadZ=500;assert.equal(volume(l),true)
})
test('parent transform and camera orbit project each seed at its own XYZ',()=>{
  const p=empty(),l=layer(p,'particles',0,{spreadX:340,spreadY:280,spreadZ:890,flow:0,wind:0})
  const rig=layer(p,'null'),cam=layer(p,'camera',0,{nodeMode:'two'})
  p.layers=[rig,cam,l];setParent(p,l,rig.id,0);rig.ry=33;rig.x+=72;rig.scale=80
  applyShot(p,cam,0,'orbit',1,175)
  const initial=projectParticles(sceneAt(p,0),l),final=sceneAt(p,30)
  const map=new Map(initial.map(a=>[a.i,a]))
  const offsets=[]
  for(const a of projectParticles(final,l)){
    const w=pos(final.world(l.id),a.x,a.y,a.z)
    const [x,y,z]=pos(final.view,...w)
    assert.ok(Math.abs(a.cx-(p.width/2+final.focal*x/z))<1e-5)
    assert.ok(Math.abs(a.cy-(p.height/2+final.focal*y/z))<1e-5)
    if(map.has(a.i))offsets.push(a.cx-map.get(a.i).cx)
  }
  assert.ok(Math.max(...offsets)-Math.min(...offsets)>80)
})
