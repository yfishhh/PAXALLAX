import test from 'node:test'
import assert from 'node:assert/strict'
import {FrameCache,isUsable} from '../src/frame-cache.mjs'
import {impact,affected,trackImpact} from '../src/preview-impact.mjs'
import {empty,layer,shiftLayer,key} from '../src/project.mjs'
import {addFx} from '../src/catalog.mjs'
const create=()=>({fps:24,width:1280,height:720,frames:240,layers:[{id:'title',type:'text',start:96,end:144,fill:'#ffffff'}]})
const W=1280,H=720,bytes=W*H*4
function pool(){
  const c=new FrameCache(),handles=new Set()
  const item=(f,more={})=>{
    const h={f,bytes,...more,dispose(){assert.ok(handles.delete(h),'released twice')}}
    handles.add(h);return h
  }
  return {c,item,handles,finish(){
    c.clear()
    assert.equal(c.usageA,0)
    assert.equal(c.inFlight.size,0)
    assert.equal(c.bytes,0)
    assert.equal(handles.size,0)
  }}
}
function fill(c,p,item){
  c.ensure(p,W,H,false)
  let count=0
  for(let i=0;i<p.frames;i++)if(!c.full(p,i)){c.set(p,W,H,false,i,item(i));count++}
  return count
}
test('240/192: equal copies, interface metadata, color edits, moving a title and undo share actual handles',()=>{
  const {c,item,handles,finish}=pool()
  const p=create()
  fill(c,p,item)
  const old=c.frames.get(95)
  const a=structuredClone(p)
  c.ensure(a,W,H,false)
  assert.equal(c.frames.size,240)
  const rename=structuredClone(a)
  Object.assign(rename.layers[0],{name:'Other',color:'#bfd042',locked:true})
  c.ensure(rename,W,H,false)
  assert.equal(c.frames.size,240)
  const b=structuredClone(rename)
  b.layers[0].fill='#ff6600'
  c.ensure(b,W,H,false)
  assert.equal(c.frames.size,192)
  assert.equal(c.stats.snapshot().change.kept,192)
  assert.deepEqual(c.spans(b),[[0,96],[144,240]])
  assert.equal(c.frames.get(95),old)
  assert.equal(c.frames.get(144),c.previous.frames.get(144))
  assert.equal(c.usageA,48*bytes)
  assert.equal(fill(c,b,item),48)
  assert.equal(handles.size,288)
  assert.equal(c.bytes,288*bytes)
  c.ensure(rename,W,H,false)
  assert.equal(c.frames.size,240)
  assert.equal(c.bytes,288*bytes)
  c.ensure(b,W,H,false)
  assert.equal(c.frames.size,240)
  const move=structuredClone(b)
  Object.assign(move.layers[0],{start:168,end:216})
  c.ensure(move,W,H,false)
  assert.deepEqual(c.spans(move),[[0,96],[144,168],[216,240]])
  assert.ok(c.usageA<=c.limit*.2)
  assert.equal(c.frames.size,144)
  finish()
})
test('tickets respect session, version, spec, device, owner and precision',()=>{
  const {c,item,finish}=pool(),p=create(),gl={}
  c.ensure(p,W,H,false,gl)
  const old=c.ticket(),a=structuredClone(p)
  c.ensure(a,W,H,false)
  assert.equal(c.publish(old,0,item(0)),false)
  const v=c.ticket()
  assert.ok(c.publish(v,3,item(3,{samples:2})))
  assert.equal(c.publish(v,3,item(3,{samples:1})),false)
  assert.equal(c.publish(v,4,item(4,{draft:true})),false)
  assert.ok(!c.full(a,4))
  assert.ok(!isUsable(c.frames.get(3),{samples:3}))
  c.ensure(a,W,H,true)
  assert.equal(c.publish(v,3,item(3)),false)
  assert.equal(c.frames.size,0)
  const t=c.ticket()
  c.ensure(a,W,H,true,{})
  assert.ok(!c.valid(t))
  assert.ok(!c.publish(c.ticket(),0,item(0,{owner:{gl}})))
  assert.ok(!c.publish(c.ticket(),0,item(0,{w:W-1})))
  const pending=c.ticket()
  c.clear();c.ensure(a,W,H,true)
  assert.ok(!c.publish(pending,4,item(4)))
  finish()
})
test('parent, matte, expression, hidden sources, subcomps and audio dependencies expand conservatively',()=>{
  const p={...empty(),frames:240}
  const source=layer(p,'shape',30,{hidden:true,end:34})
  const parent=layer(p,'null',20,{hidden:true,end:25})
  const label=layer(p,'text',88,{end:177,parent:parent.id,matteSource:source.id})
  const sample=layer(p,'audio',0,{end:200})
  p.layers=[source,parent,label,sample]
  function check(index,edit,expect){
    const next=structuredClone(p)
    edit(next.layers[index],next)
    assert.deepEqual(impact(p,next).ranges,expect)
  }
  check(0,l=>l.x++,[[88,177]])
  check(1,l=>l.y++,[[88,177]])
  check(3,l=>l.volume=50,[])
  label.reactive='jump'
  check(3,l=>l.volume=70,[[88,177]])
  label.reactive='none';label.expr.x='t*24'
  check(0,l=>l.name='New',[[0,240]])
  delete label.expr.x
  const child={...empty(),layers:[source]},comp=layer(p,'comp',4,{compId:'sub',end:35,reversed:true})
  p.comps={sub:child};p.layers=[comp,{...comp,id:'forward',start:60,end:111,remapOn:true}]
  check(0,(_,q)=>q.comps.sub.layers[0].fill='#d16268',[[4,35],[60,111]])
  p.layers=[layer(p,'particles',54,{end:103})]
  check(0,l=>l.seed++,[[0,240]])
})
test('key mutation covers both neighbours, first hold, exposure, cadence and optical time dependencies',()=>{
  const p={...empty(),frames:240},a=layer(p,'shape',30,{end:150})
  for(const f of [45,55,63,72,80])key(a,'opacity',f,100-f)
  const prior=a.k.opacity,next=structuredClone(prior)
  next[2].v=73
  assert.deepEqual(trackImpact(prior,next,30,150),[[55,73],[55,73]])
  p.layers=[a]
  const check=(i,expected)=>{
    const q=structuredClone(p)
    q.layers[0].k.opacity[i].v=33
    assert.deepEqual(impact(p,q).ranges,expected)
  }
  check(2,[[55,73]]);check(0,[[30,56]]);check(4,[[72,150]])
  a.motionBlur=true;check(2,[[30,150]])
  a.motionBlur=false;addFx(a,'flowSlow');check(2,[[30,150]])
  a.fx=[]
  const adj=layer(p,'adjust',100,{end:203})
  addFx(adj,'stepTime');p.layers.push(adj)
  check(2,[[30,203]])
})
test('dependencies include tracked plates, secondary maps and time parameters',()=>{
  const p={...empty(),frames:240,assets:[{id:'texture',type:'image',path:'original'}]}
  const v=layer(p,'video',33,{end:79}),cam=layer(p,'camera',0,{plateSync:{enabled:true,id:v.id}})
  p.layers=[v,cam]
  const q=structuredClone(p)
  q.layers[0].x+=20
  assert.deepEqual(impact(p,q).ranges,[[0,240]])
  p.layers=[layer(p,'model',0,{materials:{face:{normalAsset:'texture'}}})]
  const m=structuredClone(p)
  m.assets[0].path='other'
  assert.equal(impact(p,m).unavailable,true)
  assert.deepEqual(impact(p,m).ranges,[[0,240]])
  m.bg='#298cec'
  assert.equal(impact(p,m).unavailable,true)
  p.layers=[v]
  assert.equal(impact(p,{...p,assets:[]}).unavailable,false)
  v.fx=[{id:'time',type:'stepTime',enabled:true}]
  v.time_0=11
  assert.ok(impact(p,{...p,layers:[{...v,time_0:8}]}).retimed)
  assert.ok(impact(p,{...p,layers:[{...v,k:{time_1:[{f:100,v:7}]}}]}).retimed)
})
test('relinking an unresolved asset invalidates the old placeholder, importing an unrelated asset does not',()=>{
  const p={...empty(),frames:240,assets:[]}
  p.layers=[layer(p,'image',48,{end:72,asset:'portrait'})]
  const add=id=>impact(p,{...p,assets:[{id,type:'image',path:id+'.png'}]})
  assert.deepEqual(add('other').ranges,[])
  assert.deepEqual(add('portrait').ranges,[[48,72]])
  assert.equal(add('portrait').unavailable,true)
  p.comps={nested:{layers:p.layers}}
  p.layers=[layer(p,'comp',12,{end:98,compId:'nested'})]
  assert.deepEqual(add('portrait').ranges,[[12,98]])
  assert.deepEqual(add('other').ranges,[])
})
test('a frame rate change keeps the source snapshot but no ready surface at the wrong timestamp',async()=>{
  const {previousSample,previousContains}=await import('../src/preview-impact.mjs')
  const {comparisonLimit}=await import('../src/review-range.mjs')
  const {c,item,finish}=pool(),p=create()
  const q={...p,fps:48,frames:480}
  fill(c,p,item)
  c.ensure(q,W,H,false)
  assert.equal(c.frames.size,0)
  assert.equal(c.previous.frames.size,0)
  assert.ok(comparisonLimit(c,{start:265,end:315,at:270}).still)
  assert.equal(previousSample(c.previous,270),135)
  assert.equal(previousSample(c.previous,271),135)
  assert.ok(previousContains(c.previous,479))
  assert.ok(!previousContains(c.previous,480))
  assert.ok(c.publish(c.ticket('before'),270,item(135)))
  assert.equal(c.beforeAt(270).f,135)
  assert.equal(c.has(q,270),false)
  c.lockBefore(true)
  c.ensure({...q,title:'rename'},W,H,false)
  assert.equal(c.beforeAt(270).f,135)
  c.ensure(p,W,H,false)
  assert.equal(c.frames.size,0)
  assert.equal(c.previous.frames.size,0)
  finish()
})
test('device loss rejects pending results, retains only verified CPU records for identical specifications',()=>{
  const {c,item,finish}=pool(),p=create()
  const gl={getExtension:()=>({UNMASKED_RENDERER_WEBGL:1}),getParameter:key=>key===1?'verified device':'WebGL 2'}
  c.ensure(p,8,8,true,gl)
  c.store.memory.trim(1024)
  c.store.memory.set(10,{pixels:new Uint8Array(256),w:8,h:8,cost:40})
  c.set(p,8,8,true,10,item(10))
  const t=c.ticket()
  c.deviceLost(gl)
  assert.equal(c.bytes,0)
  assert.equal(c.frames.size,0)
  assert.ok(!c.valid(t))
  c.ensure(p,8,8,true,gl)
  assert.ok(c.store.memory.items.has(10))
  c.ensure(p,8,8,false,gl)
  assert.equal(c.store.memory.items.size,0)
  finish()
})

