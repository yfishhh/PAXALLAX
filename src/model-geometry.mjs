import {fractureSettings,fractureOrigin,restGeometry} from './fracture-spec.mjs'
import {prepareFracture,moveFracture} from './fracture.mjs'
import {poseKey,rigGeometry} from './rig.mjs'
import {primitiveMesh,primitiveKinds,measureBounds} from './models.mjs'
import {clamp,unit,sub,dot,cross,rad} from './math.mjs'
import {vertex,faceNormal,faceIds,vertexTag,edgeKey} from './mesh-pick.mjs'

// Each edit records only a selection and a few numbers. The original model
// and its materials are never written to. Undo/redo can replay the same data.
export const editLimit=180000
const clampCount=v=>clamp(Math.round(v||0),0,3)
function normalizedPart(part,scale){
  if(scale.every(v=>v===1))return part
  const P=part.positions.map((v,i)=>v*scale[i%3]),N=part.normals.map((v,i)=>v/scale[i%3])
  for(let i=0;i<N.length;i+=3){
    const d=Math.hypot(N[i],N[i+1],N[i+2])||1
    N[i]/=d;N[i+1]/=d;N[i+2]/=d
  }
  return {...part,positions:P,normals:N}
}
function mutable(part){
  return {...part,positions:Array.from(part.positions),normals:Array.from(part.normals),uvs:Array.from(part.uvs),colors:part.colors?Array.from(part.colors):null,indices:Array.from(part.indices)}
}
function freeze(part){
  return {...part,positions:Float32Array.from(part.positions),normals:Float32Array.from(part.normals),uvs:Float32Array.from(part.uvs),colors:part.colors&&Float32Array.from(part.colors),indices:Uint32Array.from(part.indices)}
}
function add(part,p,n,uv,tint){
  const id=part.positions.length/3
  part.positions.push(...p);part.normals.push(...n);part.uvs.push(...uv)
  if(part.colors)part.colors.push(...(tint||[1,1,1,1]))
  return id
}
function split(part){
  const out=mutable(part),edges=new Map()
  out.indices=[]
  function mid(a,b){
    const key=edgeKey(a,b)
    if(edges.has(key))return edges.get(key)
    const avg=(data,count)=>Array.from({length:count},(_,i)=>(data[a*count+i]+data[b*count+i])*.5)
    const id=add(out,avg(part.positions,3),unit(avg(part.normals,3)),avg(part.uvs,2),part.colors&&avg(part.colors,4))
    edges.set(key,id)
    return id
  }
  for(let i=0;i<part.indices.length;i+=3){
    const a=part.indices[i],b=part.indices[i+1],c=part.indices[i+2]
    const u=mid(a,b),v=mid(b,c),w=mid(c,a)
    out.indices.push(a,u,w,u,b,v,w,v,c,u,v,w)
  }
  return freeze(out)
}
function rebuildNormals(part,before){
  const P=part.positions,N=new Float32Array(P.length),I=part.indices
  for(let i=0;i<I.length;i+=3){
    const [a,b,c]=faceIds(part,i/3),p=vertex(part,a),e1=sub(vertex(part,b),p),e2=sub(vertex(part,c),p)
    const raw=cross(e1,e2),prev=vertex(before,a),old=cross(sub(vertex(before,b),prev),sub(vertex(before,c),prev))
    const sign=dot(old,Array.from(before.normals.subarray(a*3,a*3+3)))<0?-1:1
    for(const v of [a,b,c])for(let j=0;j<3;j++)N[v*3+j]+=raw[j]*sign
  }
  for(let i=0;i<N.length;i+=3){
    const s=Math.hypot(N[i],N[i+1],N[i+2])
    for(let j=0;j<3;j++)N[i+j]=s>1e-8?N[i+j]/s:before.normals[i+j]
  }
  return {...part,normals:N}
}
function pushVertex(part,op){
  if(op.vertex<0||op.vertex*3>=part.positions.length)return part
  const p=vertex(part,op.vertex),P=part.positions.slice()
  for(let i=0;i<P.length;i+=3){
    if(Math.abs(P[i]-p[0])+Math.abs(P[i+1]-p[1])+Math.abs(P[i+2]-p[2])<.0001)
      for(let j=0;j<3;j++)P[i+j]+=op.delta[j]
  }
  return rebuildNormals({...part,positions:P},part)
}
function extrude(part,op){
  const faces=[...new Set(op.faces)].filter(f=>f>=0&&f*3<part.indices.length)
  if(!faces.length||faces.length*6+part.indices.length/3>editLimit*2)return part
  const out=mutable(part),points=new Map(),boundary=new Map(),tagMap=new Map(),copied=new Map()
  const tag=i=>{
    if(tagMap.has(i))return tagMap.get(i)
    const p=vertex(part,i),t=vertexTag(p)
    tagMap.set(i,t);points.set(t,p)
    return t
  }
  for(const f of faces){
    const ids=faceIds(part,f)
    for(let i=0;i<3;i++){
      const a=ids[i],b=ids[(i+1)%3],k=edgeKey(tag(a),tag(b))
      if(boundary.has(k))boundary.delete(k);else boundary.set(k,[a,b,f])
    }
  }
  const center=[0,0,0]
  for(const p of points.values())for(let j=0;j<3;j++)center[j]+=p[j]/points.size
  const n=faceNormal(part,faces[0]),ratio=1-clamp(op.inset||0,-200,98)/100
  const top=x=>x.map((v,i)=>center[i]+(v-center[i])*ratio+n[i]*(op.amount||0))
  const tint=i=>part.colors?.subarray(i*4,i*4+4)
  const dup=i=>{
    if(!copied.has(i)){
      const next=add(out,top(vertex(part,i)),n,part.uvs.subarray(i*2,i*2+2),tint(i))
      copied.set(i,next)
    }
    return copied.get(i)
  }
  // Preserve cap face numbers when adding side faces so paint follows edits.
  for(const f of faces)for(let j=0;j<3;j++)out.indices[f*3+j]=dup(part.indices[f*3+j])
  for(const [a,b,f] of boundary.values()){
    const A=vertex(part,a),B=vertex(part,b),C=top(B),D=top(A)
    const raw=unit(cross(sub(B,A),sub(D,A)))
    if(Math.hypot(...raw)<1e-5)continue
    const other=faceIds(part,f).find(i=>i!==a&&i!==b)
    const inward=sub(vertex(part,other),A)
    // Point the walls away from a raised cap, inward for a recessed cap.
    const normal=Math.abs(op.amount||0)<.00001?n:dot(raw,inward)*(op.amount||0)>0?raw.map(x=>-x):raw
    const ia=add(out,A,normal,[0,0],tint(a)),ib=add(out,B,normal,[1,0],tint(b))
    const ic=add(out,C,normal,[1,1],tint(b)),id=add(out,D,normal,[0,1],tint(a))
    out.indices.push(ia,ib,ic,ia,ic,id)
  }
  return freeze(out)
}
function deform(part,l){
  const twist=(l.twist||0)*rad,bend=(l.bend||0)*rad,taper=(l.taper||0)*.01
  if(!twist&&!bend&&!taper)return part
  const length=Math.max(1,l.h),P=part.positions.slice(),N=part.normals.slice()
  // A bent centreline with an orthonormal cross section. Transform normal
  // covectors by the analytic inverse transpose of this deformation.
  for(let i=0;i<P.length;i+=3){
    const x=P[i],y=P[i+1],z=P[i+2],u=y/length
    const t=u*twist,c=Math.cos(t),s=Math.sin(t),a=u*bend,m=Math.cos(a),q=Math.sin(a)
    const f=Math.max(.025,1+u*taper),X=f*(x*c-z*s),Z=f*(x*s+z*c)
    const xx=bend?length/bend*(1-m):0,yy=bend?length/bend*q:y
    P[i]=xx+m*X;P[i+1]=yy-q*X;P[i+2]=Z
    const tx=(N[i]*c-N[i+2]*s)/f,tz=(N[i]*s+N[i+2]*c)/f
    const dX=(taper*X/f-twist*Z)/length,dZ=(taper*Z/f+twist*X)/length
    const ty=(N[i+1]-tx*dX-tz*dZ)/Math.max(.01,1-X*bend/length)
    const len=Math.hypot(tx,ty,tz)||1
    N[i]=(m*tx+q*ty)/len;N[i+1]=(m*ty-q*tx)/len;N[i+2]=tz/len
  }
  return {...part,positions:P,normals:N}
}
function remap(part,l){
  if(!(l.uvMode&&l.uvMode!=='source'))return part
  const U=part.uvs.slice(),P=part.positions
  for(let k=0;k<U.length;k+=2){
    const i=3*k/2,x=P[i]/Math.max(1,l.w),y=P[i+1]/Math.max(1,l.h),z=P[i+2]/Math.max(1,l.d)
    const [u,v]=l.uvMode==='side'?[z,y]:l.uvMode==='top'?[x,z]:l.uvMode==='cylinder'?[Math.atan2(x,-z)/(2*Math.PI),y]:[x,y]
    U[k]=.5+u;U[k+1]=.5+v
  }
  return {...part,uvs:U}
}
// Several viewports can ask for the identical pose. Share deformed arrays,
// not mutable WebGL resources. The bounded cache drops with its source asset.
const poseCache=new WeakMap()
function motion(source,l,signature){
  const k=JSON.stringify(signature)
  let map=poseCache.get(source)
  if(!map){map=new Map();poseCache.set(source,map)}
  if(map.has(k))return map.get(k)
  const result=rigGeometry(source,l)
  if(map.size>=3)map.delete(map.keys().next().value)
  map.set(k,result)
  return result
}
const kindOf=l=>l.modelKind==='mesh'?'mesh':primitiveKinds.includes(l.modelKind)?l.modelKind:'cube'
const paintKeys=l=>Object.keys(l.paint||{}).filter(k=>l.paint[k]?.length).join(',')
function geometryKey(l,kind=kindOf(l),painted=paintKeys(l)){
  return JSON.stringify([kind,painted,l.asset,l.w,l.h,l.d,l.modelSeg,l.modelRings,l.bevel,l.bevelSteps,l.twist,l.taper,l.bend,l.subdiv,l.edits,l.uvMode,l.profile,l.turns,l.pipe,l.inner,l.caps])
}
function baseGeometry(l,source,prior){
  const kind=kindOf(l)
  if(kind==='mesh'&&!source?.parts?.length)return null
  const painted=paintKeys(l)
  const rig=kind==='mesh'&&source?.rig,signature=rig?poseKey(l,rig):null
  const structure=geometryKey(l,kind,painted)
  const sig=rig?structure+JSON.stringify(signature):structure
  if(prior&&prior.sig===sig&&prior.source===source)return prior
  const raw=kind==='mesh'?source:primitiveMesh(kind,{...l,seg:l.modelSeg,rings:l.modelRings})
  const b=raw.bounds||{w:1,h:1,d:1}
  let scale=kind==='mesh'?[l.w/Math.max(b.w,.001),l.h/Math.max(b.h,.001),(l.d||b.d||1)/Math.max(b.d,.001)]:[1,1,1]
  const animated=rig?motion(source,l,signature):null
  const poseScale=scale
  let model=animated?{...raw,parts:animated.parts,bounds:measureBounds(animated.parts)}:raw
  if(l.subdiv||l.edits?.length||l.twist||l.bend||l.taper||painted||l.uvMode&&l.uvMode!=='source'){
    const parts=model.parts.map((part,i)=>{
      let next=normalizedPart(part,scale)
      for(let t=0;t<clampCount(l.subdiv)&&next.indices.length/3*4<=editLimit;t++)next=split(next)
      if(next.indices.length/3<=editLimit)for(const op of l.edits||[]){
        if(op.part!==i)continue
        if(op.kind==='vertex')next=pushVertex(next,op)
        else if(op.kind==='extrude')next=extrude(next,op)
      }
      next=remap(deform(next,l),l)
      return l.paint?.[i]?.length?{...next,painted:true}:next
    })
    model={...model,parts,bounds:measureBounds(parts)}
    scale=[1,1,1]
  }
  const rawBounds=model.bounds.min?model.bounds:measureBounds(model.parts)
  const bounds={min:rawBounds.min.map((v,i)=>v*scale[i]),max:rawBounds.max.map((v,i)=>v*scale[i])}
  const triangles=model.parts.reduce((s,p)=>s+p.indices.length/3,0),vertices=model.parts.reduce((s,p)=>s+p.positions.length/3,0)
  return {sig,structure,source,model,scale,bounds,vertices,triangles,pose:animated?.pose,poseScale}
}


