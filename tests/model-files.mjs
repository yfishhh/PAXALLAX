import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
export const obj=`mtllib satin.mtl
v -2 -1 0 1 1 1
v 2 -1 0 0.7 0.5 1
v 2 1 0 1 1 1
v -2 1 0 0.8 0.8 0.9
vt 0 0
vt 1 0
vt 1 1
vt 0 1
usemtl Copper
f 1/1 2/2 3/3
usemtl Moon
f 1/1 3/3 4/4
`
export const mtl=`newmtl Copper
Kd 1.0 0.56 0.38
Pm 0.67
Pr 0.25
map_Kd model-tex.png
newmtl Moon
Kd 0.6 0.7 0.9
Ke 0.2 0.5 1
`
export function gltfFiles(){
  const data=fs.readFileSync('tests/fixtures/model-quad.glb')
  const size=data.readUInt32LE(12)
  const json=JSON.parse(data.subarray(20,20+size).toString('utf8'))
  json.buffers[0].uri='mesh%201.bin'
  json.images=[{uri:'model-tex.png'}]
  return {gltf:JSON.stringify(json),bin:data.subarray(28+size)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const dir='build/testapp/'
  const {gltf,bin}=gltfFiles()
  for(const [name,value] of [['satin.obj',obj],['satin.mtl',mtl],['tiles.gltf',gltf],['mesh 1.bin',bin]])fs.writeFileSync(dir+name,value)
  fs.copyFileSync('tests/fixtures/model-tex.png',dir+'model-tex.png')
}
