import {boneChannels,boneMatch,boneTrack,identityPose,solveRig,trs} from './rig.mjs'
import {ident,mul,inverse,round,dot,cross} from './math.mjs'
import {eulerFromMatrix} from './transform.mjs'
import {evaluate,value,putKey,LINEAR} from './keyframes.mjs'

export const channels=Object.keys(boneChannels)
export function poseJoint(s,l,rig){
  const ref=s.bonePick
  if(ref?.id===l.id&&rig?.nodes[ref.index]?.joint)return ref.index
  return rig?.root??-1
}
export const keyedBone=(l,i)=>channels.some(k=>l.k[boneTrack(i,k)]?.length)
export const rigEdits=l=>!!l.rigBaked||[...Object.keys(l),...Object.keys(l.k),...Object.keys(l.expr||{})].some(boneMatch)
export const skeletonId=rig=>rig?.bones.map(i=>[i,rig.nodes[i].name,rig.nodes[i].up])
export function boneRefs(l,i,f){
  return channels.map(k=>({id:l.id,prop:boneTrack(i,k),f}))
}
export function stampPose(l,i,f,pose=null){
  for(const k of channels){
    const prop=boneTrack(i,k)
    putKey(l,prop,f,pose?.[k]||value(l,prop,f))
  }
}
export function restoreBone(l,i){
  for(const k of channels){
    const p=boneTrack(i,k)
    delete l.k[p];delete l[p]
    if(l.expr)delete l.expr[p]
  }
  if(l.rigBaked){delete l.rigBaked[i];if(!Object.keys(l.rigBaked).length)delete l.rigBaked}
}
export function bakeJoint(l,p,rig,index){
  const node=rig.nodes[index]
  if(!node?.joint||l.rigBaked?.[index]||!rig.clips[l.rigClip])throw Error('请选择带原始动作的骨骼')
  const start=Math.max(0,l.start),end=Math.min(l.end,p.frames)
  if(end<=start||end-start>12000)throw Error('请先将角色图层裁剪到 12000 帧以内')
  const base=node.matrix||trs(node.t,node.r,node.s)
  const norm=(m,i)=>Math.hypot(m[4*i],m[4*i+1],m[4*i+2])
  const I=ident(),inv=inverse(base)
  if(Math.abs(dot(base.slice(0,3),cross(base.slice(4,7),base.slice(8,11))))<1e-10)throw Error('关节绑定姿势有零缩放，无法展开')
  const tracks={R:[],T:[],S:[]}
  let near=[0,0,0]
  for(let f=start;f<end;f++){
    const obj={...evaluate(l,f,f,p),rigSeconds:(f-l.origin)/p.fps}
    const {matrices:m}=solveRig(rig,obj)
    const parent=node.parent<0?rig.space:m[node.parent]
    const local=mul(inverse(parent),m[index])
    const rel=mul(inv,local)
    const t=[0,1,2].map(i=>(local[12+i]-base[12+i])*norm(parent,i))
    const s=[0,1,2].map(i=>norm(rel,i))
    if(s.some(a=>a<.0001)||dot(rel.slice(0,3),cross(rel.slice(4,7),rel.slice(8,11)))<0)throw Error('含镜像或零缩放的骨骼请使用增量打帧')
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)I[i*4+j]=rel[i*4+j]/s[i]
    if(Math.max(...[0,1,2].map(i=>Math.abs(dot(I.slice(i*4,i*4+3),I.slice((i+1)%3*4,(i+1)%3*4+3)))))>.001)throw Error('此关节含剪切变形，保留原动作并直接叠加关键帧即可')
    const r=eulerFromMatrix(I,near)
    near=r
    for(const [k,v] of Object.entries({R:r,T:t,S:s.map(a=>100*a)}))tracks[k].push({f,v:v.map(a=>round(a,5)),e:LINEAR})
  }
  restoreBone(l,index)
  ;(l.rigBaked??={})[index]=true
  for(const [k,keys] of Object.entries(tracks)){
    const prop=boneTrack(index,k)
    const first=keys[0].v
    if(keys.every(o=>o.v.every((v,j)=>Math.abs(v-first[j])<.0001))){
      if(k==='R'||first.some((v,j)=>Math.abs(v-identityPose(k)[j])>.0001))l.k[prop]=keys.slice(0,1)
    }else l.k[prop]=keys
  }
  return end-start
}
