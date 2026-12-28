import test from 'node:test'
import assert from 'node:assert/strict'
import {primitiveMesh,primitiveKinds,parseOBJ,parseGLTF,parseGLB,parseModel,modelKinds,measureBounds} from '../src/models.mjs'
import {normalize,layer,empty} from '../src/project.mjs'

const near=(a,b,eps=1e-3)=>assert.ok(Math.abs(a-b)<=eps,`${a} !~ ${b}`)

test('all primitives produce valid indexed geometry with unit normals and expected bounds',()=>{
  const dims={w:200,h:120,d:80}
  for(const kind of primitiveKinds){
    const mesh=primitiveMesh(kind,{...dims,seg:16,rings:16})
    const part=mesh.parts[0]
    assert.ok(part.positions.length>0,kind)
    assert.equal(part.normals.length,part.positions.length,kind)
    assert.equal(part.uvs.length/2,part.positions.length/3,kind)
    assert.equal(part.indices.length%3,0,kind)
    const vc=part.positions.length/3
    for(const i of part.indices)assert.ok(i<vc,kind+' index in range')
    for(let i=0;i<part.normals.length;i+=3){
      const len=Math.hypot(part.normals[i],part.normals[i+1],part.normals[i+2])
      near(len,1,1e-4)
    }
    if(kind!=='plane'){near(mesh.bounds.w,200);near(mesh.bounds.h,120);near(mesh.bounds.d,80)}
    else{near(mesh.bounds.w,200);near(mesh.bounds.h,120);near(mesh.bounds.d,0)}
  }
})

test('cube has 6 faces and 12 triangles; sphere and torus follow segment counts',()=>{
  const cube=primitiveMesh('cube',{w:100,h:100,d:100})
  assert.equal(cube.parts[0].positions.length/3,24)
  assert.equal(cube.parts[0].indices.length,36)
  const sphere=primitiveMesh('sphere',{w:100,h:100,d:100,seg:12,rings:8})
  assert.equal(sphere.parts[0].indices.length,12*8*6)
  const torus=primitiveMesh('torus',{w:200,h:100,d:40,seg:12,rings:8})
  assert.equal(torus.parts[0].indices.length,12*8*6)
})

test('OBJ parser handles polygons, negative indices, UV flip and missing normals',()=>{
  const obj=[
    'v -1 -1 0','v 1 -1 0','v 1 1 0','v -1 1 0',
    'vt 0 0','vt 1 0','vt 1 1','vt 0 1',
    'f 1/1 2/2 3/3 4/4',
    'f -4/1 -2/3 -3/4'
  ].join('\n')
  const m=parseOBJ(obj)
  assert.equal(m.format,'obj')
  assert.equal(m.parts.length,1)
  assert.equal(m.triCount,3)
  assert.equal(m.parts[0].normals.length/3,m.parts[0].positions.length/3)
  const max=Math.max(m.bounds.w,m.bounds.h,m.bounds.d)
  near(max,640,1e-3)
  near(m.bounds.w,640,1e-3)
  near(m.bounds.h,640,1e-3)
  const b=measureBounds(m.parts)
  near(b.cx,0);near(b.cy,0);near(b.cz,0)
  const part=m.parts[0]
  const uv0=[part.uvs[0],part.uvs[1]]
  assert.deepEqual(uv0.map(v=>Math.round(v*100)/100),[0,1])
  assert.throws(()=>parseOBJ('v 0 0 0\nf 1 2 3'),/OBJ/)
  assert.throws(()=>parseOBJ('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 9'),/不存在的顶点/)
})

