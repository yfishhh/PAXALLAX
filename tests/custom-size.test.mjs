import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sizeError,aspect,outputGeometry,outputRect,pixelsAt,loadSizes,writeSizes} from '../src/resolutions.mjs'
import {precompose,compView,compLayer,storeView} from '../src/comps.mjs'
import {empty,layer,key,setParent,sceneAt,reframeProject,resizeProject,normalize} from '../src/project.mjs'
import {pos} from '../src/math.mjs'

test('manual sizes have no aspect whitelist, preserve odd pixels and bound backing stores',()=>{
  for(const [w,h] of [[1,8192],[8191,1],[8192,4096],[6321,489],[7680,4320],[7,13],[1,1]]){
    assert.equal(sizeError(w,h),'')
    const p={width:w,height:h}
    for(const fit of ['fill','contain','stretch']){
      for(const [outW,outH] of [[1024,128],[9,1440],[1555,985]]){
        const box=outputGeometry(p,outW,outH,fit,true)
        assert.equal(sizeError(box.width,box.height),'')
        assert.ok(box.width*box.height<=8388608)
        assert.equal(box.displayWidth,outW)
        assert.equal(box.displayHeight,outH)
      }
    }
    assert.deepEqual(pixelsAt(p,1,'png'),[w,h])
    assert.ok(pixelsAt(p,1,'mp4').every(x=>x>=2&&x%2===0))
  }
  for(const bad of [[0,8],[11,NaN],[10,1.5],[8193,2],[5800,5800],[100,'30'],[null,0]])assert.ok(sizeError(...bad))
  assert.equal(aspect(5120,1440),'32∶9')
  const p={width:720,height:1280}
  assert.deepEqual(outputRect(p,1280,720,'contain'),{x:437,y:0,w:405,h:720})
  assert.deepEqual(outputRect(p,1280,720,'fill'),{x:0,y:-778,w:1280,h:2276})
  assert.equal(outputRect(p,720,1280,'contain'),null)
  assert.equal(outputRect(p,1280,720,'stretch'),null)
  assert.equal(outputGeometry(p,1280,720,'fill').height,2276)
  assert.equal(outputGeometry(p,1280,720,'contain',true).width,810)
})

test('only valid named presets persist, duplicate names and damaged storage do not break launch',()=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  let raw='bad JSON'
  try{
    Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>raw,setItem:(key,v)=>raw=v},configurable:true})
    assert.deepEqual(loadSizes(),[])
    const next=writeSizes([null,{name:'  PV ',w:231,h:91},{name:'pv',w:2,h:7},{name:'',w:1,h:9},{name:'bad',w:0,h:3}])
    assert.deepEqual(next,[{name:'PV',w:231,h:91}])
    assert.deepEqual(loadSizes(),next)
    assert.deepEqual(writeSizes([]),[])
  }finally{if(prior)Object.defineProperty(globalThis,'localStorage',prior);else delete globalThis.localStorage}
})
const near=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7,JSON.stringify({a,b})))
test('nested resize shifts a moving three-level parent chain once, with no changes to timing',()=>{
  const p=empty(),rig=layer(p,'null',0,{rz:24,scale:90}),arm=layer(p,'null',0,{x:791,rz:-17,scaleY:180}),art=layer(p,'shape',0,{x:551,y:748})
  p.layers=[rig,arm,art];p.beatOffset=7.125;p.markers=[3,41]
  setParent(p,arm,rig.id,0);setParent(p,art,arm.id,0)
  key(rig,'rz',0,24);key(rig,'rz',60,121)
  key(arm,'position',0,[771,540,0]);key(arm,'position',60,[810,612,10])
  key(art,'position',0,[551,748,0]);key(art,'position',60,[812,514,5])
  const frames=[0,10,24,60],original=structuredClone(p)
  function same(scene){
    for(const f of frames)for(const a of original.layers){
      const [x,y,z]=pos(sceneAt(original,f).world(a.id))
      near(pos(sceneAt(scene,f).world(a.id)),[x+(scene.width-original.width)/2,y+(scene.height-original.height)/2,z])
    }
    assert.equal(scene.beatOffset,7.125)
    assert.deepEqual(scene.markers,[3,41])
  }
  resizeProject(p,2221,351,p.fps,p.frames)
  same(p)
  const wrapper=precompose(p,p.layers.map(l=>l.id),{name:'BANNER',width:391,height:2005,trim:false})
  p.layers.push(compLayer(p,wrapper.compId,8))
  const sub=compView(p,wrapper.compId)
  same(sub)
  reframeProject(sub,7111,57);storeView(p,wrapper.compId,sub)
  assert.deepEqual(p.layers.map(l=>[l.w,l.h]),[[7111,57],[7111,57]])
  same(compView(normalize(JSON.parse(JSON.stringify(p))),wrapper.compId))
  assert.deepEqual([p.width,p.height],[2221,351])
})
test('retain outside properties with custom child bounds and reject invalid sizes before moving layers',()=>{
  const p=empty(),a=layer(p,'shape',10,{x:123,y:345,scale:80}),id=a.id
  p.layers=[a]
  key(a,'position',11,[238,640,-90])
  const old=structuredClone(p)
  assert.throws(()=>precompose(p,[id],{name:'NO',width:8192,height:8192}),/总像素/)
  assert.deepEqual(p,old)
  const l=precompose(p,[id],{name:'YES',width:51,height:1777,leave:true})
  assert.deepEqual([l.w,l.h,l.x,l.y,l.scale,l.id],[51,1777,123,345,80,id])
  assert.deepEqual([a.x,a.y],[25.5,888.5])
  assert.deepEqual(l.k.position[0].v,[238,640,-90])
  assert.equal(a.k.position,undefined)
  normalize(p)
})

