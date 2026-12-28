import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,layer,key,normalize,normalizeResponsive,canParent} from '../src/project.mjs'

function fixture(n){
  const p=empty()
  for(let i=0;i<n;i++){
    const l=layer(p,'shape',0,{id:'a'+i,parent:i?'a'+(i-1):''})
    key(l,'position',3,[i,5,6])
    key(l,'scale',7,11)
    p.layers.push(l)
  }
  return p
}

test('interactive validation gives the same project as synchronous validation, including children',async()=>{
  const p=fixture(144),child=fixture(45)
  p.comps={child}
  p.layers[13].parent='a30'
  p.layers[33].parent='absent'
  child.layers[12].parent='a26'
  const expected=normalize(structuredClone(p))
  let calls=0
  const actual=await normalizeResponsive(p,()=>true,async()=>{calls++},0,0)
  assert.deepEqual(actual,expected)
  assert.equal(actual.layers[13].parent,'')
  assert.equal(actual.layers[33].parent,'')
  assert.equal(actual.layers[30].parent,'a29')
  assert.equal(actual.comps.child.layers[12].parent,'')
  assert.ok(calls>=6)
})
test('cancellation after yielding leaves the remaining data untouched',async()=>{
  const p=fixture(120)
  p.layers.at(-1).name=null
  let resumed=0
  const result=await normalizeResponsive(p,()=>resumed<2,async()=>{resumed++},0,0)
  assert.equal(result,null)
  assert.equal(resumed,2)
  await assert.rejects(()=>normalizeResponsive(p),/图层属性/)
})
test('parent index preserves order-dependent repairs and disallows non-spatial ancestors',()=>{
  let seed=187
  const r=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed}
  for(let pass=0;pass<30;pass++){
    const p=fixture(54)
    for(const l of p.layers){
      const n=r()%65
      l.parent=n<57?'a'+n:''
      if(r()%17===0)l.type='adjust'
    }
    const slow=structuredClone(p)
    for(const l of slow.layers)if(!canParent(slow,l,l.parent))l.parent=''
    assert.deepEqual(normalize(p).layers.map(l=>l.parent),slow.layers.map(l=>l.parent))
  }
})
test('keyframes near the end of a large single track are validated after yielding',async()=>{
  const p=fixture(1),l=p.layers[0]
  l.k.opacity=Array.from({length:8192},(_,i)=>({f:i,v:80,e:'hold'}))
  l.k.opacity.at(-1).f=1
  let parts=0
  await assert.rejects(()=>normalizeResponsive(p,()=>true,async()=>parts++,0,0),/关键帧/)
  assert.ok(parts>=4)
})
