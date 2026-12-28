import test from 'node:test'
import assert from 'node:assert/strict'
import {trackGrayFrames,trackFeature,buildCameraTrack,posesToSamples} from '../src/tracking.mjs'
import {pinOffset,plateTiming,decodeClock,validateTracking,matchPlate} from '../src/plate-clock.mjs'
import {refineFeature} from '../src/feature-refine.mjs'
import {anchorLock} from '../src/anchor-lock.mjs'
import {layer,empty,sceneAt,normalize} from '../src/project.mjs'
const w=304,h=178,n=48
const p={...empty(),width:1216,height:712,frames:80,fps:30}
const video=layer(p,'video',0)
const seed={x:127,y:101}
const frames=Array.from({length:n},(_,i)=>i+7)
// Two different planes and a short occlusion. The central marker follows a
// known path relative to the faster-moving camera, independent of the solver.
const path=frames.map((_,i)=>{
  const dx=i*.19+Math.sin(i*.8)*1.3,dy=Math.sin(i*1.25)*1.7
  return {dx,dy,x:seed.x+dx+Math.sin(i*.047)*11,y:seed.y+dy+Math.sin(i*.08)*4}
})
const images=path.map(({dx,dy,x,y},i)=>Uint8ClampedArray.from({length:w*h},(_,k)=>{
  const X=k%w,Y=Math.floor(k/w),u=X-dx,v=Y-dy,a=X-x,b=Y-y
  if(Math.abs(a)<24&&Math.abs(b)<21){
    if(i>=18&&i<=21)return 64
    return 110+47*Math.sin(.54*a+.07*b)+38*Math.cos(.69*b-.15*a)+40*Math.sin(.033*a*b+.3)
  }
  return 105+39*Math.cos(u*.33+v*.26)+42*Math.sin(v*.31-u*.49)+31*Math.sin(Math.sqrt((u-160)**2+(v-80)**2)*.73)+12*Math.sin(.12*v)
}))
test('Camera title re-registers original texture and bridges missing frames while preserving shake',()=>{
  const analysis=trackGrayFrames(images,w,h,{reconstruct:false})
  analysis.analysisSize={w,h,scaleX:.25,scaleY:.25}
  analysis.frameNumbers=frames
  const plan=buildCameraTrack(posesToSamples(analysis.poses,frames,.25,.25,p.width,p.height),p,{solveMode:'planar'})
  const track=trackFeature(images,w,h,seed,{poses:analysis.poses})
  track.anchor=[refineFeature(images,w,h,seed,analysis.poses,track.points)]
  const result=anchorLock(analysis,plan,p,video,seed,track,null,'surface')
  const rms=(x,y,list=result.preview)=>Math.sqrt(list.reduce((s,q,i)=>s+((q[x]-path[i].x)**2+(q[y]-path[i].y)**2)*16,0)/n)
  console.log('1216×712 reference marker RMS',rms('rawX','rawY'),rms('x','y'),result.stats)
  assert.ok(rms('rawX','rawY')>16)
  assert.ok(rms('x','y')<1.1)
  assert.ok(result.stats.coverage>=.80)
  const manual=anchorLock(analysis,plan,p,video,seed,track,null,'surface',[{f:19,x:141,y:92}])
  assert.equal(manual.preview[19].x,141)
  assert.equal(manual.preview[19].y,92)
  assert.equal(manual.preview[0].x,result.preview[0].x)
  assert.equal(manual.preview[47].y,result.preview[47].y)
  const world=anchorLock(analysis,plan,p,video,seed,track,null,'world')
  assert.equal(world.lock,null)
  assert.equal(rms('x','y',world.preview),rms('rawX','rawY'))
  const point=layer(p,'null',7,{three:true,x:seed.x*4,y:seed.y*4,pinWeight:100,surfaceTrack:result.lock})
  validateTracking(point)
  const cam=layer(p,'camera',7,{three:true,focal:35})
  cam.k.position=plan.keys.map(k=>({f:k.f,v:[k.x,k.y,k.z],e:[0,0,1,1]}))
  cam.k.rz=plan.keys.map(k=>({f:k.f,v:k.rz,e:[0,0,1,1]}))
  const doc=normalize(JSON.parse(JSON.stringify({...p,layers:[cam,point]})))
  frames.forEach((f,i)=>{
    const sc=sceneAt(doc,f),q=sc.info(sc.map.get(point.id)).project(0,0)
    assert.ok(Math.hypot(q[0]-result.preview[i].x*4,q[1]-result.preview[i].y*4)<.001)
  })
  const half=pinOffset({...point,pinWeight:50},19,p.fps)
  half.forEach((v,j)=>assert.ok(Math.abs(v-result.lock.offsets[12][j+1]*.5)<.0001))
})
test('Clock locks to actual PTS, including held frames, offsets and retimed output',()=>{
  const plan={start:7,keys:frames.map(f=>({f}))}
  const data=frames.map((f,i)=>[180000+i*34600,34600])
  data[3]=data[2]
  const clock=plateTiming(plan,video,p,data)
  assert.equal(decodeClock(clock,data[7][0],7.5),7)
  assert.equal(decodeClock(clock,data[2][0],3.5),3)
  assert.equal(decodeClock(clock,data[2][0],2.25),2.25)
  const cam=layer(p,'camera',7,{plateSync:clock}),doc={...p,layers:[cam,video]}
  const old=globalThis.VideoFrame
  try{
    globalThis.VideoFrame=class{constructor(){this.timestamp=data[8][0]}close(){}}
    const match=matchPlate(doc,17.5,()=>({readyState:4}))
    assert.equal(match.frame,15)
    assert.equal(matchPlate(doc,19,()=>({seeking:true}),match).frame,15)
    clock.enabled=false
    assert.equal(matchPlate(doc,19,()=>({readyState:4})),null)
    clock.enabled=true;video.origin+=3
    assert.equal(matchPlate(doc,19,()=>({readyState:4})),null)
  }finally{globalThis.VideoFrame=old;video.origin=0}
  assert.throws(()=>validateTracking({...cam,plateSync:{...clock,entries:[[0,10],[1,5]]}}))
})
