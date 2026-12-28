import test from 'node:test'
import assert from 'node:assert/strict'
import {heldChild,CompSurfaces} from '../src/comp-surfaces.mjs'
import {sharedInputs,repeatedSound} from '../src/shared-inputs.mjs'

const layer=(type,extra)=>({type,start:0,end:240,k:{},fx:[],...extra})
const comp=(...layers)=>({frames:240,fps:60,layers})
const opts={onDemand:true,onDemandRevision:31,playing:false}

test('Held pictures end at cuts, source key ranges and the near shutter edge of exits',()=>{
  const model=comp(layer('shape',{start:8,end:100}),layer('text',{anim:'none',out:'fade',outDur:.25}))
  assert.deepEqual(heldChild(model,5),[0,8])
  assert.deepEqual(heldChild(model,8),[8,100])
  assert.deepEqual(heldChild(model,103),[100,224])
  assert.equal(heldChild(model,224),null)
  const keyed=comp(layer('shape',{k:{position:[{f:15},{f:72}]}}))
  assert.deepEqual(heldChild(keyed,13),[0,14])
  for(const f of [14,15,20,50,72,72.9])assert.equal(heldChild(keyed,f),null)
  assert.deepEqual(heldChild(keyed,73),[73,240])
  assert.deepEqual(heldChild(keyed,100),[73,240])
  for(const l of [layer('image'),layer('video'),layer('particles'),layer('model'),layer('comp'),layer('light'),
    layer('text',{anim:'float'}),layer('shape',{grade:{grain:22}}),layer('shape',{fx:[{enabled:true}]}),
    layer('null',{reactive:'jump'}),layer('text',{physics:'glyph'}),layer('camera',{expr:{position:'wiggle(1,3)'}}),
    layer('shape',{masks:[{}]}),layer('shape',{board:{}}),layer('text',{lyricTime:[1,2]})]){
    assert.equal(heldChild(comp(l),33),null,JSON.stringify(l))
  }
})
function setup(){
  const alive=new Set()
  const pool=new CompSurfaces(()=>{
    const object={cleared:false,invalidate(){this.cleared=true},dispose(){assert.ok(alive.delete(this),'freed twice')}}
    alive.add(object)
    return object
  })
  return {pool,alive}
}
test('The top-level shutter leases distinct time samples for repeated instances of one source',()=>{
  const {pool,alive}=setup(),tick={},a={id:'a'},b={id:'b'}
  const doc=comp(layer('text',{k:{x:[{f:0},{f:100}]}}))
  const first=pool.acquire('scene',doc,a,1,100,90,opts,tick)
  assert.equal(first.render,true)
  const same=pool.acquire('scene',doc,b,1,100,90,opts,tick)
  assert.equal(same.entry,first.entry)
  assert.equal(same.render,false)
  const other=pool.acquire('scene',doc,b,2,100,90,opts,tick)
  assert.notEqual(other.entry,first.entry)
  assert.equal(other.render,true)
  assert.equal(first.entry.frame,1)
  assert.equal(pool.area,18000)
  pool.finish(tick)
  assert.equal(alive.size,2)
  const next={}
  assert.equal(pool.acquire('scene',doc,a,1,100,90,opts,next).render,true)
  pool.finish(next)
  assert.equal(alive.size,1)
  pool.dispose()
  assert.equal(pool.area,0)
  assert.equal(alive.size,0)
})
test('Only an exact document, revision, output mode and size can reuse a held title',()=>{
  const {pool,alive}=setup(),layerA={id:'a'}
  const doc=comp(layer('text'))
  const render=(settings=opts,p=doc,width=10)=>pool.acquire('id',p,layerA,22,width,20,settings,{})
  const first=render()
  assert.ok(first.render)
  assert.equal(render().render,false)
  pool.invalidate()
  assert.ok(first.entry.engine.cleared)
  assert.ok(render().render)
  for(const patch of [{playing:true},{onDemand:false},{onDemandRevision:32},{outputFps:120},{smooth:true},{}])
    assert.ok(render({...opts,...patch}).render)
  assert.ok(render(opts,{...doc,layers:doc.layers.slice()}).render)
  assert.ok(render(opts,doc,13).render)
  assert.equal(alive.size,1)
  pool.dispose()
})
test('A shared movie source still owns independent render targets, with bounded overflow',()=>{
  const {pool,alive}=setup(),doc=comp(layer('video')),tick={}
  for(let i=0;i<8;i++)assert.ok(pool.acquire('v',doc,{id:'i'+i},10,256,256,opts,tick).render)
  assert.equal(pool.acquire('v',doc,{id:'next'},10,256,256,opts,tick),undefined)
  assert.equal(alive.size,8)
  pool.finish({})
  assert.equal(alive.size,0)
  assert.equal(pool.acquire('v',doc,{id:'tooBig'},10,8192,4096,opts,{}),undefined)
  assert.ok(pool.acquire('v',doc,{id:'a'},10,4096,4096,opts,{}))
  assert.equal(pool.acquire('v',doc,{id:'b'},10,4096,4096,opts,{}),undefined)
  pool.dispose()
})
test('Decode aliases are exact source timestamps and never merge audio, slow motion, stepped or remapped inputs',()=>{
  const a={id:'a/video',asset:'film',sampleSeconds:4.6,type:'video',fx:[]}
  const b={...a,id:'b/video',volume:25}
  const c={...a,id:'c/video'}
  assert.deepEqual([...sharedInputs([a,b,c])],[[b.id,a.id],[c.id,a.id]])
  for(const patch of [{id:'main'},{sampleSeconds:4.60000001},{sampleSeconds:NaN},{type:'audio'},{asset:'film2'},
    {_stepped:true},{pathRetime:true},{remapOn:true},{reversed:true},{fx:[{type:'flowBlur',enabled:true}]}])
    assert.equal(sharedInputs([a,{...b,...patch}]),undefined)
})

