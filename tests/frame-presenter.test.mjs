import test from 'node:test'
import assert from 'node:assert/strict'
import {FramePresenter,frameProfile,frameInputs} from '../src/frame-presenter.mjs'

const dust=()=>({id:'dust',type:'particles',count:8000,start:0,end:500})
const doc=(...layers)=>({width:1920,height:1080,fps:60,assets:[],layers:[dust(),...layers]})
const media={readers:new Map()}
const bitmap=(q={})=>({width:1920,height:1080,closed:0,close(){this.closed++},...q})
const flush=()=>new Promise(r=>setImmediate(r))
function stub(t){
  const workers=[],images=[]
  const replaces={
    document:{baseURI:'https://local.invalid/ui/index.html'},
    OffscreenCanvas:class{},
    Worker:class{
      constructor(uri){this.uri=uri;this.sent=[];workers.push(this)}
      postMessage(msg,transfer){this.sent.push(msg);this.transfer=transfer}
      reply(data){this.onmessage({data})}
      terminate(){this.terminated=true}
    },
    createImageBitmap:source=>new Promise(resolve=>images.push({source,resolve}))
  }
  for(const [name,value] of Object.entries(replaces)){
    const prev=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>prev?Object.defineProperty(globalThis,name,prev):delete globalThis[name])
  }
  const engine=new FramePresenter()
  t.after(()=>engine.dispose())
  return {workers,engine,images}
}
test('Only eligible active scenes dispatch to the second WebGL context',()=>{
  assert.deepEqual(frameProfile(doc()).expensive,[dust()])
  const base=doc()
  for(const value of [{width:6400,height:4300},{layers:new Array(161).fill({})}])assert.equal(frameProfile({...base,...value}),null)
  for(const l of [{modelKind:'mesh'},{type:'comp'},{textureAsset:'x'},{depthMap:{}},{board:{}},{type:'image'},
    {grade:{lut:{size:65}}},{materials:{paint:1}},{reactive:'scale'},{k:{position:new Array(6500)}},{particleAsset:'sprite'}])
    assert.equal(frameProfile(doc(l)),null)
  const enabled=frameProfile({...base,layers:[{...dust(),hidden:true},{type:'text'},...new Array(4).fill({type:'model'})]})
  assert.deepEqual(enabled.expensive.map(q=>q.type),['model','model','model','model'])
  assert.equal(frameProfile({...base,layers:[{fx:[{type:'repeater',enabled:true}]}]}).expensive.length,1)
})
test('Cloned video inputs retain the exact requested frame and refuse unavailable/video-element and borrowed inputs',()=>{
  for(const el of [null,{readyState:2},{_frame:{},_pair:{field:{}}}])assert.equal(frameInputs(new Map([['id',{el}]])),null)
  const main={timestamp:1234},other={timestamp:2345}
  const el={_frame:main,_pair:{a:main,b:other,lo:0,hi:.0166667,fraction:.45,url:'hidden'},videoWidth:1080,videoHeight:1920,readyState:4,seeking:false}
  const [[id,v]]=frameInputs(new Map([['key',{el}]]))
  assert.equal(id,'key')
  assert.equal(v._frame,main)
  assert.equal(v._pair.b,other)
  assert.equal(v._pair.url,'key')
  assert.equal(el._pair.url,'hidden')
})
test('A parked scene never requests pictures and a busy worker never queues another frame',async t=>{
  const {workers,engine}=stub(t),p=doc()
  engine.prepare(p,501,false)
  engine.prepare(p,506,true)
  assert.equal(workers.length,0)
  engine.prepare(p,300,true)
  const [w]=workers
  assert.equal(w.uri.pathname,'/ui/frame-worker.js')
  assert.equal(w.sent.length,1)
  assert.ok(w.sent[0].project)
  assert.equal(engine.submit({p,frame:300},media),undefined)
  w.reply({prepared:true})
  assert.equal(engine.submit({p,frame:300,checker:true},media),undefined)
  const job=engine.submit({p,frame:300},media)
  const {id,frame}=w.sent.at(-1)
  assert.equal(frame,300)
  assert.equal(engine.submit({p,frame:301},media),undefined)
  const late=bitmap()
  w.reply({id:id+2,frame,bitmap:late})
  assert.equal(late.closed,1)
  const output=bitmap()
  w.reply({id,frame,bitmap:output})
  const result=await job
  assert.equal(result.bitmap,output)
  assert.equal(w.sent.length,2)
  engine.prepare(p,300,false)
  assert.equal(w.sent.length,2)
})
test('Canceling a project closes late bitmaps, releases requests and ignores obsolete replies',async t=>{
  const {engine,workers}=stub(t),p=doc()
  engine.prepare(p,0,true)
  const [w]=workers
  w.reply({prepared:true})
  const task=engine.submit({p,frame:9},media)
  const id=w.sent.at(-1).id
  const next=doc()
  engine.prepare(next,1,true)
  assert.equal(await task,null)
  assert.ok(w.terminated)
  const late=bitmap()
  w.reply({id,frame:9,bitmap:late})
  w.reply({error:'previous context lost'})
  assert.equal(late.closed,1)
  assert.equal(workers.length,2)
  workers[1].reply({prepared:true})
  assert.ok(engine.ready)
  assert.equal(engine.submit({p,frame:9},media),undefined)
  const resized=bitmap({width:1280})
  const fault=engine.submit({p:next,frame:2},media)
  workers[1].reply({id:workers[1].sent.at(-1).id,frame:2,bitmap:resized})
  assert.equal(await fault,null)
  assert.equal(resized.closed,1)
  assert.ok(workers[1].terminated)
  engine.prepare(next,2,true)
  assert.equal(workers.length,2)
})
test('Invalid frame IDs, worker failures and message clone errors fall back without repeatedly starting the failed worker',async t=>{
  const {engine,workers}=stub(t)
  for(const kind of ['frame','worker','clone']){
    const p=doc()
    engine.prepare(p,0,true)
    const w=workers.at(-1)
    w.reply({prepared:true})
    if(kind==='clone')w.postMessage=()=>{throw Error('failed clone')}
    const job=engine.submit({p,frame:40},media)
    if(kind==='frame')w.reply({id:w.sent.at(-1).id,frame:99,bitmap:bitmap()})
    if(kind==='worker')w.onerror({message:'context lost',preventDefault(){}})
    assert.equal(await job,null)
    assert.equal(engine.worker,null)
    engine.prepare(p,41,true)
    assert.equal(engine.worker,null)
  }
  assert.equal(workers.length,3)
})
test('A linked worker can be reused for a new pose, after acknowledging the new document',async t=>{
  const {engine,workers}=stub(t),p=doc()
  engine.prepare(p,0,true)
  const [w]=workers
  w.reply({prepared:true})
  const next={...p,layers:[{...dust(),x:50}]}
  engine.prepare(next,42,true)
  assert.equal(workers.length,1)
  assert.equal(w.sent[1].project.layers[0].x,50)
  assert.equal(engine.submit({p:next,frame:42},media),undefined)
  w.reply({prepared:true})
  const job=engine.submit({p:next,frame:42},media)
  engine.dispose()
  assert.equal(await job,null)
  assert.equal(engine.p,null)
})
test('Only a visible still is shared, once. Closing the worker releases pending conversions',async t=>{
  const {engine,workers,images}=stub(t)
  const p=doc({type:'image',asset:'pic',start:8,end:20})
  p.assets.push({type:'image',id:'pic',name:'photo.png',width:500,height:400})
  const file={complete:true,naturalWidth:500},input={...media,source:()=>file}
  engine.prepare(p,0,true)
  const [w]=workers
  w.reply({prepared:true})
  const job=engine.submit({p,frame:7},input)
  assert.equal(images.length,0)
  w.reply({id:w.sent.at(-1).id,frame:7,bitmap:bitmap()})
  await job
  assert.equal(engine.submit({p,frame:8},input),undefined)
  assert.equal(engine.submit({p,frame:9},input),undefined)
  assert.equal(images.length,1)
  const shared=bitmap()
  images[0].resolve(shared)
  await flush()
  assert.deepEqual(w.transfer,[shared])
  const q=engine.submit({p,frame:10},input)
  w.reply({id:w.sent.at(-1).id,frame:10,bitmap:bitmap()})
  await q
  assert.equal(engine.submit({p,frame:11},{...input,source:()=>({...file})}),undefined)
  engine.dispose()
  const stale=bitmap()
  images[1].resolve(stale)
  await flush()
  assert.equal(stale.closed,1)
})


