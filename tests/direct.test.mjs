import test from 'node:test'
import assert from 'node:assert/strict'
import {directStep,directSurface,directMonitor,directStop,directPreference,saveDirectPreference,bindDisplay,directMetrics} from '../src/direct-clock.mjs'
import {DirectDisplay} from '../src/direct-display.mjs'
import {orderedAvc} from '../src/avc-order.mjs'
import {aacIndex} from '../src/aac-index.mjs'
import {SequenceReader} from '../src/preview-decode.mjs'
import {audioQueueEnd} from '../src/direct-audio.mjs'

const flush=()=>new Promise(r=>setImmediate(r))
const live={nativeLive:true,viewLayout:'1',view:'camera',mute:true}
test('Desktop starts direct and remembers either manual choice without changing the old cache preferences',t=>{
  const values=new Map([['paxallax.preview.ahead','6']])
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}})
  t.after(()=>{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage})
  assert.ok(directPreference(true))
  assert.ok(!directPreference(false))
  saveDirectPreference(false)
  assert.ok(!directPreference(true))
  saveDirectPreference(true)
  assert.ok(directPreference(false))
  assert.equal(values.get('paxallax.preview.ahead'),'6')
  assert.ok(directMonitor(live))
  for(const other of [{nativeLive:false},{review:{}},{modeling:true},{ramBuilding:true},{voiceMix:false},{viewLayout:'2'},{view:'custom'}])
    assert.ok(!directMonitor({...live,...other}))
  assert.deepEqual(directSurface({width:2560,height:1600,quality:.25}),{width:2560,height:1600,displayWidth:2560,displayHeight:1600})
})
test('No silent catch-up jump, no extra pre-roll and a separate live audio clock',()=>{
  assert.deepEqual(directStep(10,10,false,false),{frame:10,wait:false,reset:false})
  assert.deepEqual(directStep(10,15,false,false),{frame:10,wait:true,reset:false})
  assert.deepEqual(directStep(10,12,true,false),{frame:11,wait:false,reset:false})
  assert.deepEqual(directStep(10,99,true,false),{frame:11,wait:false,reset:true})
  assert.deepEqual(directStep(10,15,false,true),{frame:15,wait:false,reset:false})
  const remove=bindDisplay({snapshot:()=>1}),end=bindDisplay({snapshot:()=>2})
  remove();assert.equal(directMetrics(),2);end()
  assert.equal(directMetrics(),null)
})

