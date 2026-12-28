import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,sceneAt,key,live} from '../src/project.mjs'
import {addFx} from '../src/catalog.mjs'
import {lightList} from '../src/lighting.mjs'
import {sampleCount} from '../src/motion-blur.mjs'
import {presentationLayers,sceneItem} from '../src/presentation-layers.mjs'

test('Inactive keyed captions cost no property evaluations and explicit lookups remain exact',()=>{
  const p={...empty(),frames:30000}
  const calls=[]
  const raw=Array.from({length:1000},(_,i)=>({id:String(i),start:i*30,end:(i+1)*30,k:{opacity:[]}}))
  const targets=presentationLayers(raw,150,150,live,(l,i)=>{
    calls.push(i)
    return {...l,index:i}
  })
  assert.deepEqual(calls,[5])
  assert.equal(targets.candidates[0].index,5)
  assert.equal(targets.lookup('93').index,93)
  assert.equal(targets.lookup('5'),targets.candidates[0])
  assert.equal(targets.lookup('miss'),undefined)
  assert.equal(targets.lookup('93'),targets.lookup('93'))
  assert.deepEqual(calls,[5,93])
  const list=targets.layers()
  assert.equal(list[5],targets.lookup('5'))
  assert.equal(targets.map().get('93'),list[93])
  assert.equal(calls.length,1000)
  assert.equal(raw[93].index,undefined)
})

test('Live view preserves disabled parents, hidden mattes, point targets, expression indices and cuts',()=>{
  const p={...empty(),frames:180,fps:60}
  function add(type,props={}){
    const l=layer(p,type,0,props)
    p.layers.push(l)
    return l
  }
  const parent=add('null',{hidden:true,three:true})
  key(parent,'position',0,[150,80,0]);key(parent,'position',90,[260,250,-80])
  const aim=add('null',{start:140,end:150,parent:parent.id,three:true})
  key(aim,'rz',5,10);key(aim,'rz',130,70)
  const matte=add('shape',{hidden:true,three:false,parent:parent.id})
  key(matte,'opacity',0,0);key(matte,'opacity',45,100)
  const top=add('adjust',{start:30,end:80})
  addFx(top,'stepTime')
  add('camera',{three:true,nodeMode:'two',target:aim.id,start:10,end:80})
  add('light',{three:true,lightType:'spot',lightTarget:aim.id,start:11,end:60})
  for(let i=0;i<60;i++){
    const begin=i*3
    const l=add('text',{three:true,parent:parent.id,start:begin,end:begin+3,matteSource:matte.id,
      expr:{rz:'index*2'},motionBlur:true})
    key(l,'scale',begin,80);key(l,'scale',begin+2,102)
  }
  const make=(f,ref,partial)=>sceneAt(p,f,()=>0,ref,null,null,partial)
  for(const f of [0,9,10,11,12,30,55,59,60,79,80,143,179]){
    const a=make(f,null,false),b=make(f,null,true)
    for(const [one,two] of [[a,b],[make(f-.3,a,false),make(f-.3,b,true)],[make(f+.3,a,false),make(f+.3,b,true)]]){
      assert.ok(two.candidates.length<10)
      assert.deepEqual(two.order,one.order)
      assert.deepEqual(two.eye,one.eye)
      assert.deepEqual(two.poi,one.poi)
      assert.deepEqual(two.world(aim.id),one.world(aim.id))
      assert.deepEqual(sceneItem(two,matte.id),sceneItem(one,matte.id))
      assert.deepEqual(lightList(two),lightList(one))
      assert.equal(sampleCount(p,one,false),sampleCount(p,two,false))
      assert.equal(sceneItem(two,'missing'),undefined)
      for(const l of two.order)assert.deepEqual(two.info(l).mat,one.info(l).mat)
      assert.deepEqual(two.layers,one.layers)
      assert.deepEqual(two.map,one.map)
      for(const l of two.layers)assert.equal(l,two.map.get(l.id))
    }
  }
})
