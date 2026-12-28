import {ident} from './math.mjs'

function note(list,message){if(!list.includes(message))list.push(message)}
export function readGLTFRig(json,read,notes){
  if(!(json.skins?.length||json.animations?.length)||!json.nodes?.length)return null
  if(json.nodes.length>16000||json.skins?.length>4096||json.animations?.length>512)throw Error('模型骨骼或动作数量过多')
  const nodes=json.nodes.map(n=>({name:n.name,parent:-1,t:n.translation||[0,0,0],r:n.rotation||[0,0,0,1],s:n.scale||[1,1,1],matrix:n.matrix}))
  json.nodes.forEach((n,index)=>{
    for(const child of n.children||[]){
      if(!Number.isInteger(child)||!nodes[child]||nodes[child].parent!==-1)throw Error('骨骼层级引用无效')
      nodes[child].parent=index
    }
    if(n.skin!=null&&(!Number.isInteger(n.skin)||!json.skins?.[n.skin]))throw Error('GLTF 找不到对应蒙皮')
  })
  let totalJoints=0,budget=0
  const skins=(json.skins||[]).map(sk=>{
    const joints=sk.joints
    if(!Array.isArray(joints)||joints.length>4096||(totalJoints+=joints.length)>65536)throw Error('GLTF 关节数量过多')
    let inverse
    if(sk.inverseBindMatrices!=null){
      const acc=json.accessors?.[sk.inverseBindMatrices]
      if(acc?.type!=='MAT4'||acc.count<joints.length)throw Error('缺少关节的逆绑定矩阵')
      const a=read(sk.inverseBindMatrices)
      inverse=joints.map((_,i)=>Array.from(a.subarray(i*16,i*16+16)))
    }else inverse=joints.map(()=>ident())
    return {joints,inverse}
  })
  const clips=[]
  const cache=new Map()
  function data(i,type){
    if(json.accessors?.[i]?.type!==type)throw Error('动作轨道格式不正确')
    if(!cache.has(i)){
      const a=read(i)
      if((budget+=a.length)>20000000)throw Error('动作数据过多，请拆分导出')
      cache.set(i,a)
    }
    return cache.get(i)
  }
  for(const animation of json.animations||[]){
    if(!Array.isArray(animation.channels)||animation.channels.length>48000)throw Error('GLTF 动作轨道数量无效')
    const channels=[]
    let duration=0,start=Infinity
    for(const c of animation.channels){
      const {node,path}=c.target||{}
      const axis=({translation:'t',rotation:'r',scale:'s'})[path]
      if(!axis||node==null){note(notes,'已略过表情或非骨骼轨道');continue}
      if(!Number.isInteger(node)||!nodes[node])throw Error('动作使用了无效的骨骼编号')
      const sm=animation.samplers?.[c.sampler]
      if(!sm)throw Error('GLTF 动作采样器不存在')
      const mode=sm.interpolation||'LINEAR'
      if(!['LINEAR','STEP','CUBICSPLINE'].includes(mode))throw Error('GLTF 动作曲线类型无效')
      const times=data(sm.input,'SCALAR'),size=axis==='r'?4:3,values=data(sm.output,size===4?'VEC4':'VEC3')
      if(!times.length||times.length*size*(mode==='CUBICSPLINE'?3:1)!==values.length)throw Error('动作曲线采样数量不匹配')
      for(let i=0;i<times.length;i++)if(times[i]<0||i&&times[i]<=times[i-1])throw Error('动作轨道时间必须严格递增')
      duration=Math.max(duration,times[times.length-1]);start=Math.min(start,times[0])
      channels.push({node,path:axis,times,values,mode})
    }
    if(channels.length){
      // Blender often starts a take at frame 1. Preserve channel offsets and
      // trim only the common lead, including for samplers shared by clips.
      duration-=start
      if(Math.abs(duration-Math.round(duration))<1e-6)duration=Math.round(duration)
      clips.push({name:String(animation.name||'动作 '+(clips.length+1)).slice(0,160),start,duration,channels})
    }
  }
  return skins.length||clips.length?{nodes,skins,clips}:null
}
export function bindGLTFPart(part,rig,node,skin,attr,p,n,read,notes){
  Object.assign(part,{bindP:p,bindN:n,node,skin:null,influences:0})
  if(skin==null)return
  if(!rig.skins[skin]||attr.JOINTS_0==null||attr.WEIGHTS_0==null)throw Error('缺少骨骼蒙皮的关节或权重')
  const count=p.length/3,stride=attr.JOINTS_1==null?4:8
  if(attr.JOINTS_2!=null)note(notes,'每个顶点最多保留 8 个骨骼影响')
  part.joints=new Uint16Array(count*stride)
  part.weights=new Float32Array(count*stride)
  part.influences=stride
  part.skin=skin
  for(let j=0;j<stride/4;j++){
    const ids=read(attr['JOINTS_'+j]),w=read(attr['WEIGHTS_'+j])
    if(ids.length!==count*4||w.length!==ids.length)throw Error('GLTF 蒙皮权重格式不正确')
    for(let k=0;k<ids.length;k++){
      const at=(k>>2)*stride+4*j+(k&3)
      if(!Number.isInteger(ids[k])||ids[k]<0||ids[k]>65535)throw Error('蒙皮的关节编号无效')
      part.joints[at]=ids[k];part.weights[at]=w[k]
    }
  }
}
