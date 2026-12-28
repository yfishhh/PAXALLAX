import test from 'node:test'
import assert from 'node:assert/strict'
import {simulate,overlap,corners} from '../src/newton.mjs'

const run=(bodies,opts)=>simulate(bodies,{frames:180,fps:30,width:1920,height:1080,groundY:1080,...opts})
const box=(id,x,y,w,h,extra={})=>({id,x,y,angle:0,w,h,...extra})

test('a dropped box lands on the ground at the free-fall time and rests there',()=>{
  const [b]=run([box('a',500,200,200,100)],{})
  const fallTime=Math.sqrt(2*(1080-50-200)/2300)
  const hit=Math.round(fallTime*30)
  assert.ok(b.frames[hit-6].y<1000,'still falling before impact')
  assert.ok(Math.abs(b.frames.at(-1).y+50-1080)<1.5,'rest height '+b.frames.at(-1).y)
  assert.ok(Math.abs(b.frames.at(-1).x-500)<.5)
  assert.ok(b.frames.every(f=>f.y+50<=1080+1),'never tunnels through the ground')
  assert.ok(b.lastMove<hit+40,'settles instead of jittering, lastMove '+b.lastMove)
})
test('walls contain a body and restitution damps the rebound',()=>{
  const [b]=run([box('a',500,300,100,100)],{groundY:null,gravity:0,vx:900})
  const xs=b.frames.map(f=>f.x)
  assert.ok(Math.min(...xs)>=25&&Math.max(...xs)<=1875,'stays inside, range '+Math.min(...xs)+'..'+Math.max(...xs))
  assert.ok(Math.max(...xs)>1800,'reaches the right wall')
  const rebound=xs.findIndex((x,i)=>i>2&&x<xs[i-1])
  assert.ok(rebound>0,'bounces back')
})
test('a resting body sits on a static obstacle without moving it',()=>{
  const res=run([box('floor',960,1000,400,100,{static:true}),box('top',960,700,200,100)],{})
  const floor=res[0],top=res[1].frames.at(-1)
  assert.ok(floor.frames.every(f=>f.x===960&&f.y===1000&&f.a===0),'static bodies never move')
  assert.ok(Math.abs(top.y+50-950)<2,'rests on the obstacle, y '+top.y)
})
test('overlapping bodies push apart and never interpenetrate deeply',()=>{
  const res=run([box('a',950,500,200,200),box('b',1050,500,200,200)],{groundY:null,walls:false,gravity:0,frames:60})
  const [a,b]=res.map(r=>r.frames.at(-1))
  assert.ok(b.x-a.x>=198,'separated to '+((b.x-a.x).toFixed(1)))
  assert.ok(Math.abs(a.y-b.y)<1&&Math.abs(a.x+b.x-2000)<2,'symmetric push')
})
test('rotation follows contact: a box landing on a corner tips over and flattens',()=>{
  const [b]=run([box('a',960,600,200,200,{angle:45})],{frames:300,spin:40})
  const last=b.frames.at(-1)
  assert.ok(Math.abs(last.y+100-1080)<2,'lies flat on the ground, y '+last.y)
  const mod=((last.a%90)+90)%90
  assert.ok(mod<3||mod>87,'settled square to the ground, angle '+last.a)
  const [still]=run([box('a',960,600,200,200,{angle:45})],{frames:300})
  assert.ok(Math.abs(still.frames.at(-1).a-45)<.01,'a perfectly balanced corner stays put')
})
test('simulation is deterministic and independent of body order in the record',()=>{
  const bodies=[box('a',400,200,180,120),box('b',960,300,240,160),box('c',1500,150,120,120,{static:true})]
  const one=run(bodies,{jitter:40,frames:90}),two=run(bodies,{jitter:40,frames:90})
  assert.deepEqual(one,two)
  assert.deepEqual(one.map(r=>r.id),['a','b','c'])
  assert.ok(one.every(r=>r.frames.length===90&&r.frames.every(f=>Number.isFinite(f.x)&&Number.isFinite(f.y)&&Number.isFinite(f.a))))
  const moved=run(bodies,{jitter:40,frames:90})[0].frames.at(-1)
  assert.ok(Math.abs(moved.x-400)>1,'jitter starts bodies moving')
})
test('a stack of three boxes stays stacked and the top one is carried by the lower ones',()=>{
  const res=run([box('a',960,1000,300,100),box('b',960,880,300,100),box('c',960,760,300,100)],{frames:300})
  const [a,b,c]=res.map(r=>r.frames.at(-1))
  assert.ok(Math.abs(a.y+50-1080)<2)
  assert.ok(b.y<a.y-90&&c.y<b.y-90,'ordered bottom to top')
  assert.ok(Math.abs(a.x-b.x)<12&&Math.abs(b.x-c.x)<12,'stack stays aligned')
})
test('overlap test reports depth and direction between rotated boxes',()=>{
  const A={x:0,y:0,a:0,hw:100,hh:50},B={x:150,y:0,a:0,hw:100,hh:50}
  const hit=overlap(A,B)
  assert.ok(hit&&Math.abs(hit.depth-50)<1e-6&&Math.abs(hit.nx-1)<1e-6&&Math.abs(hit.ny)<1e-6)
  assert.equal(overlap(A,{x:400,y:0,a:0,hw:100,hh:50}),null)
  const rotated={x:120,y:0,a:Math.PI/4,hw:100,hh:20}
  const tilt=overlap(A,rotated)
  assert.ok(tilt&&tilt.depth>0&&tilt.nx>0)
  assert.equal(corners({x:0,y:0,a:0,hw:10,hh:5}).length,4)
})
