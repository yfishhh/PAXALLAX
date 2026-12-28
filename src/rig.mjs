// Node TRS and inverse-bind matrices stay in the author's (Y-up) space.
// Only the final deformed positions pass through the fixed composition mapping.
// Consequently animated bounds never cause the character to scale or recenter.
import {ident,clamp,mul,rotate,pos,translate,scale,chain} from './math.mjs'

export const boneChannels={R:'旋转',T:'位移',S:'缩放'}
export const boneTrack=(i,k)=>'j'+i+k
export const boneMatch=p=>typeof p==='string'&&/^j(0|[1-9]\d{0,4})([RTS])([xyz])?$/.exec(p)
export const identityPose=k=>k==='S'?[100,100,100]:[0,0,0]
export const rigDefaults=()=>({rigClip:0,rigRate:1,rigOffset:0,rigPlay:'once',rigWeight:100,rigInPlace:false})
const normQ=q=>{
  const mag=Math.hypot(...q)
  return mag>1e-12?q.map(v=>v/mag):[0,0,0,1]
}
export function trs(t,r,s){
  const [x,y,z,w]=normQ(r),xx=2*x*x,xy=2*x*y,xz=2*x*z,yy=2*y*y,yz=2*y*z,zz=2*z*z,wx=2*w*x,wy=2*w*y,wz=2*w*z
  return [(1-yy-zz)*s[0],(xy+wz)*s[0],(xz-wy)*s[0],0,
    (xy-wz)*s[1],(1-xx-zz)*s[1],(yz+wx)*s[1],0,
    (xz+wy)*s[2],(yz-wx)*s[2],(1-xx-yy)*s[2],0,...t,1]
}
function blend(a,b,u,quat){
  let x=1-u,y=u
  if(quat){
    const dot=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]
    if(Math.abs(dot)<.9995){
      const angle=Math.acos(Math.abs(dot)),den=Math.sin(angle)
      x=Math.sin((1-u)*angle)/den;y=Math.sin(u*angle)/den
    }
    if(dot<0)y*=-1
  }
  const out=a.map((v,i)=>x*v+y*b[i])
  return quat?normQ(out):out
}
export function rigSample(ch,seconds){
  const {times:t,values:v,mode,path}=ch,quat=path==='r',size=quat?4:3,cubic=mode==='CUBICSPLINE'
  const max=t.length-1
  let i=0,hi=max+1
  while(i<hi){const mid=(i+hi)>>1;if(t[mid]<=seconds+Math.max(1,Math.abs(seconds))*6e-8)i=mid+1;else hi=mid}
  i=Math.max(0,i-1)
  const ix=(cubic?i*3+1:i)*size
  const a=Array.from(v.subarray(ix,ix+size))
  if(i===max||seconds<=t[0]||mode==='STEP')return quat?normQ(a):a
  const dt=t[i+1]-t[i],u=clamp((seconds-t[i])/(dt||1),0,1)
  if(!cubic)return blend(a,v.subarray(ix+size,ix+size*2),u,quat)
  const u2=u*u,u3=u2*u
  const result=a.map((x,k)=>x*(2*u3-3*u2+1)+v[ix+size+k]*dt*(u3-2*u2+u)
    +v[ix+size*3+k]*(3*u2-2*u3)+v[ix+size*2+k]*dt*(u3-u2))
  return quat?normQ(result):result
}
export function clipTime(l,duration){
  if(!(duration>0))return 0
  const rate=l.rigRate??1
  const seconds=(l.rigSeconds||0)*rate+(l.rigOffset||0)+(rate<0?duration:0)
  if(l.rigPlay==='loop'){
    const f=seconds-duration*Math.floor(seconds/duration)
    return rate<0&&Math.abs(f)<1e-8?duration:f
  }
  if(l.rigPlay==='pingpong')return duration-Math.abs(duration-(seconds-duration*2*Math.floor(seconds/(duration*2))))
  return clamp(seconds,0,duration)
}
const motionRoot=n=>/(?:hips?|pelvis|root|腰|下半身|骨盆|センター)(?:[.\d_ ]+)?$/i.test(n.name)
const finite=(v,size)=>v&&v.length===size&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e12)
export function prepareRig(rig){
  if(!rig.nodes.length||rig.nodes.length>16000)throw Error('模型节点过多或骨架为空')
  const {nodes,skins,clips}=rig
  const mark=[],order=[]
  const add=(i,depth)=>{
    if(!Number.isInteger(i)||!nodes[i]||depth>256||mark[i]===1)throw Error('骨骼父子关系无效')
    if(mark[i]===2)return
    mark[i]=1
    const n=nodes[i]
    n.name=String(n.name||'节点 '+(i+1)).slice(0,160)
    if(n.matrix?!finite(n.matrix,16):!finite(n.t,3)||!finite(n.r,4)||!finite(n.s,3))throw Error('骨骼变换数据无效')
    if(n.parent!==-1)add(n.parent,depth+1)
    mark[i]=2;order.push(i)
  }
  for(let i=0;i<nodes.length;i++)add(i,0)
  for(const sk of skins){
    if(!sk.joints.length||sk.joints.length>4096||sk.inverse.length!==sk.joints.length)throw Error('骨骼绑定数量无效')
    sk.joints.forEach((i,j)=>{
      if(!Number.isInteger(i)||!nodes[i]||!finite(sk.inverse[j],16))throw Error('骨骼的绑定矩阵无效')
      nodes[i].joint=true
    })
  }
  // Rigid animation of an articulated assembly is editable as well.
  if(!nodes.some(n=>n.joint))for(const c of clips)for(const k of c.channels)nodes[k.node].joint=true
  rig.order=order
  rig.bones=order.filter(i=>nodes[i].joint)
  if(rig.bones.length>4096)throw Error('关节数量超过 4096，请分开导出角色')
  for(const i of rig.bones){
    const n=nodes[i]
    let parent=n.parent
    while(parent!==-1&&!nodes[parent].joint)parent=nodes[parent].parent
    n.up=parent;n.level=parent===-1?0:nodes[parent].level+1
  }
  // FBX stores nodes breadth-first. Keep each limb contiguous for navigation.
  const branches=new Map()
  for(const i of rig.bones){
    const p=nodes[i].up
    if(!branches.has(p))branches.set(p,[])
    branches.get(p).push(i)
  }
  rig.bones=[]
  const visit=p=>{for(const i of branches.get(p)||[]){rig.bones.push(i);visit(i)}}
  visit(-1)
  rig.root=rig.bones.find(i=>motionRoot(nodes[i])&&nodes[i].level<=1)??rig.bones[0]??-1
  rig.space=ident()
  return rig
}
export function poseKey(l,rig){
  // Geometry is shared between the timeline, shading, picking and shadow passes.
  const clip=rig.clips[l.rigClip??0],args=[l.rigClip??0,clip?clipTime(l,clip.duration):0,l.rigWeight,l.rigInPlace,l.rigBaked]
  for(const k of Object.keys(l))if(k[0]==='j'&&boneMatch(k))args.push(k,l[k])
  return args
}
function poseMatrices(rig,l,clip,time,weight,locals=null){
  const {nodes}=rig
  const sampled=[]
  if(clip&&weight>0)for(const ch of clip.channels){
    if(l.rigBaked?.[ch.node])continue
    const n=nodes[ch.node],dst=sampled[ch.node]??={}
    const val=rigSample(ch,time+(clip.start||0))
    dst[ch.path]=weight===1?val:blend(n[ch.path],val,weight,ch.path==='r')
  }
  const world=[]
  for(const i of rig.order){
    const n=nodes[i],src=sampled[i]
    let m=n.matrix||trs(src?.t||n.t,src?.r||n.r,src?.s||n.s)
    const parent=n.parent<0?null:world[n.parent]
    if(n.joint){
      const r=l['j'+i+'R'],t=l['j'+i+'T'],s=l['j'+i+'S']
      if(t){
        // Position offsets use normalised model pixels in the parent frame.
        m=m.slice()
        for(let j=0;j<3;j++){
          const pf=parent?Math.hypot(parent[j*4],parent[j*4+1],parent[j*4+2]):1
          m[j+12]+=t[j]/Math.max(1e-9,pf*rig.space[0])
        }
      }
      if(r)m=mul(m,rotate(...r))
      if(s)m=mul(m,scale(...s.map(v=>clamp(v,.01,10000)*.01)))
    }
    if(locals)locals[i]=m
    world[i]=parent?mul(parent,m):m
  }
  return world
}
// Export local-space animation directly so inherited shear is never baked into
// the children's rotation tracks. Keep the original Y-up units and joint order.
export function localPose(rig,l){
  const clip=rig.clips[l.rigClip??0],seconds=clip?clipTime(l,clip.duration):0
  const weight=clamp((l.rigWeight??100)/100,0,1),locals=[]
  poseMatrices(rig,l,clip,seconds,weight,locals)
  if(l.rigInPlace&&clip&&rig.root>=0){
    const root=rig.root,from=poseMatrices(rig,{},clip,0,weight)[root],to=poseMatrices(rig,{},clip,seconds,weight)[root]
    const shift=translate(from[12]-to[12],0,from[14]-to[14])
    for(const i of rig.order)if(rig.nodes[i].parent<0)locals[i]=mul(shift,locals[i])
  }
  return locals
}
export function solveRig(rig,l={}){
  const clip=rig.clips[l.rigClip??0],seconds=clip?clipTime(l,clip.duration):0
  const weight=clamp((l.rigWeight??100)/100,0,1)
  const world=poseMatrices(rig,l,clip,seconds,weight)
  let map=rig.space
  if(l.rigInPlace&&clip&&rig.root>=0){
    // Strip only horizontal travel from the source, preserving jumps and keyed offsets.
    const root=rig.root,from=poseMatrices(rig,{},clip,0,weight)[root]
    const to=poseMatrices(rig,{},clip,seconds,weight)[root]
    map=mul(map,translate(from[12]-to[12],0,from[14]-to[14]))
  }
  const matrices=world.map(m=>mul(map,m))
  const palettes=rig.skins.map(sk=>sk.joints.map((j,i)=>mul(matrices[j],sk.inverse[i])))
  return {matrices,palettes,seconds,clip,joints:matrices.map(m=>pos(m))}
}
function skinPart(part,pose){
  const {bindP:p,bindN:n,joints,weights,influences:stride}=part
  if(!p)return part
  const positions=new Float32Array(p.length),normals=new Float32Array(n.length),base=pose.matrices[part.node]
  const palette=pose.palettes[part.skin],tmp=new Float64Array(16)
  for(let i=0,k=0;i<p.length;i+=3,k+=stride){
    let m=base
    if(palette&&weights[k]){
      if(weights[k]===1)m=palette[joints[k]]
      else{
        tmp.fill(0)
        for(let j=k,end=k+stride;j<end;j++){
          const w=weights[j]
          if(w===0)break
          const joint=palette[joints[j]]
          for(let q=0;q<15;q++)tmp[q]+=joint[q]*w
        }
        m=tmp
      }
    }
    const x=p[i],y=p[i+1],z=p[i+2],a=m[0],b=m[1],c=m[2],d=m[4],e=m[5],f=m[6],g=m[8],h=m[9],j=m[10]
    positions[i]=a*x+d*y+g*z+m[12];positions[i+1]=b*x+e*y+h*z+m[13];positions[i+2]=c*x+f*y+j*z+m[14]
    // Inverse transpose of the blended affine part, including non-uniform scale.
    const nx=n[i],ny=n[i+1],nz=n[i+2],A=e*j-f*h,B=f*g-d*j,C=d*h-e*g
    const X=nx*A+ny*(h*c-j*b)+nz*(b*f-c*e),Y=nx*B+ny*(j*a-g*c)+nz*(c*d-a*f),Z=nx*C+ny*(g*b-h*a)+nz*(a*e-b*d)
    const len=(a*A+b*B+c*C<0?-1:1)/(Math.sqrt(X*X+Y*Y+Z*Z)||1)
    normals[i]=X*len;normals[i+1]=Y*len;normals[i+2]=Z*len
  }
  return {...part,positions,normals}
}
export function rigGeometry(source,l){
  const pose=solveRig(source.rig,l)
  return {pose,parts:source.parts.map(p=>skinPart(p,pose))}
}
// Pack nonzero influences contiguously once at import time. Keep up to eight,
// sum to one even for quantised bytes and preserve rigid unweighted vertices.
export function packWeights(part,skin){
  const {weights:w,joints:j,influences:s}=part
  if(!w||!j||![4,8].includes(s)||w.length!==part.bindP.length/3*s||w.length!==j.length)throw Error('蒙皮权重与顶点数量不符')
  for(let i=0;i<w.length;i+=s){
    let total=0,count=0
    for(let k=i;k<i+s;k++){
      if(!Number.isFinite(w[k])||w[k]<0)throw Error('蒙皮权重数值无效')
      if(!w[k])continue
      if(j[k]>=skin.joints.length||!Number.isInteger(j[k]))throw Error('蒙皮使用了不存在的关节')
      j[i+count]=j[k];w[i+count]=w[k];total+=w[k];count++
    }
    for(let k=i;k<i+s;k++)w[k]=k<i+count?w[k]/total:0
  }
}
export function finishRig(parts,rig,measure){
  prepareRig(rig)
  for(const p of parts)if(p.skin!=null)packWeights(p,rig.skins[p.skin])
  const bind=solveRig(rig,{rigClip:-1})
  const base=parts.map(p=>skinPart(p,bind))
  const b=measure(base),size=Math.max(b.w,b.h,b.d)
  if(!Number.isFinite(size)||size<1e-9)throw Error('骨骼模型的绑定姿势尺寸无效')
  const factor=640/size
  rig.space=chain(scale(factor,-factor,-factor),translate(-b.cx,-b.cy,-b.cz))
  const pose=solveRig(rig,{rigClip:-1})
  for(let i=0;i<parts.length;i++)parts[i]=skinPart(parts[i],pose)
  return measure(parts)
}
