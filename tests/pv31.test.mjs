import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,value,normalize,resizeProject,shiftLayer,sceneAt} from '../src/project.mjs'
import {groupLayers,moveToFolder,changeFolder,folderRows,folderTree,readFolders,setFolders} from '../src/folders.mjs'
import {checkPsd,psdLayers,matchArtwork} from '../src/psd-layers.mjs'
import {placeArtwork} from '../src/psd.mjs'
import {fixture} from './psd-fixture.mjs'
import {readPsd} from 'ag-psd'
import {addPin,removePin,pinPose,warpPoint,unwarp,validatePuppet,puppetGrid} from '../src/puppet.mjs'
import {letterList,letterName,remapLetters,letterValue,changeLetters,letterTimes,clearLetters,letterSurface,cascade} from '../src/letters.mjs'
import {linkKeys,arrangeLayers,followBeat} from '../src/music-links.mjs'
import {songSections,musicEnvelope,level,applyDrive,sheetStart,driveLayer} from '../src/music-envelope.mjs'
import {musicPlan,musicWave,musicTracks} from '../src/beat-clock.mjs'
import {reconcileBeats,removePoint,writeBeats} from '../src/beat-marks.mjs'
import {scanDrums} from '../src/beat-analysis.mjs'
import {signal} from './beat-fixtures.mjs'
import {precompose,compView} from '../src/comps.mjs'
import {captureLayers,planLayerPaste} from '../src/layer-clipboard.mjs'
import {TileBook,FreezeBank} from '../src/frozen-frames.mjs'
const copy=p=>JSON.parse(JSON.stringify(p))
const close=(a,b,eps=.01)=>assert.ok(Math.abs(a-b)<eps,a+' != '+b)
const create=()=>({...empty(),fps:30,frames:300,width:640,height:360})
const next=(()=>{let i=1000;return ()=>String(++i)})()
const point=(l,f)=>({id:l.id,prop:'opacity',f})

