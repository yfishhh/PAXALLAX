import test from 'node:test'
import assert from 'node:assert/strict'
import {packDepth,decodeDepth,MAX_SAMPLES} from '../src/depth/codec.mjs'
import {depthSurfaceSize} from '../src/depth/pass.mjs'
import {depthPNG,readDepthPNG} from '../src/depth/png.mjs'
import {stabilize,depthSize,inferFrame} from '../src/depth/analyze.mjs'

function pattern(w,h,kind){
  const values=new Uint16Array(w*h)
  let seed=12431
  for(let i=0;i<values.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    values[i]=[0,65535,(i%2)*65535,i,seed>>>16,5000+160*(i%w)+2*Math.floor(i/w)][kind]
  }
  return values
}
test('depth codec preserves 16-bit data and bounds the 12-bit error for video',()=>{
  for(const [w,h] of [[1,1],[1,51],[14,28],[33,1],[257,179],[616,350]]){
    for(let k=0;k<6;k++){
      const input=pattern(w,h,k),frame=packDepth(input,w,h)
      assert.equal(decodeDepth(frame,true),null)
      assert.deepEqual(decodeDepth(frame),input)
      const small=decodeDepth(packDepth(input,w,h,12))
      for(let i=0;i<input.length;i++)assert.ok(Math.abs(small[i]-input[i])<=9)
    }
  }
})
test('depth data rejects oversized textures, corrupted frames and truncation',()=>{
  const data=packDepth(pattern(113,111,5),113,111)
  assert.throws(()=>decodeDepth({...data,w:99999}))
  assert.throws(()=>decodeDepth({...data,bytes:data.bytes.slice(0,-12)}))
  assert.throws(()=>decodeDepth({...data,bytes:'AABB'+data.bytes.slice(4)},true))
  assert.throws(()=>decodeDepth({...data,bits:8}))
})
test('all 65,536 grayscale levels survive 16-bit PNG including low-order bytes',async()=>{
  const input=pattern(256,256,3)
  const png=await depthPNG(input,256,256)
  const out=await readDepthPNG(png)
  assert.deepEqual(out,{data:input,w:256,h:256})
  const bytes=new Uint8Array(await png.arrayBuffer())
  assert.deepEqual(Array.from(bytes.subarray(24,26)),[16,0])
  bytes[45]^=1
  await assert.rejects(readDepthPNG(new Blob([bytes])))
})
test('shot scale stabilization suppresses flicker without carrying values across cuts',()=>{
  const w=160,h=90,n=w*h,rgba=new Uint8Array(n*4).fill(84)
  const input=Float32Array.from({length:n},(_,i)=>.2+(i%w)/w)
  const first=stabilize(input,rgba,w,h,null)
  const changed=Float32Array.from(input,(v,i)=>1.2*v+2.5+(i%21===0?.025:0))
  const next=stabilize(changed,rgba,w,h,first,90)
  const without=stabilize(changed,rgba,w,h,null)
  const err=arr=>arr.reduce((s,v,i)=>s+Math.abs(v-first.depth[i]),0)
  assert.ok(err(next.depth)<err(without.depth)*.63)
  assert.equal(next.cut,false)
  const shot=stabilize(changed,rgba.fill(218),w,h,first,100)
  assert.equal(shot.cut,true)
  assert.deepEqual(shot.values,without.values)
})
test('deep panoramic analysis preserves content and excludes edge padding',()=>{
  for(const [x,y] of [[3100,9],[1,4800],[1080,1920],[3840,2160]]){
    const shape=depthSize(x,y,'fine'),{w,h,W,H}=shape
    assert.ok(W%14===0&&H%14===0&&W*H<=1048576)
    const {record}=inferFrame(new Float32Array(W*H),new Uint8Array(4*W*H),shape,null,0,16)
    assert.equal(decodeDepth(record).length,w*h)
    assert.ok(decodeDepth(record).every(v=>v===32768))
  }
})

import {createDepth,depthAt,depthCurve,depthPair,levelTable,mapValue,setDepthKey,validateDepth,depthStamp} from '../src/depth/data.mjs'
import {DepthPaint,initialMap} from '../src/depth/paint.mjs'
import {analysisPlan,captureStroke,addPoint,depthLayer,clipRange,distribution} from '../src/depth/edit.mjs'
import {docDraft,layerDraft,projectBytes} from '../src/depth/draft.mjs'
import {empty,layer,resizeProject} from '../src/project.mjs'
import {holdCuts} from '../src/ahead-plan.mjs'
import {portableInputs} from '../src/preview-archive.mjs'
import {addFx} from '../src/catalog.mjs'

