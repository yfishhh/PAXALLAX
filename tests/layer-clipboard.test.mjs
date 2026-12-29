import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer} from '../src/project.mjs'
import {captureLayers,planLayerPaste} from '../src/layer-clipboard.mjs'
import {makeLink,readConnector} from '../src/expression-tools.mjs'
import {autoSaveClock,autoOptions} from '../src/autosave.mjs'

test('copy freezes the stack, retargets a complete rig and preserves manual expressions',()=>{
  const p=empty()
  const target=layer(p,'null',3,{id:'target',parent:'root',surfaceTrack:{camera:'cam'}})
  const cam=layer(p,'camera',11,{id:'cam',target:'target',targetPivot:{id:'target',x:1,y:2},plateSync:{id:'shape'}})
  const matte=layer(p,'shape',22,{id:'matte',matteAutoHidden:true,hidden:true})
  const shape=layer(p,'shape',42,{id:'shape',matteSource:'matte',matteExt:[{id:'external'}],locked:true,
    planePin:{source:'target'},parent:'target',k:{opacity:[{f:42,v:0},{f:57,v:50}]},expr:{
      x:makeLink({id:'target',source:'x',gain:1.5}),opacity:'// link("cam")\nlayer("target").opacity + link("shape", "x")',
      y:'layer("target" + "suffix").y'}})
  p.layers=[shape,cam,target,matte,layer(p,'null',0,{id:'root'}),layer(p,'shape',0,{id:'external'})]
  const clip=captureLayers({p,selected:'cam',layerIds:['cam','matte','target','shape']})
  shape.k.opacity[0].f=200
  const plan=planLayerPaste(clip,{p,frame:97})
  const [s,c,t,m]=plan.copies
  assert.deepEqual(plan.selection.layerIds,[s.id,c.id,t.id,m.id])
  assert.equal(plan.selection.selected,c.id)
  assert.equal(s.parent,t.id);assert.equal(t.parent,'root')
  assert.equal(t.surfaceTrack.camera,c.id);assert.equal(c.target,t.id)
  assert.equal(c.targetPivot.id,t.id);assert.equal(c.plateSync.id,s.id)
  assert.equal(s.planePin.source,t.id)
  assert.equal(s.locked,false)
  assert.equal(s.matteSource,m.id);assert.equal(s.matteExt[0].id,'external');assert(m.hidden)
  assert.equal(readConnector(s.expr.x).id,t.id)
  assert.equal(s.expr.opacity,'// link("cam")\nlayer("'+t.id+'").opacity + link("'+s.id+'", "x")')
  assert.equal(s.expr.y,shape.expr.y)
  assert.deepEqual(s.k.opacity.map(k=>k.f),[136,151])
  const copy=planLayerPaste(clip,{p:empty(),frame:0})
  assert.equal(copy.copies[2].parent,'')
  assert.deepEqual(copy.copies[0].matteExt,[])
  assert.notEqual(copy.copies[0].id,s.id)
})
test('invalid assets or nested compositions reject all layers atomically',()=>{
  const p=empty()
  p.comps.box={layers:[]}
  p.layers=[layer(p,'null'),layer(p,'comp',0,{compId:'box'}),layer(p,'image',0,{asset:'lost'})]
  const clip=captureLayers({p,selected:p.layers[0].id,layerIds:p.layers.map(l=>l.id)})
  assert.throws(()=>planLayerPaste(clip,{p,frame:0}),/导入/)
  assert.throws(()=>planLayerPaste(clip,{p,frame:0,trail:[{id:'box'}]}),/循环/)
  assert.equal(p.layers.length,3)
})
test('automatic save clock uses one deadline and cancels obsolete work',()=>{
  let time=0,seq=0
  const queue=new Map(),log=[]
  const run=autoSaveClock(epoch=>log.push(epoch),{
    setTimeout(callback,ms){queue.set(++seq,{time:time+ms,callback});return seq},
    clearTimeout(token){queue.delete(token)}
  })
  run.start(1,60000);time=30000;run.start(1,60000)
  assert.equal(queue.size,1);assert.equal(queue.get(1).time,60000)
  run.start(2,120000);assert.equal(queue.size,1);assert.equal(queue.get(2).time,150000)
  run.cancel();assert.equal(queue.size,0)
  run.start(3,60000);queue.get(3).callback()
  assert.deepEqual(log,[3]);assert.deepEqual(autoOptions({minutes:0,enabled:'on'}),{minutes:5,enabled:false})
})
