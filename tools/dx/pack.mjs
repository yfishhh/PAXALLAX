import fs from 'node:fs'
import path from 'node:path'
import {protocolVersion} from '../../src/dx/shader-library.mjs'
const folder=path.resolve(process.argv[2]||'build/gpu')
const load=name=>fs.readFileSync(path.join(folder,name))
const manifest=JSON.parse(load('layout.json'))
manifest.version=protocolVersion
const desc=[]
const chunks=[]
let offset=0
for(const item of [...manifest.list,{name:'display',bytes:16,inputs:[],samplers:[['surface',0]]},
    {name:'video',bytes:0,inputs:[],samplers:[['luma',0],['chroma',1]]}]){
  const code=load(item.name+'.cso')
  if(code.subarray(0,4).toString()!=='DXBC')throw Error(item.name+' is not compiled')
  const slots=Math.max(0,...item.samplers.map(v=>v[1]+1))
  if(slots>16||item.inputs.length>8||item.bytes>65536)throw Error('Shader resource limit')
  const attrs=item.inputs.map(([i,t])=>{
    if(!/^vec[234]$/.test(t)||i>15)throw Error('Invalid vertex input')
    return '{'+i+','+t.at(-1)+'}'
  }).join(',')
  desc.push('{'+[offset,code.length,item.bytes,slots,item.vertex?1:0,item.inputs.length].join(',')+',{'+attrs+'}}')
  chunks.push(code);offset+=code.length
}
const quote=s=>JSON.stringify(s)
const hex=Buffer.concat(chunks).toString('hex').match(/.{1,200}/g)
const manifestSrc=JSON.stringify(manifest).match(/.{1,240}/g).map(quote).join('\n')
const header=[
  '// Generated during the build. Never accept shader bytecode from a project.',
  'static constexpr U packetVersion='+protocolVersion+';',
  'static constexpr ProgramInfo library[]={',desc.join(',\n'),'};',
  'static constexpr size_t programCount=sizeof(library)/sizeof(library[0])-2;',
  'static const char layoutJson[]=',manifestSrc,';',
  'alignas(16) static const char shaderBytes[]=',
  ...hex.map(s=>'"'+s.replace(/../g,'\\x$&')+'"'),';'
]
fs.writeFileSync(path.join(folder,'shaders.h'),header.join('\n'))
fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify(manifest))
console.log('Embedded',desc.length,'SM5 shaders /',offset,'bytes')