test('Only costly intervals use the worker, including a quick play after a scrub',async t=>{
  const {engine,workers}=stub(t),p=doc()
  p.layers[0].end=25
  engine.prepare(p,4,false)
  assert.ok(engine.init)
  engine.prepare(p,90,false)
  assert.equal(engine.init,null)
  assert.equal(workers.length,0)
  engine.prepare(p,15,false)
  engine.prepare(p,19,true)
  const [w]=workers
  assert.ok(w)
  assert.equal(w.sent[0].current,19)
  w.reply({prepared:true})
  engine.prepare(p,26,true)
  assert.ok(engine.idle)
  assert.equal(engine.submit({p,frame:26},media),undefined)
  assert.equal(w.sent.length,1)
  engine.prepare(p,3,true)
  assert.equal(engine.idle,null)
  const job=engine.submit({p,frame:3},media)
  w.reply({id:w.sent[1].id,frame:3,bitmap:bitmap()})
  assert.equal((await job).frame,3)
})
test('Worker startup omits unused library items and long project notes',t=>{
  const {engine,workers}=stub(t)
  const p=doc({type:'video',asset:'source',start:20,end:80})
  p.note=p.notes='long note'
  p.assets.push({id:'other',url:'discard'},{id:'source',type:'video',width:100,height:50,path:'skip',duration:12})
  engine.prepare(p,0,true)
  const sent=workers[0].sent[0].project
  assert.deepEqual(sent.assets,[{id:'source',type:'video',width:100,height:50,duration:12}])
  assert.ok(!sent.note&&!sent.notes&&!sent.assets[0].path)
  assert.equal(p.assets.length,2)
  assert.equal(p.notes,'long note')
})

