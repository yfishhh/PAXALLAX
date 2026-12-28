import test from 'node:test'
import assert from 'node:assert/strict'
import {FrameCache} from '../src/frame-cache.mjs'
import {MemoryPool} from '../src/preview-store.mjs'
import {portableInputs} from '../src/preview-archive.mjs'
import {next,scheduledFrame} from '../src/preview-scheduler.mjs'
import {empty,layer} from '../src/project.mjs'
import {PreviewClock} from '../src/preview-clock.mjs'

test('system copies are optional, bounded and disjoint from blue spans',()=>{
  const m=new MemoryPool(192)
  const frame=()=>({pixels:new Uint8Array(64)})
  for(let i=0;i<3;i++)assert.ok(m.set(i,frame()))
  m.get(0);m.set(3,frame())
  assert.deepEqual([...m.items.keys()],[2,0,3])
  assert.equal(m.bytes,192)
  m.trim(72);assert.equal(m.bytes,64)
  assert.ok(!m.set(7,{pixels:new Uint8Array(73)}))
  m.trim(0);assert.equal(m.bytes,0)
  const p={...empty(),frames:100},c=new FrameCache()
  p.layers=[layer(p,'text',10,{end:60})]
  c.ensure(p,4,4,true)
  assert.equal(c.store.enabled,false)
  c.store.setMemory(256)
  for(let i=0;i<80;i++)c.store.memory.set(i,frame())
  assert.equal(c.ready(p,0,0,100,true),0)
  assert.deepEqual(c.store.coverage(),[[0,80]])
  c.set(p,4,4,true,9,{bytes:64,dispose(){}})
  assert.deepEqual(c.store.coverage(),[[0,9],[10,80]])
  const newP=structuredClone(p);newP.layers[0].fill='#aa3344'
  c.ensure(newP,4,4,true)
  assert.equal(c.store.memory.items.size,30)
  assert.deepEqual(c.store.coverage(),[[0,9],[60,80]])
  c.ensure(newP,4,4,false)
  assert.equal(c.store.memory.bytes,0)
  c.store.setMemory(0)
})
test('the first real gap in each branch is considered, with time-critical work first',()=>{
  const p={...empty(),frames:18},c=new FrameCache()
  p.layers=[layer(p,'shape',0)]
  const hit=()=>({bytes:64,dispose(){}})
  for(let f=0;f<18;f++)c.set(p,4,4,true,f,hit())
  c.lockBefore(true,true)
  c.remove(5);c.remove(9);c.removeBefore(4)
  const s={playing:true,p,frame:4,loop:true,review:{mode:'alternate'}}
  const h={a:0,b:18,n:17,head:4,doc:p,include:true}
  const before=scheduledFrame({cache:c,s,h,pending:[]})
  assert.equal(before.branch,'before')
  assert.equal(before.f,4)
  const current=scheduledFrame({cache:c,s,h,pending:[{ticket:{branch:'before'},f:4}]})
  assert.equal(current.f,5)
  assert.equal(current.branch,'current')
  const r=[{f:2,priority:2,deadline:100},{f:3,priority:2,deadline:200,ms:165},{f:4,priority:3,deadline:5}]
  assert.equal(next(r,c.stats,{fps:30}).f,3)
  assert.equal(next([...r,{f:10,priority:0,deadline:999}],c.stats,{fps:30}).f,10)
  assert.equal(next(r,c.stats,{limit:2,pending:2}),null)
  const clock=new PreviewClock(c,p,0,s.review)
  c.setAhead(0);c.setContinuous(false)
  assert.ok(clock.ordered)
  assert.equal(clock.count(4,0,18,true),0)
  assert.equal(clock.advance(17,0,18,true),0)
  clock.waiting(31000,0)
  assert.equal(clock.timedOut,true)
  c.clear()
})
test('portable frames require a verifiable input set, all other snapshots are session-only',()=>{
  const p=empty(),src=layer(p,'video',0,{asset:'clip'})
  p.assets=[{id:'clip',path:'D:/probes/a.mp4'}];p.layers=[src]
  assert.equal(portableInputs(p).length,1)
  for(const prop of [{parent:'x'},{three:true},{type:'text'},{expr:{opacity:'time*2'}},{particleAsset:'foo'},{board:{}}]){
    assert.equal(portableInputs({...p,layers:[{...src,...prop}]}),null)
  }
  p.assets[0].path=''
  assert.equal(portableInputs(p),null)
})
test('100 edits, undo, fixed A/B, device reset and a new project release every surface once',()=>{
  const p={...empty(),frames:100},c=new FrameCache(),size=200*120*4
  let live=0
  const make=(f,rev)=>{
    live++
    let seen=false
    return {bytes:size,f,rev,dispose(){assert.ok(!seen);live--;seen=true}}
  }
  p.layers=[layer(p,'shape',32,{end:56,fill:'#122434'})]
  const warm=(q,rev)=>{
    c.ensure(q,200,120,false)
    for(let i=0;i<100;i++)if(!c.has(q,i))c.set(q,200,120,false,i,make(i,rev))
  }
  warm(p,0);c.lockBefore(true,true)
  const token=c.ticket()
  for(let i=1;i<=100;i++){
    const q=structuredClone(p)
    q.layers[0].fill='#ad'+String(i).padStart(4,'0')
    warm(q,i)
    assert.equal(live,124)
    assert.equal(c.ready(q,45,32,56,true),24)
    assert.equal(c.beforeReady(45,32,56,true),24)
    assert.equal(c.beforeAt(41).rev,0)
    assert.equal(c.get(q,200,120,false,41).rev,i)
    assert.ok(c.usageA<=.2*c.limit)
    c.ensure(p,200,120,false)
    assert.equal(c.frames.size,100)
    assert.equal(c.bytes,size*100)
    assert.equal(live,100)
  }
  assert.equal(c.publish(token,0,make(0,-1)),false)
  c.ensure(p,200,120,false,{})
  assert.equal(live,0)
  warm(p,102);c.clear()
  c.ensure(empty(),200,120,false)
  assert.equal(live,0);assert.equal(c.usageA,0);assert.equal(c.inFlight.size,0);assert.equal(c.previous,null)
})
test('ruler merges two restoration indexes without covering GPU holes or counting overlapping copies twice',async()=>{
  const {LocalFrameIndex,localOnly,ReadyRanges}=await import('../src/ready-ranges.mjs')
  const a=new LocalFrameIndex(),b=new LocalFrameIndex(),gpu=new ReadyRanges()
  let value=899
  const rand=()=>((value=Math.imul(value,16807)>>>0)%43)
  for(let n=0;n<700;n++){
    const f=rand(),index=n%3
    if(index===2){if(n%2)gpu.add(f);else gpu.remove(f)}
    else{
      const pool=index===0?a:b
      if(rand()<21)pool.set(f,{})
      else pool.delete(f)
      pool.touch(rand())
    }
    const expected=new ReadyRanges()
    for(let i=0;i<43;i++)if((a.has(i)||b.has(i))&&!gpu.at(i))expected.add(i)
    assert.deepEqual(localOnly(a,b,gpu),expected.runs)
  }
})