function scene(video=true){
  const layers=video?[{id:'v',start:0,origin:0,end:900,type:'video',asset:'a',speed:1,fx:[],source:0,muted:true}]:[]
  return {...live,frame:0,revision:0,checker:false,playing:false,p:{width:4096,height:2048,fps:60,frames:900,layers,assets:[]}}
}
function monitor(t,video=true){
  let s=scene(video),stall=false
  const jobs=[],draws=[],failed=[]
  const gl={drawingBufferWidth:s.p.width,drawingBufferHeight:s.p.height,
    TIMEOUT_EXPIRED:7,WAIT_FAILED:8,fenceSync:()=>({}),deleteSync(){},flush(){},clientWaitSync:()=>stall?7:0}
  const e={gl,render(p,f,options){assert.equal(options.width,p.width);assert.equal(options.height,p.height)
    assert.ok(!options.playing&&!options.fastDraft);draws.push(f)}}
  const owner=new DirectDisplay(e,()=>s,()=>{},err=>failed.push(err))
  owner.media.prepare=(_p,frame,signal)=>new Promise(resolve=>jobs.push({frame,signal,resolve}))
  owner.media.matches=()=>true
  const show=patch=>owner.show(s={...s,...patch})
  const request=(frame,fn=()=>{})=>owner.presentDue(s={...s,frame},fn)
  const step=()=>owner.progress(s,performance.now(),true)
  t.after(()=>{owner.dispose();assert.deepEqual(failed,[])})
  return {owner,show,jobs,draws,request,step,read:()=>s,stall:b=>stall=b}
}
test('No job at rest or on an unchanged video sample, one presentation per tick',async t=>{
  const {show,jobs,draws,request,step,owner}=monitor(t)
  show({});jobs[0].resolve();await flush()
  assert.deepEqual(draws,[0])
  show({revision:1});show({playing:true})
  assert.deepEqual(draws,[0,0])
  assert.equal(jobs.length,1)
  let published=0
  request(1,()=>published++)
  show({});step();step()
  assert.equal(jobs.length,2)
  jobs[1].resolve();await flush()
  assert.equal(published,0)
  assert.equal(owner.snapshot().frame,0)
  step()
  assert.equal(published,1)
  assert.equal(owner.snapshot().frame,1)
  for(let i=0;i<30;i++)step()
  assert.equal(jobs.length,2)
  assert.equal(owner.stats.presented,1)
})
test('A stalled reader can stop at the displayed frame and late results cannot replace a later seek',async t=>{
  const {show,jobs,draws,request,step,owner,read}=monitor(t)
  show({});jobs[0].resolve();await flush()
  show({playing:true});request(1)
  assert.equal(directStop(read(),owner.active.at+20),1)
  assert.equal(directStop(read(),owner.active.at+800),0)
  show({playing:false,frame:0})
  assert.ok(jobs[1].signal.aborted)
  show({frame:12});show({frame:41})
  jobs[3].resolve();await flush()
  jobs[1].resolve();jobs[2].resolve();await flush()
  step()
  assert.deepEqual(draws,[0,41])
})
test('Audio can replace a waiting timestamp without delaying the next UI update',async t=>{
  const {show,jobs,draws,request,step,owner}=monitor(t)
  show({});jobs[0].resolve();await flush()
  show({playing:true})
  const updated=[]
  request(1,()=>updated.push(1));request(2,()=>updated.push(2));request(4,()=>updated.push(4))
  assert.equal(owner.stats.overwritten,1)
  jobs[1].resolve();await flush();step()
  assert.deepEqual(updated,[4])
  assert.deepEqual(jobs.map(j=>j.frame),[0,1,4])
  jobs[2].resolve();await flush();step()
  assert.deepEqual(draws,[0,1,4])
})
test('Static holds do not draw or copy every refresh and a checker change invalidates them',t=>{
  const {show,draws,owner,request,step}=monitor(t,false)
  show({});show({playing:true})
  request(1);step();request(2);step()
  assert.deepEqual(draws,[0])
  assert.equal(owner.stats.held,2)
  show({checker:true});step();request(3)
  assert.deepEqual(draws,[0,2])
})
test('In-flight work is capped under GPU back pressure',t=>{
  const {show,draws,owner,request,step,stall}=monitor(t,false)
  show({});show({playing:true})
  stall(true)
  show({frame:1,revision:1})
  show({frame:2,revision:2})
  request(3);request(4)
  assert.equal(owner.pending.length,2)
  assert.ok(!step())
  assert.deepEqual(draws,[0,1,2])
  stall(false);step()
  assert.equal(owner.snapshot().frame,4)
  assert.equal(owner.stats.maxPending,2)
})

// A decoder configuration record only. No compressed picture or audio data.
const avc=()=>({codec:'avc1.640034',description:Uint8Array.from(Buffer.from(
  '01640034ffe1001b67640034ac2b200500193602d404040500000303e80003a980840001000468eb8f2c','hex'))})