test('Share a visible glyph raster once and return a changing pose to the owner without retiring the worker',async t=>{
  const {engine,workers,images}=stub(t),p=doc({id:'title',type:'text',start:2,end:45})
  const canvas={width:412,height:112},box={width:206,height:56}
  const cache=new Map([['title',{canvas,box,sig:'first'}]])
  engine.prepare(p,0,true)
  const [w]=workers
  w.reply({prepared:true})
  const head=engine.submit({p,frame:1},media,cache)
  assert.equal(images.length,0)
  w.reply({id:w.sent.at(-1).id,frame:1,bitmap:bitmap()})
  await head
  assert.equal(engine.submit({p,frame:2},media,cache),undefined)
  assert.equal(images.length,1)
  assert.equal(images[0].source,canvas)
  assert.equal(engine.submit({p,frame:3},media,cache),undefined)
  const glyph=bitmap({width:412,height:112})
  images[0].resolve(glyph)
  await flush()
  assert.deepEqual(w.sent.at(-1),{bitmap:glyph,box,sig:'first',glyph:'title'})
  // The main renderer may release its separate textures after holding a stack.
  cache.clear()
  const job=engine.submit({p,frame:4},media,cache)
  const id=w.sent.at(-1).id
  w.reply({id,frame:4,local:true})
  assert.ok((await job).local)
  assert.equal(engine.ready,true)
  assert.equal(engine.slot,null)
  assert.equal(w.terminated,undefined)
  cache.set('title',{canvas,box,sig:null})
  assert.equal(engine.submit({p,frame:5},media,cache),undefined)
  assert.equal(images.length,1)
  cache.set('title',{canvas,box:{...box},sig:'second'})
  assert.equal(engine.submit({p,frame:6},media,cache),undefined)
  assert.equal(images.length,2)
  assert.equal(engine.glyphPixels,412*112)
  engine.stop()
  const late=bitmap()
  images[1].resolve(late)
  await flush()
  assert.equal(late.closed,1)
  assert.equal(engine.glyphPixels,0)
})
test('Oversized text rasters do not allocate a second full stack',t=>{
  const {engine,workers,images}=stub(t),p=doc({id:'t',type:'text',start:0,end:45})
  engine.prepare(p,2,true)
  workers[0].reply({prepared:true})
  const cache=new Map([['t',{canvas:{width:4096,height:4096},box:{},sig:'many'}]])
  assert.equal(engine.submit({p,frame:2},media,cache),undefined)
  assert.equal(images.length,0)
  assert.equal(workers[0].sent.length,1)
})

