import {test} from 'node:test'
import assert from 'node:assert/strict'
import {layer,empty,key,sceneAt,normalize,value} from '../src/project.mjs'
import {localFromScreen} from '../src/math.mjs'
import {frameMedia} from '../src/media-fit.mjs'

function project(props={}){
  const p={...empty(),width:1920,height:1080},l=layer(p,'video',0,{asset:'v',w:1024,h:768,x:440,y:450,scale:58,three:false,...props})
  p.assets=[{id:'v',name:'movie',type:'video',width:1024,height:768}]
  p.layers=[l]
  return {p,l}
}
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-3,x+' ≠ '+y)
test('media sizing preserves pixels and distinguishes contain, cover, native, width, height and stretching',()=>{
  for(const [mode,s] of [['contain',140.625],['cover',187.5],['width',187.5],['height',140.625],['native',100]]){
    const {p,l}=project({ax:142,ay:5,stretch:127})
    assert.ok(frameMedia(p,l,mode,0))
    near(l.scale,s)
    assert.equal(l.stretch,100)
    const info=sceneAt(p,0).info(l)
    near(info.project(0,0)[0],960);near(info.project(0,0)[1],540)
    near(l.ax,142)
  }
  const {p,l}=project()
  frameMedia(p,l,'stretch',0)
  near(l.scaleX,187.5);near(l.scaleY,140.625)
  frameMedia(p,l,'contain',0)
  near(l.scaleX,140.625);near(l.scaleY,140.625)
  assert.equal(l.scaleLink,true)
})
test('fitting a parented and tilted image accounts for rotation, off-centre anchors, scale keys and camera depth',()=>{
  for(const mode of ['contain','cover'])for(const rz of [0,90,-133,22]){
    const {p,l}=project({three:true,rz,ry:18,rx:-7,z:111,ax:80,ay:-42})
    const parent=layer(p,'null',0,{x:180,y:90,rz:24,scale:115})
    p.layers.push(parent)
    l.parent=parent.id
    key(l,'scale',0,60);key(l,'scale',60,72)
    frameMedia(p,l,mode,30,false)
    near(value(l,'scale',0),60);near(value(l,'scale',60),72)
    const sc=sceneAt(p,30),info=sc.info(sc.map.get(l.id)),ratios=[]
    const [cx,cy]=info.project(0,0)
    near(cx,960);near(cy,540)
    for(const a of [-1,1])for(const b of [-1,1]){
      if(mode==='contain'){
        const [x,y]=info.project(a*512,b*384)
        ratios.push(Math.abs((x-960)/960),Math.abs((y-540)/540))
      }else{
        const [x,y]=localFromScreen(info.mat,p,info.zoom,(1+a)*960,(1+b)*540)
        ratios.push(Math.abs(x/512),Math.abs(y/384))
      }
    }
    near(Math.max(...ratios),1)
  }
})
test('mirroring is local to the plate and independent of keyframes and child world coordinates',()=>{
  const {p,l}=project({type:'image'})
  const child=layer(p,'text',0,{parent:l.id})
  p.layers.push(child)
  key(l,'scale',0,50);key(l,'scale',30,100)
  const saved=structuredClone(l.k),before=sceneAt(p,5).world(child.id)
  frameMedia(p,l,'mirrorX',5,true)
  frameMedia(p,l,'mirrorY',5,true)
  assert.deepEqual(sceneAt(p,5).world(child.id),before)
  assert.deepEqual(l.k,saved)
  assert.equal(normalize(structuredClone(p)).layers[0].mirrorY,true)
  frameMedia(p,l,'mirrorX',5)
  assert.equal(l.mirrorX,false)
  frameMedia(p,l,'cw',5,true)
  assert.equal(value(l,'rz',5),90)
  l.locked=true
  assert.equal(frameMedia(p,l,'ccw',5),false)
})