test('Low-delay AVC signalling leaves the file record intact and refuses reordered, unknown and truncated headers',()=>{
  const config=avc(),old=config.description.slice(),live=orderedAvc(config,true)
  assert.ok(live.length>old.length)
  assert.deepEqual(old,config.description)
  assert.deepEqual(live.slice(-7),old.slice(-7))
  assert.deepEqual(live.slice(0,6),old.slice(0,6))
  assert.equal(live[7]-old[7],live.length-old.length)
  assert.deepEqual(live.slice(8,31),old.slice(8,31))
  assert.equal(orderedAvc({...config,description:live},true),undefined)
  assert.equal(orderedAvc(config,false),undefined)
  assert.equal(orderedAvc({...config,codec:'avc3.640034'},true),undefined)
  for(let n=0;n<old.length;n++)assert.equal(orderedAvc({...config,description:old.slice(0,n)},true),undefined)
  for(const [i,b] of [[1,12],[5,226],[8,0],[9,244],[11,66],[13,0],[35,2]]){
    const other=avc()
    other.description[i]=b
    const result=orderedAvc(other,true)
    assert.equal(result,undefined)
  }
})
test('The on-demand reader fetches through exactly the requested packet and stops at rest',async t=>{
  const old=new Map()
  function fake(name,value){
    old.set(name,Object.getOwnPropertyDescriptor(globalThis,name))
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value})
  }
  t.after(()=>{for(const [name,d] of old)d?Object.defineProperty(globalThis,name,d):delete globalThis[name]})
  const times=[],reads=[]
  fake('fetch',async(url,{headers:{Range}})=>{
    reads.push(Range)
    const [a,b]=Range.slice(6).split('-').map(Number)
    return new Response(new Uint8Array(b-a+1),{status:206,headers:{'content-length':String(b-a+1)}})
  })
  fake('EncodedVideoChunk',class{constructor(a){Object.assign(this,a)}})
  fake('VideoDecoder',class{
    constructor({output}){this.output=output;this.decodeQueueSize=0}
    close(){this.state='closed'}
    configure(c){this.state='configured';assert.equal(c.optimizeForLatency,true);assert.ok(c.description.length>avc().description.length)}
    decode({timestamp}){
      times.push(timestamp)
      this.decodeQueueSize++
      queueMicrotask(()=>{
        this.decodeQueueSize--;this.ondequeue()
        this.output({timestamp,close(){}})
      })
    }
  })
  const r=new SequenceReader({asset:{width:2560,height:1600},url:'local'},true)
  const list=Array.from({length:32},(_,i)=>i)
  r.table={config:avc(),pts:list.map(i=>i*10000),offset:list.map(i=>100+i*4),size:list.map(()=>4),
    key:list.map(()=>0),order:list,rank:list,inOrder:true,duration:10000}
  const ctrl=new AbortController(),layer={type:'video',fx:[]},p={fps:50}
  await r.prepare(layer,0,ctrl.signal,p,0)
  await flush()
  assert.deepEqual(times,[0])
  await r.prepare(layer,.02,ctrl.signal,p,1)
  await flush()
  assert.deepEqual(times,[0,10000,20000])
  assert.deepEqual(reads,['bytes=100-103','bytes=104-111'])
  assert.equal(r.view._frame.timestamp,20000)
  assert.equal(r.pending,null)
  r.close()
})
test('The AAC clock accepts only ordinary, contiguous, sample-aligned tracks',()=>{
  const info={audioTracks:[{id:1,codec:'mp4a.40.2',timescale:48000,audio:{sample_rate:48000,channel_count:2},duration:4096,nb_samples:4}]}
  const desc={esds:{esd:{descs:[{tag:4,descs:[{tag:5,data:[17,144]}]}]}}}
  const samples=[0,1,2,3].map(i=>({offset:500*i+8,size:500,cts:i*1024,dts:i*1024,description:desc}))
  const file={getTrackById:()=>({samples})},tr=info.audioTracks[0]
  const a=aacIndex(file,info)
  assert.equal(a.config.sampleRate,48000);assert.deepEqual([...a.size],[500,500,500,500])
  for(const edit of [{codec:'ac-3'},{edits:[{}]},{timescale:48001},{duration:3000},{nb_samples:2}])
    assert.equal(aacIndex(file,{audioTracks:[{...tr,...edit}]}),undefined)
  assert.equal(aacIndex(file,{audioTracks:[tr,tr]}),undefined)
  const edit={segment_duration:70,media_time:0,media_rate_integer:1,media_rate_fraction:0}
  const movie=(...edits)=>aacIndex(file,{timescale:1000,audioTracks:[{...tr,edits}]})
  assert.equal(movie(edit).samples,3360)
  assert.equal(movie({...edit,segment_duration:40}).size.length,2)
  for(const patch of [{media_time:1024},{media_time:-1},{segment_duration:86},{segment_duration:0},
    {media_rate_integer:2},{media_rate_fraction:1},{segment_duration:NaN}]){
    assert.equal(movie({...edit,...patch}),undefined)
  }
  assert.equal(movie(edit,edit),undefined)
  const base=samples[2]
  for(const edit of [{offset:-1},{size:65536},{cts:4500,dts:4500},{cts:2080},{description:{}}]){
    samples[2]={...base,...edit}
    assert.equal(aacIndex(file,info),undefined)
  }
})

test('Read a due picture while two GPU fences are pending, without a third submission or future read',async t=>{
  const {owner,show,request,jobs,draws,stall,step}=monitor(t)
  show({});jobs[0].resolve();await flush()
  show({playing:true})
  stall(true)
  for(let f=1;f<=2;f++){
    request(f);jobs[f].resolve();await flush();step()
  }
  assert.equal(owner.pending.length,2)
  request(3)
  assert.deepEqual(jobs.map(q=>q.frame),[0,1,2,3])
  jobs[3].resolve();await flush()
  step();step()
  assert.deepEqual(draws,[0,1,2])
  assert.equal(owner.pending.length,2)
  assert.equal(owner.ready.frame,3)
  request(4)
  assert.equal(jobs.length,4)
  stall(false);step()
  assert.deepEqual(draws,[0,1,2,3])
  assert.equal(jobs.length,5)
  jobs[4].resolve();await flush();step()
  assert.deepEqual(draws,[0,1,2,3,4])
  assert.equal(owner.stats.maxPending,2)
  assert.equal(owner.stats.overwritten,0)
})

