import test from 'node:test'
import assert from 'node:assert/strict'
import {ReadyRanges} from '../src/ready-ranges.mjs'
import {frameCache as c} from '../src/frame-cache.mjs'
import {horizon,nextCold,orderedHorizon} from '../src/ahead-plan.mjs'
import {PreviewClock} from '../src/preview-clock.mjs'
const p={layers:[{}],fps:60,frames:1200}
const item=()=>({bytes:100,dispose(){}})
function reset(limit=100000){
  c.clear()
  c.ensure(p,5,5,false);c.limit=limit;c.ahead=3;c.continuous=true
}
function insert(f){c.set(p,5,5,false,f,item())}
function plan(at,loop=false,last=null,a=0,b=p.frames){
  const raw=horizon(p,at,a,b,loop,c.ahead,c.limit,100)
  return c.horizon=orderedHorizon(raw,last,loop,(f,max)=>c.ready(p,f,a,b,loop,max))
}
test('Completed ranges merge and split exactly, independent of insertion, disposal and LRU order',()=>{
  const r=new ReadyRanges(),frames=new Set()
  let seed=7
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)
  for(let k=0;k<12500;k++){
    const f=Math.floor(rand()*200)
    if(rand()>.34){frames.add(f);r.add(f)}
    else{frames.delete(f);r.remove(f)}
    if(k%25===0){
      assert.deepEqual(r.runs.flatMap(([s,e])=>Array.from({length:e-s},(_,i)=>s+i)),[...frames].sort((a,b)=>a-b))
      assert.ok(r.runs.every(([s,e],i)=>e>s&&(!i||r.runs[i-1][1]<s)))
      for(let j=0;j<200;j++){
        let n=0
        while(frames.has(j+n))n++
        assert.equal(r.count(j),n)
      }
    }
  }
})
test('No isolated dots or fake fills. Single-frame work areas and a real interval across the loop stay visible',()=>{
  reset()
  for(const f of [2,4,5,8,9,10,12,13,14,98,99])insert(f)
  assert.deepEqual(c.rulerSpans(p,2,100,false),[[8,11],[12,15]])
  assert.deepEqual(c.rulerSpans(p,2,100,true),[[2,3],[8,11],[12,15],[98,100]])
  assert.ok(c.rulerSpans(p,2,3,false).some(([f])=>f===2))
  assert.equal(c.ready(p,98,2,100,true),3)
  assert.equal(c.ready(p,98,2,100,false),2)
  assert.equal(c.has(p,11),false)
  assert.equal(c.contiguous(p,8),2)
  insert(11)
  assert.deepEqual(c.rulerSpans(p,0,100,false),[[8,15]])
  assert.equal(c.contiguous(p,8),6)
  c.remove(11)
  assert.deepEqual(c.rulerSpans(p,0,100,false),[[8,11],[12,15]])
})
test('A cold nonzero seek and an arbitrarily fast clock never abandon a frame in flight',()=>{
  reset()
  let h=plan(23),next=23
  for(const at of [23,29,32,82,134,272,443,691,1199]){
    h=plan(at,false,h.head)
    assert.equal(nextCold(h,f=>c.has(p,f)),next)
    if(at>next)assert.equal(c.acceptLive(p,at),false)
    insert(next++)
    assert.deepEqual(c.spans(p),[[23,next]])
  }
  // New explicit seek starts a separate run without marking the gap.
  h=plan(500)
  assert.equal(nextCold(h,f=>c.has(p,f)),500)
})
test('Looped lookahead finishes the tail before the beginning, even after skipping across the cut',()=>{
  reset()
  let h=plan(58,true,null,10,60)
  for(const f of [58,59,10,11,12,13,14]){
    h=plan(14,true,h.head,10,60)
    assert.equal(nextCold(h,i=>c.has(p,i)),f)
    insert(f)
  }
  assert.deepEqual(c.spans(p),[[10,15],[58,60]])
  assert.equal(c.ready(p,58,10,60,true),7)
  assert.equal(c.ready(p,58,10,60,true,4),4)
})
test('A bounded cache trims intervals at their edges despite interleaved scrubs',()=>{
  reset(1100)
  for(let f=0;f<11;f++)insert(f)
  for(let f=11;f<1100;f++){
    c.get(p,5,5,false,f-11)
    c.get(p,5,5,false,f-10)
    plan(f-7)
    insert(f)
    assert.deepEqual(c.spans(p),[[f-10,f+1]])
    assert.equal(c.bytes,1100)
  }
})
test('Drained buffers throttle a late playhead, preserve rapid loops, and stop before a missing frame on a stuck decoder',()=>{
  reset(2000)
  plan(0)
  const clock=new PreviewClock(c,p,0)
  assert.equal(clock.goal(0,0,180,true,180),17)
  assert.equal(clock.goal(178,0,180,false,180),2)
  assert.equal(clock.advance(12,4,180,false),3)
  assert.equal(clock.advance(12,0,180,false),0)
  assert.equal(clock.advance(12,4,4,true),12)
  assert.ok(clock.waiting(3000,1))
  assert.ok(clock.waiting(6500,2))
  assert.ok(!clock.timedOut)
  assert.ok(clock.waiting(12010,2))
  assert.ok(clock.timedOut)
  assert.equal(clock.advance(12,1,180,false),0)
  const fresh=new PreviewClock(c,p,12500)
  assert.ok(fresh.ordered)
  c.horizon.blocked=8
  assert.ok(fresh.ordered)
  assert.equal(fresh.advance(12,8,180,false),7)
  assert.ok(fresh.waiting(12520,8))
  assert.ok(fresh.timedOut)
  c.horizon=plan(12)
  c.continuous=false
  assert.equal(fresh.advance(5,1,180,false),5)
  c.continuous=true;c.setAhead(0)
  assert.ok(!fresh.ordered)
})


