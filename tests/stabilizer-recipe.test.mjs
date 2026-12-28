import test from 'node:test'
import assert from 'node:assert/strict'
import {motionRecipe,savedMotion,stabOptions,editStabilizer} from '../src/stabilizer-recipe.mjs'
import {buildStabilizer} from '../src/tracking.mjs'
import {empty,layer} from '../src/project.mjs'
const p=empty(),source=layer(p,'video',7),n=95,start=11,end=start+n-1
const data={start,end,cacheKey:'key',analysisSize:{w:400,h:225},stats:{avgPoints:120,avgInliers:80,step:1,solveError:.79},
  samples:Array.from({length:n},(_,i)=>({f:i+start,tx:Math.cos(i)*12,ty:Math.sin(i)*6,s:1+Math.sin(i)*.032,rot:Math.cos(i)*.041,valid:true,cut:i===45,
    H:[1,.02,.005*i,.015,1,-.013,0,0,1],field:Array.from({length:70},(_,j)=>.004*Math.cos(i+j))}))}
const recipe=motionRecipe(data,{method:'subspace',refIndex:14,result:'noMotion',maxScale:214,exclude:[[0,.5,1,.7]]},source,source.origin)
test('Editable stabilizer retains finite motion data but no media, including cuts and local warp',()=>{
  const copy=JSON.parse(JSON.stringify(recipe))
  const stored=savedMotion(copy,'key',p,start,end)
  assert.deepEqual(stored.cuts,[45])
  assert.equal(stored.samples.length,n)
  assert.deepEqual(copy.settings.exclude,[[0,.5,1,.7]])
  assert.equal(copy.settings.maxScale,214)
  assert.ok(copy.series.length<=n*480)
  const options={method:'subspace',strength:85,result:'smooth'}
  const original=buildStabilizer(data.samples,options,p),reused=buildStabilizer(stored.samples,options,p)
  for(let i=0;i<n;i++){
    const a=original.keys[i],b=reused.keys[i]
    assert.ok(Math.hypot(a.tx-b.tx,a.ty-b.ty)<.0001)
    if(a.map)assert.ok(a.map.every((v,j)=>Math.abs(b.map[j]-v)<.00001))
  }
})
test('Invalid data or stale sources require a new analysis',()=>{
  for(const bad of [null,{series:'whatever'},{w:10**9},{h:-5},{series:'x'.repeat(1300000)},{stats:null}]){
    assert.equal(savedMotion({...recipe,...(bad||{signature:''})},'key',p,start,end),null)
  }
  assert.equal(savedMotion(recipe,'other',p,start,end),null)
  assert.equal(savedMotion(recipe,'key',p,start+1,end+1),null)
  assert.deepEqual(stabOptions({exclude:[undefined,[0,1,2,3],{}]}).exclude,[])
})
test('A moved stabilizer references its original video on adjustment layers',()=>{
  const adj=layer(p,'adjust',24,{end:120})
  const fx={type:'stabilizer',analysis:recipe,id:'effect'}
  const doc={...p,layers:[adj,source]},edit=editStabilizer(doc,adj,fx)
  assert.equal(edit.from,start+17)
  assert.equal(edit.layerId,source.id)
  assert.equal(edit.hostId,adj.id)
  assert.equal(editStabilizer(p,adj,fx),null)
})