test('Reuse the imported picture only at the exact origin with matching dimensions and color space',async t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'VideoFrame')
  t.after(()=>old?Object.defineProperty(globalThis,'VideoFrame',old):delete globalThis.VideoFrame)
  const colorSpace={matrix:'bt709',primaries:'bt709',transfer:'bt709',fullRange:false}
  let created=0,closed=0
  globalThis.VideoFrame=class{
    constructor(el){
      created++
      Object.assign(this,{timestamp:0,displayWidth:1280,displayHeight:720,colorSpace,...el.override})
    }
    close(){closed++}
  }
  const el={paused:true,seeking:false,currentTime:0,readyState:4}
  const r=new SequenceReader({el,asset:{width:1280,height:720}},true)
  const table={config:{colorSpace},order:[0,2,1],pts:[0,66667,33333]}
  for(const patch of [{paused:false},{seeking:true},{currentTime:.02},{readyState:1},
    {override:{timestamp:1}},{override:{displayHeight:719}},{override:{displayWidth:16}},
    {override:{colorSpace:{...colorSpace,fullRange:true}}},{override:{colorSpace:{...colorSpace,matrix:'bt470bg'}}}]){
    r.resource.el={...el,...patch}
    r.firstPicture(table)
    assert.equal(r.frames.size,0)
    assert.equal(closed,created)
  }
  r.resource.el=el
  r.firstPicture({...table,pts:[-1,0,1]})
  r.firstPicture({...table,order:[1,0,2]})
  assert.equal(r.frames.size,0)
  r.firstPicture(table)
  assert.equal(r.frames.size,1)
  assert.equal(r.frames.get(0).timestamp,0)
  r.close()
  assert.equal(closed,created)
})


test('A nested cut can start its own key packet without pulling any future pictures',async t=>{
  const old=new Map()
  const fake=(name,value)=>{
    old.set(name,Object.getOwnPropertyDescriptor(globalThis,name))
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value})
  }
  t.after(()=>{for(const [name,d] of old)d?Object.defineProperty(globalThis,name,d):delete globalThis[name]})
  const times=[],reads=[],colorSpace={matrix:'bt709',primaries:'bt709',transfer:'bt709',fullRange:false}
  let release
  fake('fetch',async(url,{headers:{Range}})=>{
    reads.push(Range)
    if(reads.length===1)await new Promise(resolve=>{release=resolve})
    const [a,b]=Range.slice(6).split('-').map(Number)
    return new Response(new Uint8Array(b-a+1),{status:206})
  })
  fake('VideoFrame',class{
    constructor(){Object.assign(this,{timestamp:0,displayWidth:1280,displayHeight:720,colorSpace})}
    close(){this.closed=true}
  })
  fake('EncodedVideoChunk',class{constructor(a){Object.assign(this,a)}})
  fake('VideoDecoder',class{
    constructor({output}){this.output=output;this.decodeQueueSize=0}
    close(){this.state='closed'}
    configure(){this.state='configured'}
    decode({timestamp}){
      times.push(timestamp)
      if(timestamp===33333)queueMicrotask(()=>this.output({timestamp,close(){}}))
    }
  })
  const el={paused:true,seeking:false,currentTime:0,readyState:4}
  const r=new SequenceReader({el,asset:{width:1280,height:720},url:'local'},true)
  r.table={config:{...avc(),colorSpace},pts:[0,66667,33333,100000],offset:[100,104,108,112],size:[4,4,4,4],
    key:[0,0,0,0],order:[0,2,1,3],rank:[0,2,1,3],inOrder:false,duration:33333}
  const ctrl=new AbortController(),layer={type:'video',id:'group/clip',fx:[]},p={fps:60}
  const { _frame:poster }=await r.prepare(layer,0,ctrl.signal,p,0)
  assert.equal(poster.timestamp,0)
  assert.deepEqual(times,[])
  assert.deepEqual(reads,['bytes=100-103'])
  release()
  await flush()
  await r.prepare(layer,1/60,ctrl.signal,p,1)
  await flush()
  assert.deepEqual(times,[0])
  assert.deepEqual(reads,['bytes=100-103'])
  assert.equal(r.view._frame,poster)
  await r.prepare(layer,2/60,ctrl.signal,p,2)
  assert.deepEqual(times,[0,66667,33333])
  assert.deepEqual(reads,['bytes=100-103','bytes=104-111'])
  assert.equal(r.view._frame.timestamp,33333)
  r.close()
  assert.equal(poster.closed,true)
})

