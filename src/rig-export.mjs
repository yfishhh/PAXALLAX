import {localPose,trs} from './rig.mjs'
import {evaluate} from './keyframes.mjs'
import {dot,cross,ident} from './math.mjs'

const normalize=q=>{const len=Math.hypot(...q)||1;return q.map(v=>v/len)}
function rotation(a,b,c){
  const [xx,yx,zx]=a,[xy,yy,zy]=b,[xz,yz,zz]=c
  const trace=xx+yy+zz
  if(trace>0)return normalize([zy-yz,xz-zx,yx-xy,1+trace])
  if(xx>yy&&xx>zz)return normalize([1+xx-yy-zz,xy+yx,xz+zx,zy-yz])
  if(yy>zz)return normalize([xy+yx,1+yy-xx-zz,yz+zy,xz-zx])
  return normalize([xz+zx,yz+zy,1+zz-xx-yy,yx-xy])
}
export function splitTransform(m,name){
  const axes=[0,4,8].map(i=>m.slice(i,i+3)),s=axes.map(a=>Math.hypot(...a))
  if(s.some(x=>!Number.isFinite(x)||x<1e-10))throw Error('「'+name+'」含零缩放，无法导出动作。请调整缩放。')
  if(dot(axes[0],cross(axes[1],axes[2]))<0)s[0]*=-1
  const [a,b,c]=axes.map((v,i)=>v.map(x=>x/s[i]))
  if(Math.max(Math.abs(dot(a,b)),Math.abs(dot(a,c)),Math.abs(dot(b,c)))>.0003)throw Error('「'+name+'」含局部剪切变形。请先应用非等比缩放，或导出当前姿势。')
  return {translation:m.slice(12,15),rotation:rotation(a,b,c),scale:s}
}
const fields=['translation','rotation','scale']
const same=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<1e-7)
const isIdentity=m=>same(m,ident())
const tick=()=>new Promise(resolve=>setTimeout(resolve,0))

