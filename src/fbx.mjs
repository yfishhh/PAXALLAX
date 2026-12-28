// ufbx runs entirely in the cancellable model worker. It has no filesystem or
// network imports. Relative image requests go through the normal media broker.
import {finishRig} from './rig.mjs'
import {measureBounds} from './models.mjs'
import {clamp} from './math.mjs'

const decoder=new TextDecoder()
const sane=(x,v=0)=>Number.isFinite(x)?x:v
const unit=(x,v)=>clamp(sane(x,v),0,1)
const asBytes=v=>v instanceof Uint8Array?v:new Uint8Array(v)
export async function parseFBX(buffer,readImage,wasm){
  if(!wasm){
    const res=await fetch(new URL('fbx.wasm',self.location.href))
    if(!res.ok)throw Error('缺少 FBX 解析器，请保留完整的程序文件夹')
    wasm=await res.arrayBuffer()
  }
  let api
  const random_get=(p,n)=>{
    crypto.getRandomValues(new Uint8Array(api.memory.buffer,p,n))
    return 0
  }
  const {instance}=await WebAssembly.instantiate(wasm,{wasi_snapshot_preview1:{random_get}})
  api=instance.exports
  api._initialize?.()
  const src=asBytes(buffer)
  if(!src.length||src.length>268435456)throw Error('请使用 256 MB 之内的 FBX 文件')
  const addr=api.buffer(src.length)
  if(!addr)throw Error('没有足够的内存来解析此模型')
  new Uint8Array(api.memory.buffer,addr,src.length).set(src)
  const offset=api.record()
  // Calls that allocate may grow memory, invalidating previous typed views.
  let u,f
  const sync=()=>{
    u=new Uint32Array(api.memory.buffer,offset,64)
    f=new Float32Array(api.memory.buffer,offset,64)
  }
  const str=()=>decoder.decode(new Uint8Array(api.memory.buffer,u[0],Math.min(u[1],1024))).split('\0')[0].trim()
  const floats=(a,b)=>Array.from(f.subarray(a,b))
  const fail=msg=>{api.reason();sync();throw Error(msg+' '+str())}
  if(!api.decode(addr,src.length))fail('无法解码 FBX 结构。')
  sync()
  const [count,stacks,matCount,textureCount]=u
  const fps=f[4]
  if(!count||count>16000||stacks>512||matCount>8192||textureCount>8192)throw Error('FBX 节点、动作或材质过多，请分组导出')
  const nodes=[],parts=[],skins=[],clips=[],notes=new Set(),textures={},materialCache=new Map()
  const boneIds=new Set()
  let vertexCount=0,triCount=0,textureBytes=0
  async function loadTexture(i){
    if(i>=textureCount)return null
    const key='fbx'+i
    if(key in textures)return textures[key]?key:null
    api.texture(i)
    const name=str().replaceAll('\\','/'),leaf=name.split('/').at(-1)
    let data=null
    if(u[3]){
      textureBytes+=u[3]
      if(textureBytes>268435456)throw Error('FBX 内嵌贴图总量过大')
      const bytes=new Uint8Array(api.memory.buffer,u[2],u[3]).slice()
      const mime=bytes[0]===0xff?'image/jpeg':bytes[0]===0x42?'image/bmp':bytes[0]===82?'image/webp':'image/png'
      data={bytes,mime}
    }else if(leaf&&/\.(webp|bmp|avif|jpe?g|png)$/i.test(leaf)&&readImage){
      data=await readImage(name)
      if(!data&&name!==leaf)data=await readImage(leaf)
    }
    textures[key]=data
    if(!data)notes.add('找不到贴图 '+(leaf||i)+'，请在贴图面板重新选择')
    return data?key:null
  }
  async function material(i){
    if(i>=matCount)return {color:[1,1,1,1],textureKey:null}
    if(materialCache.has(i))return materialCache.get(i)
    api.material(i)
    const out={name:str(),linearFactor:true,color:floats(2,6).map(v=>unit(v,1)),roughness:unit(f[6],.52)*100,metallic:unit(f[7],0)*100}
    const maps=u.slice(8,12),em=floats(12,15),intensity=Math.max(...em)*sane(f[15],1)
    for(const [k,role] of ['textureKey','normalKey','emissiveKey','aoKey'].entries())out[role]=await loadTexture(maps[k])
    if(intensity>0){
      out.emission=clamp(intensity*100,0,400)
      out.emissionColor='#'+em.map(v=>Math.round(unit(v/Math.max(...em),0)**(1/2.2)*255).toString(16).padStart(2,'0')).join('')
    }else if(out.emissiveKey)out.emission=100
    materialCache.set(i,out)
    return out
  }
  let nClusters=0
  for(let i=0;i<count;i++){
    api.node(i)
    const node={name:str(),parent:u[2]|0,joint:!!u[3],t:floats(8,11),r:floats(11,15),s:floats(15,18)}
    nodes.push(node)
    const nParts=u[4],n=u[5],max=u[6],nf=u[7]
    if(n>4096||(nClusters+=n)>65536||nParts>4096||nf+triCount>2400000)throw Error('FBX 网格或骨架过大，请分开导出')
    if(max>8)notes.add('已保留每个顶点影响最大的 8 根骨骼')
    if(u[18])notes.add('已略过 FBX 表情形态键')
    if(u[19]>1)notes.add('同一个网格只使用第一组蒙皮')
    if(u[20])notes.add('双四元数蒙皮按线性混合计算')
    let skin=null
    if(n){
      const joints=[],inverse=[]
      for(let j=0;j<n;j++){
        api.cluster(i,j)
        const id=u[0]
        if(id>=count)throw Error('FBX 蒙皮缺少关节')
        joints.push(id);inverse.push(floats(1,17));boneIds.add(id)
      }
      skin=skins.push({joints,inverse})-1
    }
    for(let j=0;j<nParts;j++){
      const code=api.part(i,j)
      sync()
      if(code<0)fail('FBX 网格过大或缺少三角面。')
      if(!code)continue
      const [nVerts,nIndices,ptr,ip,bytes,mat,color]=u
      if((vertexCount+=nVerts)>800000||(triCount+=nIndices/3)>2400000||parts.length>=4096)throw Error('FBX 顶点或部件过多，请简化后导入')
      const indices=new Uint32Array(api.memory.buffer,ip,nIndices).slice()
      const stream=new Float32Array(api.memory.buffer,ptr,nVerts*bytes/4)
      const ids=new Uint16Array(api.memory.buffer,ptr,nVerts*bytes/2)
      const stride=n?(max>4?8:4):0
      const bindP=new Float32Array(nVerts*3),bindN=new Float32Array(nVerts*3),uvs=new Float32Array(nVerts*2)
      const colors=color?new Float32Array(nVerts*4):undefined
      const joints=n?new Uint16Array(nVerts*stride):null,weights=n?new Float32Array(nVerts*stride):null
      for(let v=0,t=0;v<nVerts;v++,t+=bytes/4){
        for(let k=0;k<3;k++){
          const a=stream[t+k]
          if(!Number.isFinite(a)||Math.abs(a)>1e12)throw Error('FBX 网格坐标无效')
          bindP[v*3+k]=a;bindN[v*3+k]=sane(stream[t+3+k])
        }
        uvs[v*2]=sane(stream[t+6]);uvs[v*2+1]=sane(stream[t+7])
        if(color)for(let k=0;k<4;k++)colors[v*4+k]=unit(stream[t+8+k],1)
        for(let k=0;k<stride;k++){
          joints[v*stride+k]=ids[t*2+24+k]
          weights[v*stride+k]=stream[t+16+k]
        }
      }
      parts.push({node:i,skin,bindP,bindN,joints,weights,influences:stride,uvs,indices,colors,material:await material(mat)})
    }
  }
  if(!parts.length)throw Error('没有三角网格。请把角色和动作一起导出为 FBX')
  for(const i of boneIds)nodes[i].joint=true
  let sampleCount=0
  for(let i=0;i<stacks;i++){
    const ok=api.clip(i)
    sync()
    if(!ok)fail('无法计算 FBX 动作。')
    const name=str().split('|').at(-1)||'动作 '+(i+1)
    const n=u[2],channels=[]
    let duration=f[3]>0?f[3]:Math.max(0,f[5])
    for(let c=0;c<n;c++)for(let k=0;k<3;k++){
      api.channel(c,k)
      const [node,m,ptr,step]=u
      if(!m)continue
      if((sampleCount+=m)>4000000||node>=count)throw Error('FBX 动作采样点过多或节点无效')
      const path='trs'[k],d=k===1?4:3
      const raw=new Float64Array(api.memory.buffer,ptr,m*step/8)
      const times=new Float64Array(m),values=new Float32Array(m*d)
      for(let v=0,t=0;v<m;v++,t+=step/8){
        times[v]=raw[t]
        if(!Number.isFinite(times[v])||v>0&&times[v]<times[v-1])throw Error('FBX 动作时间无效')
        for(let j=0;j<d;j++){
          const value=raw[t+j+1]
          if(!Number.isFinite(value)||Math.abs(value)>1e12)throw Error('FBX 动作包含无效数据')
          values[v*d+j]=value
        }
      }
      channels.push({node,path,times,values,mode:'LINEAR'})
    }
    if(channels.length)clips.push({name:name.slice(0,160),duration,channels})
  }
  const rig={nodes,skins,clips,fps}
  const bounds=finishRig(parts,rig,measureBounds)
  const usable=rig.bones.length||clips.length
  if(!usable)for(const part of parts)for(const key of ['bindP','bindN','joints','weights','skin','node','influences'])delete part[key]
  return {format:'fbx',parts,bounds,rig:usable?rig:null,notes:[...notes].slice(0,24),textures:Object.fromEntries(Object.entries(textures).filter(([k,v])=>!!v)),triCount,vertexCount}
}
