import test from 'node:test'
import assert from 'node:assert/strict'
import {collectPlan,portableName,relativeMedia,projectForSave} from '../src/portable-project.mjs'
import {empty,layer,sceneAt,key} from '../src/project.mjs'
import {channelsFor,activeTrack,visibleValue} from '../src/keyframes.mjs'
import {captureLayers,planLayerPaste} from '../src/layer-clipboard.mjs'
import {DisplayPhase} from '../src/dx/frame-pace.mjs'

test('package uses actual sources, keeps subcomps and removes shelf-only references',()=>{
  const p=empty()
  p.title='CUT / 01?'
  p.comps.sub={layers:[{id:'id',asset:'a'}]}
  p.assets=[
    {id:'a',type:'image',path:'old.png',name:'A',shelfKey:'external',previewStamp:'a',url:'blob:session'},
    {id:'b',type:'image',name:'B'},
    {id:'c',type:'image',name:'C'},
    {id:'d',type:'audio',name:'D'},
    {id:'e',type:'model',name:'E'},
    {id:'f',type:'image',name:'Grid',basis:'grid',url:'blob:session'},
    {id:'g',type:'image',name:'Missing',path:'C:/source/missing.webp'}]
  const sources=new Map(['D:/a/x.png','d:/a/X.png','D:/b/x.png','D:/a/room.wav','D:/a/hero.glb'].map((path,i)=>[p.assets[i].id,{asset:{path}}]))
  const before=structuredClone(p)
  const {project,name,files,missing,embedded}=collectPlan(p,sources)
  assert.deepEqual(p,before)
  assert.equal(name,'CUT _ 01_')
  assert.equal(embedded,1)
  assert.deepEqual(missing,['Missing'])
  assert.equal(files.length,4)
  const [a,b,c,d,e,f]=project.assets
  assert.deepEqual(a,{id:'a',type:'image',name:'A',path:'./Media/Images/x.png'})
  assert.equal(a.path,b.path)
  assert.equal(c.path,'./Media/Images/x (2).png')
  assert.equal(d.path,'./Media/Audio/room.wav')
  assert.equal(e.path,'./Media/Models/0004/hero.glb')
  assert.equal(f.basis,'grid')
  assert(!('url' in f))
  assert.deepEqual(project.comps,p.comps)
  assert(files.every(entry=>relativeMedia(entry.dest)))
})
test('relative packaging survives a move and save, while Save As retains working paths',()=>{
  const doc={assets:[
    {id:'a',path:'D:\\片段\\Media\\Images\\主题图.png'},
    {id:'b',path:'D:/other/Media/Video/01.mp4'},
    {id:'c',path:'D:/片段/Media/../outside.mp4'},
    {id:'d',shelfKey:'voice',path:'D:/片段/Media/Audio/cue.wav'}]}
  const saved=projectForSave(doc,'D:/片段/工程.pvx')
  assert.equal(saved.assets[0].path,'./Media/Images/主题图.png')
  assert.deepEqual(saved.assets.slice(1),doc.assets.slice(1))
  assert.equal(projectForSave(doc,''),doc)
  assert.equal(projectForSave(doc,'E:/new/工程.pvx'),doc)
  for(const path of ['../Media/a/b.png','./Media/a/../x.png','./Media/a/..\\z.wav','./Media/a//z.png',
    './Media/../x.png','./Media/a/COM1.txt','./Media/x . /a.mp4','./Media/a/b.png:stream',
    './Media/C:/x.wav','./Media/Images/z.png.','./Media/Images/'])assert.equal(relativeMedia(path),false,path)
  assert.equal(portableName('NUL'),'_NUL')
  assert.equal(portableName('...'),'Project')
})
test('flat transforms hide depth controls but do not erase a 3D pose',()=>{
  const p=empty(),parent=layer(p,'null',0,{id:'parent',three:true,x:120,y:70,z:600,ry:35,rx:9})
  const target=layer(p,'shape',0,{id:'flat',parent:'parent',x:40,y:55,z:800,rx:60,ry:-52,rz:22,three:false})
  p.layers=[target,parent]
  key(target,'position',1,[66,20,1024]);key(target,'rx',1,70);key(target,'ry',1,35)
  const matrix=()=>Array.from(sceneAt(p,1).world(target.id))
  const pose=matrix()
  assert.equal(pose[14],0)
  assert.equal(pose[2],0)
  assert.equal(pose[6],0)
  for(const k of ['rx','ry','z','spreadZ','flowZ'])assert(!activeTrack(target,k))
  assert(activeTrack(target,'rz'))
  assert.deepEqual(channelsFor(target,'position'),[0,1])
  assert.deepEqual(visibleValue(target,'position',target.k.position[0].v),[66,20])
  target.three=true
  assert.notDeepEqual(matrix(),pose)
  assert.equal(target.k.position[0].v[2],1024)
  assert.deepEqual(channelsFor(target,'position'),[0,1,2])
  assert(activeTrack(target,'rx'))
  target.three=false
  assert.deepEqual(matrix(),pose)
})
test('model material switches are not mistaken for missing files during copy',()=>{
  const p=empty(),l=layer(p,'model',0,{id:'cube',materials:{shell:{textureAsset:'auto',normalAsset:'off'}}})
  p.layers=[l]
  const clip=captureLayers({p,selected:l.id})
  const [next]=planLayerPaste(clip,{p,frame:12}).copies
  assert.deepEqual(next.materials,l.materials)
  assert.notEqual(next.materials,l.materials)
})
test('presentation phase aligns repeats only within one interval and never delays late frames',()=>{
  const phase=new DisplayPhase()
  for(let i=0;i<16;i++)phase.record(2,60)
  assert.equal(phase.remaining(0),0)
  for(let i=0;i<16;i++)phase.record(i%2?9:2,60)
  assert.equal(phase.remaining(9),0)
  assert.equal(phase.remaining(2),7000)
  phase.reset()
  assert.equal(phase.remaining(0),0)
  for(let i=0;i<16;i++)phase.record(i%2?10:3,120)
  assert(phase.remaining(0)<5000)
})