export async function writeRig(doc,append,source,{project:p,layer:l},progress){
  const {rig,parts}=source,{nodes,skins}=rig
  const first=Math.max(0,l.start),last=Math.min(p.frames,l.end),count=last-first
  if(count<1)throw Error('请将角色图层移到合成时长内。')
  if(count*nodes.length>4000000||count>36000)throw Error('动作过长，请裁剪角色图层后分段导出。')
  if(l.edits?.length||l.twist||l.taper||l.bend||l.subdiv)throw Error('已修改网格拓扑或形变。请复制图层并还原形体，再导出带蒙皮的动作。当前姿势可导出静态模型。')
  const layerIndex=p.layers.findIndex(q=>q.id===l.id)+1
  const attr=(data,type,n,bounds,target)=>{
    const spec={type,componentType:data instanceof Uint16Array?5123:5126,count:data.length/n,
      bufferView:append(new Uint8Array(data.buffer,data.byteOffset,data.byteLength),target)}
    if(bounds){spec.min=[data[0]];spec.max=[data.at(-1)]}
    return doc.accessors.push(spec)-1
  }
  const roots=[]
  const base=nodes.map(n=>n.matrix||trs(n.t,n.r,n.s))
  doc.nodes=nodes.map((n,i)=>({name:n.name,...splitTransform(base[i],n.name)}))
  doc.scenes[0].nodes=roots
  for(const [i,n] of nodes.entries()){
    if(n.parent===-1)roots.push(i)
    else (doc.nodes[n.parent].children??=[]).push(i)
  }
  if(roots.length>1&&skins.length){
    const children=roots.slice()
    roots.length=0
    roots.push(doc.nodes.push({name:l.name+' · Root',children})-1)
  }
  const sourceName=rig.clips[l.rigClip??0]?.name
  const animation={name:(sourceName||l.name)+' · PAXALLAX',channels:[],samplers:[]}
  const times=Float32Array.from({length:count},(_,i)=>i/p.fps)
  const input=attr(times,'SCALAR',1,true),tracks=nodes.map(()=>({}))
  let size=0,time=performance.now()
  for(let f=first;f<last;f++){
    const pose=localPose(rig,{...evaluate(l,f,f,p,layerIndex),rigSeconds:(f-l.origin)/p.fps})
    for(let i=0;i<nodes.length;i++){
      const joint=doc.nodes[i],props=tracks[i],changed=!same(base[i],pose[i])
      if(!changed&&!props.used)continue
      const v=changed?splitTransform(pose[i],joint.name):joint
      // q and -q encode the same pose. Avoid flips in other GLB viewers.
      const prev=props.last||joint.rotation
      const rot=dot(v.rotation,prev)<0?v.rotation.map(x=>-x):v.rotation
      props.last=rot
      for(const path of fields){
        const val=path==='rotation'?rot:v[path],n=val.length
        if(!props[path]){
          if(same(joint[path],val))continue
          if((size+=count*n)>9600000)throw Error('骨骼轨道数据过大，请裁剪图层后分段导出。')
          const buf=props[path]=new Float32Array(count*n)
          for(let j=0;j<f-first;j++)buf.set(joint[path],j*n)
          props.used=true
        }
        props[path].set(val,(f-first)*n)
      }
    }
    if(performance.now()-time>70){progress(f-first,count,'motion');await tick();time=performance.now()}
  }
  if(!tracks.some(t=>t.used)){
    const i=rig.root>=0?rig.root:0
    tracks[i].rotation=Float32Array.from({length:4*count},(_,k)=>doc.nodes[i].rotation[k%4])
  }
  for(const [node,t] of tracks.entries()){
    for(const path of fields)if(t[path]){
      const n=path==='rotation'?4:3
      const sampler=animation.samplers.push({input,output:attr(t[path],'VEC'+n,n),interpolation:'LINEAR'})-1
      animation.channels.push({sampler,target:{node,path}})
    }
  }
  doc.animations=[animation]
  const rigid=new Map()
  if(skins.length)doc.skins=skins.map((sk,i)=>{
    const joints=sk.joints.slice(),inverse=sk.inverse.map(m=>Array.from(m))
    for(const part of parts){
      if(part.skin!==i||rigid.has(part))continue
      const n=part.influences
      for(let j=0;j<part.weights.length;j+=n)if(!part.weights[j]){
        // Keep rigid, unweighted vertices on their source node.
        let k=joints.findIndex((id,j)=>id===part.node&&isIdentity(inverse[j]))
        if(k<0){
          k=doc.nodes.push({name:nodes[part.node].name+' · Fixed'})-1
          ;(doc.nodes[part.node].children??=[]).push(k)
          inverse.push(ident());k=joints.push(k)-1
        }
        rigid.set(part,k);break
      }
    }
    return {joints,inverseBindMatrices:attr(new Float32Array(inverse.flat()),'MAT4',16)}
  })
  doc.meshes=[]
  const groups=new Map()
  return function bind(index,primitive,paint){
    const part=parts[index],{node,skin,joints,weights,influences:n}=part
    const key=skin==null?'n'+node:'s'+skin
    if(!groups.has(key)){
      const name=nodes[node].name,primitives=[]
      const mesh=doc.meshes.push({name,primitives})-1
      if(skin==null)doc.nodes[node].mesh=mesh
      else roots.push(doc.nodes.push({name,skin,mesh})-1)
      groups.set(key,primitives)
    }
    if(skin!=null){
      const count=paint?part.indices.length:part.bindP.length/3
      for(let k=0;k<n/4;k++){
        const j=new Uint16Array(count*4),w=new Float32Array(j.length)
        for(let a=0;a<count;a++){
          const offset=(paint?part.indices[a]:a)*n
          if(!weights[offset]){
            if(!k){j[4*a]=rigid.get(part);w[4*a]=1}
            continue
          }
          for(let b=0;b<4;b++){
            const src=offset+4*k+b
            w[a*4+b]=weights[src];j[a*4+b]=weights[src]?joints[src]:0
          }
        }
        primitive.attributes['JOINTS_'+k]=attr(j,'VEC4',4,false,34962)
        primitive.attributes['WEIGHTS_'+k]=attr(w,'VEC4',4,false,34962)
      }
    }
    groups.get(key).push(primitive)
  }
}