test('Imported frame zero teaches reordered key latency without fetching an extra frame on open',async t=>{
  const restore=[]
  function fake(name,value){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    restore.push(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name])
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value})
  }
  t.after(()=>restore.reverse().forEach(fn=>fn()))
  const order=[0,2,3,1,4,5,6,8,9,7,10,11,12,14,13]
  const rank=order.map((_,i)=>order.indexOf(i)),duration=33333
  const colorSpace={matrix:'bt709',primaries:'bt709',transfer:'bt709',fullRange:false}
  const reads=[],packets=[]
  fake('fetch',async(url,{headers:{Range}})=>{
    const [first,last]=Range.slice(6).split('-').map(Number)
    reads.push([first,last])
    return new Response(new Uint8Array(last-first+1),{status:206})
  })
  fake('VideoFrame',class{
    constructor(){Object.assign(this,{timestamp:0,displayWidth:1280,displayHeight:720,colorSpace})}
    close(){}
  })
  fake('EncodedVideoChunk',class{constructor(props){Object.assign(this,props)}})
  fake('VideoDecoder',class{
    constructor({output}){this.output=output;this.decodeQueueSize=0}
    configure(){this.state='configured'}
    close(){this.state='closed'}
    decode({timestamp}){
      packets.push(timestamp)
      // Two identical GOPs. The first output of each needs input through packet
      // four, while the intervening pictures bring the observed minimum to one.
      const n=packets.length-1
      const outputs={4:[0,1,2,3],5:[4],6:[5],10:[6,7,8,9]}
      queueMicrotask(()=>{
        for(const i of outputs[n]||[])this.output({timestamp:i*duration,close(){}})
      })
    }
  })
  const el={paused:true,seeking:false,currentTime:0,readyState:4}
  const r=new SequenceReader({el,asset:{width:1280,height:720},url:'local'},true)
  t.after(()=>r.close())
  r.table={config:{...avc(),colorSpace},pts:rank.map(i=>i*duration),offset:rank.map((_,i)=>100+i*4),
    size:rank.map(()=>4),key:rank.map((_,i)=>i-i%6),order,rank,inOrder:false,duration}
  const layer={type:'video',id:'group/clip',fx:[]},p={fps:30},ctrl=new AbortController()
  const show=async i=>{
    const v=await r.prepare(layer,i/30,ctrl.signal,p,i)
    assert.equal(v._frame.timestamp,i*duration)
    await flush()
  }
  await show(0)
  assert.deepEqual(reads,[[100,103]])
  assert.deepEqual(packets,[0])
  for(let i=1;i<6;i++)await show(i)
  assert.equal(r.delay,1)
  assert.equal(packets.length,7)
  const before=reads.length
  await show(6)
  assert.deepEqual(reads.slice(before),[[128,143]])
  assert.equal(packets.length,11)
  assert.equal(r.pending,null)
})

test('AAC device queue absorbs a busy callback without increasing start-up or reading past EOF',()=>{
  for(const hz of [44100,48000]){
    const start=7*1024
    assert.equal(audioQueueEnd(start,hz,null,18,100),10)
    // The same first packet can launch at once. Playback origin may
    // precede or follow the device clock on the first scheduled callback.
    assert.equal(audioQueueEnd(start,hz,18.01,18,100),12)
    for(const elapsed of [0,.001,.1,.3,1.104]){
      const end=audioQueueEnd(start,hz,18,18+elapsed,100)
      const remaining=(end*1024-start)/hz-elapsed
      assert.ok(remaining>.1&&remaining<.14)
      // 68 ms of UI work and one 9 ms device poll still leave a packet.
      assert.ok(remaining-.077>1024/hz)
    }
    assert.equal(audioQueueEnd(start,hz,0,1,9),9)
    assert.equal(audioQueueEnd(start+512,hz,null,0,100),11)
    assert.equal(audioQueueEnd(0,hz,0,0,0),0)
  }
})