test('the first cold frame is found from interval boundaries, including fences and soft drafts',()=>{
  reset(240000)
  c.ahead=-1
  for(let f=0;f<1197;f++)insert(f)
  c.set(p,5,5,false,1197,{...item(),previewBlur:true})
  let lookups=0
  const h=plan(0)
  const find=ready=>nextCold(h,i=>{lookups++;return ready.includes(i)},(i,n)=>c.ready(p,i,0,p.frames,false,n))
  assert.equal(find([]),1197)
  assert.equal(lookups,1)
  assert.equal(c.ready(p,0,0,p.frames,false),1197)
  assert.deepEqual(c.rulerSpans(p,0,p.frames,false),[[0,1197]])
  insert(1197)
  assert.equal(find([1198]),1199)
  insert(1199)
  assert.equal(find([1198]),undefined)
  insert(1198)
  c.remove(7)
  const wrap=plan(1189,true)
  assert.equal(nextCold(wrap,()=>false,(f,max)=>c.ready(p,f,0,p.frames,true,max)),7)
})
test('shrinking with prefetch off evicts from a boundary, including after random reads',()=>{
  reset(15000)
  for(let f=30;f<180;f++)insert(f)
  for(let f=29;f<91;f++){c.get(p,5,5,false,f);c.get(p,5,5,false,209-f)}
  c.horizon=null;c.ahead=0
  c.limit=4100;c.trim()
  assert.equal(c.frames.size,41)
  assert.equal(c.spans(p).length,1)
  assert.equal(c.bytes,4100)
})
test('An explicit review can wait for a cold first frame and only its contiguous progress renews the deadline',()=>{
  reset(2000);plan(0)
  const review={mode:'current',start:0,end:20}
  const clock=new PreviewClock(c,p,0,review)
  assert.equal(clock.waiting(6200,0),true)
  assert.equal(clock.timedOut,false)
  insert(0)
  clock.waiting(28000,1)
  assert.equal(clock.timedOut,false)
  insert(32)
  clock.waiting(57000,1)
  assert.equal(clock.timedOut,false)
  clock.waiting(58000,1)
  assert.equal(clock.timedOut,true)
  const next=new PreviewClock(c,p,59000,review)
  c.horizon.blocked=1
  assert.equal(next.waiting(59001,1),true)
  assert.equal(next.timedOut,true)
  c.continuous=false
  const live=new PreviewClock(c,p,60000,review)
  assert.equal(live.waiting(98000,0),false)
  assert.equal(live.timedOut,false)
})
test('At a small ruler scale never paint a subpixel run or bridge the absent frame',()=>{
  reset()
  for(let f=0;f<50;f++)if(f!==18&&f!==22)insert(f)
  assert.deepEqual(c.rulerSpans(p,0,50,false,8),[[0,18],[23,50]])
  assert.deepEqual(c.rulerSpans(p,19,20,false,8),[[0,18],[19,22],[23,50]])
})
test('Motion reserve respects a hot range, loop, prefetch limit, GPU capacity and real-time mode',()=>{
  reset()
  const clock=()=>new PreviewClock(c,p,0)
  assert.equal(clock().startup(0,0,200,false,true),81)
  assert.equal(clock().startup(197,0,200,false,true),3)
  assert.equal(clock().startup(197,0,200,true,true),81)
  assert.equal(clock().startup(4,0,12,true,true),12)
  assert.equal(clock().startup(0,0,200,false,false),6)
  c.ahead=1
  assert.equal(clock().startup(0,0,200,false,true),61)
  for(let i=0;i<60;i++)insert(i)
  assert.equal(clock().startup(0,0,200,false,true),36)
  c.limit=1800
  const q=clock()
  assert.equal(q.startup(0,0,200,false,true),c.capacity())
  q.waiting(6400,0)
  assert.equal(q.timedOut,false)
  q.waiting(15000,0)
  assert.equal(q.timedOut,true)
  c.continuous=false
  assert.equal(clock().startup(0,0,200,false,true),6)
})

