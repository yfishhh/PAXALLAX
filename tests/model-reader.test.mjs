import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {readModelFiles,companionName} from '../src/model-loader.mjs'
import {mtl,obj,gltfFiles} from './model-files.mjs'
import {modelGeometry} from '../src/model-geometry.mjs'
import {sameTopology} from '../src/model-spec.mjs'
import {empty,layer} from '../src/project.mjs'
test('OBJ partitions, vertex colors, Kd/Pr/Pm, Ke and relative image references',async()=>{
  const r=await readModelFiles(Buffer.from(obj),'satin.obj',async name=>name==='satin.mtl'?Buffer.from(mtl):readFileSync('tests/fixtures/'+name))
  assert.equal(r.parts.length,2)
  assert.equal(r.parts[0].material.name,'Copper')
  assert.equal(r.parts[0].material.metallic,67)
  assert.equal(r.parts[0].material.roughness,25)
  assert.equal(r.parts[0].material.textureKey,'ext0')
  assert.equal(r.parts[1].material.emission,100)
  assert.equal(r.parts[1].colors.length,12)
  assert.equal(r.triCount,2)
})
test('glTF reads a relative .bin and texture including percent-encoded filenames',async()=>{
  const {gltf,bin}=gltfFiles()
  const names=[]
  const r=await readModelFiles(Buffer.from(gltf),'scene.gltf',async name=>{names.push(name);return name==='mesh 1.bin'?bin:readFileSync('tests/fixtures/'+name)})
  assert.equal(r.triCount,2)
  assert.deepEqual(names,['mesh 1.bin','model-tex.png'])
  assert.equal(r.textures.t0.mime,'image/png')
})
test('Companion file limits and relative paths',()=>{
  assert.equal(companionName('./image%201.png'),'image 1.png')
  assert.equal(companionName('外墙.jpg','贴图/'),'贴图/外墙.jpg')
  for(const name of ['../dir/other.png','%2e%2e/bin.bin','C:/mesh.bin','//overlay.png','https://example.com/image.jpg','path/payload.exe','folder/$file.. /mat.mtl'])assert.equal(companionName(name),'')
})
test('Helix animation keeps the same vertex and triangle numbering',()=>{
  const l=layer(empty(),'model',0,{modelKind:'helix',turns:1.2,modelSeg:33,modelRings:18})
  const prior=modelGeometry(l).model
  l.turns=7.2
  const after=modelGeometry(l).model
  assert.ok(sameTopology(prior,after))
  l.modelSeg++
  assert.ok(!sameTopology(prior,modelGeometry(l).model))
})