test('depth: interpolation respects cuts, holds and intentional bypass beyond coverage',()=>{
  const a=initialMap(2,2,true),b=initialMap(2,2),d={...createDepth(),frames:{100:a,200:b}}
  assert.equal(depthPair(d,50).one,a)
  assert.equal(depthPair(d,180).one,b)
  assert.equal(depthPair({...d,sampling:'hold'},185).one,a)
  assert.equal(depthPair({...d,outside:'off'},205),null)
  assert.equal(depthPair({...d,outside:'off'},199).one,b)
  assert.equal(depthPair({...d,sampling:'blend'},125).mix,.25)
  assert.equal(depthPair({...d,sampling:'blend',frames:{100:a,200:{...b,cut:true}}},135).two,null)
})
test('depth: geometry positions on linked, reversed, held and stepped video clocks',()=>{
  const p={...empty(),fps:25,frames:50},l=layer(p,'video',5,{asset:'a',end:40,source:.2})
  p.layers.push(l)
  assert.equal(depthStamp(p,l,8),32000)
  l.reversed=true
  const plan=analysisPlan(p,l,5,39,5)
  assert.equal(plan[0].f,39)
  assert.equal(plan.at(-1).f,5)
  assert.ok(plan.every((q,i)=>i===0||q.stamp>plan[i-1].stamp))
  l.reversed=false;l.remapOn=true;l.timeRemap=.7
  assert.equal(analysisPlan(p,l,5,39,1).length,1)
  l.remapOn=false
  const effect=addFx(l,'stepTime',[10,3,0])
  Object.assign(l.fx[0],{mode:'interval',enabled:true})
  const sampled=analysisPlan(p,l,5,39,1)
  assert.ok(sampled.length>1&&sampled.length<24)
  const r=clipRange({p,workStart:21,workEnd:35,frame:42},l)
  assert.deepEqual(r,{start:5,last:39,initial:39,from:21,to:34})
})
test('depth: cubic curve is bounded, exact 16-bit linear mapping and a narrow level window',()=>{
  const points=[[0,0],[.1,.91],[.6,.12],[.62,.97],[1,1]],curve=depthCurve(points)
  for(let j=1;j<points.length;j++){
    const [a,b]=points[j-1],[c,d]=points[j]
    for(let i=0;i<=1000;i++){
      const y=curve(a+(c-a)*i/1000)
      assert.ok(y>=Math.min(b,d)-1e-11&&y<=Math.max(b,d)+1e-11)
    }
  }
  const table=levelTable(createDepth())
  for(let i=0;i<65536;i++)assert.equal(256*table[i*2]+table[i*2+1],i)
  const narrow=levelTable({...createDepth(),low:50,high:50.1})
  assert.equal(narrow[32767*2],0);assert.equal(narrow[32840*2],255)
})
test('depth: local painting is separate, pressure changes the radius, gradients and restore work per frame',()=>{
  const d={...createDepth(),frames:{0:initialMap(320,180)}}
  const pair=depthPair(d,0),p=new DepthPaint()
  const mask={size:46,value:93,opacity:100,softness:0}
  const line=captureStroke('near',mask,true,180,20000)
  addPoint(line,.25,.5,.5,180)
  const base=p.render(pair,[line],0,320,180).values
  const edit=p.render(pair,[line],20000,320,180).values
  assert.ok(base.every(v=>v===32768))
  assert.equal(edit[90*320+80],65535);assert.equal(edit[90*320+96],32768)
  const draft=p.render(pair,[line],20000,320,180,{...line,tool:'far'}).values
  assert.equal(draft[90*320+80],0)
  assert.equal(p.render(pair,[line],20000,320,180).values[90*320+80],65535)
  const erased=p.render(pair,[line,{...line,size:.45,tool:'erase'}],20000,320,180)
  assert.deepEqual(erased.values,base)
  const gradient={...line,at:null,tool:'ramp',value:0,points:[[0,.5,1],[1,.5,1]]}
  const ramp=p.render(pair,[gradient],0,320,180)
  assert.ok(ramp.values[0]<200&&ramp.values[319]>65335)
  const histogram=distribution(ramp.values)
  assert.ok(histogram.low<5&&histogram.high>95)
})
test('depth: project drafts separate frames, masks and curves, preserve byte budget and reject invalid records',()=>{
  const p={...empty(),width:1280,height:720},l=layer(p,'image',0,{name:'光层',asset:'src'})
  const map=l.depthMap={...createDepth(),frames:{0:initialMap(387,221,true)}}
  p.layers.push(l)
  p.comps={child:{layers:[layerDraft(l)]}}
  const c=docDraft(p)
  const a=c.layers[0].depthMap,b=c.comps.child.layers[0].depthMap
  assert.notEqual(a,map);assert.notEqual(a.frames,map.frames);assert.notEqual(a.frames[0],b.frames[0])
  assert.equal(projectBytes(p),Buffer.byteLength(JSON.stringify(p)))
  a.curve[1][1]=.953;b.frames[0].bits=7
  assert.equal(map.curve[1][1],.25)
  assert.equal(map.frames[0].bits,16)
  validateDepth(l);assert.throws(()=>validateDepth(c.comps.child.layers[0]))
  for(const patch of [{gamma:0},{high:0},{low:100},{quality:'super'},{curve:[[0,1],[0,1],[1,1]]},{keys:{focal:[[10,15],[8,12]]}},{keys:{oops:[]}}, {strokes:[{}]}]){
    assert.throws(()=>validateDepth({...l,depthMap:{...map,...patch}}))
  }
  assert.throws(()=>validateDepth({...l,type:'text'}))
})
test('depth: animated stills never reuse hold caches, key times survive FPS changes and a new layer preserves geometry only',()=>{
  const p={...empty(),fps:30,frames:300}
  const l=layer(p,'image',12,{asset:'a',scale:88,grade:{enabled:true},masks:[{}],opacity:33})
  const d=l.depthMap={...createDepth(),mode:'focus',frames:{0:initialMap(19,19)}}
  p.layers=[l];p.assets=[{id:'a',name:'abc.png',path:'a.png'}]
  assert.ok(holdCuts(p));assert.equal(portableInputs(p),null)
  l.depthMap=mapValue(setDepthKey(d,'focal',0,15),'focal',20,75)
  assert.equal(holdCuts(p),null)
  assert.equal(depthAt(l.depthMap,5).focal,30)
  resizeProject(p,p.width,p.height,60,600)
  assert.equal(depthAt(l.depthMap,10).focal,30)
  const copy=depthLayer(l,l.depthMap,'map','depth')
  assert.equal(copy.origin,l.origin);assert.equal(copy.scale,l.scale);assert.equal(copy.asset,'a')
  assert.equal(copy.grade,undefined);assert.equal(copy.muted,true);assert.equal(copy.depthMap.mode,'map')
  assert.equal(l.depthMap.mode,'focus')
  assert.equal(copy.opacity,100);assert.deepEqual(copy.masks,[])
})


