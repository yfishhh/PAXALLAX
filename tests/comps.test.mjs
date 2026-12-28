import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,normalize,shiftLayer,key,setParent,trimRange,sourceTime} from '../src/project.mjs'
import {precompose,compView,storeView,related,canInsert,childFrame,compLayer,mediaTracks,playingAt} from '../src/comps.mjs'

test('move layers together with internal links, tracks, markers and beat grid',()=>{
  const p=empty(),a=layer(p,'text',20,{end:55}),b=layer(p,'null',17,{end:82})
  p.layers=[a,b];p.markers=[10,17,31,82];p.beatOffset=12
  setParent(p,a,b.id,20)
  key(a,'position',23,[1,2,3])
  const ids=related(p,[a.id])
  assert.deepEqual(ids,[a.id,b.id])
  const c=precompose(p,ids,{name:'片头'}),v=compView(p,c.compId)
  assert.deepEqual([c.start,c.origin,c.end,v.frames,a.start,a.origin,a.end,a.k.position[0].f],[17,17,82,65,3,3,38,6])
  assert.equal(a.parent,b.id)
  assert.deepEqual(v.markers,[0,14]);assert.equal(v.beatOffset,-5)
  assert.deepEqual(trimRange(p,c),[17,82])
  shiftLayer(c,7);assert.equal(childFrame(p,c,30),6)
  assert.equal(normalize(JSON.parse(JSON.stringify(p))).comps[c.compId].layers[0].parent,b.id)
})
test('shared references, nested store, frame rates and recursion',()=>{
  const p=empty(),a=layer(p,'shape',18,{end:66})
  p.layers=[a]
  const c=precompose(p,[a.id],{name:'曲名'})
  p.layers.push(compLayer(p,c.compId,100))
  const sub=compView(p,c.compId)
  const d=precompose(sub,[a.id],{name:'字形',trim:false})
  sub.title='新曲名';sub.width=1280;sub.fps=24
  storeView(p,c.compId,sub)
  assert.equal(p.layers[1].w,1280);assert.equal(p.layers[0].name,sub.title)
  assert.equal(childFrame(p,c,48),24)
  assert.equal(canInsert(p,d.compId,c.compId),false)
  assert.equal(canInsert(p,c.compId,c.compId),false)
  assert.equal(canInsert(p,c.compId,d.compId),true)
  normalize(p)
  p.comps[d.compId].layers.push(structuredClone(c))
  assert.throws(()=>normalize(p),/循环/)
  p.comps[d.compId].layers.at(-1).compId='gone'
  assert.throws(()=>normalize(p),/缺少/)
})
test('keep transform animation, original ID, children and effects outside',()=>{
  const p=empty(),a=layer(p,'shape',15,{x:7,opacity:84}),b=layer(p,'text',0,{parent:a.id}),orig=a.id
  p.layers=[a,b];key(a,'position',20,[7,93,12])
  a.fx=[{id:'test'}];a.test_0=3;key(a,'test_0',17,4)
  const c=precompose(p,[a.id],{name:'保留',leave:true})
  assert.equal(c.id,orig);assert.equal(c.id,b.parent);assert.notEqual(a.id,c.id)
  assert.equal(c.k.position[0].f,20);assert.equal(a.k.position,undefined)
  assert.equal(c.test_0,3);assert.equal(c.k.test_0[0].f,17);assert.equal(a.fx.length,0)
  assert.equal(a.x,p.width/2);assert.equal(a.opacity,100)
  normalize(p)
})
test('source time, clipped windows, gain, mute and independent media paths',()=>{
  const p=empty(),audio=layer(p,'audio',12,{end:72,volume:80,source:2,asset:'a'})
  p.layers=[audio]
  const c=precompose(p,[audio.id],{name:'节奏'})
  c.volume=50
  const d=precompose(p,[c.id],{name:'嵌套'})
  d.start=27;d.end=62;d.volume=50
  const copy=compLayer(p,d.compId,100)
  copy.muted=true;p.layers.push(copy)
  const [a,b]=mediaTracks(p)
  assert.deepEqual([a.playIn,a.playOut,a.volume,sourceTime(p,a,27)],[27,62,20,2.5])
  assert.ok(playingAt(a,27)&&!playingAt(a,62))
  assert.deepEqual([b.playIn,b.playOut,b.muted,sourceTime(p,b,115)],[100,160,true,2.5])
  assert.notEqual(a.id,b.id)
})


test('video uses the same quantized child frame as the image renderer',()=>{
  const p=empty(),v=layer(p,'video',6,{end:126,asset:'v'})
  p.layers=[v]
  const c=precompose(p,[v.id],{name:'12 fps'})
  p.comps[c.compId].fps=12
  for(const f of [6,7,8,9,10,11,12,19]){
    const [track]=mediaTracks(p,f)
    assert.equal(playingAt(track,f),true)
    assert.ok(Math.abs(sourceTime(p,track,track.sampleFrame)-childFrame(p,c,f)/12)<1e-6)
  }
})
