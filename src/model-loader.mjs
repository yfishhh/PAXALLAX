// The reader asks only for supported companion files relative to the chosen
// model. Both the host and this module reject absolute and parent paths.
import {parseOBJ,parseModel,parseGLTF} from './models.mjs'
import {parseFBX} from './fbx.mjs'
import {clamp} from './math.mjs'
const allowed=/\.(bin|mtl|png|webp|bmp|jpe?g|avif)$/i
export function companionName(input,folder=''){
  let path
  try{path=decodeURIComponent(String(input).trim().replace(/^["']|["']$/g,''))}catch{return ''}
  path=(folder+path.replaceAll('\\','/')).replace(/^(?:\.\/)+/,'')
  if(!path||path.length>540||!allowed.test(path)||path.split('/').some(k=>!k||k==='.'||k==='..'||/[:<>"|?*\x00-\x1f]|[. ]$/.test(k)))return ''
  return path
}
const mediaType=name=>/\.jpe?g$/i.test(name)?'image/jpeg':'image/'+name.split('.').pop().toLowerCase()
const text=bytes=>new TextDecoder().decode(bytes)
const scalar=(x,v=0)=>Number.isFinite(+x)?+x:v
export async function readModelFiles(buffer,name,read){
  const loaded=new Map()
  let size=buffer.byteLength
  async function fetchOne(original,dir=''){
    const file=companionName(original,dir)
    if(!file)return null
    if(loaded.has(file))return loaded.get(file)
    if(loaded.size>=160)throw Error('模型引用文件过多，请合并贴图或导出 GLB')
    const ab=await read(file)
    if(ab){
      size+=ab.byteLength
      if(size>384*1024*1024)throw Error('模型和外部资源总量超过 384 MB，请降低贴图尺寸')
    }
    const data=ab?{bytes:new Uint8Array(ab),mime:mediaType(file)}:null
    loaded.set(file,data)
    return data
  }
  if(/\.fbx$/i.test(name)){
    try{return await parseFBX(buffer,fetchOne)}
    catch(e){
      if(e instanceof WebAssembly.RuntimeError||e instanceof WebAssembly.CompileError)throw Error('无法运行 FBX 解析器。请检查模型大小和程序文件。'+e.message)
      throw e
    }
  }
  if(/\.gltf$/i.test(name)){
    let json
    try{json=JSON.parse(text(buffer))}catch{throw Error('GLTF 文件不是有效的 JSON')}
    const ext=new Map()
    for(const h of [...(json.buffers||[]),...(json.images||[])]){
      if(!h.uri||/^data:/i.test(h.uri))continue
      const data=await fetchOne(h.uri)
      if(data)ext.set(h.uri,data)
    }
    return parseGLTF(json,null,ext)
  }
  if(!/\.obj$/i.test(name))return parseModel(buffer,name)
  const source=text(buffer),materials=new Map(),textures={},notes=[],texCache=new Map()
  for(const match of source.matchAll(/^[ \t]*mtllib[ \t]+([^\r\n#]+)/gmi)){
    const file=companionName(match[1])
    const mtl=file&&/\.mtl$/i.test(file)&&await fetchOne(match[1])
    if(!mtl){notes.push('未找到 '+match[1].trim()+'，可在材质面板上色');continue}
    const dir=file.slice(0,file.lastIndexOf('/')+1)
    let mat=null
    for(const item of text(mtl.bytes).split(/\r?\n/)){
      const [key,...values]=item.split('#')[0].trim().split(/\s+/)
      if(!key||!values.length)continue
      const tag=key.toLowerCase(),v=values[0]
      if(tag==='newmtl'){
        const name=values.join(' ').slice(0,300)
        mat={name,color:[1,1,1,1],textureKey:null,texture:null,linearFactor:true}
        materials.set(name,mat)
        continue
      }
      if(!mat)continue
      if(tag==='kd')for(let i=0;i<3;i++)mat.color[i]=clamp(scalar(values[i],1),0,1)
      else if(tag==='d'||tag==='tr')mat.color[3]=clamp(tag==='tr'?1-scalar(v):scalar(v,1),0,1)
      else if(tag==='ns'&&mat.roughness==null)mat.roughness=clamp(100*Math.sqrt(2/(Math.max(0,scalar(v))+2)),3,100)
      else if(tag==='pr')mat.roughness=clamp(scalar(v),0,1)*100
      else if(tag==='pm')mat.metallic=clamp(scalar(v),0,1)*100
      else if(tag==='ke'&&values.length>=3){
        const rgb=values.slice(0,3).map(v=>Math.max(0,scalar(v))),max=Math.max(...rgb)
        if(max>0){
          mat.emission=Math.min(4,max)*100
          mat.emissionColor='#'+rgb.map(x=>Math.round((x/max)**(1/2.2)*255).toString(16).padStart(2,'0')).join('')
        }
      }else if(['map_kd','norm','map_kn','map_ke','map_ao'].includes(tag)){
        const filename=values.join(' ').replace(/^(?:-\w+\s+(?:(?:-?\d+(?:\.\d+)?\s+){1,3}|(?:on|off|[rgb])\s+))+/i,'')
        const path=companionName(filename,dir),data=await fetchOne(filename,dir)
        if(!data){notes.push('缺少贴图 '+filename);continue}
        if(!texCache.has(path)){
          const key='ext'+texCache.size
          textures[key]=data;texCache.set(path,key)
        }
        mat[({map_kd:'textureKey',map_ke:'emissiveKey',map_ao:'aoKey'})[tag]||'normalKey']=texCache.get(path)
        if(tag==='map_ke')mat.emission??=100
      }
    }
  }
  return parseOBJ(source,{materials,textures,notes:[...new Set(notes)].slice(0,24)})
}