test('incremental stroke upload patches exactly reproduce a full reraster, including the final unsent point',()=>{
  const base=initialMap(539,295,true)
  const pair={one:base}
  for(const tool of ['set','near','far','erase','blur']){
    const pass=new DepthPaint(),before={tool:'far',amount:.4,points:[[.47,.42,1]],size:1.1,soft:.36,at:null,value:0}
    const draft={tool,points:[],amount:.73,soft:.62,at:null,size:.27,value:.038}
    const render=(q,items=[before])=>pass.render(pair,items,0,539,295,q)
    const all=new Uint16Array(539*295)
    function verify(next){
      const check=new DepthPaint().render(pair,[before,draft],0,539,295)
      assert.deepEqual(check.values,next.values)
    }
    for(let i=0;i<31;i++){
      draft.points.push([.5+.5*Math.cos(i*.48),.5+.5*Math.sin(i*.87),.1+(i%8)/8])
      if(i===30)break
      const next=render(draft)
      if(!i)all.set(next.values)
      else{
        const {x,y,w,h}=next.patch
        for(let j=y;j<y+h;j++)all.set(next.values.subarray(j*539+x,j*539+x+w),j*539+x)
      }
      assert.deepEqual(all,next.values)
      if(i%9===0)verify(next)
    }
    verify(render(null,[before,draft]))
  }
})