// Use the first keyed dimensions and the bind pose even when seeking into
// the middle of an animation. Each animated instance owns its partition.
// If a mesh edit really changed topology, never sample mismatched vertices.
const partitions=new WeakMap()
const layout=base=>base.model.parts.map(p=>p.positions.length+':'+p.indices.length).join(',')
export function modelGeometry(l,source,cache){
  const prior=cache?.get(l.id)
  const base=baseGeometry(l,source,prior?.intact||prior)
  if(!base)return null
  let result=base
  if(l.breakOn&&l.breakProgress>0&&base.triangles){
    const v=fractureSettings(l),restLayer=restGeometry(l)
    const restKey=restLayer===l?base.structure:geometryKey(restLayer)
    const sig=base.sig+JSON.stringify(v)+(restLayer===l?'':restKey)
    if(prior?.intact===base&&prior.sig===sig)return prior
    const rig=l.modelKind==='mesh'&&source?.rig
    const owner=l[fractureOrigin]||(rig?l.k||source:base)
    const key=restKey+'|'+v.breakCount+'|'+v.breakSeed
    let entry=partitions.get(owner)
    if(entry?.key!==key||entry.source!==source||entry.layout!==layout(base)){
      const rest=rig||restKey!==base.structure?baseGeometry(restLayer,rig?{...source,rig:null}:source):base
      const same=layout(rest)===layout(base)
      const plan=prepareFracture(same?rest:base,v.breakCount,v.breakSeed)
      entry={key,source,layout:layout(base),plan}
      if(same)partitions.set(owner,entry)
    }
    result=moveFracture(entry.plan,base,v,sig)
  }
  cache?.set(l.id,result)
  return result
}
