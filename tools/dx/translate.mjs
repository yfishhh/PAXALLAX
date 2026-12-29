// Build-time only. Convert the very same equations used by the compatibility
// renderer into HLSL, with explicit bindings and a reflected constant layout.
import {shaderLibrary,libraryKey} from '../../src/dx/shader-library.mjs'
import {createRequire} from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
const dir=path.resolve(process.argv[2]||'build/gpu-tools')
const output=path.resolve(process.argv[3]||'build/gpu')
const cross=path.join(dir,'spirv-cross.exe')
const glslang=createRequire(import.meta.url)(path.join(dir,'node_modules/@webgpu/glslang'))()
fs.mkdirSync(output,{recursive:true})
function directives(source){
  const defines=new Set(),enabled=[true]
  return source.split(/\r?\n/).filter(line=>{
    const [op,flag]=line.trim().split(/\s+/)
    switch(op){
      case '#version':case 'precision':return false
      case '#define':defines.add(flag);return false
      case '#ifdef':case '#ifndef':enabled.push(enabled.at(-1)&&(defines.has(flag)===(op==='#ifdef')));return false
      case '#endif':enabled.pop();return false
      default:return enabled.at(-1)
    }
  }).join('\n')
}
function rewrite(source,vertex){
  let src=directives(source).replace(/\b(?:highp|mediump|lowp)\s+/g,'')
    .replaceAll('gl_VertexID','gl_VertexIndex').replaceAll('gl_InstanceID','gl_InstanceIndex')
    .replace(/gl_PointSize\s*=\s*1\.;/g,'')
    // The shadow array is allocated with exactly one mip. Specify it
    // explicitly so FXC can use a real dynamic loop for volumetric lights.
    .replace(/texture\(shadowAtlas,(vec3\([^;]+?\))\)\.r/g,'textureLod(shadowAtlas,$1,0.).r')
    // SM5 cannot dynamically address the left side of a local vector array.
    .replace('weights[k]+=w;', 'if(k==0)weights.x+=w;else if(k==1)weights.y+=w;else weights.z+=w;')
    .replace('sums[k]+=d*w;', 'if(k==0)sums[0]+=d*w;else if(k==1)sums[1]+=d*w;else sums[2]+=d*w;')
  const scalars=[],textures=[]
  src=src.replace(/\buniform\s+(\w+)\s+([\w\s,\[\]]+);/g,(_,type,names)=>{
    for(const raw of names.split(',')){
      const name=raw.trim()
      if(type.includes('sampler'))textures.push('layout(set=1,binding='+textures.length+') uniform '+type+' '+name+';')
      else scalars.push(type+' '+name+';')
    }
    return ''
  })
  const vary=/^(\s*)(flat\s+)?(out|in)\s+(\w+)\s+([\w,\s]+);/gm
  const names=[]
  for(const [,,,io,,list] of src.matchAll(vary)){
    if((io==='out')===vertex)names.push(...list.split(',').map(s=>s.trim()))
  }
  names.sort()
  src=src.replace(vary,(_,space,flat,io,type,list)=>space+list.split(',').map(raw=>{
    const name=raw.trim()
    const loc=(io==='out')===vertex?names.indexOf(name):0
    return 'layout(location='+loc+') '+(flat||'')+io+' '+type+' '+name+';'
  }).join('\n'))
  const block=scalars.length?'layout(std140,set=0,binding=0) uniform Constants {\n'+scalars.join('\n')+'\n};':''
  return ['#version 450',block,...textures,src].join('\n')
}
function cli(args){
  const result=spawnSync(cross,args,{encoding:'utf8',windowsHide:true,maxBuffer:4194304})
  if(result.error)throw result.error
  if(result.status)throw Error(result.stderr)
  return result.stdout
}
const library=shaderLibrary(),list=[]
const subset=process.argv.slice(4)
let failures=0
for(const [name,source] of library){
  if(subset.length&&!subset.includes(name))continue
  const vertex=source.includes('gl_Position'),base=path.join(output,name),spv=base+'.spv'
  const src=rewrite(source,vertex)
  try{
    fs.writeFileSync(base+'.glsl',src)
    const buffer=glslang.compileGLSL(src,vertex?'vertex':'fragment',false,'1.0')
    fs.writeFileSync(spv,buffer)
    const hlsl=cli([spv,'--hlsl','--shader-model','50','--hlsl-enable-compat',...(vertex?['--flip-vert-y','--fixup-clipspace']:[])])
    fs.writeFileSync(base+'.hlsl',hlsl.replaceAll('shadowFiltered.SampleCmp(', 'shadowFiltered.SampleCmpLevelZero('))
    const reflect=JSON.parse(cli([spv,'--reflect']))
    const block=reflect.ubos?.[0]
    const constants=block?reflect.types[block.type].members.map(m=>[m.name,m.offset/4,m.type,m.array?.[0]||0]):[]
    const samplers=(reflect.textures||[]).map(t=>[t.name,t.binding,t.type])
    if(samplers.length>16||samplers.some(([,slot])=>slot>=16))throw Error('Sampler limit')
    const inputs=vertex?(reflect.inputs||[]).map(i=>[i.location,i.type]):[]
    list.push({name,vertex,bytes:Math.ceil((block?.block_size||0)/16)*16,constants,samplers,inputs})
  }catch(e){console.error(name,e.message);failures++}
}
console.log('HLSL',list.length,'of',subset.length||library.size,'generated')
if(failures)process.exitCode=1
else if(!subset.length)fs.writeFileSync(path.join(output,'layout.json'),JSON.stringify({key:libraryKey(library),list}))
