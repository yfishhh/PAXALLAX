import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultObserver,viewDefaults,observerProjection,zoomObserver,observerFor,gridMetrics} from '../src/views.mjs'
import {plansOf,snapshotPlan,openPlan,observerLens,arrangements} from '../src/view-plans.mjs'
import {empty,layer,normalize,sceneAt} from '../src/project.mjs'
import {pos} from '../src/math.mjs'

test('orthographic zoom fixes world coordinates under the cursor at every camera pole',()=>{
  const p=empty(),box=[731,406]
  for(const mode of ['front','back','left','right','top','bottom','custom2']){
    const c={...defaultObserver(mode),panX:167,panY:31,panZ:-398,ortho:true}
    const before=observerProjection(p,c,box),x=122,y=-88
    const after=observerProjection(p,zoomObserver(c,before,x,y,-220),box)
    const point=q=>pos(q.eye,x*q.units,y*q.units,q.ortho)
    const a=point(before),b=point(after)
    assert.ok(Math.hypot(...a.map((v,i)=>v-b[i]))<1e-6)
    assert.ok(after.units<before.units)
  }
})
test('view plans compose independent lenses, split and active pane without mutating the render camera',()=>{
  const p={...empty(),width:1080,height:1920},s={...viewDefaults(),p}
  Object.assign(s,openPlan(s,arrangements.at(-1)))
  s.observers={custom2:{...defaultObserver('custom2'),lens:85,panX:102,yaw:-51}}
  s.activeSlot=2;s.view='custom2';s.splitRatios={'4':[.62,.51]}
  const eyes=observerProjection(p,observerFor(s,s.view),[p.width,p.height])
  p.viewPlans=[snapshotPlan(s,'Saved')]
  s.observers.custom2.panX=312
  const stored=normalize(structuredClone(p)),next=openPlan(s,plansOf(stored)[0])
  assert.equal(next.observers.custom2.panX,102)
  assert.equal(next.activeSlot,2)
  assert.deepEqual(next.splitRatios['4'],[.62,.51])
  assert.equal(gridMetrics(next,[880,518]).x,.62)
  assert.equal(p.layers.length,0)
  const settings=observerLens({...s,...next})
  p.layers.push(layer(p,'camera',0,settings))
  const scene=sceneAt(p,0)
  assert.ok(Math.abs(scene.focal-eyes.focal)<.000001)
  assert.ok(scene.eye.every((v,i)=>Math.abs(v-eyes.eye[i])<1e-6))
  assert.deepEqual(plansOf({viewPlans:[{layout:'2h',name:'x',views:['camera','camera']},null]}),[])
})
