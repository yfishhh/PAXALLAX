import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioMonitor,monitorFrame} from '../src/audio-monitor.mjs'

function fake(t,running=true){
  t.mock.timers.enable({apis:['setTimeout']})
  let connects=0,disconnects=0,opens=0,starts=0
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'AudioContext')
  const el={crossOrigin:'anonymous',src:'https://media.tideframe.local/audio',playbackRate:1.25,volume:.6,
    currentTime:12,muted:false,pause(){this.paused=true}}
  globalThis.AudioContext=class{
    constructor(options){
      assert.equal(options.latencyHint,'interactive')
      this.state=running?'running':'suspended'
      this.destination={}
      opens++
    }
    createMediaElementSource(mediaElement){
      starts++
      return {mediaElement,connect:target=>{assert.equal(target,this.destination);connects++},disconnect(){disconnects++}}
    }
    async close(){this.state='closed'}
    async suspend(){this.state='suspended'}
    async resume(){if(running)this.state='running'}
  }
  const monitor=new AudioMonitor()
  t.after(()=>{
    monitor.clear()
    if(descriptor)Object.defineProperty(globalThis,'AudioContext',descriptor)
    else delete globalThis.AudioContext
  })
  return {counts:()=>[opens,starts,connects,disconnects],el,monitor,tick:n=>t.mock.timers.tick(n)}
}

test('Interactive monitor attaches only once, reuses the native player, suspends and resumes on replay',t=>{
  const {counts,el,monitor,tick}=fake(t)
  monitor.start({...el,src:'https://example.com/track.mp3'})
  monitor.start({...el,crossOrigin:null})
  assert.deepEqual(counts(),[0,0,0,0])
  monitor.start(el)
  monitor.start(el)
  monitor.pause()
  tick(250)
  monitor.start(el)
  tick(120)
  assert.deepEqual(counts(),[1,1,1,0])
  const context=monitor.ctx
  assert.equal(context.state,'running')
  monitor.detach(el)
  tick(301)
  assert.equal(context.state,'suspended')
  monitor.start(el)
  assert.equal(context.state,'running')
  assert.deepEqual(counts(),[1,1,2,1])
  assert.deepEqual([el.volume,el.playbackRate,el.currentTime,el.muted],[.6,1.25,12,false])
  monitor.clear()
  assert.deepEqual(counts(),[1,1,2,2])
  assert.equal(context.state,'closed')
})
test('If the interactive device will not start, retire attached routes and leave unaffected audio alone',t=>{
  const {counts,el,monitor,tick}=fake(t,false)
  const other={...el}
  monitor.start(el)
  tick(270)
  assert.equal(monitor.failed(el),true)
  assert.equal(el.paused,true)
  assert.equal(monitor.failed(other),false)
  monitor.start(other)
  assert.deepEqual(counts(),[1,1,1,1])
  assert.equal(monitor.ctx.state,'closed')
})
test('Audio interpolation remains bounded against the measured device clock and resets on seeks or pauses',()=>{
  const c={frame:48,el:{},progress:0}
  let error=0,baseline=0
  for(let ms=0;ms<=15000;ms+=4){
    const i=Math.floor(ms/10),frame=c.frame+i*.6
    c.progress=i*10
    const value=monitorFrame(c,ms,frame,60)
    assert.ok(Math.abs(value-frame)<=.421)
    if(ms>100){
      const mid=c.frame+(ms-4)*.06
      error+=Math.abs(value-mid)
      baseline+=Math.abs(frame-mid)
    }
  }
  assert.ok(error<baseline*.4)
  assert.equal(monitorFrame(c,15023,948,60),948)
  c.progress=15026
  assert.equal(monitorFrame(c,15026,989,60),989)
  c.el.seeking=true
  assert.equal(monitorFrame(c,15029,989.4,60),989.4)
  c.el.seeking=false
  assert.equal(monitorFrame(c,15051,48,60),48)
})
test('A shared AAC route keeps the device running after other tracks stop, and releases it once',t=>{
  const {el,monitor,tick}=fake(t)
  monitor.start(el)
  const ctx=monitor.hold()
  assert.equal(ctx,monitor.ctx)
  monitor.detach(el)
  tick(460)
  assert.equal(ctx.state,'running')
  monitor.release({})
  tick(460)
  assert.equal(ctx.state,'running')
  monitor.release(ctx)
  tick(301)
  assert.equal(ctx.state,'suspended')
  monitor.start(el)
  assert.equal(ctx.state,'running')
  monitor.hold()
  monitor.release(ctx)
  tick(460)
  assert.equal(ctx.state,'running')
  monitor.fail(ctx)
  assert.equal(monitor.hold(),undefined)
})