test('large 3:2 stills, portraits and panoramas fit the full 16-bit export path',async()=>{
  assert.deepEqual(depthSurfaceSize(3840,2160),[3840,2160])
  assert.deepEqual(depthSurfaceSize(1920,1080),[1920,1080])
  for(const [x,y] of [[6000,4000],[4512,3008],[4032,3024],[8192,8192],[7680,4320],[16000,680],[16384,1]]){
    const [w,h]=depthSurfaceSize(x,y)
    assert.ok(w*h<=MAX_SAMPLES&&Math.max(w,h)<=4096&&w>=1&&h>=1)
    assert.deepEqual(depthSurfaceSize(y,x),[h,w])
    assert.ok(Math.abs(y*w-x*h)<=Math.max(x,y),'aspect drift')
  }
  const [w,h]=depthSurfaceSize(6000,4000)
  const pattern=new Uint16Array(w*h)
  for(let i=0;i<pattern.length;i+=317)pattern[i]=(i*31+47)&65535
  pattern[pattern.length-1]=0xabcd
  const file=await depthPNG(pattern,w,h)
  const loaded=await readDepthPNG(file)
  assert.equal(loaded.w,w)
  assert.equal(loaded.h,h)
  assert.ok(loaded.data.every((v,i)=>v===pattern[i]))
})

import {selectDepthRegion,validateRegion} from '../src/depth/fill.mjs'
test('flood fill stays on one original-color island, preserves holes and feathers inward',()=>{
  const w=31,h=17,rgba=new Uint8Array(w*h*4)
  const put=(x,y,r,a=255)=>rgba.set([r,44,80,a],4*(x+y*w))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)put(x,y,x===14?160:80)
  put(5,5,80,0)
  put(15,0,80);put(14,0,160)
  const {count,region}=selectDepthRegion(rgba,w,h,0,.4,0,2)
  assert.equal(count,14*h-1)
  validateRegion(region)
  const mask=decodeDepth(region.mask)
  assert.equal(region.mask.w,14)
  assert.equal(mask[0],65535,'image boundary is not the selection edge')
  assert.equal(mask[5+5*14],0,'alpha hole remains open')
  assert.ok(mask[5+6*14]>0&&mask[5+6*14]<30000)
  assert.ok(mask[13]<mask[12]&&mask[12]<mask[11])
  for(let x=0;x<w;x++)put(x,10,80+x)
  const exact=selectDepthRegion(rgba,w,h,0,10/h,2,0)
  assert.equal(exact.count,14*h-1-8,'compare to seed instead of walking the gradient')
  assert.throws(()=>validateRegion({...region,x:28}))
  assert.throws(()=>validateRegion({...region,mask:{...region.mask,bytes:'AA=='}}))
})
test('source-anchored region masks survive project copies and resolution changes',()=>{
  const w=64,h=40,data=new Uint8Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set([x<18?240:20,0,55,255],4*(y*w+x))
  const {region}=selectDepthRegion(data,w,h,.2,.5,1,0)
  const d={...createDepth(),frames:{0:initialMap(32,20)}}
  const line={tool:'fill',amount:1,value:1,size:.1,soft:0,points:[[.2,.5,1]],at:300,region}
  d.strokes=[line]
  const p={...empty()},l=layer(p,'video',0,{asset:'x'})
  p.layers=[l];l.depthMap=d
  validateDepth(l)
  const copy=docDraft(p)
  assert.deepEqual(copy.layers[0].depthMap,d)
  const item=copy.layers[0].depthMap.strokes[0]
  item.region.x=4;item.region.mask.bytes=''
  assert.equal(region.x,0)
  assert.ok(region.mask.bytes)
  assert.throws(()=>validateDepth(copy.layers[0]))
  const a=new DepthPaint(),pair=depthPair(d,0)
  for(const scale of [1,2]){
    const painted=a.render(pair,d.strokes,300,w*scale,h*scale)
    assert.equal(painted.w,w*scale)
    assert.ok(painted.values.every((v,i)=>v===(i%painted.w<18*scale?65535:32768)))
    assert.ok(a.render(pair,d.strokes,301,w*scale,h*scale).values.every(v=>v===32768))
  }
})