test('Idle blank targets are bounded, freely evictable and never count as a rendered frame',()=>{
  const {pool,alive}=setup()
  const local={...comp(layer('text')),width:4096,height:3072}
  const blank=pool.reserve('one',local)
  assert.equal(blank.spare,true)
  pool.finish({})
  assert.equal(alive.size,1)
  assert.equal(pool.reserve('one',local),undefined)
  const used=pool.acquire('one',local,{id:'a'},0,4096,3072,opts,{})
  assert.equal(used.render,true)
  assert.equal(used.entry.engine,blank.engine)
  pool.trimBlank()
  assert.equal(alive.size,1)
  const b=pool.reserve('b',local)
  assert.ok(b.spare)
  const v=pool.acquire('v',comp(layer('video')),{id:'c'},1,4096,3072,opts,{})
  assert.ok(v.render)
  assert.equal(b.spare,false)
  assert.equal(alive.size,2)
  pool.dispose()
  assert.equal(alive.size,0)
})

test('Nested sound sharing preserves distinct timing, trims, mute and player ownership',()=>{
  const a={id:'left/clip',type:'video',asset:'a',speed:1,start:40,end:80,origin:20,playIn:40,playOut:80,source:0,
    sampleSeconds:1.5,sampleActive:true,volume:35,muted:false}
  const b={...a,id:'right/clip',volume:93,fadeOut:.1},accept=()=>true
  const tracks=[a,{id:'music',type:'audio'},b]
  assert.deepEqual(repeatedSound(tracks,accept),[a,b])
  assert.equal(repeatedSound(tracks,l=>l!==a),undefined)
  assert.equal(repeatedSound([a],accept),undefined)
  for(const patch of [{type:'audio'},{id:'clip'},{asset:'b'},{sampleSeconds:1.501},{sampleActive:false},
    {origin:10},{speed:.99},{start:39},{playIn:42},{playOut:81},{end:81},{source:.01},{_detached:true},
    {_stepped:true},{muted:true},{reversed:true},{remapOn:true},{pathRetime:true}]){
    assert.equal(repeatedSound([a,{...b,...patch}],accept),undefined,JSON.stringify(patch))
  }
})
test('An idle reserve matches the actual fitted child width and height and is discarded on a quality change',()=>{
  const c={...comp(layer('text')),width:2996,height:4096}
  let dead=0
  const pool=new CompSurfaces(()=>({dispose(){dead++}}))
  const width=Math.round(c.width*1311/1920),height=Math.round(c.height*1311/1920)
  const spare=pool.reserve('title',c,width,height)
  assert.equal(pool.area,width*height)
  const lease=pool.acquire('title',c,{id:'clip'},71,width,height,{...opts,preview:true},{})
  assert.equal(lease.entry,spare)
  assert.equal(lease.render,true)
  const larger=pool.acquire('title',c,{id:'clip'},72,c.width,c.height,opts,{})
  assert.notEqual(larger.entry,spare)
  assert.equal(dead,1)
  assert.equal(pool.area,c.width*c.height)
  pool.dispose()
  assert.equal(dead,2)
})