test('a recreated canvas may restore CPU frames only after matching the entire device profile',()=>{
  const fake=driver=>({
    VERSION:1,
    getExtension:name=>driver&&name==='WEBGL_debug_renderer_info'?{UNMASKED_RENDERER_WEBGL:2}:null,
    getParameter:k=>k===2?driver:'WebGL 2'
  })
  const p=empty()
  for(const [name,old,driver,q,checker,w,scope,expected] of [
    ['new canvas','A','A',p,false,4,'main',64],
    ['different driver','A','B',p,false,4,'main',0],
    ['no driver',null,null,p,false,4,'main',0],
    ['project changed','A','A',structuredClone(p),false,4,'main',0],
    ['view changed','A','A',p,true,4,'main',0],
    ['resolution changed','A','A',p,false,6,'main',0],
    ['another scope','A','A',p,false,4,'other',0]
  ]){
    const c=new FrameCache(),gl=fake(old)
    c.ensure(p,4,4,false,gl,'main')
    c.store.setMemory(256)
    c.store.memory.set(1,{pixels:new Uint8Array(64)})
    const ticket=c.ticket()
    c.deviceLost(gl)
    assert.equal(c.store.memory.bytes,64,name)
    assert.ok(!c.valid(ticket),name)
    c.ensure(q,w,4,checker,fake(driver),scope)
    assert.equal(c.store.memory.bytes,expected,name)
    assert.ok(!c.valid(ticket),name)
    assert.equal(c.ready(q,1,0,3,false),0,name)
  }
})


test('batch cost includes overlap, avoids single-frame seeks and switches policy on a new pass',()=>{
  const c=new FrameCache(),s=c.store
  s.setMemory(256)
  for(let i=0;i<12;i++)s.memory.set(i,{pixels:new Uint8Array(16),cost:i===3?1:28})
  for(let i=0;i<5;i++)c.stats.record('restoreMemory',9)
  for(let i=0;i<12;i++)assert.equal(s.sourceFor(i),'restoreMemory')
  for(let i=0;i<12;i++)s.observe({scheduled:true,branch:'current',started:i*5},i,(i+1)*5)
  assert.equal(s.costs.at(-1).step,5)
  for(let i=0;i<12;i++)assert.equal(s.sourceFor(i),'')
  s.cancel()
  for(let i=0;i<12;i++)s.observe({scheduled:true,branch:'current',started:i*25},i,(i+1)*25)
  assert.equal(s.sourceFor(0),'restoreMemory')
  s.memory.discard(1)
  assert.equal(s.sourceFor(1),'')
  s.archive.index.set(1,{cost:5})
  for(let i=0;i<5;i++)c.stats.record('restoreDisk',30)
  assert.equal(s.sourceFor(1),'')
  s.setMemory(0)
  assert.equal(s.sourceFor(0),'')
})