import {nextSlowShot,slowLookahead,playbackAhead,motionWarmup} from '../src/motion-budget.mjs'
test('A cold slow shot after an ordinary intro prepares before the cut, within work bounds',()=>{
  reset()
  const layer=(start,end)=>({type:'video',start,end,fx:[{type:'flowSlow',enabled:true}]})
  const tracks=[layer(160,200),layer(86,120),layer(18,40),{...layer(0,8),hidden:true}]
  assert.equal(slowLookahead(c,60),150)
  assert.equal(motionWarmup(c,60,false),150)
  assert.equal(motionWarmup(c,60,true),360)
  const first=(f,limit=150,loop=false)=>nextSlowShot(tracks,f,0,200,loop,limit)
  assert.deepEqual(first(0),{track:tracks[2],lead:18})
  assert.equal(first(35).lead,0)
  assert.equal(first(54).lead,32)
  assert.equal(first(51,30),null)
  assert.equal(first(110).lead,0)
  assert.equal(first(46,0),null)
  assert.equal(nextSlowShot(tracks,0,0,16,true,150),null)
  assert.equal(nextSlowShot(tracks,144,0,150,true,150).lead,24)
  assert.equal(nextSlowShot(tracks,144,0,150,false,150),null)
  assert.equal(nextSlowShot([{...layer(0,40),playIn:52.3,playOut:77.1,sampleActive:false}],50,0,130,false,50).lead,3)
  assert.equal(nextSlowShot([{...layer(0,40),fx:[{type:'flowSlow',enabled:false}]}],0,0,130,false,50),null)
  c.ahead=1
  assert.equal(slowLookahead(c,60),60)
  assert.equal(motionWarmup(c,60,false),60)
  c.continuous=false
  assert.equal(motionWarmup(c,60,true),0)
  assert.equal(slowLookahead(c,60),0)
})
test('Slow motion reserve excludes compilation time and cannot change on a single late frame',()=>{
  reset()
  function probe(lead,delay){
    const clock=new PreviewClock(c,p,0)
    let n=clock.startup(0,0,600,false,true,lead)
    assert.equal(n,Math.max(81,lead+36))
    assert.equal(clock.primeGoal(0,0,600,false,n,lead+5,8200),n)
    n=clock.primeGoal(0,0,600,false,n,lead+25,8200+delay)
    assert.equal(clock.primeGoal(0,0,600,false,n,lead+26,14100),n)
    assert.ok(n<=361)
    return n
  }
  assert.equal(probe(0,240),36)
  assert.equal(probe(0,308),81)
  assert.equal(probe(86,270),122)
  assert.equal(probe(0,600),300)
  assert.equal(probe(18,600),300)
  assert.ok(probe(0,2200)<=82)
  c.ahead=1
  const clock=new PreviewClock(c,p,0)
  const n=clock.startup(0,0,600,false,true)
  assert.equal(clock.primeGoal(0,0,600,false,n,5,3200),61)
  assert.equal(clock.primeGoal(0,0,600,false,n,25,3800),61)
  c.ahead=3
  assert.equal(clock.primeGoal(0,0,70,false,170,4,4000),70)
})

