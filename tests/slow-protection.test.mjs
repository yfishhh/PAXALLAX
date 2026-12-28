import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clipFrames,chooseSource,sourcePick,reverseClip,sourceTime} from '../src/retime.mjs'
import {layer,empty,key,shiftLayer,resizeProject,normalize} from '../src/project.mjs'
import {precompose,mediaTracks,pictureTracks} from '../src/comps.mjs'
import {flowOptions} from '../src/flow-pair.mjs'
import {analysisSize,localRepair} from '../src/motion-fields.mjs'
import {addFx,fxKey} from '../src/catalog.mjs'

test('quality uses the local time of each nested instance after trim, shift and frame-rate changes',()=>{
  const p=empty()
  p.assets=[{id:'video',duration:10,type:'video'}]
  const l=layer(p,'video',30,{asset:'video',end:150})
  p.layers=[l]
  const fx=addFx(l,'flowSlow')
  const q=fxKey(fx,5),s=fxKey(fx,6),amount=fxKey(fx,4)
  key(l,q,30,1);key(l,q,46,3);key(l,s,30,100);key(l,s,62,0)
  const wrap=precompose(p,[l.id],{name:'Motion',trim:true})
  p.comps[wrap.compId].fps=24
  shiftLayer(wrap,15)
  const options=f=>{
    const [a]=mediaTracks(p,f)
    assert.equal(a.sampleLocalFrame,Math.floor((f-45)*24/30))
    return flowOptions(a,a.sampleLocalFrame,p)
  }
  assert.deepEqual(options(45),{quality:0,extended:false})
  assert.deepEqual(options(55),{quality:2,extended:false})
  assert.deepEqual(options(65),{quality:3,extended:true})
  assert.deepEqual(options(85),{quality:0,extended:true})
  l.expr[s]='100'
  assert.deepEqual(options(85),{quality:3,extended:true})
  l.expr[amount]='clamp((frame-24)*100,0,100)'
  assert.deepEqual(options(65),{quality:0,extended:false})
  assert.deepEqual(options(85),{quality:3,extended:true})
  l.expr[q]='fps / 12'
  assert.deepEqual(options(85),{quality:2,extended:false})
  fx.enabled=false
  assert.deepEqual(options(85),{quality:0,extended:false})
})

test('analysis geometry preserves portrait, tiny and ultra-wide footage within the padded shared memory limit',()=>{
  for(const [w,h] of [[1280,721],[7680,4320],[8192,2],[1080,1920],[8192,4096],[501,1001],[1,1],[799,823]])for(const q of [2,3]){
    const [x,y]=analysisSize(w,h,q)
    assert.ok(x>=1&&x<=w&&y>=1&&y<=h&&Math.max(x,y)<=(q===2?704:1280))
    assert.ok(Math.ceil(x/64)*Math.ceil(y/64)<=256)
    assert.ok(Math.abs(x/w-y/h)<=1/Math.min(w,h))
  }
})

test('coherent fast camera motion suppresses local correction without losing thin objects on a steady shot',()=>{
  const w=128,h=72,buf=new Uint16Array(4*w*h)
  assert.equal(localRepair(buf,w,h),1)
  for(let i=0;i<w*h;i++){
    if(i%w<12)buf[4*i+2]=0x4c00 // 16 pixels
  }
  assert.equal(localRepair(buf,w,h),1)
  for(let i=0;i<w*h;i++)buf[4*i+2]=0x4c00
  assert.equal(localRepair(buf,w,h),0)
  for(let i=0;i<w*h;i++)if(i%w<w/2)buf[i*4+2]=0xcc00
  assert.equal(localRepair(buf,w,h),1)
})


test('single-frame corrections follow picture clocks, layer moves, precomp, FPS and reverse without changing sound time',()=>{
  const p={...empty(),fps:24,frames:180,assets:[{id:'video',name:'Clip',duration:4,width:384,height:216,type:'video'}]}
  const l=layer(p,'video',10,{asset:'video',end:106})
  p.layers=[l]
  const slow=addFx(l,'flowSlow')
  const stamps=()=>Array.from({length:96},(_,i)=>sourceTime(p,l,i+10))
  const prior=stamps()
  chooseSource(l,9,'earlier');chooseSource(l,106,'later')
  assert.equal(slow.framePicks,undefined)
  chooseSource(l,15,'later');chooseSource(l,18,'earlier')
  assert.deepEqual(stamps(),prior)
  assert.equal(sourcePick(l,15.8),'later')
  assert.equal(sourcePick(l,16),undefined)
  assert.deepEqual(flowOptions(l,15,p),{quality:0,extended:false})
  assert.deepEqual(flowOptions(l,16,p),{quality:2,extended:false})
  slow.enabled=false;assert.equal(sourcePick(l,15),undefined);slow.enabled=true
  reverseClip(l)
  assert.equal(sourcePick(l,100),'later');assert.equal(sourcePick(l,97),'earlier')
  reverseClip(l)
  assert.deepEqual(stamps(),prior)
  shiftLayer(l,6)
  assert.equal(sourcePick(l,21),'later')
  resizeProject(p,p.width,p.height,48,p.frames*2)
  assert.equal(sourcePick(l,42),'later')
  const c=precompose(p,[l.id],{name:'Fix',trim:true})
  assert.equal(sourcePick(l,10),'later')
  const fx=addFx(l,'stepTime',[12,5,0]);fx.mode='interval';fx.scope='source'
  const [instance]=pictureTracks(p,c.start+13)
  assert.equal(instance.sampleLocalFrame,10);assert.equal(instance.sampleEffectFrame,13)
  assert.deepEqual(flowOptions(instance,13,p),{quality:0,extended:false})
  const recovered=normalize(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(recovered.comps[c.compId].layers[0].fx[0].framePicks,{'10':'later','16':'earlier'})
  chooseSource(l,10);chooseSource(l,16)
  assert.equal(slow.framePicks,undefined)
  slow.framePicks={'-1':'bad'}
  assert.throws(()=>normalize(structuredClone(p)),/原帧修正/)
})

test('microsecond duration rounding does not create a phantom tail or trim real partial frames',()=>{
  assert.equal(clipFrames(2.041667,24),49)
  assert.equal(clipFrames(2.041667,24,.5),98)
  for(const fps of [23,24,25,30,50,60,120])for(const n of [1,7,49,327,10427]){
    const rounded=Math.ceil(n/fps*1e6)/1e6
    assert.equal(clipFrames(rounded,fps),n)
    assert.equal(clipFrames(rounded,fps,.25),4*n)
    assert.equal(clipFrames(rounded+.0001,fps),n+1)
    assert.equal(clipFrames(rounded+.7/fps,fps),n+1)
  }
  assert.equal(clipFrames(0,24),0)
  assert.equal(clipFrames(.0000001,24),1)
})