test('one confirmed hold completes from the display tick, never before the foreground fence',()=>{
  const {c,item,finish}=pool(),p=create()
  let ready=false,deletes=0,holds=0,shown=0
  const gl={
    TIMEOUT_EXPIRED:1,WAIT_FAILED:2,ALREADY_SIGNALED:3,fenceSync:()=>({}),isContextLost:()=>false,
    clientWaitSync:(sync,flags,timeout)=>{assert.equal(timeout,0);return ready?3:1},
    flush(){},deleteSync(){deletes++}
  }
  c.ensure(p,W,H,false,gl)
  const h={doc:p,head:108,a:108,b:132,n:23}
  const issue=()=>{
    c.submit(108,item(108,{owner:{gl}}))
    const work=c.live.get(108)
    work.onReady=()=>shown++
    work.onHold=()=>{holds++;c.reuse(h,96,144,109)}
  }
  issue()
  c.retireLive()
  assert.equal(c.ready(p,108,108,132,true),0)
  assert.deepEqual([shown,holds,deletes],[0,0,0])
  c.cancelLive()
  issue()
  ready=true
  c.retireLive();c.retireLive()
  assert.deepEqual([shown,holds,deletes],[1,1,2])
  assert.equal(c.ready(p,108,108,132,true),24)
  assert.equal(c.bytes,bytes)
  finish()
})