test('Only active ordered slow shots can extend prefetch beyond idle, and stay within physical capacity',()=>{
  reset()
  const q=new PreviewClock(c,p,0)
  const hot=(playing,n)=>playbackAhead(c,p.fps,playing,n)
  assert.equal(q.goal(0,0,700,false,500),181)
  assert.equal(hot(false,330),3)
  assert.equal(hot(true,60),3)
  q.enterMotion()
  assert.equal(q.goal(0,0,700,false,500),481)
  assert.equal(hot(true,500),8)
  const plan=horizon(p,0,0,700,false,hot(true,300),c.limit,100)
  assert.ok(plan.n+1>=300)
  q.measured=true
  const n=q.refill(42,0,700,false)
  q.primeGoal(42,0,700,false,n,5,1600)
  assert.equal(q.primeGoal(42,0,700,false,n,25,2200),300)
  assert.equal(q.refill(42,0,700,false),300)
  c.limit=14500
  assert.equal(q.goal(42,0,700,false,500),c.capacity())
  c.limit=100000
  c.smooth=false
  assert.equal(new PreviewClock(c,p,0).startup(0,0,200,false,true),6)
  assert.equal(hot(true,330),3)
  assert.equal(q.goal(0,0,700,false,500),181)
  c.smooth=true
  c.ahead=1
  assert.equal(hot(true,330),1)
  c.ahead=0
  assert.equal(hot(true,330),0)
  c.ahead=-1
  assert.equal(hot(true,330),-1)
  c.ahead=3;c.continuous=false
  assert.equal(hot(true,330),3)
})

test('Pause recovery distinguishes a long refresh interruption from ordinary cadence and live playback',()=>{
  reset()
  const q=new PreviewClock(c,p,10)
  assert.equal(q.interrupted(30,2),false)
  assert.equal(q.interrupted(70,4),false)
  assert.equal(q.interrupted(990,58),true)
  assert.equal(q.interrupted(990,1),false)
  q.advanced(990)
  assert.equal(q.interrupted(1022,2),false)
  c.continuous=false
  assert.equal(q.interrupted(1680,39),false)
  c.continuous=true
  const slow={...p,fps:10}
  c.ensure(slow,5,5,false)
  const ten=new PreviewClock(c,slow,0)
  assert.equal(ten.interrupted(195,2),false)
  assert.equal(ten.interrupted(250,2),true)
})


