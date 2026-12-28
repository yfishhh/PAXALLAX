import {clockFx} from '../src/retime.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {ease,fall,inverse,chain,rotate,translate,scale,mul,ident,pos,parseLyrics,parseTime,timecode,easePresets} from '../src/math.mjs'
import {empty,layer,sceneAt,key,value,setParent,canParent,live,shiftLayer,sourceTime,normalize,applyShot,shotNames,resizeProject} from '../src/project.mjs'
import {impactLayer,impacts,specs,presets} from '../src/catalog.mjs'
import {fxTypes} from '../src/shaders.mjs'
function near(a,b,e=1e-6){
  if(Array.isArray(a))return a.forEach((x,i)=>near(x,b[i],e))
  assert.ok(Math.abs(a-b)<=e,JSON.stringify([a,b]))
}
test('affine inverse cancels pitch, yaw, roll and nonuniform scale',()=>{
  const m=chain(translate(32,640,-780),rotate(-32,120,33.2),scale(1.14,3,2))
  near(mul(inverse(m),m),ident());near(mul(m,inverse(m)),ident())
})
test('perspective origin, vanishing point, near and far parallax and 2D independence',()=>{
  const p=empty(),camera=layer(p,'camera'),a=layer(p,'shape',0,{three:true}),b=layer(p,'shape',0,{z:1300,three:true}),c=layer(p,'text',0,{three:false})
  p.layers=[camera,b,c,a]
  const normal=sceneAt(p,0)
  near(normal.info(a).project(180,240).slice(0,2),[1140,780])
  camera.x+=120
  const slide=sceneAt(p,0)
  near(slide.info(a).project(0,0)[0],840)
  assert.ok(slide.info(b).project(0,0)[0]>840)
  near(slide.info(c).project(0,0).slice(0,2),[960,540])
  camera.nodeMode='two';camera.target=b.id
  near(sceneAt(p,0).info(b).project(0,0).slice(0,2),[960,540])
})
test('parenting preserves world coordinates and blocks cycles',()=>{
  const p=empty(),a=layer(p,'null',0,{x:121,y:28,z:314,ry:17,scale:50}),b=layer(p,'null'),c=layer(p,'camera')
  p.layers=[a,b,c]
  const before=sceneAt(p,1).world(c.id)
  setParent(p,c,b.id,1);setParent(p,b,a.id,1)
  assert.equal(canParent(p,a,c.id),false)
  assert.equal(setParent(p,a,c.id,1),false)
  near(sceneAt(p,1).world(c.id),before)
  a.x+=322
  const expected=before.slice();expected[12]+=322
  near(sceneAt(p,1).world(c.id),expected)
  setParent(p,c,'',1);a.z+=30
  near(sceneAt(p,1).world(c.id),expected)
})
test('coplanar layers retain stack order when orbiting, near plane stays in front',()=>{
  const p=empty(),a=layer(p,'text',0,{x:250,three:true}),b=layer(p,'image',0,{x:1800,three:true}),cam=layer(p,'camera'),front=layer(p,'shape',0,{z:-300,three:true})
  p.layers=[cam,a,b,front]
  for(let ry=-52;ry<=52;ry+=2){
    cam.ry=ry
    assert.deepEqual(sceneAt(p,33).order.map(l=>l.id),[front.id,a.id,b.id])
  }
})
test('rotating null orbits its child camera about the specified pivot',()=>{
  const p=empty(),a=layer(p,'null',0,{three:true}),b=layer(p,'camera'),c=layer(p,'shape',0,{three:true})
  p.layers=[a,b,c];setParent(p,b,a.id,0)
  applyShot(p,a,0,'orbit',1)
  const s=sceneAt(p,30)
  near(s.info(c).project(0,0).slice(0,2),[960,540])
  assert.ok(s.eye[12]<a.x-200)
})
test('all camera presets create editable keys and keep keys outside the requested interval',()=>{
  for(const type in shotNames){
    const p=empty(),l=layer(p,'camera')
    key(l,'x',110,1050)
    assert.ok(applyShot(p,l,15,type,1))
    assert.equal(l.k.position.at(-1).f,110)
    assert.ok(Object.values(l.k).flat().some(k=>k.f===45))
    assert.ok(Object.values(l.k).flat().every(k=>[k.v].flat().every(Number.isFinite)))
  }
})
test('analytic gravity reaches the floor and obeys the restitution ratio',()=>{
  const f=t=>fall(t,500,1000,0,.5)
  near(f(0).y,0);near(f(.5).y,125);near(f(1).y,500)
  near(f(1.000001).v,-500,.002);near(f(1.5).y,375);near(f(5).y,500)
  for(const t of [.07,1.3,8,12,2.35])assert.deepEqual(f(t),f(t))
  assert.ok(fall(.05,500,900,-300,.7).y<0)
  const p=empty(),a=layer(p,'shape',0,{physics:'layer',distance:500,gravity:1000,bounce:.5});p.layers=[a]
  near(sceneAt(p,0).world(a.id)[13],40);near(sceneAt(p,30).world(a.id)[13],540)
})
test('bezier timing, hold, key replacement, retiming',()=>{
  const p=empty(),l=layer(p,'shape')
  key(l,'y',0,20,'hold');key(l,'y',30,100);key(l,'y',30,200)
  near(value(l,'y',29),20);near(value(l,'y',30),200);assert.equal(l.k.position.length,2)
  near(ease(easePresets['缓入缓出'],.5),.5,1e-5)
  assert.ok(ease(easePresets['过冲'],.4)>1)
  shiftLayer(l,12);near(value(l,'y',41),20);near(value(l,'y',42),200)
  p.layers=[l];resizeProject(p,p.width,p.height,60,900)
  near(value(l,'y',84),200);assert.deepEqual(l.k.position.map(k=>k.f),[24,84])
  near(sourceTime(p,{...l,source:1,speed:2},84),3)
})
test('LRC repeated timecodes, offset and multilingual multiline SRT',()=>{
  const rows=parseLyrics('[offset:-50]\n[00:01.00][00:03.50]你好\n[00:02.20]Hi')
  near(rows.map(r=>r.time),[.95,2.15,3.45])
  assert.deepEqual(rows.map(r=>r.text),['你好','Hi','你好'])
  const parsed=parseLyrics('1\r\n00:00:00,120 --> 00:00:01,960\r\n风\r\nwind\r\n\r\n2\n00:00:02,500 --> 00:00:03,000\n云')
  assert.deepEqual(parsed,[{time:.12,end:1.96,text:'风\nwind'},{time:2.5,end:3,text:'云'}])
  assert.equal(parseLyrics('第一行\n\n第二行').length,2)
  for(const f of [0,22,74,30*3666,883212])assert.equal(parseTime(timecode(f,30),30),f)
})
test('one-frame adjustments apply only on the requested frame, catalog and project round-trip',()=>{
  const p=empty();p.layers.push(layer(p,'shape'),layer(p,'null'),layer(p,'camera'))
  for(const [i] of impacts.entries()){
    const l=impactLayer(p,i,112)
    assert.ok(!live(l,111)&&live(l,112)&&!live(l,113))
    assert.ok(l.fx.every(f=>Object.hasOwn(specs,f.type)&&fxTypes.includes(f.type)))
  }
  assert.equal(new Set(presets.map(a=>a.name)).size,presets.length)
  assert.ok(Object.keys(specs).every(t=>t==='deepGlow'||t==='repeater'||clockFx(t)||fxTypes.includes(t)),'every effect has a shader mode')
  assert.equal(fxTypes.length,Object.keys(specs).filter(t=>t!=='repeater'&&!clockFx(t)).length+3,'copy, defocus and the glow accumulator')
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(p))),p)
})


test('baked fall reproduces analytic transforms on every frame, including landing',async()=>{
  const {bakeGravity}=await import('../src/project.mjs')
  const p=empty(),l=layer(p,'shape',0,{physics:'layer',distance:230,velocity:-120,gravity:1500,bounce:.56,spin:43,drift:24,end:149})
  key(l,'y',5,340);key(l,'y',104,700)
  p.layers=[l]
  const frames=Array.from({length:l.end},(_,i)=>sceneAt(p,i).world(l.id))
  assert.ok(bakeGravity(p,l));assert.equal(l.physics,'off')
  frames.forEach((m,i)=>near(sceneAt(p,i).world(l.id),m,.0002))
})
