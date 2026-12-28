import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {layer,empty,sceneAt,normalize,key,value} from '../src/project.mjs'
import {sub,dot,cross} from '../src/math.mjs'
import {parseGLB,primitiveKinds,primitiveMesh,parseOBJ} from '../src/models.mjs'
import {parseFBX} from '../src/fbx.mjs'
import {fractureWindow,setFractureKeys,stepFracture,fractureRows} from '../src/fracture-edit.mjs'
import {fractureSettings,fractureFields} from '../src/fracture-spec.mjs'
import {prepareFracture,moveFracture} from '../src/fracture.mjs'
import {modelView} from '../src/model-layout.mjs'
import {fractureCuts} from '../src/fracture-cuts.mjs'
import {modelGeometry} from '../src/model-geometry.mjs'
const mesh=(extra={})=>layer(empty(),'model',0,{breakOn:true,breakProgress:72,...extra})
const check=out=>{
  for(const p of out.model.parts){
    const n=p.positions.length/3
    assert.ok(p.indices.every(v=>v<n))
    assert.ok(p.positions.every(Number.isFinite)&&p.normals.every(Number.isFinite))
    assert.equal(p.normals.length,3*n)
    assert.equal(p.uvs.length,2*n)
    if(p.colors)assert.equal(p.colors.length,4*n)
  }
}
const near=(x,y,e=.0001)=>assert.ok(Math.abs(x-y)<e,x+' ≠ '+y)
// A closed shell has zero integrated outward area vector. Check every piece,
// including concave, hollow, bevelled meshes and texture seams, independently.
function closure(plan,kind){
  const sums=Array.from({length:plan.count},()=>[0,0,0,0,0])
  for(const [j,{indices:I,ranges}] of plan.parts.entries()){
    const {positions:P,normals:N}=plan.shape.parts[j]
    const at=i=>[P[3*i],P[3*i+1],P[3*i+2]]
    for(const {id,first,stop} of ranges)for(let i=first;i<stop;i+=3){
      const a=at(I[i]),b=at(I[i+1]),c=at(I[i+2]),g=cross(sub(b,a),sub(c,a)),q=sums[id]
      const sign=dot(g,N.subarray(I[i]*3,I[i]*3+3))<0?-1:1
      for(let k=0;k<3;k++)q[k]+=sign*g[k]
      q[3]+=Math.hypot(...g);q[4]+=sign*dot(a,g)/6
    }
  }
  for(const q of sums)assert.ok(q[3]>0&&Math.hypot(q[0],q[1],q[2])/q[3]<.00005,kind+' cut is open')
  return sums.reduce((a,q)=>a+q[4],0)
}
test('Fragments close correctly and retain volume through 128 cuts across all solid primitives',()=>{
  for(const modelKind of primitiveKinds){
    const base=modelGeometry(mesh({modelKind,breakOn:false,d:140,bevel:4}))
    const plan=prepareFracture(base,128,1)
    assert.equal(plan.count,128)
    if(modelKind==='plane')assert.equal(plan.parts.length,1)
    else closure(plan,modelKind)
    check(moveFracture(plan,base,fractureSettings(mesh()),'test'))
  }
  const base=modelGeometry(mesh({breakOn:false}))
  for(const seed of [1,2,48,99999])near(closure(prepareFracture(base,71,seed),'cube')/420**3,1,.000005)
})
test('Static topology and GPU attributes are reused, random access cannot change a cut, zero returns the exact input',()=>{
  const cache=new Map(),l=mesh({breakProgress:0})
  const base=modelGeometry(l,null,cache)
  assert.strictEqual(base,modelGeometry({...l,breakOn:false,breakProgress:55},null,cache))
  const draw=f=>modelGeometry({...l,breakProgress:f},null,cache)
  const a=draw(43),b=draw(88)
  assert.equal(a.fracture.moved,36)
  assert.strictEqual(a.intact,base)
  assert.strictEqual(b.intact,base)
  assert.strictEqual(b,draw(88))
  for(const [j,part] of b.model.parts.entries()){
    assert.strictEqual(part.indices,a.model.parts[j].indices)
    assert.strictEqual(part.uvs,a.model.parts[j].uvs)
    assert.notDeepEqual(part.positions,a.model.parts[j].positions)
  }
  assert.strictEqual(draw(0),base)
  assert.deepEqual(draw(43).model.parts,a.model.parts)
  const other=modelGeometry({...l,breakProgress:43,breakSeed:2},null,cache)
  assert.notDeepEqual(other.model.parts[0].positions,a.model.parts[0].positions)
  assert.deepEqual(draw(43).model.parts,a.model.parts)
})
test('A local impact keeps distant vertices fixed and can throw outwards or inwards',()=>{
  const l=mesh({breakMode:'local',breakRadius:16,breakZ:-210,breakX:76,breakProgress:100,breakSpin:0,breakGravity:0,breakLift:0})
  const base=modelGeometry({...l,breakOn:false}),plan=prepareFracture(base,36,1)
  const draw=v=>moveFracture(plan,base,fractureSettings({...l,...v}),'local')
  const a=draw({}),b=draw({breakPush:-100})
  assert.ok(a.fracture.moved>0&&a.fracture.moved<18)
  assert.equal(draw({breakRadius:0}).model,base.model)
  assert.equal(draw({breakZ:-9999}).model,base.model)
  const original=plan.shape.parts[0].positions
  let moved=0,still=0
  for(let i=2;i<original.length;i+=3){
    const z=a.model.parts[0].positions[i],inward=b.model.parts[0].positions[i]
    if(z===original[i]){still++;continue}
    moved++
    assert.ok(z<original[i]&&inward>original[i])
  }
  assert.ok(moved>0&&still>moved)
})
test('Imported OBJ, skinning in FBX and GLB, and dense surface partitions do not lose source data',async()=>{
  const obj=parseOBJ('v -1 -1 0 1 0 0\nv 1 -1 0 0 1 0\nv 1 1 0 0 0 1\nf 1 2 3')
  const triangle=modelGeometry(mesh({modelKind:'mesh'}),obj)
  assert.equal(triangle.fracture.count,36)
  check(triangle);assert.ok(triangle.model.parts[0].colors)
  const high=modelGeometry(mesh({modelKind:'sphere',modelSeg:128,modelRings:64,subdiv:1}))
  assert.equal(high.fracture.dense,true);assert.equal(high.triangles,high.intact.triangles);check(high)
  for(const ext of ['fbx','glb']){
    const buf=fs.readFileSync('tests/fixtures/Quartz.'+ext)
    const source=ext==='fbx'?await parseFBX(buf,null,fs.readFileSync('src/fbx.wasm')):parseGLB(buf)
    const a=mesh({modelKind:'mesh',rigClip:0,asset:'rig',rigSeconds:.2}),cache=new Map()
    const saved=source.parts[0].positions.slice()
    const pose=modelGeometry(a,source,cache)
    const next=modelGeometry({...a,rigSeconds:.79},source,cache)
    check(pose);check(next)
    assert.strictEqual(pose.model.parts[0].indices,next.model.parts[0].indices)
    assert.notDeepEqual(pose.model.parts.map(p=>p.positions),next.model.parts.map(p=>p.positions))
    assert.deepEqual(source.parts[0].positions,saved)
    assert.deepEqual(modelGeometry(a,source,cache).model.parts,pose.model.parts)
  }
})
test('Keyed XYZ, timing, gather and motion survive save/open and respect layer out points',()=>{
  const p={...empty(),fps:30,frames:180},l=mesh({id:'cuts',start:4,end:90})
  p.layers.push(l)
  const shape=fractureWindow(l,p,0,.8)
  assert.deepEqual([shape.a,shape.b],[4,28]);setFractureKeys(l,shape)
  assert.equal(fractureWindow(l,p,90,.8),null)
  assert.equal(fractureWindow(l,p,12,.8).conflicts,1)
  setFractureKeys(l,fractureWindow(l,p,28,.8,true))
  assert.equal(stepFracture(l,28,1),52)
  assert.equal(stepFracture(l,28,-1),4)
  assert.equal(fractureWindow(l,p,86,.8).b,89)
  key(l,'breakX',4,1);key(l,'breakZ',4,-20);key(l,'breakY',4,32);key(l,'breakCenter',28,[120,112,46])
  assert.deepEqual(l.k.breakCenter[0].v,[1,32,-20]);assert.ok(!l.k.breakX)
  for(const [prop,[,v,lo,hi]] of Object.entries(fractureFields)){
    if(['breakProgress','breakX','breakY','breakZ'].includes(prop))continue
    key(l,prop,4,v);key(l,prop,28,(hi+lo)/2)
  }
  const copy=normalize(JSON.parse(JSON.stringify(p))),item=copy.layers[0]
  assert.deepEqual(item.k,l.k)
  assert.equal(value(item,'breakProgress',52),0)
  assert.equal(value(item,'breakProgress',28),100)
  assert.ok(value(item,'breakProgress',40)<100)
  assert.ok(fractureRows(item).includes('breakCenter'))
  const data=modelGeometry(sceneAt(copy,14).map.get(l.id))
  assert.ok(data.fracture.moved>0)
  const old=structuredClone(p);delete old.layers[0].breakOn
  assert.equal(normalize(old).layers[0].breakOn,false)
  const bad=structuredClone(p);bad.layers[0].breakCount=Infinity
  assert.throws(()=>normalize(bad),/破碎/)
})

