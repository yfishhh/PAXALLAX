import test from 'node:test'
import assert from 'node:assert/strict'
import {LiveRate,rateFrame,nextDeadline,LivePulse,realtimePreference,saveRealtime} from '../src/live-rate.mjs'

test('1× mode is opt-in and tolerates unavailable preference storage',t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  t.after(()=>old?Object.defineProperty(globalThis,'localStorage',old):delete globalThis.localStorage)
  const values=new Map([['paxallax.preview.nativeLive','off']])
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}})
  assert.equal(realtimePreference(),false)
  saveRealtime(true)
  assert.equal(realtimePreference(),true)
  assert.deepEqual([...values],[['paxallax.preview.nativeLive','off'],['paxallax.preview.realtime','on']])
  saveRealtime(false)
  assert.equal(realtimePreference(),false)
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('inaccessible')}})
  assert.equal(realtimePreference(),false)
  saveRealtime(true)
})
test('A cold first frame and occasional lateness do not lower steady cadence',()=>{
  const rate=new LiveRate(60)
  rate.record(2200)
  for(let i=0;i<48;i++)rate.record(i%4===0?120:5)
  assert.equal(rate.stride,1)
  assert.equal(rate.windows,0)
  assert.equal(rate.displayDelay,0)
  for(const v of [NaN,Infinity,-5])rate.record(v)
  assert.equal(rate.costs.length,0)
})
test('1× pacing follows measured cost in both directions without oscillating on the threshold',()=>{
  for(const fps of [24,30,50,60,100,120,240]){
    const rate=new LiveRate(fps),more=ms=>{for(let i=0;i<12;i++)rate.record(ms)}
    rate.record(0)
    for(let j=0;j<12;j++)more(150)
    assert.equal(rate.stride,Math.max(1,Math.floor(fps/24)))
    if(rate.stride>1){
      assert.ok(rate.displayDelay>0&&rate.displayDelay<rate.stride*1000/fps)
      const n=rate.stride
      more(1000/fps*(n-1)*1.09)
      assert.equal(rate.stride,n)
    }
    for(let j=0;j<12;j++)more(1)
    assert.equal(rate.stride,1)
    assert.equal(rate.displayDelay,0)
  }
})
test('A stride adjustment never requests future pictures, steps back, or hides the very last frame',()=>{
  for(const origin of [0,42])for(const stride of [1,2,3,5])for(const length of [1,2,13,119]){
    const end=origin+length
    for(let f=origin;f<end;f++)for(let due=f;due<=end+5;due++){
      const next=rateFrame(origin,f,due,end,stride)
      assert.ok(f<=next&&next<=due)
      if(next>f&&next<end-1)assert.equal((next-origin)%stride,0)
      if(due>=end-1)assert.equal(next,due)
    }
  }
})
test('A supplementary wakeup is only a future deadline, including for a late clock, a short range or the last frame',()=>{
  assert.equal(nextDeadline(0,0,90,1,1000,50,1000),1020)
  assert.equal(nextDeadline(12,12,40,2,1000,50,1001),1040)
  assert.equal(nextDeadline(12,38,40,2,1000,50,1520),1540)
  assert.equal(nextDeadline(12,39,40,2,1000,50,1540),1560)
  assert.equal(nextDeadline(12,12,40,2,1000,50,1610),1640)
  for(const fps of [24,30,59.94,60,120])for(const stride of [1,2,3]){
    for(let now=0;now<2000;now+=7){
      const t=nextDeadline(5,5,50,stride,0,fps,now)
      assert.ok(t>=now-1e-6&&t-now<=1000*stride/fps+1e-6)
    }
  }
})
test('Only one deadline exists and pause cancels it',async()=>{
  let n=0
  const tick=new LivePulse(()=>n++)
  tick.start(performance.now()+1000)
  const id=tick.id
  for(let i=0;i<10;i++)tick.start(performance.now()+1100)
  assert.equal(tick.id,id)
  tick.start(performance.now())
  assert.notEqual(tick.id,id)
  await new Promise(resolve=>setTimeout(resolve,18))
  assert.equal(n,1)
  assert.equal(tick.id,null)
  tick.start(performance.now())
  tick.cancel()
  await new Promise(resolve=>setTimeout(resolve,18))
  assert.equal(n,1)
})

