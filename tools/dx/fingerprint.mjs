import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {shaderLibrary,protocolVersion} from '../../src/dx/shader-library.mjs'

// Also account for shader strings assembled dynamically by the application.
function fingerprint(files,prefix=''){
  const sum=createHash('sha256').update(prefix)
  for(const name of files)sum.update(name+'\0').update(fs.readFileSync(name)).update('\0')
  return sum.digest('hex')
}
const inputs=['tools/dx/package-lock.json','tools/dx/package.json','tools/gpu.ps1','tools/zig.ps1']
const shaders=fingerprint([...inputs,'tools/dx/compile.cpp','tools/dx/translate.mjs',
  'tools/dx/pack.mjs','native/gpu/display.hlsl','native/gpu/video.hlsl'],JSON.stringify([protocolVersion,...shaderLibrary()]))
const library=fingerprint(['native/gpu/renderer.cpp','native/gpu/avc.h'],shaders)
console.log(JSON.stringify({shaders,library,compiler:fingerprint(['tools/dx/compile.cpp','tools/zig.ps1'])}))