test('Folders preserve compositing order, nested flags and personal visibility',()=>{
  const p=create()
  p.layers=Array.from({length:7},(_,i)=>layer(p,'shape',0,{id:'l'+i,locked:i===1,hidden:i===2}))
  const list=copy(p.layers)
  groupLayers(p,['l0','l1','l2'],{id:'a',name:'A'})
  groupLayers(p,['l0','l1','l2','l4'],{id:'b',name:'B'})
  assert.deepEqual(folderTree(p.layers).get('a').path.map(f=>f.id),['b','a'])
  const rows=folderRows(p.layers,{b:true})
  assert.equal(rows.flatMap(r=>r.heads).length,1)
  assert.equal(rows.filter(r=>r.closed).length,4)
  changeFolder(p,'a',{locked:true,hidden:true})
  changeFolder(p,'b',{hidden:true})
  const doc=normalize(copy(p))
  changeFolder(doc,'a',null)
  assert.equal(doc.layers[0].hidden,true)
  moveToFolder(doc,['l0'],'')
  assert.equal(doc.layers[0].hidden,false)
  changeFolder(doc,'b',null)
  assert.deepEqual(doc.layers.map(l=>[l.id,l.locked,l.hidden]),list.map(l=>[l.id,l.locked,l.hidden]))
  assert.throws(()=>readFolders({folders:[{id:'__proto__',name:'x'}]}))
  assert.throws(()=>readFolders({folders:Array(25).fill({id:'a',name:'x'})}))
})
test('Subgroups formed across disjoint branches do not acquire two parents',()=>{
  const p=create();p.layers=['a','b','c','d'].map(id=>layer(p,'null',0,{id}))
  groupLayers(p,['a','b'],{id:'u',name:'original'})
  groupLayers(p,['b','d'],{id:'v',name:'picked'})
  assert.deepEqual(folderTree(p.layers).get('u').ids,['a'])
  assert.deepEqual(folderTree(p.layers).get('v').ids,['b','d'])
  assert.equal(p.layers[1].folders.length,1)
  assert.equal(p.layers[2].folders,undefined)
})
async function psd(change=false,merged=false){
  const data=fixture(change).buffer
  checkPsd(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
  const doc=readPsd(data,{useImageData:true,skipCompositeImageData:!merged,skipLayerImageData:merged})
  return psdLayers(doc,async(bytes,w,h)=>({w,h,rgba:[...bytes.slice(0,4)]}),merged)
}
test('PSD fixture retains masks, opacity and stable source identity across rename',async()=>{
  const d=await psd(),d2=await psd(true)
  assert.deepEqual(d.items.map(i=>i.name),['形体','侧光','暗面','背景'])
  assert.equal(d.items[1].blend,'screen')
  assert.equal(d.items[1].image.rgba[3],128)
  assert.equal(Math.round(d.items[1].opacity),60)
  assert.ok(d.items[2].hidden)
  assert.equal([...matchArtwork([{psd:d.items[0]}],d2.items).keys()][0].name,'新名称')
  assert.deepEqual((await psd(false,true)).items.map(a=>[a.w,a.h]),[[400,300]])
  const p=create()
  const place=(decoded,refresh=false)=>{
    const assets=decoded.items.map(item=>({type:'image',id:next(),width:item.w,height:item.h,name:item.name,path:'Art.psd'}))
    return placeArtwork(p,p,{decoded,file:{name:'Art.psd',path:'Art.psd'},assets,book:'photo001',frame:0,refresh,scaleMode:'actual'},(l,k,n)=>{if(l.particleAsset===k)l.particleAsset=n})
  }
  place(d)
  const a=p.layers[0]
  key(a,'position',3,[200,106,0]);key(a,'position',33,[280,72,0])
  const texture=layer(p,'particles',0,{particleAsset:a.asset})
  p.layers.push(texture)
  const comp=precompose(p,[a.id],{name:'Art'})
  const old=a.asset
  assert.equal(place(d2,true).updated,4)
  assert.equal(texture.particleAsset,a.asset)
  assert.notEqual(a.asset,old)
  assert.equal(a.name,'新名称')
  assert.equal(p.comps[comp.compId].layers[0].k.position[1].v[0],290)
  normalize(copy(p))
})
test('PSD validation rejects corrupt headers, unsupported depth and forged embedded content',()=>{
  assert.throws(()=>checkPsd(new ArrayBuffer(15)))
  const src=fixture().buffer,buf=src.buffer.slice(src.byteOffset,src.byteOffset+src.byteLength)
  new DataView(buf).setUint16(22,32)
  assert.throws(()=>checkPsd(buf))
  const p=create()
  p.assets=[{id:'bad',name:'bad',type:'image',psd:{book:'abc',png:'file:invalid'}}]
  assert.throws(()=>normalize(p))
})
test('Grapheme tracks preserve joined emoji, accents, non-BMP characters and edits',()=>{
  const p=create(),l=layer(p,'text',0,{text:'你👩🏽‍🎤\ne\u0301𠮷'})
  p.layers=[l]
  assert.deepEqual(letterList(l.text),['你','👩🏽‍🎤','e\u0301','𠮷'])
  changeLetters(l,[1,2],'pos',1,true,next,18,0)
  changeLetters(l,[1,2],'pos',1,true,next,-40,1)
  changeLetters(l,[1],'tint',2,true,next,[10,128,250])
  const t=l.letterIds[1]
  assert.deepEqual(l.k[t+'_pos'][0].v,[18,-40])
  assert.equal(letterSurface(sceneAt(p,2).layers[0]).edits[1].tint,'#0a80fa')
  assert.deepEqual(letterValue(l,1,'tint',2),[10,128,250])
  remapLetters(l,'前'+l.text);l.text='前'+l.text
  assert.equal(l.letterIds[2],t)
  remapLetters(l,l.text.slice(0,2));l.text=l.text.slice(0,2)
  assert.equal(l[t+'_tint'],undefined)
  assert.equal(l.k[t+'_pos'],undefined)
  normalize(copy(p))
})
test('Character entrances create editable keys without adding layers or overwriting default text animation',()=>{
  const p=create(),l=layer(p,'text',0,{text:'ABC'});p.layers=[l]
  assert.equal(cascade(l,[0,1,2],112,4,12,'lift',next),false)
  assert.equal(l.letterIds,undefined)
  assert.ok(cascade(l,[2,1,0],0,4,12,'lift',next))
  assert.equal(l.anim,'none')
  assert.deepEqual([0,1,2].map(i=>letterTimes(l,[i]).first),[8,4,0])
  assert.equal(letterValue(l,2,'alpha',0),0)
  assert.equal(letterValue(l,2,'alpha',12),100)
  clearLetters(l,[2])
  assert.equal(l.letterIds[2],undefined)
  assert.equal(normalize(copy(p)).layers.length,1)
})
test('Puppet deformation fixes anchor, preserves boundary, supports inverse picking and keyed pairs',()=>{
  const p=create(),l=layer(p,'image',0,{w:640,h:360,asset:'tex'});p.layers=[l]
  p.assets=[{id:'tex',type:'image',width:640,height:360,name:'Pin texture'}]
  addPin(l,-70,0,'hold','pp0001')
  addPin(l,70,0,'move','pp0002')
  l.pp0002_pos=[15,-6]
  const pose=l.puppet.pins.map(a=>pinPose(l,a,.5))
  assert.deepEqual(warpPoint(pose,-70,0,58),[-70,0])
  assert.deepEqual(warpPoint(pose,70,0,58),[85,-6])
  assert.deepEqual(warpPoint(pose,312,122,58),[312,122])
  const q=warpPoint(pose,43,11,58),[u,v]=unwarp(pose,...q,58)
  close(u,43);close(v,11)
  assert.deepEqual(puppetGrid(l),[56,32])
  key(l,'pp0002_pos',0,[15,-6]);key(l,'pp0002_pos',15,[-15,20])
  assert.deepEqual(value(l,'pp0002_pos',15),[-15,20])
  normalize(copy(p))
  for(const kind of ['hair','breath','cloth']){
    const pin={...l.puppet.pins[1],kind}
    assert.notDeepEqual(pinPose(l,pin,.1),pinPose(l,pin,.3))
  }
  removePin(l,'pp0002')
  assert.ok(!l.k.pp0002_pos&&!l.pp0002_pos)
  l.puppet.pins[0].id='bad'
  assert.throws(()=>validatePuppet(l))
})

test('Links keep relative offsets and curve handles through marker edits, removal and fps changes',()=>{
  const p=create(),a=layer(p,'shape'),b=layer(p,'text');p.layers=[a,b]
  p.markers=[10,30,50]
  key(a,'opacity',12,15);key(b,'opacity',15,80)
  const curve=[.1,.32,.7,.8];a.k.opacity[0].e=curve
  const linked=linkKeys(p,[point(a,12),point(b,15)],{mode:'offset'})
  assert.equal(linked.count,2)
  assert.ok(followBeat(p,10,20).moved)
  assert.deepEqual([a.k.opacity[0].f,b.k.opacity[0].f],[22,25])
  resizeProject(p,p.width,p.height,60,p.frames*2)
  assert.deepEqual([a.k.opacity[0].f,a.k.opacity[0].beat],[44,40])
  const n=normalize(copy(p))
  assert.ok(followBeat(n,40,42).moved)
  const k=n.layers[0].k.opacity[0]
  assert.equal(k.f,46)
  assert.deepEqual(k.e,curve)
  removePoint(n,42);reconcileBeats(n)
  assert.equal(k.beat,undefined)
  assert.equal(k.f,46)
})
test('Key collisions, locked dependants and range errors are rejected atomically',()=>{
  const p=create(),a=layer(p,'shape',0,{end:100}),b=layer(p,'shape')
  p.markers=[20,40,90];p.layers=[a,b]
  key(a,'opacity',11,17);key(a,'opacity',21,100)
  key(b,'opacity',10,80)
  const initial=JSON.stringify(p)
  assert.ok(linkKeys(p,[point(b,10),point(a,11),point(a,21)]).error)
  assert.equal(JSON.stringify(p),initial)
  assert.equal(linkKeys(p,[point(b,10),point(a,11)]).count,2)
  assert.ok(followBeat(p,20,21).error)
  assert.equal(b.k.opacity[0].f,20)
  assert.ok(followBeat(p,20,120).error)
  b.locked=true
  const locked=JSON.stringify(p)
  assert.ok(followBeat(p,20,28).error)
  assert.equal(JSON.stringify(p),locked)
})
test('Stagger follows chronological marker order and moves the whole animation once',()=>{
  const p=create(),a=layer(p,'text'),b=layer(p,'shape',5),c=layer(p,'shape')
  p.layers=[a,b,c]
  writeBeats(p,'drums',[{f:8,accent:true},{f:14},{f:27,accent:true},{f:51,accent:true}])
  key(b,'opacity',8,12)
  key(c,'opacity',0,0)
  const startLen=b.end-b.start
  const r=arrangeLayers(p,[a.id,b.id,c.id],{filter:'accent',reverse:true})
  assert.equal(r.count,3)
  assert.deepEqual(p.layers.map(l=>l.start),[51,27,8])
  assert.equal(b.end-b.start,startLen)
  linkKeys(p,[point(b,30)],{mode:'offset'})
  followBeat(p,27,33)
  assert.equal(b.k.opacity[0].f,36)
  assert.equal(b.start,33)
  const nested=precompose(p,[a.id,b.id],{name:'Cue'})
  const child=p.comps[nested.compId],inside=child.layers[1]
  assert.equal(inside.cueBeat,0)
  assert.equal(inside.k.opacity[0].beat,0)
  assert.ok(followBeat(child,0,2).moved)
  assert.equal(inside.k.opacity[0].f,5)
})
test('Sequence aligns coincident tracks as a group with a variable step',()=>{
  const p=create(),l=layer(p,'shape');p.layers=[l]
  p.markers=[0,13,27,42,70,83]
  const refs=[]
  for(const f of [5,9])for(const prop of ['rz','opacity']){
    key(l,prop,f,f)
    refs.push({id:l.id,prop,f})
  }
  const out=linkKeys(p,refs,{mode:'sequence',from:12,step:2})
  assert.deepEqual(out.refs.map(r=>r.f),[13,13,42,42])
  assert.equal(linkKeys(p,out.refs,{mode:'off'}).count,4)
  reconcileBeats(p)
  assert.ok(!p.linkedBeats)
})
function soundProject(){
  const p=create(),a=layer(p,'audio',0,{asset:'a1'}),l=layer(p,'shape')
  p.layers=[a,l]
  p.assets=[{id:'a1',name:'Test.wav',type:'audio',duration:3}]
  const track=musicTracks(p)[0],plan=musicPlan(p,track)
  const pcm=signal(3,[[.2,'bass'],[1.2,'mid'],[2.2,'hat']]),r=scanDrums(pcm,true)
  const data=musicWave(plan,[{...r,start:0,end:3}],true)
  const sheet=musicEnvelope(data,plan,track,'map1')
  return {p,a,l,sheet,plan,track,r}
}
const drive={enabled:true,offset:0,gate:0,decay:60,bands:[{target:'scale',amount:20},{target:'jump',amount:80},{target:'turn',amount:15}]}
test('Spectrum energy is frequency-selective, compact and independent of seek order',()=>{
  const {p,l,a,sheet,track,r}=soundProject()
  assert.equal(sheet.bytes.length,600)
  const values=[0,1,2].map(b=>level(sheet,.2+b,b))
  assert.ok(values.every(n=>n>.55),String(values))
  assert.ok(level(sheet,2.2,2)>level(sheet,2.2,0))
  assert.equal(level(sheet,-1,1),0)
  assert.ok(applyDrive(p,[l.id],sheet,drive).count===1)
  const input=JSON.stringify(p)
  const pose=f=>sceneAt(p,f).layers.find(item=>item.id===l.id)
  const first=pose(6)
  assert.ok(first.scale>108)
  assert.ok(pose(36).y<l.y-35)
  assert.ok(pose(66).rz>6)
  assert.deepEqual(pose(6),first)
  assert.equal(JSON.stringify(p),input)
  shiftLayer(a,30)
  assert.equal(sheetStart(p,sheet),1)
  assert.equal(pose(36).scale,first.scale)
  assert.equal(pose(6).scale,l.scale)
  const q=normalize(copy(p))
  assert.equal(driveLayer(l,q,36).scale,first.scale)
  a.reversed=true;a.end=a.start+90
  const plan=musicPlan(p,track)
  const data=musicWave(plan,[{...r,start:0,end:3}],true)
  const reversed=musicEnvelope(data,plan,track,'map2')
  assert.ok(level(reversed,.78,2)>.45)
})
test('Nested comps and copied layers retain independent band curves',()=>{
  const {p,l,a,sheet}=soundProject()
  applyDrive(p,[l.id],sheet,drive)
  const clone=captureLayers({p,selected:l.id,layerIds:[l.id,a.id]})
  const {extra,copies}=planLayerPaste(clone,{p,frame:60})
  Object.assign(p,extra)
  p.layers.push(...copies)
  const target=copies.find(l=>l.type==='shape')
  assert.notEqual(target.musicDrive.id,sheet.id)
  assert.equal(driveLayer(target,p,66).scale,driveLayer(l,p,6).scale)
  const wrap=precompose(p,copies.map(a=>a.id),{name:'Nested'})
  const sub=compView(p,wrap.compId)
  assert.equal(driveLayer(target,sub,6).scale,driveLayer(l,p,6).scale)
  normalize(copy(p))
  const bad=copy(p)
  bad.rhythms[sheet.id].bytes='file://'
  assert.throws(()=>normalize(bad))
})
test('Section suggestions distinguish a flat bed from an energy peak',()=>{
  const hz=50,span=32,samples=new Float32Array(span*hz*3).fill(.4)
  assert.deepEqual(songSections(samples,hz,span),[{kind:'part',at:0}])
  samples.fill(.01,0,4*hz*3)
  samples.fill(.95,12*hz*3,20*hz*3)
  samples.fill(.9,24*hz*3,28*hz*3)
  const sections=songSections(samples,hz,span)
  for(const kind of ['intro','verse','peak','chorus'])assert.ok(sections.some(s=>s.kind===kind),kind)
  assert.ok(sections.every((s,i)=>i===0||s.at>sections[i-1].at))
})

test('Freeze tiles carry exact alpha, deduplicate holds, and never publish partial results',()=>{
  const p=create(),id='child'
  p.comps[id]={layers:[],width:519,height:267,frames:31}
  const {width:w,height:h}=p.comps[id]
  const raw=new Uint8Array(w*h*4),bank=new FreezeBank()
  const book=new TileBook(w,h,0,31,2000000)
  raw.set([32,65,2,145],4*(w*260+291))
  book.write(0,10,raw)
  book.write(10,20,raw)
  assert.equal(book.runs.length,1)
  assert.throws(()=>bank.commit(p,id,book))
  assert.throws(()=>book.write(21,23,raw))
  raw[4*(w*260+291)]=60
  book.write(20,31,raw)
  assert.equal(book.at(5).tiles[4].data[4*(256*4+35)],32)
  assert.equal(book.at(22).tiles[4].data[4*(256*4+35)],60)
  assert.strictEqual(book.at(2).tiles[0],book.at(24).tiles[0])
  assert.equal(book.at(.5),undefined)
  assert.equal(book.at(31),undefined)
  bank.commit(p,id,book)
  assert.ok(bank.covers(p,id,0))
  assert.equal(bank.bytes,book.bytes)
  const q=copy(p);q.bg='#555555'
  bank.sync(p,q)
  assert.ok(bank.get(q,id))
  assert.equal(bank.get(p,id),undefined)
  const next=copy(q);next.comps.child.frames++
  bank.sync(q,next)
  assert.equal(bank.bytes,0)
  assert.throws(()=>new TileBook(1024,1024,0,4,10000))
})
test('Multiple freezes invalidate only the affected dependency chain',()=>{
  const p=create(),bank=new FreezeBank()
  const child=(id,props)=>({width:4,height:2,frames:2,layers:[{id,...props}]})
  p.comps.a=child('a',{type:'image',asset:'one'})
  p.comps.b=child('b',{type:'comp',compId:'a'})
  p.comps.c=child('c',{type:'particles',particleAsset:'two'})
  for(const key of ['b','c']){
    const book=new TileBook(4,2,0,2,4000)
    book.write(0,2,new Uint8Array(32))
    bank.commit(p,key,book)
  }
  const q=copy(p)
  q.comps.a.layers[0].opacity=3
  bank.sync(p,q)
  assert.equal(bank.entries.size,1)
  assert.ok(bank.get(q,'c'))
  bank.invalidateAsset('two')
  assert.equal(bank.entries.size,0)
  assert.equal(bank.bytes,0)
})

test('PSD sync reserves source IDs before a new layer can reuse an old name',()=>{
  const title={id:'title',psd:{key:'id:10',fallback:'/Heading#0'}}
  const back={id:'background',psd:{key:'id:20',fallback:'/Background#0'}}
  const items=[
    {key:'id:11',fallback:'/Heading#0'},
    {key:'id:10',fallback:'/Title#0'},
    {key:'id:21',fallback:'/Background#0'}
  ]
  const mapping=matchArtwork([title,back],items)
  assert.equal(mapping.size,2)
  assert.ok(!mapping.has(items[0]))
  assert.equal(mapping.get(items[1]),title)
  assert.equal(mapping.get(items[2]),back)
})

test('Large character index retains labels through insert, remove and additional animation',()=>{
  const l=layer(create(),'text',0,{text:'雪'.repeat(2048)})
  let n=1000
  changeLetters(l,Array.from({length:2048},(_,i)=>i),'zoom',0,false,()=>String(n++),127)
  const label=i=>letterName(l,l.letterIds[i]+'_zoom')
  for(let i=0;i<2048;i++)assert.equal(label(i),(i+1)+'「雪」 · 缩放')
  const old=l.letterIds[31]
  clearLetters(l,[31])
  assert.equal(letterName(l,old+'_zoom'),undefined)
  changeLetters(l,[31],'zoom',0,false,()=>String(n++),55)
  assert.equal(label(31),'32「雪」 · 缩放')
  remapLetters(l,'月'+l.text);l.text='月'+l.text
  assert.equal(label(32),'33「雪」 · 缩放')
})
