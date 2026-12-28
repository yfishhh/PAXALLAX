import test from 'node:test'
import assert from 'node:assert/strict'
import {scanDrums,selectDrums,drumTempo,beatRate} from '../src/beat-analysis.mjs'
import {musicPlan,musicTracks,defaultMusicTrack,musicEvents,musicWave} from '../src/beat-clock.mjs'
import {writeBeats,clearAutoBeats,beatIndex,removePoint,movePoint,countBeats,visibleMarkers,markerAfter,nearbyMarkers,transformMarkers} from '../src/beat-marks.mjs'
import {LINEAR} from '../src/keyframes.mjs'
import {empty,layer,key,normalize,resizeProject} from '../src/project.mjs'
import {precompose} from '../src/comps.mjs'
import {mappedSoundPlans} from '../src/retime-plans.mjs'
import {signal,analyzePattern} from './beat-fixtures.mjs'

const plan={first:0,last:510,fps:60}
const select=(events,options={})=>selectDrums(events,plan,options)
const onset=t=>({t,weight:1,score:1,bass:1,accent:true,kick:true})
const marks=(...f)=>f.map((f,i)=>({f,accent:!i}))
const close=(x,y,tolerance=.000001)=>assert.ok(Math.abs(x-y)<=tolerance,'Expected '+x+' close to '+y)

test('Percussion detector resolves syncopations and a pickup independently from the estimated pulse',()=>{
  for(const bed of ['','voice','tone','noise']){
    const wave=signal(8.5,analyzePattern(),bed)
    const {events,peaks}=scanDrums(wave)
    assert.equal(peaks.length,850)
    assert.ok(peaks.some(v=>v>.5))
    const selected=select(events)
    assert.equal(selected.length,16)
    selected.forEach(({t,f},i)=>{close(t,.325+i*.5,.006);assert.equal(f,20+i*30)})
    assert.deepEqual(select(events,{mode:'accent'}).map(e=>e.f),[20,140,260,380])
    assert.equal(select(events,{mode:'kick'}).length,8)
    const {bpm,offset}=drumTempo(selected)
    close(bpm,120,.03);close(offset,.325,.006)
    const fine=select(events,{sense:100})
    assert.equal(fine.length,31)
    assert.equal(select(events,{sense:0}).length,4)
    assert.equal(select(events,{sense:100,spacing:350}).length,16)
    assert.deepEqual(select(events,{offset:-1}).map(h=>h.f),selected.map(h=>h.f-1))
    assert.deepEqual(scanDrums(Float32Array.from(wave,v=>v/32768)).events,events)
  }
})
test('Sensitivity adds weaker hits monotonically and never repositions an accepted hit',()=>{
  const {events}=scanDrums(signal(8.5,analyzePattern(),'voice'))
  const competing=[{...onset(.2),score:.72,emphasis:.9},{...onset(.23),score:.96,emphasis:-.05}]
  const strong=sense=>select(competing,{mode:'accent',sense}).map(e=>e.f)
  assert.deepEqual(strong(5),[])
  assert.deepEqual(strong(35),[12])
  assert.deepEqual(strong(95),[12])
  for(const mode of ['all','kick','accent']){
    let before=[]
    for(let sense=0;sense<=100;sense++){
      const f=select(events,{sense,mode}).map(m=>m.f)
      assert.ok(before.every(n=>f.includes(n)))
      assert.deepEqual(f,[...new Set(f)].sort((a,b)=>a-b))
      before=f
    }
  }
})
test('Empty, sustained, quiet and low-level noise beds do not produce spurious downbeats',()=>{
  assert.equal(scanDrums(new Int16Array()).events.length,0)
  for(const kind of ['','tone','voice','noise']){
    const out=select(scanDrums(signal(8.5,[],kind)).events)
    assert.equal(out.length,0,kind);assert.equal(drumTempo(out),null)
  }
  assert.equal(drumTempo([onset(.5),onset(1),onset(1.5)]),null)
  assert.equal(scanDrums(Int16Array.from({length:11000},(_,i)=>i%3)).events.length,0)
})
test('Equal kicks stay visible without assigning arbitrary accents. Relative accents survive modest level differences',()=>{
  for(const amp of [1,.68]){
    const hits=Array.from({length:16},(_,i)=>[.1+i*.5,'bass',i%4?amp:1])
    const detected=select(scanDrums(signal(8.5,hits)).events)
    assert.equal(detected.length,16)
    assert.equal(detected.filter(d=>d.accent).length,amp===1?0:4)
  }
})
test('Attack at frame zero, rest, changing tempo and a late isolated transient create no phantom grid hits',()=>{
  const expected=[0,.48,1.01,1.47,1.88,2.21,2.48,2.75,5.67,6.02,6.24,7.55]
  const out=select(scanDrums(signal(8.5,expected.map(t=>[t,'bass']))).events)
  assert.equal(out.length,expected.length)
  out.forEach((e,i)=>close(e.t,expected[i],.006))
  for(const bpm of [60,72,90,120,145,180,185,197,200,210]){
    const hits=Array.from({length:24},(_,i)=>[i*60/bpm,i%2?'snare':'bass',i%4?.6:.9])
    const events=scanDrums(signal(24*60/bpm,hits,'noise')).events
    const m=selectDrums(events,{fps:60,first:0,last:2000})
    assert.equal(m.length,24);close(drumTempo(m).bpm,bpm,.065)
  }
})
test('Confidence ordering, minimum distance, duplicate frames, offset and exclusive interval edges',()=>{
  const events=[.1,.2,.25,.26,.5,.99,1].map(onset)
  events[1].score=.7
  const p={first:2,last:10,fps:10}
  assert.deepEqual(selectDrums(events,p,{spacing:100}).map(e=>e.f),[3,5,9])
  assert.deepEqual(selectDrums(events,p,{offset:1}).map(e=>e.f),[4,6])
  assert.deepEqual(selectDrums(events,p,{offset:-2}).map(e=>e.f),[3,7])
})

