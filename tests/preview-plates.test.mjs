import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key} from '../src/project.mjs'
import {addFx,fxKey} from '../src/catalog.mjs'
import {PreviewPlates} from '../src/preview-plates.mjs'

const frame=15
function sample(){
  const p={...empty(),width:1280,height:720,frames:120,fps:24}
  const l=layer(p,'video',3,{asset:'a',slowPercent:25,end:84})
  p.layers=[l]
  p.assets=[{id:'a',type:'video',width:640,height:360,url:'same-session.mp4'}]
  addFx(l,'flowSlow')
  addFx(l,'flowBlur')
  addFx(l,'glow');addFx(l,'deepGlow');addFx(l,'blur')
  return p
}
function setup(p){
  const w=64,h=36,bytes=w*h*4,gl={},owner={gl,disposed:false},live=new Set()
  const c={w,h,bytes:0,limit:bytes*20,inherit:true,intermediate:true,gl,pendingBytes:()=>0,stats:{count(){}}}
  const plates=new PreviewPlates(c)
  plates.ensure(p)
  const submit=(at=frame)=>{
    const t=plates.request(p,at,true)
    assert.ok(t&&!t.handle)
    const handle={owner,w,h,bytes,dispose(){assert.ok(live.delete(handle),'double release')}}
    live.add(handle);t.saved=handle
    return t
  }
  const first=submit(),handle=first.saved
  plates.accept(first,15)
  assert.equal(handle,plates.request(p,frame).handle)
  return {c,owner,plates,bytes,handle,live,submit}
}
test('only plates that contain a beat effect are dropped on a marker edit',()=>{
  for(const onBase of [true,false]){
    const p=sample()
    p.layers.unshift(layer(p,'text'))
    addFx(p.layers[onBase?1:0],'pxBeatKick')
    const {plates,handle}=setup(p),moved={...p,markers:[8,16,42]}
    assert.equal(plates.draft(moved,frame)?.handle,onBase?undefined:handle)
    plates.ensure(moved)
    assert.equal(plates.request(moved,frame)?.handle,onBase?undefined:handle)
    plates.clear()
  }
})
test('the post-effect projection can survive glow/blur values, colors and keys including in a single-layer project',()=>{
  const p=sample(),{plates,handle,live}=setup(p),q=structuredClone(p)
  const l=q.layers[0],glow=l.fx[2]
  l[fxKey(glow,0)]=147
  l.fx[3].colors=['#b3ecf1']
  key(l,fxKey(l.fx[4],0),frame,41)
  q.title='renamed'
  assert.equal(plates.draft(q,frame).handle,handle)
  plates.ensure(q)
  assert.equal(plates.request(q,frame).handle,handle)
  assert.equal(plates.request(q,frame).input,true)
  assert.equal(plates.request(q,frame+.25,true),undefined)
  assert.equal(plates.request(q,2,true),undefined)
  assert.equal(plates.request(q,84,true),undefined)
  assert.equal(plates.request(p,frame),undefined,'old document cannot borrow the projection')
  plates.clear()
  assert.equal(live.size,0)
})
test('each independent input change invalidates exactly the old source, even if a stale write finishes later',()=>{
  for(const [name,edit] of Object.entries({
    speed:l=>l.slowPercent=11,
    reverse:l=>l.reversed=true,
    sample:l=>l.fx[0].framePicks={[frame]:'earlier'},
    strength:l=>l[fxKey(l.fx[1],0)]=151,
    control:l=>key(l,fxKey(l.fx[0],0),frame,52),
    position:l=>key(l,'position',frame,[34,75,0]),
    parent:l=>l.parent='p1',
    mask:l=>l.mask='ellipse',
    matte:l=>l.matteSource='m',
    disabled:l=>l.fx[2].enabled=false,
    stacked:l=>addFx(l,'tile'),
    expression:l=>l.expr[fxKey(l.fx[2],0)]='time',
    collision:l=>l.fx[2].id=l.fx[0].id,
    mirror:l=>l.mirrorX=true,
    media:(l,p)=>p.assets[0].url='elsewhere.mp4',
    width:(l,p)=>p.width++,
    timebase:(l,p)=>p.fps=30,
    timecut:l=>l.start=frame+1
  })){
    const p=sample(),{plates,live,submit}=setup(p),q=structuredClone(p)
    const old=submit(frame+1)
    edit(q.layers[0],q)
    assert.equal(plates.draft(q,frame),undefined,name)
    plates.ensure(q);plates.accept(old,16)
    assert.equal(plates.request(q,frame),undefined,name)
    assert.equal(plates.bytes,0,name)
    assert.equal(live.size,0,name)
  }
})
test('plate budget, pending bytes, foreground pressure and owner disposal are respected',()=>{
  const p=sample(),{c,plates,bytes,live,submit,owner}=setup(p)
  for(let i=frame+1;i<frame+14;i++)plates.accept(submit(i),12+i)
  assert.equal(plates.items.size,3)
  assert.equal(plates.bytes,bytes*3)
  c.bytes=c.limit*.8
  assert.equal(plates.request(p,42,true),undefined)
  c.bytes=0;c.pendingBytes=()=>c.limit
  assert.equal(plates.request(p,42,true),undefined)
  c.pendingBytes=()=>0
  const pending=submit(42)
  owner.disposed=true
  plates.accept(pending,4)
  assert.equal(plates.request(p,frame+13),undefined)
  plates.release(owner)
  assert.equal(live.size,0)
  assert.equal(plates.bytes,0)
})
test('relighting or moving the solid revokes the whole resolved scene, never a partial depth buffer',()=>{
  const p={...empty(),frames:60},title=layer(p,'text'),lamp=layer(p,'light'),solid=layer(p,'model')
  p.layers=[title,lamp,solid]
  const {plates,handle}=setup(p),q=structuredClone(p)
  q.layers[0].text='changed'
  plates.ensure(q)
  assert.equal(plates.request(q,frame).resolved,true)
  assert.equal(plates.request(q,frame).handle,handle)
  for(const edit of [([t,l])=>l.intensity++,([t,l,s])=>s.x++,([t,l,s])=>s.materials={0:{fill:'#57679a'}},([t,l])=>l.scattering=100]){
    const n=structuredClone(q)
    edit(n.layers)
    assert.equal(plates.draft(n,frame),undefined)
  }
  plates.clear()
})
