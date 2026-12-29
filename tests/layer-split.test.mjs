import {test} from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,sceneAt,normalize,sourceTime} from '../src/project.mjs'
import {reverseClip,mapTime,boundaryTime} from '../src/retime.mjs'
import {planLayerSplit} from '../src/layer-split.mjs'
import {compLayer} from '../src/comps.mjs'

function split(p,ids,f,lead=ids.at(-1)){
  const plan=planLayerSplit(p,ids,lead,f)
  const copy={...p,layers:p.layers.map(l=>plan.clones.get(l.id)?.(l)??l)}
  plan.apply(copy)
  return {copy,...plan}
}
test('40-layer 60 fps comp, selected rows 18–20 split together at 00:00:07:38 and keep nested source references',()=>{
  const p={...empty(),frames:3600,fps:60}
  for(const id of ['pre6','pre4'])p.comps[id]={...empty(),id,title:id,frames:840,fps:60}
  p.layers=Array.from({length:40},(_,i)=>layer(p,'shape',1,{id:'row'+(i+1),name:'row '+(i+1)}))
  const ids=['a','b','c']
  for(let i=0;i<3;i++){
    const l=p.layers[17+i]=compLayer(p,i?'pre4':'pre6',37+i)
    Object.assign(l,{id:ids[i],start:82+i,end:770,three:i===0})
    key(l,'position',120,[340,960,0]);key(l,'position',650,[450,860,76])
  }
  const before=structuredClone(p),f=458
  const {copy,selection,skipped}=split(p,['c','b','a'],f)
  assert.equal(skipped,0);assert.equal(copy.layers.length,43)
  assert.equal(selection.layerIds.length,3)
  assert.equal(selection.selected,selection.layerIds[0])
  assert.equal(selection.layerAnchor,selection.selected)
  assert.equal(copy.layers[16],p.layers[16])
  assert.equal(copy.layers[23],p.layers[20])
  for(let i=0;i<3;i++){
    const orig=p.layers[17+i],[tail,head]=copy.layers.slice(17+i*2,19+i*2)
    assert.equal(tail.id,selection.layerIds[i]);assert.equal(head.id,orig.id)
    assert.deepEqual([head.start,head.end,tail.start,tail.end],[orig.start,f,f,orig.end])
    assert.deepEqual({...tail,id:orig.id,start:orig.start},orig)
    assert.notEqual(tail.k,orig.k)
    for(const frame of [orig.start,f-1,f,orig.end-1]){
      const segment=frame<f?head:tail
      assert.equal(sourceTime(copy,segment,frame),sourceTime(p,orig,frame))
    }
  }
  assert.deepEqual(p,before)
  const saved=normalize(JSON.parse(JSON.stringify(copy)))
  assert.equal(saved.layers.length,43)
  assert.equal(new Set(saved.layers.map(l=>l.id)).size,43)
})
test('skip locked, off-span and exact in/out edges without splitting unrelated layers or losing an eligible peer',()=>{
  const p=empty()
  p.layers=['a','b','c','d','e','f'].map((id,i)=>layer(p,'text',i*8,{id,end:i===1?24:95,locked:i===2}))
  const {copy,selection,skipped}=split(p,['e','d','b','a','c'],24)
  assert.equal(skipped,4)
  assert.equal(selection.layerIds.length,1)
  assert.equal(copy.layers[0].id,selection.selected)
  assert.equal(copy.layers[1].id,'a')
  for(let i=1;i<p.layers.length;i++)assert.equal(copy.layers[i+1],p.layers[i])
  assert.equal(planLayerSplit(p,['a'],'a',0),null)
  assert.equal(planLayerSplit(p,['c','d','e'],'d',24),null)
  assert.equal(planLayerSplit(p,['a'],'a',95),null)
  const large={...p,layers:Array.from({length:10000},(_,i)=>({...p.layers[0],id:''+i}))}
  assert.throws(()=>planLayerSplit(large,['0'],'0',24),/上限/)
})
test('each cut keeps the exact retained video frame and audio sample in forward, slow, reversed and remapped clips',()=>{
  for(const type of ['video','audio'])for(const reversed of [false,true])for(const map of [false,true])for(const speed of [.5,1,1.75]){
    const p={...empty(),fps:60,assets:[{id:'v',type,duration:8}]}
    const l=layer(p,type,8,{asset:'v',source:.21,start:12,end:130,speed})
    if(reversed)reverseClip(l)
    if(map)mapTime(p,l,true)
    p.layers=[l]
    const {copy}=split(p,[l.id],54)
    for(const current of copy.layers){
      for(let f=current.start;f<current.end;f+=.5){
        assert.equal(sourceTime(copy,current,f),sourceTime(p,l,f))
        if(!map)assert.equal(boundaryTime(copy,current,f),boundaryTime(p,l,f))
      }
    }
  }
})
test('later segments reconnect to matching parents, mattes, camera targets and expressions while originals stay intact',()=>{
  const p=empty()
  const rig=layer(p,'null',1,{id:'rig',three:true,rz:12})
  const a=layer(p,'shape',1,{id:'child',parent:'rig',three:true,matteSource:'mask',expr:{x:'layer("rig").x + 10'}})
  const mask=layer(p,'shape',1,{id:'mask',hidden:true,matteAutoHidden:true})
  const cam=layer(p,'camera',1,{id:'cam',target:'child',targetPivot:{id:'child',x:2,y:5}})
  const ext=layer(p,'null',1,{id:'ext'})
  rig.parent=ext.id
  key(rig,'rz',10,10);key(rig,'rz',70,105)
  p.layers=[a,cam,mask,rig,ext]
  const {copy,selection}=split(p,['cam','rig','mask','child'],32)
  const [child,camera,matte,control]=selection.layerIds.map(id=>copy.layers.find(l=>l.id===id))
  assert.equal(child.parent,control.id);assert.equal(control.parent,'ext')
  assert.equal(child.matteSource,matte.id)
  assert.ok(matte.hidden&&matte.matteAutoHidden)
  assert.equal(camera.target,child.id);assert.equal(camera.targetPivot.id,child.id)
  assert.equal(child.expr.x,'layer("'+control.id+'").x + 10')
  assert.equal(a.expr.x,'layer("rig").x + 10')
  assert.deepEqual(sceneAt(p,55).world(a.id),sceneAt(copy,55).world(child.id))
})