test('Keyed dimensions and deformations follow a stable cut through reverse seek, reopen and first-frame sampling',()=>{
  const p=empty(),l=mesh({id:'elastic',modelKind:'cylinder',breakCount:42})
  p.layers.push(l)
  for(const [prop,a,b] of [['w',320,700],['h',220,349],['bend',0,52],['twist',0,-64],['taper',23,-12]]){
    key(l,prop,0,a);key(l,prop,36,b)
  }
  const cache=new Map()
  const draw=(f,c=cache,doc=p)=>modelGeometry(modelView(doc,f,l.id).lookup(l.id),null,c)
  const first=draw(0),end=draw(36),mid=draw(17)
  for(const [i,part] of first.model.parts.entries()){
    assert.strictEqual(part.indices,end.model.parts[i].indices)
    assert.strictEqual(part.indices,mid.model.parts[i].indices)
    assert.strictEqual(part.uvs,mid.model.parts[i].uvs)
  }
  for(const d of [first,mid,end])check(d)
  const cut=mid.model.parts.at(-1)
  assert.ok(cut.fractureInterior)
  assert.notDeepEqual(cut.normals,end.model.parts.at(-1).normals)
  for(let j=0;j<cut.normals.length;j+=3)near(Math.hypot(...cut.normals.slice(j,j+3)),1,.0001)
  assert.deepEqual(draw(36).model.parts,end.model.parts)
  assert.deepEqual(draw(0).model.parts,first.model.parts)
  const again=normalize(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(draw(17,new Map(),again).model.parts,mid.model.parts)
})

test('Extreme coincident seams fall back deterministically without losing original triangles',()=>{
  const part=primitiveMesh('cube',{w:40,h:100,d:60}).parts[0]
  const repeated={...part,indices:new Uint32Array(Array.from({length:68},()=>Array.from(part.indices)).flat())}
  const plan=fractureCuts([repeated],19,33,100)
  assert.ok(plan.dense&&plan.complex)
  assert.equal(plan.parts[0].indices.length,repeated.indices.length)
  assert.equal(plan.parts.length,1)
  assert.deepEqual(plan,fractureCuts([repeated],19,33,100))
})

test('Isolated modeling preserves expressions, parent transforms and lighting without evaluating unrelated layers',()=>{
  const p=empty(),a=layer(p,'null',0,{id:'pivot',x:8,y:12,z:13,ry:15,three:true})
  const l=mesh({id:'one',parent:a.id,expr:{x:'index * 5'}})
  p.layers.push(layer(p,'shape'),a,mesh({id:'two'}),l,layer(p,'light',0,{id:'lamp'}),layer(p,'text'))
  key(a,'position',0,[150,600,0]);key(a,'position',33,[200,700,54])
  const original=JSON.stringify(p)
  const full=sceneAt(p,15),one=modelView(p,15,l.id)
  assert.deepEqual(one.candidates.map(t=>t.id),['one','lamp'])
  assert.deepEqual(one.order.map(t=>t.id),['one'])
  assert.equal(one.lookup('one').x,20)
  assert.deepEqual(one.world('one'),full.world('one'))
  assert.deepEqual(one.lookup(a.id),full.map.get(a.id))
  assert.deepEqual(modelView(p,15,null,null,false).candidates.map(t=>t.id),['two','one'])
  assert.equal(JSON.stringify(p),original)
})
