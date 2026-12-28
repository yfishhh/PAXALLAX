import test from 'node:test'
import assert from 'node:assert/strict'
import {simulate} from '../src/newton.mjs'
import {bodyPose,localTracks,bakeNewton,physicsOptions,bodyKind,sampleKinematics} from '../src/newton-bake.mjs'
import {empty,layer,sceneAt,normalize} from '../src/project.mjs'
import {value} from '../src/keyframes.mjs'
const testBox=(id,x,y,more={})=>({id,x,y,kind:'dynamic',w:60,h:60,angle:0,...more})
const simulateFree=(b,opts={})=>simulate(b,{frames:90,fps:30,gravity:0,groundY:null,walls:false,linearDamping:0,angularDamping:0,...opts})
test('circle-on-ramp rolls, kinematic pushes, body filters and CCD contain high speed',()=>{
  const ramp=testBox('r',610,730,{w:960,angle:16,kind:'static'})
  const ball=testBox('a',300,200,{shape:'circle'})
  const [a]=simulateFree([ball,ramp],{gravity:980})
  assert.ok(a.frames.at(-1).x>760&&a.frames.at(-1).a>90)
  const [moving,pushed]=simulateFree([testBox('k',100,400,{kind:'kinematic',path:Array.from({length:90},(_,i)=>({x:i*4+100,y:400,a:0}))}),testBox('b',290,400)])
  assert.ok(pushed.frames.at(-1).x>=moving.frames.at(-1).x+58)
  for(const mode of [{ghost:true},{group:2}]){
    const [rec]=simulateFree([testBox('b',200,400,{...mode,vx:600}),testBox('k',360,400,{kind:'static',group:1})],{frames:40,width:1260,walls:true})
    assert.ok(rec.frames.at(-1).x>900)
  }
  const [fast]=simulateFree([testBox('b',200,400,{shape:'circle',vx:8500,w:9,h:9}),testBox('k',533,400,{kind:'static',w:4,h:240})],{frames:10})
  assert.ok(Math.max(...fast.frames.map(q=>q.x))<534)
})
test('six constraints including motors, destruction and rope max length',()=>{
  for(const type of ['pin','weld','distance','rope','spring','slide']){
    const j={id:'one',type,a:'a',b:'',x:260,y:200,motor:type==='pin'?90:0,angle:90,limit:type==='slide'?82:0}
    const [rec]=simulateFree([testBox('a',450,300,{shape:'circle'})],{joints:[j],gravity:800})
    const {x,y,a}=rec.frames.at(-1),r=Math.hypot(x-260,y-200)
    if(type==='slide')assert.ok(Math.abs(y-382)<1&&Math.abs(x-450)<1)
    else if(type==='weld')assert.ok(Math.abs(x-450)<1&&Math.abs(y-300)<1)
    else if(type==='spring')assert.ok(r>215&&r<260)
    else assert.ok(Math.abs(r-214.71)<1)
    if(type==='pin')assert.ok(Math.abs(a-267)<1)
  }
  const [cut]=simulateFree([testBox('a',120,160)],{gravity:980,joints:[{type:'rope',id:'cut',a:'a',x:120,y:100,breakForce:.05}]})
  assert.ok(cut.breaks[0].frame<4&&cut.frames.at(-1).y>1500)
})
test('impulse runs once regardless of substep count, delays, local fields, fixed rotation',()=>{
  const fields=[{type:'burst',x:100,y:300,radius:0,strength:300,start:5}]
  for(const substeps of [1,4,12]){
    const [rec]=simulateFree([testBox('a',200,300,{spin:50,fixed:true})],{frames:36,substeps,fields})
    const q=rec.frames.at(-1)
    assert.ok(Math.abs(q.x-500)<.05);assert.equal(q.a,0)
  }
  const [late]=simulateFree([testBox('b',900,200,{delay:30})],{gravity:1000})
  assert.equal(late.frames[30].y,200)
  assert.ok(late.frames[60].y>699)
  for(const type of ['wind','pull','push','vortex']){
    const [a,b]=simulateFree([testBox('a',200,200),testBox('b',1100,200)],{frames:10,fields:[{x:100,y:200,type,radius:400,strength:350}]})
    assert.ok(Math.abs(b.frames.at(-1).x-1100)<1e-5)
    const {x,y}=a.frames.at(-1)
    assert.ok(type==='vortex'?y>200:type==='pull'?x<200:x>200)
  }
})
test('bake keeps Z and existing keys outside interval, resolves animated parents, offsets and nested physical transforms',()=>{
  const p={...empty(),frames:140}
  const a=layer(p,'shape',0,{x:600,y:100,w:200,h:100,rz:20,ax:30,scale:125})
  const b=layer(p,'shape',0,{x:330,y:100,w:80,h:80,rz:120,ax:-20,ay:30,parent:a.id,three:true})
  const c=layer(p,'shape',0,{x:600,y:900,locked:true})
  const nk=(f,v)=>({f,v,e:[0,0,1,1]})
  b.k.position=[nk(0,[400,40,100]),nk(48,[320,100,55]),nk(131,[480,120,60])]
  c.k.position=[nk(0,[350,900,0]),nk(120,[1200,900,0])]
  p.layers=[b,a,c]
  const orig=structuredClone(p),frame=8,o={...physicsOptions(p,frame),frames:90,spin:72},scene=sceneAt(p,frame)
  const bodies=p.layers.map(l=>{const q=bodyPose(scene,scene.map.get(l.id));return {id:l.id,...q,w:l.w*q.sx,h:l.h*q.sy,kind:bodyKind(l,o),stop:o.frames}})
  assert.equal(bodies[2].kind,'kinematic')
  sampleKinematics(p,o,bodies)
  assert.equal(bodies[2].path.length,90)
  const r=simulate(bodies,o),tracks=localTracks(p,o,bodies,r)
  assert.equal(bakeNewton(p,o,tracks),2)
  assert.deepEqual(c,orig.layers[2])
  assert.deepEqual(b.k.position.at(-1),orig.layers[0].k.position.at(-1))
  const doc=normalize(structuredClone(p))
  for(let n=0;n<o.frames;n++){
    const f=n+frame,s=sceneAt(doc,f)
    for(let i=0;i<2;i++){
      const l=s.map.get(bodies[i].id),q=bodyPose(s,l),v=r[i].frames[n]
      assert.ok(Math.hypot(q.x-v.x,q.y-v.y)<.002)
      assert.equal(l.z,value(orig.layers[i],'z',f))
    }
  }
})