const composition=()=>{
  const p={...empty(),fps:30,frames:300,assets:[{type:'audio',id:'wav',name:'Drums',hasAudio:true,duration:10,path:'probe.wav'}]}
  const l=layer(p,'audio',30,{asset:'wav',end:270})
  p.layers=[l]
  return {p,l,track:()=>musicTracks(p)[0]}
}
const sequence=(p,times)=>selectDrums(musicEvents(p,times.map(onset)),p).map(m=>m.f)
test('Trim, source start, playback rate and work area use the edited audio clock',()=>{
  const {p,l,track}=composition()
  l.start=60;l.source=.5;l.speed=2
  let m=musicPlan(p,track())
  assert.deepEqual(m.intervals,[[2.5,10]])
  assert.deepEqual(sequence(m,[.5,1,2.5,3.5,5.5,7.5,10]),[60,75,105,135])
  assert.equal(musicPlan(p,track(),0,60),null)
  m=musicPlan(p,track(),75,135)
  assert.deepEqual(sequence(m,[2.5,3.5,5.5,7.5,8]),[75,105])
  const peaks=new Float32Array(10*100)
  peaks[350]=1;peaks[549]=.5
  const wf=musicWave(m,[{start:0,end:10,peaks}])
  assert.equal(wf.hz,100);assert.equal(wf.wave[0],1)
  assert.equal(wf.wave[99],.5)
})
test('Reversed interval owns the first source sample, and starts just before the cut',()=>{
  const {p,l,track}=composition()
  l.reversed=true
  const m=musicPlan(p,track())
  assert.deepEqual(sequence(m,[0,1,4,6,7,8]),[60,90,150,240,269])
  const sub=musicPlan(p,track(),60,150)
  assert.deepEqual(sequence(sub,[0,1,4,6,7,8]),[90,149])
})
test('Precomposition keeps local beat IDs and gives the parent its new nested owner; masks silent video',()=>{
  const {p,l,track}=composition()
  const id=l.id
  p.markers=[15,58,279]
  writeBeats(p,id,marks(35,70,190,267),{settings:{sense:65,offset:3}})
  const wrapper=precompose(p,[id],{name:'Track',trim:true})
  const c=p.comps[wrapper.compId]
  assert.deepEqual(c.markers,[5,28,40,160,237])
  assert.equal(c.beatTracks[0].id,id)
  assert.equal(p.beatTracks[0].id,wrapper.id+'/'+id)
  assert.equal(track().id,p.beatTracks[0].id)
  assert.equal(countBeats(p,track().id),4)
  assert.deepEqual(sequence(musicPlan(p,track()),[0,1,4,7.9,8]),[30,60,150,267])
  wrapper.muted=true;l.speed=2
  assert.equal(track().muted,true)
  assert.deepEqual(sequence(musicPlan(p,track()),[0,1,4,7.9,8]),[30,45,90,149])
  const other=layer(p,'audio',0,{asset:'wav',name:'Alternative'})
  p.layers.push(other)
  p.assets.push({type:'video',id:'silent',name:'Silent',duration:9,hasAudio:false})
  p.layers.push(layer(p,'video',0,{asset:'silent'}))
  assert.equal(musicTracks(p).length,2)
  assert.equal(defaultMusicTrack(musicTracks(p)).id,other.id)
  assert.equal(defaultMusicTrack(musicTracks(p),wrapper.id).id,track().id)
  const loaded=normalize(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(loaded.beatTracks,p.beatTracks)
  assert.deepEqual(loaded.comps[wrapper.compId].beatTracks,c.beatTracks)
})
test('Nested different frame rates, reverse plus speed and repeated time-remapping runs agree with the exported mix',()=>{
  const {p,l,track}=composition()
  const w=precompose(p,[l.id],{name:'Retime',trim:true})
  const child=p.comps[w.compId]
  child.fps=60;child.frames=480;l.end=480
  l.speed=1.5;w.reversed=true
  const m=musicPlan(p,track())
  assert.deepEqual(sequence(m,[1.5,3,4.5,6,9]),[90,150,180,210,240])
  w.reversed=false;l.speed=1;l.remapOn=true
  for(const [f,v] of [[0,0],[120,2],[240,2],[360,0],[480,2]])key(l,'timeRemap',f,v,LINEAR)
  const m2=musicPlan(p,track()),mix=mappedSoundPlans(p)[0]
  assert.equal(m2.sections.length,mix.pieces.length)
  for(const [i,q] of m2.sections.entries()){
    const r=mix.pieces[i]
    close(q.start,r.at+mix.start/p.fps);close(q.end,r.stop+mix.start/p.fps)
    close(q.a,r.a);close(q.b,r.b)
  }
  assert.deepEqual(sequence(m2,[.5,1.5]),[45,75,165,195,225,255])
  assert.equal(musicPlan(p,track(),95,140),null)
  assert.deepEqual(sequence(musicPlan(p,track(),142,220),[.5,1.5]),[165,195])
})
test('Manual points always win, overlaps keep separate owners and replace is range-limited',()=>{
  const p={...empty(),markers:[10,80]}
  assert.deepEqual(writeBeats(p,'a',marks(12,10,20,35,55,80)),{count:4,overlap:2})
  writeBeats(p,'b',marks(20,35,66))
  assert.deepEqual(p.markers,[10,12,20,35,55,66,80])
  assert.equal(beatIndex(p).get(20),'accent')
  writeBeats(p,'b',marks(41,65),{replace:false})
  assert.equal(countBeats(p,'b'),5)
  writeBeats(p,'b',marks(23,27,48),{from:20,to:40})
  assert.equal(beatIndex(p).get(20),'beat')
  assert.equal(countBeats(p,'b',20,40),2)
  assert.ok(!p.markers.includes(48))
  writeBeats(p,'a',[])
  assert.deepEqual(p.markers,[10,23,27,41,65,66,80])
  assert.equal(movePoint(p,27,41),false)
  assert.equal(movePoint(p,27,28),true)
  assert.equal(beatIndex(p).has(28),false)
  removePoint(p,65);assert.equal(countBeats(p,'b'),3)
  clearAutoBeats(p)
  assert.deepEqual(p.markers,[10,28,80])
  assert.equal(p.beatTracks,undefined)
})
test('Legacy marker cleanup, hostile metadata, fps conversion and dedup preserve manual status',()=>{
  const p=normalize({...empty(),markers:[7,1,1,9]})
  assert.deepEqual(p.markers,[1,7,9])
  writeBeats(p,'a',marks(10,11,12,13),{settings:{mode:'kick',sense:77,offset:-2,spacing:125}})
  resizeProject(p,1280,720,60,900)
  assert.deepEqual(p.markers,[2,14,18,20,22,24,26])
  assert.equal(p.beatTracks[0].settings.sense,77)
  transformMarkers(p,n=>Math.round(n/8))
  assert.deepEqual(p.markers,[0,2,3])
  assert.equal(beatIndex(p).get(2),undefined)
  assert.equal(beatIndex(p).get(3),'accent')
  const saved=normalize({...empty(),markers:[6],beatTracks:[{id:'a',beats:[6,7],accents:[6,6],settings:{mode:'bad',sense:NaN}}]})
  assert.deepEqual(saved.beatTracks[0].beats,[])
  assert.deepEqual(saved.beatTracks[0].accents,[6])
  assert.equal(saved.beatTracks[0].settings.sense,50)
  assert.throws(()=>normalize({...empty(),beatTracks:[{}]}),/踩点/)
})
test('Zoom clustering leaves full marker navigation and nearest snap queries intact',()=>{
  const p={...empty(),frames:120000,markers:[11,75000]}
  writeBeats(p,'a',Array.from({length:30000},(_,n)=>({f:n*4,accent:!(n%8)})))
  const n=p.markers.length
  const items=visibleMarkers(p,0,p.frames,.01)
  assert.ok(items.length<=301)
  assert.ok(items.find(t=>t.f===11&&t.kind==='manual'))
  assert.equal(p.markers.length,n)
  assert.equal(markerAfter(p.markers,11,-1),8)
  assert.equal(markerAfter(p.markers,11,+1),12)
  assert.equal(markerAfter(p.markers,119996,+1),undefined)
  assert.equal(markerAfter(p.markers,0,-1),undefined)
  assert.deepEqual(nearbyMarkers(p.markers,90002),[90000,90004])
})
