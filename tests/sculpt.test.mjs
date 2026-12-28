import {test} from 'node:test'
import assert from 'node:assert/strict'
import {modelGeometry} from '../src/model-geometry.mjs'
import {coplanar,pickMesh,vertex} from '../src/mesh-pick.mjs'
import {primitiveKinds,parseOBJ} from '../src/models.mjs'
import {dimensionsFor} from '../src/model-primitives.mjs'
import {empty,layer,sceneAt,normalize} from '../src/project.mjs'

test('ray selects just the visible cap and extrusion adds four walls without changing source',()=>{
  const p=empty(),l=layer(p,'model',0,{w:100,h:160,d:320})
  p.layers.push(l)
  const cache=new Map(),info=sceneAt(p,0).info(l)
  const a=modelGeometry(l,null,cache)
  assert.equal(modelGeometry(l,null,cache),a)
  const hit=pickMesh(a,p,info,969,544)
  assert.ok(Math.abs(hit.local[2]+160)<1e-6)
  const faces=coplanar(a.model.parts[0],hit.face)
  assert.deepEqual(faces.sort(),[0,1])
  assert.equal(pickMesh(a,p,info,1060,602),null)
  l.edits.push({kind:'extrude',part:0,amount:80,inset:34,faces})
  const b=modelGeometry(l,null,cache)
  assert.equal(b.triangles,20)
  assert.ok(Math.abs(pickMesh(b,p,info,960,540).local[2]+240)<1e-6)
  assert.equal(a.bounds.min[2],-160)
  assert.equal(b.bounds.min[2],-240)
  const restored=modelGeometry(normalize(JSON.parse(JSON.stringify(p))).layers[0])
  assert.deepEqual(b.model.parts[0].positions,restored.model.parts[0].positions)
})
test('welded vertex edits move across UV seams and maintain adjacency',()=>{
  const p=empty(),l=layer(p,'model')
  l.edits=[{part:0,kind:'vertex',vertex:0,delta:[40,0,-16]}]
  const a=modelGeometry(l),part=a.model.parts[0]
  const moved=Array.from({length:a.vertices},(_,i)=>vertex(part,i)).filter(p=>p[0]===-170&&p[2]===-226)
  assert.equal(moved.length,3)
})
test('12 primitive families, rounded edges, subdivision and nonlinear deformation have finite positions and normals',()=>{
  for(const modelKind of primitiveKinds){
    const l=layer(empty(),'model',0,{modelKind,...dimensionsFor(modelKind),twist:155,bend:-55,taper:-56,subdiv:1})
    const g=modelGeometry(l),part=g.model.parts[0]
    assert.ok(part.positions.every(Number.isFinite),modelKind)
    assert.ok(part.normals.every(Number.isFinite),modelKind)
    assert.ok(part.indices.every(i=>i<g.vertices),modelKind)
    assert.ok(g.triangles>4)
  }
})
test('imported model uses dimensions for ray tests, source buffers stay immutable',()=>{
  const source=parseOBJ('v 0 0 0\nv 1 0 0\nv 1 1 0\nf 1 2 3')
  const p=empty(),l=layer(p,'model',0,{modelKind:'mesh',w:400,h:300,d:1})
  p.layers=[l]
  const original=source.parts[0].positions.slice(),info=sceneAt(p,0).info(l)
  const g=modelGeometry(l,source)
  assert.ok(pickMesh(g,p,info,1090,540))
  assert.equal(pickMesh(g,p,info,788,540),null)
  l.edits=[{part:0,kind:'extrude',faces:[0],inset:0,amount:30}]
  const next=modelGeometry(l,source)
  assert.equal(next.triangles,7)
  assert.deepEqual(source.parts[0].positions,original)
})
test('bad edit indices, nonfinite material values and malformed profiles cannot enter the renderer',()=>{
  const p=empty(),l=layer(p,'model')
  p.layers=[l]
  l.materials={0:{roughness:Infinity,fill:'bad'}};l.edits=[{kind:'extrude',part:0,faces:[-1],amount:2,inset:0}]
  assert.throws(()=>normalize(p),/顶点/)
  l.edits=[];l.profile=[[1,.1],[0,.2]]
  assert.throws(()=>normalize(p),/轮廓/)
  delete l.profile
  assert.deepEqual(normalize(p).layers[0].materials[0],{})
})
