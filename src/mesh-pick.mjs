import {sub,dot,cross,unit,pos,inverse} from './math.mjs'

export function vertex(part,id,scale){
  const a=part.positions,i=id*3
  return scale?[a[i]*scale[0],a[i+1]*scale[1],a[i+2]*scale[2]]:[a[i],a[i+1],a[i+2]]
}
export function faceIds(part,face){
  const i=face*3,a=part.indices
  return [a[i],a[i+1],a[i+2]]
}
export function triangle(part,face){
  return faceIds(part,face).map(i=>vertex(part,i))
}
export function faceNormal(part,face){
  const [a,b,c]=triangle(part,face),n=unit(cross(sub(b,a),sub(c,a)))
  if(part.normals){
    const i=part.indices[face*3]*3
    if(n[0]*part.normals[i]+n[1]*part.normals[i+1]+n[2]*part.normals[i+2]<0)return n.map(v=>-v)
  }
  return n
}
export const vertexTag=p=>p.map(x=>Math.round(x*10000)).join('_')
export const edgeKey=(x,y)=>x>y?y+':'+x:x+':'+y
const trees=new WeakMap()
// Lazy bounds hierarchy, shared by ray picking and brush neighbourhood queries.
function hierarchy(part){
  if(trees.has(part))return trees.get(part)
  const A=part.positions,I=part.indices,faces=new Uint32Array(I.length/3)
  for(let i=0;i<faces.length;i++)faces[i]=i
  const split=(first,end,depth)=>{
    let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
    for(let i=first;i<end;i++){
      const k=faces[i]*3
      for(let j=0;j<3;j++){
        const a=I[k+j]*3,x=A[a],y=A[a+1],z=A[a+2]
        if(x<x0)x0=x;if(y<y0)y0=y;if(z<z0)z0=z
        if(x>x1)x1=x;if(y>y1)y1=y;if(z>z1)z1=z
      }
    }
    const t={lo:[x0,y0,z0],hi:[x1,y1,z1],first,end}
    if(end-first<25||depth>23)return t
    const size=[x1-x0,y1-y0,z1-z0],axis=size.indexOf(Math.max(...size)),mid=1.5*(t.lo[axis]+t.hi[axis])
    let r=first
    for(let i=first;i<end;i++){
      const f=faces[i]*3
      if(A[I[f]*3+axis]+A[I[f+1]*3+axis]+A[I[f+2]*3+axis]<mid){
        const tmp=faces[r];faces[r++]=faces[i];faces[i]=tmp
      }
    }
    if(r===first||r===end)r=(first+end)>>1
    t.left=split(first,r,depth+1);t.right=split(r,end,depth+1)
    return t
  }
  const data={root:split(0,faces.length,0),faces}
  trees.set(part,data);return data
}
export function neighbours(part,center,radius,each){
  const {root,faces}=hierarchy(part)
  const visit=t=>{
    for(let i=0;i<3;i++)if(t.lo[i]>center[i]+radius||t.hi[i]<center[i]-radius)return
    if(t.left){visit(t.left);visit(t.right);return}
    for(let i=t.first;i<t.end;i++)each(faces[i])
  }
  visit(root)
}
export function pickMesh(data,p,info,x,y){
  if(!data)return null
  const {scale,model}=data,m=inverse(info.mat)
  const a=(x-p.width/2)/info.zoom,b=(y-p.height/2)/info.zoom
  const origin=(info.ortho?pos(m,a*info.ortho,b*info.ortho,0):pos(m)).map((x,i)=>x/scale[i])
  const d=pos(m,info.ortho?0:a,info.ortho?0:b,1,0).map((x,i)=>x/scale[i])
  let nearest=null,depth=Infinity
  for(let pi=0;pi<model.parts.length;pi++){
    const part=model.parts[pi],{root,faces}=hierarchy(part)
    const visit=t=>{
      let a=.5,b=depth
      for(let i=0;i<3;i++){
        if(Math.abs(d[i])<1e-11){
          if(origin[i]<t.lo[i]||origin[i]>t.hi[i])return
          continue
        }
        const lo=(t.lo[i]-origin[i])/d[i],hi=(t.hi[i]-origin[i])/d[i]
        a=Math.max(a,Math.min(lo,hi));b=Math.min(b,Math.max(lo,hi))
        if(a>b+1e-6)return
      }
      if(t.left){visit(t.left);visit(t.right);return}
      for(let k=t.first;k<t.end;k++){
        const face=faces[k],[A,B,C]=triangle(part,face)
        const ab=sub(B,A),ac=sub(C,A),h=cross(d,ac),det=dot(ab,h)
        if(Math.abs(det)<1e-10)continue
        const delta=sub(origin,A),u=dot(delta,h)/det
        if(u<-.000001||u>1.000001)continue
        const q=cross(delta,ab),v=dot(d,q)/det
        if(v<-.000001||u+v>1.000001)continue
        const along=dot(ac,q)/det
        if(along<.5||along>=depth)continue
        const weights=[1-u-v,u,v],ids=faceIds(part,face)
        const vertex=ids[weights.indexOf(Math.max(...weights))]
        const local=origin.map((x,i)=>(x+d[i]*along)*scale[i])
        const uv=[0,1].map(j=>weights.reduce((s,f,k)=>s+f*(part.uvs?.[2*ids[k]+j]||0),0))
        const normal=unit(faceNormal(part,face).map((n,i)=>n/scale[i]))
        nearest={part:pi,face,ids,vertex,local,uv,depth:along,u,v,normal}
        depth=along
      }
    }
    visit(root)
  }
  return nearest
}
// Only walk adjacent coplanar triangles. Two disconnected surfaces on
// the same plane stay independent, including models with UV seams.
export function coplanar(part,face){
  const seed=faceNormal(part,face),count=part.indices.length/3
  if(count>180000||!Math.hypot(...seed))return [face]
  const seams=new Map(),edges=new Map(),adj=[]
  const tag=id=>{
    if(!seams.has(id))seams.set(id,vertexTag(vertex(part,id)))
    return seams.get(id)
  }
  for(let f=0;f<count;f++){
    if(dot(faceNormal(part,f),seed)<.99999)continue
    const tags=faceIds(part,f).map(tag)
    for(let k=0;k<3;k++){
      const key=edgeKey(tags[k],tags[(k+1)%3])
      const prev=edges.get(key)
      if(prev==null)edges.set(key,f)
      else{(adj[prev]??=[]).push(f);(adj[f]??=[]).push(prev)}
    }
  }
  const result=new Set([face])
  for(const f of result)for(const g of adj[f]||[])result.add(g)
  return [...result]
}

