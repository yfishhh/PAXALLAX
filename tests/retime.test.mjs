import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,normalize,shiftLayer,sourceTime,trimRange} from '../src/project.mjs'
import {mapTime,mapPreset,overrideDuration,setSlow,readSpeed} from '../src/retime.mjs'
import {addFx} from '../src/catalog.mjs'
import {mappedSoundPlans} from '../src/retime-plans.mjs'
import {mediaTracks,precompose,childFrame,compView} from '../src/comps.mjs'
const setup=()=>{
  const p={...empty(),fps:24,frames:180,assets:[{type:'video',id:'v',name:'v',width:384,height:216,duration:4,hasAudio:true}]}
  const l=layer(p,'video',12,{asset:'v',end:60,source:1})
  p.layers=[l]
  return {p,l}
}
test('plain text is still from first to last frame and existing animation survives opening',()=>{
  const p=empty(),l=layer(p,'text')
  assert.deepEqual([l.anim,l.out],['none','none'])
  l.anim='wipe';l.out='fade';p.layers=[l]
  assert.equal(normalize(structuredClone(p)).layers[0].out,'fade')
})
test('remap is identity at activation, keeps source after moving, ping-pongs and holds at a chosen time',()=>{
  const {p,l}=setup()
  mapTime(p,l,true)
  assert.deepEqual(trimRange(p,l),[0,p.frames])
  for(let i=0;i<48;i++)assert.ok(Math.abs(sourceTime(p,l,12+i)-(1+i/24))<1e-5)
  shiftLayer(l,10)
  assert.ok(Math.abs(sourceTime(p,l,46)-2)<1e-6)
  mapPreset(p,l,'ping',0)
  assert.equal(sourceTime(p,l,22),sourceTime(p,l,69))
  assert.ok(readSpeed(p,l,32)>0&&readSpeed(p,l,61)<0)
  const t=sourceTime(p,l,46)
  mapPreset(p,l,'freeze',46)
  assert.equal(sourceTime(p,l,69),t)
  assert.deepEqual(mappedSoundPlans(p),[])
})
test('duration and sound boundaries do not accumulate drift, reverse audio maps the exact trimmed interval',()=>{
  const {p,l}=setup()
  overrideDuration(p,l,()=>addFx(l,'flowSlow'))
  assert.equal(l.end,108)
  for(const n of [13,27,31.5,67,99,50])setSlow(p,l,n)
  assert.equal(l.end,108)
  l.reversed=true;mapTime(p,l,true)
  const [a]=mappedSoundPlans(p)
  assert.equal(a.start,12);assert.equal(a.end,108)
  assert.ok(Math.abs(a.pieces[0].a-3)<1e-6)
  assert.ok(Math.abs(a.pieces.at(-1).b-1)<1e-6)
  assert.ok(Math.abs(readSpeed(p,l,15)+.5)<1e-5)
  normalize(structuredClone(p))
})
test('retimed precompositions keep visible and audible sources on their child clocks',()=>{
  const {p,l}=setup()
  const outer=precompose(p,[l.id],{name:'clip'})
  outer.reversed=true
  const z=mediaTracks(p,12)[0]
  assert.ok(z.sampleActive)
  assert.ok(Math.abs(sourceTime(p,z,12)-(1+47/24))<1e-5)
  assert.equal(childFrame(p,outer,12),47)
  const c=compView(p,outer.compId)
  mapTime(c,c.layers[0],true)
  const [plan]=mappedSoundPlans(p)
  assert.ok(Math.abs(plan.pieces[0].a-3)<1e-5)
  assert.ok(Math.abs(plan.pieces.at(-1).b-1)<1e-5)
})

import {captionClock,projectCaptions,listenRange} from '../src/caption-clock.mjs'
test('slow motion only shrinks auto-extended, otherwise unoccupied composition tails',()=>{
  const {p,l}=setup()
  overrideDuration(p,l,()=>addFx(l,'flowSlow'))
  setSlow(p,l,10)
  assert.equal(p.frames,492)
  setSlow(p,l,25)
  assert.equal(p.frames,204)
  setSlow(p,l,50)
  assert.equal(p.frames,180)
  setSlow(p,l,5)
  p.layers.push(layer(p,'text',220,{end:290}))
  setSlow(p,l,100)
  assert.equal(p.frames,290)
})
test('outer transforms leave flow, board and their keys attached to original media',()=>{
  const {p,l}=setup()
  overrideDuration(p,l,()=>addFx(l,'flowSlow'))
  addFx(l,'flowBlur');addFx(l,'color')
  const k=l.fx.find(q=>q.type==='flowSlow').id+'_a'
  l.k[k]=[{f:14,v:32,e:'hold'}]
  const c=precompose(p,[l.id],{name:'source',leave:true})
  const v=compView(p,c.compId).layers[0]
  assert.deepEqual(c.fx.map(f=>f.type),['color'])
  assert.deepEqual(v.fx.map(f=>f.type),['flowSlow','flowBlur'])
  assert.equal(v.k[k][0].f,2)
  assert.equal(c.k[k],undefined)
  assert.ok(Math.abs(sourceTime(p,v,24)-1.5)<1e-6)
})
test('decoded words map through slow, reverse, hold and repeating time curves',()=>{
  const {p,l}=setup()
  const cue=(text,start,end)=>({text,start,end,timing:[0,.5]})
  const rows=[cue('甲乙',1000,2000),cue('丙丁',2000,3000)]
  const clock=()=>captionClock(p,{start:l.start,end:l.end,a:p.assets[0],mapped:l})
  const map=()=>projectCaptions(rows,clock())
  overrideDuration(p,l,()=>addFx(l,'flowSlow'))
  assert.deepEqual(map().map(q=>[q.start,q.end]),[[500,2500],[2500,4500]])
  l.reversed=true
  const reverse=map()
  assert.deepEqual(reverse.map(q=>q.text),['丙丁','甲乙'])
  assert.deepEqual(listenRange(clock(),reverse[0]),{offset:2,ms:1000,rate:1})
  l.reversed=false;mapPreset(p,l,'ping',20)
  assert.deepEqual(map().map(q=>q.text),['甲乙','丙丁','丙丁','甲乙'])
  mapPreset(p,l,'freeze',20)
  assert.throws(clock,/定格/)
})


import {reverseClip} from '../src/retime.mjs'
test('mirrored keys match the displayed seconds and reverse twice without changing the timing',()=>{
  const {p,l}=setup()
  mapTime(p,l,true)
  l.k.timeRemap.splice(1,0,{f:22,v:2.55,e:'hold'},{f:36,v:1.33,e:[.12,.42,.65,1]})
  l.k.timeRemap[0].h={0:[.31,.09,.78,-.51]}
  const values=()=>Array.from({length:189},(_,i)=>sourceTime(p,l,12+i/4))
  const original=values()
  reverseClip(l)
  assert.deepEqual(l.k.timeRemap.map(k=>k.f),[12,35,49,59])
  for(const k of l.k.timeRemap)assert.equal(sourceTime(p,l,k.f),k.v)
  assert.ok(values().every((v,i)=>Math.abs(v-original[188-i])<1e-7))
  reverseClip(l)
  assert.ok(values().every((v,i)=>Math.abs(v-original[i])<1e-7))
})