test('Sustained contention, recovery and a second stall are measured with completed frames only',()=>{
  reset(44700)
  const clock=new PreviewClock(c,p,0)
  let n=clock.startup(0,0,2400,false,true)
  const fill=(frames,t)=>n=clock.primeGoal(0,0,2400,false,n,frames,t)
  assert.equal(fill(6,2700),81)
  assert.equal(fill(26,4033),136)
  assert.equal(c.capacity(),379)
  assert.equal(fill(58,6180),136)
  assert.equal(fill(59,6233),429)
  assert.equal(c.capacity(true),429)
  const h=horizon(p,0,0,1200,false,playbackAhead(c,60,true,n),c.limit,100,false,c.capacity(true))
  assert.equal(h.n+1,n)
  assert.ok((n+8)*100<=c.limit)
  // Restore full speed while still priming. Do not wait for the stale goal.
  assert.ok(fill(95,6523)<95)
  clock.advanced(6523)
  n=clock.refill(90,0,1200,false)
  assert.equal(fill(5,9200),91)
  assert.equal(fill(42,11600),429)
  assert.equal(fill(52,39300),52)
  c.ahead=1
  assert.equal(clock.goal(0,0,1200,false,450),61)
  assert.equal(clock.goal(1179,0,1200,false,450),21)
})

test('A motion buffer can only borrow pool space if eight spare surfaces fit within the chosen limit',()=>{
  reset()
  for(let slots=1;slots<=512;slots++){
    c.limit=slots*100
    const normal=c.capacity(),motion=c.capacity(true)
    assert.equal(normal,Math.floor(.85*c.limit/100))
    assert.ok(motion>=normal&&motion<=slots)
    if(motion>normal)assert.ok(slots-motion>=8)
  }
  reset()
})


test('A play shortcut in the same turn as an edit estimates preroll against the new canvas',()=>{
  reset()
  for(let i=0;i<120;i++)insert(i)
  const next={...p}
  const clock=new PreviewClock(c,next,0)
  const goal=clock.startup(0,0,1200,false,true)
  assert.equal(goal,81)
  assert.equal(clock.pendingMotion,true)
  assert.equal(clock.motion,true)
  assert.equal(clock.count(0,0,1200,false),0)
  c.ensure(next,15,15,false)
  assert.equal(clock.primeGoal(0,0,1200,false,goal,0,18),81)
  assert.equal(clock.pendingMotion,false)
  assert.equal(clock.ordered,true)
  c.continuous=false
  const live=new PreviewClock(c,p,0)
  assert.equal(live.startup(0,0,1200,false,true),6)
  assert.equal(live.pendingMotion,false)
  reset()
})


test('First play or review before graphics link recalculates a provisional one-frame limit',()=>{
  for(const [review,motion,expected] of [[{start:0,end:48,mode:'current'},false,48],[null,false,6],[null,true,81]]){
    const cache={comp:null,capacity(){return this.comp?400:0},ready(){return 0},continuous:true,smooth:true,ahead:review?0:3}
    const clk=new PreviewClock(cache,p,0,review)
    const initial=clk.startup(0,0,review?.end||240,true,motion)
    assert.equal(initial,1)
    assert.equal(clk.pendingBinding,true)
    cache.comp=p
    assert.equal(clk.primeGoal(0,0,review?.end||240,true,initial,1,1720),expected)
    assert.equal(clk.pendingBinding,false)
    assert.equal(clk.lastProgress,1720)
    assert.equal(clk.primeGoal(0,0,review?.end||240,true,4,2,1920),4)
  }
})
test('Ruler drops a batch of evicted frames before repaint, including evictions with no new publication',async()=>{
  reset()
  for(let i=0;i<12;i++)insert(i)
  await Promise.resolve()
  const seen=[],stop=c.subscribeRuler(()=>seen.push(c.rulerSpans(p,0,p.frames,false)))
  try{
    c.remove(0)
    c.remove(1)
    c.remove(2)
    assert.equal(seen.length,0)
    await Promise.resolve()
    assert.deepEqual(seen,[[[3,12]]])
    c.remove(7)
    await Promise.resolve()
    assert.deepEqual(seen[1],[[3,7],[8,12]])
    c.remove(11)
  }finally{stop()}
  await Promise.resolve()
  assert.equal(seen.length,2)
})