function makeGLTF(){
  const positions=new Float32Array([0,0,0, 1,0,0, 0,1,0])
  const indices=new Uint16Array([0,1,2])
  const png=new Uint8Array([137,80,78,71,13,10,26,10])
  const parts=[new Uint8Array(positions.buffer),new Uint8Array(indices.buffer),png]
  const offsets=[];let off=0
  for(const p of parts){offsets.push(off);off+=p.length;if(off%4)off+=4-(off%4)}
  const bin=new Uint8Array(off)
  parts.forEach((p,i)=>bin.set(p,offsets[i]))
  const json={
    asset:{version:'2.0'},
    scene:0,
    scenes:[{nodes:[0]}],
    nodes:[{mesh:0,translation:[2,0,0],scale:[2,2,2]}],
    meshes:[{primitives:[{attributes:{POSITION:0},indices:1,material:0}]}],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5123,count:3,type:'SCALAR'}
    ],
    bufferViews:[
      {buffer:0,byteOffset:offsets[0],byteLength:36},
      {buffer:0,byteOffset:offsets[1],byteLength:6},
      {buffer:0,byteOffset:offsets[2],byteLength:png.length}
    ],
    buffers:[{byteLength:bin.length}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[1,.5,.25,1],baseColorTexture:{index:0}}}],
    textures:[{source:0}],
    images:[{bufferView:2,mimeType:'image/png'}]
  }
  return {json,bin}
}
function makeGLB(){
  const {json,bin}=makeGLTF()
  let js=Buffer.from(JSON.stringify(json),'utf8')
  while(js.length%4)js=Buffer.concat([js,Buffer.from(' ')])
  let bs=Buffer.from(bin)
  while(bs.length%4)bs=Buffer.concat([bs,Buffer.from([0])])
  const total=12+8+js.length+8+bs.length
  const out=Buffer.alloc(total)
  out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(total,8)
  out.writeUInt32LE(js.length,12);out.writeUInt32LE(0x4e4f534a,16);js.copy(out,20)
  const b=20+js.length
  out.writeUInt32LE(bs.length,b);out.writeUInt32LE(0x004e4942,b+4);bs.copy(out,b+8)
  return new Uint8Array(out)
}

test('GLTF parser applies node transforms, materials and embedded texture bytes',()=>{
  const {json,bin}=makeGLTF()
  const withData=JSON.parse(JSON.stringify(json))
  withData.buffers[0].uri='data:application/octet-stream;base64,'+Buffer.from(bin).toString('base64')
  const m=parseGLTF(withData)
  assert.equal(m.format,'gltf')
  assert.equal(m.triCount,1)
  assert.ok(m.vertexCount>=3)
  assert.equal(m.notes.length,0)
  const part=m.parts[0]
  assert.deepEqual(part.material.color,[1,.5,.25,1])
  assert.ok(part.material.textureKey&&m.textures[part.material.textureKey].bytes.length>0)
  near(m.bounds.w,640,1e-3)
  assert.throws(()=>parseGLTF({asset:{version:'2.0'},buffers:[{uri:'external.bin',byteLength:4}],meshes:[]}),/外部文件/)
})

test('GLB parser reads binary chunks, external-free models and rejects broken headers',()=>{
  const glb=makeGLB()
  const m=parseGLB(glb)
  assert.equal(m.format,'glb')
  assert.equal(m.triCount,1)
  assert.ok(m.parts[0].material.textureKey)
  const viaName=parseModel(glb,'Cube.glb')
  assert.equal(viaName.format,'glb')
  const sniffed=parseModel(glb,'')
  assert.equal(sniffed.format,'glb')
  assert.throws(()=>parseGLB(new Uint8Array(12)),/GLB/)
  assert.throws(()=>parseModel(new Uint8Array([1,2,3]),'a.stl'),/仅支持/)
})

test('model layers get defaults, normalize validates assets and texture references',()=>{
  const p=empty()
  const m=layer(p,'model',0)
  assert.equal(m.type,'model')
  assert.equal(m.three,true)
  assert.equal(m.modelKind,'cube')
  assert.equal(m.d,420)
  assert.equal(m.textureAsset,'')
  assert.equal(m.texRepeatU,1)
  p.layers.push(m)
  p.assets.push({id:'tex1',name:'tex.png',type:'image'},{id:'mdl1',name:'a.obj',type:'model'})
  m.textureAsset='tex1'
  normalize(p)
  assert.equal(p.layers[0].textureAsset,'tex1')
  assert.equal(p.layers[0].three,true)
  m.textureAsset='auto'
  normalize(p)
  assert.equal(p.layers[0].textureAsset,'','auto invalid on primitives')
  m.textureAsset='missing'
  normalize(p)
  assert.equal(p.layers[0].textureAsset,'')
  m.modelKind='mesh';m.asset='mdl1';m.textureAsset='auto'
  m.texRepeatU=.01;m.texRotate=45
  normalize(p)
  assert.equal(p.layers[0].modelKind,'mesh')
  assert.equal(p.layers[0].texRepeatU,.05)
  assert.equal(p.layers[0].texRotate,45)
  const bad=empty();bad.layers.push(layer(bad,'model',0,{modelKind:'mesh',asset:'none'}))
  assert.throws(()=>normalize(bad),/模型素材/)
})
