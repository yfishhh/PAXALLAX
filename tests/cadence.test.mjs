import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,normalize,key,sceneAt,shiftLayer} from '../src/project.mjs'
import {addFx,fxKey,removeFx} from '../src/catalog.mjs'
import {mediaTracks,pictureTracks,playingAt,precompose} from '../src/comps.mjs'
import {retimed,sourceTime,reverseClip,mapPreset} from '../src/retime.mjs'
import {mappedSoundPlans} from '../src/retime-plans.mjs'
import {snapshotFxPreset,userFxLayers} from '../src/userfx.mjs'
import {matches} from '../src/fx3/browse.mjs'
import {cadenceFrame,pictureClocks} from '../src/cadence.mjs'
const setup=(fps=24,start=0)=>{
  const p={...empty(),fps,frames:fps*5,assets:[{type:'video',id:'a',name:'test',width:360,height:360,duration:5,hasAudio:true,path:'fixture.mp4'}]}
  const l=layer(p,'video',start,{asset:'a'})
  p.layers=[l]
  const fx=addFx(l,'stepTime')
  return {p,l,fx,at:f=>cadenceFrame(p,l,fx,f)}
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y)
test('抽帧 is a real clock, searchable by exact name, tag and aliases',()=>{
  for(const query of ['抽帧','一拍二','跳帧','posterize time','fps','卡点'])
    assert.equal(matches(query,'时间')[0].id,'stepTime')
  assert.equal(matches('抽帧')[0].name,'抽帧')
  for(const fps of [1,8,12,23,24,25,30,48,50,60,120]){
    const {l,fx,at}=setup(fps,7)
    for(const v of [1,6,8,12,15,17,24,60,120]){
      l[fxKey(fx,0)]=v
      const data=Array.from({length:fps},(_,i)=>at(i+7))
      assert.equal(new Set(data).size,Math.min(fps,v))
      for(let i=0;i<fps;i++){
        near(data[i],7+Math.floor(i*Math.min(fps,v)/fps)*fps/Math.min(fps,v))
        assert.ok(data[i]>=7&&data[i]<=7+i)
      }
      near(at(7+fps*17500),7+fps*17500)
    }
  }
  const {at}=setup(30)
  assert.deepEqual(Array.from({length:10},(_,i)=>at(i)),[0,0,0,2.5,2.5,5,5,5,7.5,7.5])
})
test('interval, offset, trim, activation, removal and scrubbing at fractional frames',()=>{
  const {p,l,fx,at}=setup(24,6)
  fx.mode='interval';l[fxKey(fx,1)]=3;l[fxKey(fx,2)]=1
  assert.deepEqual([6,6.5,7,7.5,9.99,10,15,11,9].map(at),[6,6,7,7,7,10,13,10,7])
  l[fxKey(fx,2)]=-1
  assert.deepEqual([6,7,8,9,10,11].map(at),[6,6,8,8,8,11])
  shiftLayer(l,10)
  assert.deepEqual([16,17,18,19,20,21].map(at),[16,16,18,18,18,21])
  const q=pictureTracks(p,17)[0];near(q.sampleSeconds,0)
  assert.ok(!playingAt(pictureTracks(p,15)[0],15))
  fx.enabled=false
  assert.equal(pictureClocks(p,20),null)
  assert.equal(pictureTracks(p,20)[0],l)
  removeFx(l,fx)
  assert.ok(!Object.keys(l).some(k=>k.startsWith(fx.id)))
})
test('animated rates remain monotone and re-seekable, preserve hard keys and expressions',()=>{
  const {p,l,fx,at}=setup(60)
  const k=fxKey(fx,0)
  key(l,k,0,48);key(l,k,44,4);key(l,k,132,60);key(l,k,180,3)
  const a=Array.from({length:270},(_,i)=>at(i))
  assert.ok(a.every((n,i)=>n<=i&&(!i||n>=a[i-1])))
  for(const f of [0,44,132,180])near(a[f],f)
  for(let i=264;i>=0;i-=3)near(at(i),a[i])
  fx.mode='interval';key(l,fxKey(fx,1),0,2,'hold');key(l,fxKey(fx,1),17,5)
  assert.deepEqual([15,16,17,18,21,22].map(at),[14,16,17,17,17,22])
  delete l.k[fxKey(fx,1)]
  l.expr[fxKey(fx,1)]='frame < 10 ? 2 : 5'
  assert.deepEqual([9,13,16,18].map(at),[8,10,15,15])
  normalize(structuredClone(p))
})
test('whole-layer holds all components together while source-only retains animation and exposure',()=>{
  const {p,l,fx}=setup(24)
  l.motionBlur=true
  l.expr.x='frame * 10'
  const before=structuredClone(l)
  const scene=sceneAt(p,5)
  assert.equal(scene.map.get(l.id).x,40)
  assert.equal(sceneAt(p,4.7,undefined,scene).map.get(l.id).x,40)
  assert.deepEqual(l,before)
  fx.scope='source'
  const live=sceneAt(p,5)
  assert.equal(live.map.get(l.id)._pictureFrame,4)
  assert.equal(live.map.get(l.id).x,50)
  near(sceneAt(p,5.3,undefined,live).map.get(l.id).x,53)
  assert.equal(pictureTracks(p,5)[0].sampleSeconds,4/24)
  assert.equal(mediaTracks(p,5)[0],l)
})
test('adjustments align lower layers only, preserve exact cuts, honor opacity and restore presets',()=>{
  const {p,l,fx}=setup(24)
  removeFx(l,fx)
  const top=layer(p,'shape'),adj=layer(p,'adjust',5,{end:14}),cut=layer(p,'text',7,{end:11}),audio=layer(p,'audio',0,{asset:'a'})
  const a=addFx(adj,'stepTime',[12,4,0]);a.mode='interval'
  p.layers=[top,adj,l,cut,audio]
  const clocks=pictureClocks(p,8)
  assert.ok(!clocks.has(top.id)&&!clocks.has(audio.id))
  assert.equal(clocks.get(l.id).pose,5)
  assert.equal(clocks.get(cut.id).pose,7)
  assert.equal(sceneAt(p,11).order.some(q=>q.id===cut.id),false)
  assert.equal(pictureClocks(p,4),null);assert.equal(pictureClocks(p,14),null)
  const [clone]=userFxLayers(p,snapshotFxPreset([adj],'T'),20)
  assert.equal(clone.fx[0].mode,'interval')
  assert.equal(cadenceFrame(p,clone,clone.fx[0],26),24)
  adj.hidden=true;assert.equal(pictureClocks(p,8),null)
  adj.hidden=false;adj.opacity=0;assert.equal(pictureClocks(p,8),null)
  adj.start=adj.origin=0;adj.opacity=100
  assert.equal(pictureClocks(p,2).get(l.id).picture,0)
  assert.equal(pictureTracks(p,3)[0].sampleSeconds,0)
  assert.equal(sceneAt(p,3).map.get(l.id)._poseFrame,0)
})
test('nested picture clocks survive save and reverse without changing mapped audio, trims or instance IDs',()=>{
  const {p,l,fx}=setup(24,4)
  removeFx(l,fx)
  const comp=precompose(p,[l.id],{name:'Inside',trim:true,width:841,height:173})
  const [media]=mediaTracks(p,9)
  assert.equal(media.sampleSeconds,5/24)
  const step=addFx(comp,'stepTime',[8,3,0])
  step.scope='source'
  const [q]=pictureTracks(p,9)
  assert.equal(q.id,comp.id+'/'+l.id)
  assert.equal(q.sampleLocalFrame,3);assert.equal(q.sampleSeconds,3/24)
  assert.ok(q._stepped&&!retimed(q))
  reverseClip(comp)
  mapPreset(p,comp,'ease',0)
  step.enabled=false
  const sound=mappedSoundPlans(p)
  assert.ok(sound.length)
  step.enabled=true
  assert.deepEqual(mappedSoundPlans(p),sound)
  assert.equal(pictureTracks(p,9)[0].sampleSeconds,pictureTracks(p,7)[0].sampleSeconds)
  assert.notEqual(mediaTracks(p,9)[0].sampleSeconds,mediaTracks(p,7)[0].sampleSeconds)
  const restored=normalize(JSON.parse(JSON.stringify(p)))
  near(pictureTracks(restored,9)[0].sampleSeconds,pictureTracks(p,9)[0].sampleSeconds)
  assert.equal(restored.layers[0].fx[0].scope,'source')
  assert.equal(restored.frames,120);assert.equal(sourceTime(p,comp,9),mediaTracks(p,9)[0].sampleSeconds)
})
