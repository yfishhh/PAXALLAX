import {fractureCuts,randomSource} from './fracture-cuts.mjs'
import {paintBuffers} from './mesh-paint.mjs'
import {measureBounds} from './models.mjs'
import {clamp,rad,unit} from './math.mjs'

const idle=[1,1,1]
export const fractureSpan=({min,max})=>Math.max(.001,max[0]-min[0],max[1]-min[1],max[2]-min[2])

// Split painted vertices first so intersections interpolate the brush atlas
// without mixing adjacent tiles. Keep the immutable original as its source.
function channels(base){
  const scale=base.scale
  return base.model.parts.map(part=>{
    let p=part.painted?paintBuffers(part)||part:part
    if(scale.some(v=>v!==1)){
      const positions=p.positions.map((x,i)=>x*scale[i%3]),normals=p.normals.map((x,i)=>x/scale[i%3])
      for(let i=0;i<normals.length;i+=3){
        const len=Math.hypot(normals[i],normals[i+1],normals[i+2])||1
        normals[i]/=len;normals[i+1]/=len;normals[i+2]/=len
      }
      p={...p,positions,normals}
    }
    return p
  })
}
function resolve(plan,inputs,k,width){
  if(!inputs.some(p=>p[k]))return null
  if(inputs.length===1&&!plan.links.length)return inputs[0][k]
  const data=new Float32Array(plan.total*width)
  let j=0
  for(const part of inputs){
    if(part[k])data.set(part[k],j)
    j+=part.positions.length/3*width
  }
  const links=plan.links
  for(let i=0;i<links.length;i+=3){
    const a=links[i]*width,b=links[i+1]*width,t=links[i+2]
    for(let d=0;d<width;d++)data[j++]=data[a+d]+(data[b+d]-data[a+d])*t
  }
  return data
}
function remap(data,from,width){
  const out=new Float32Array(from.length*width)
  for(let i=0,k=0;i<from.length;i++){
    const j=from[i]*width
    for(let d=0;d<width;d++)out[k++]=data[j+d]
  }
  return out
}
// Interior faces have separate vertices per polygon. After skinning or a
// shape deformation their original plane normals no longer describe the
// surface. Area-weighted triangle normals follow it without smoothing a seam.
function deformedCaps({indices,cutNormals},p){
  const n=new Float32Array(p.length)
  for(let k=0;k<indices.length;k+=3){
    const a=indices[k]*3,b=indices[k+1]*3,c=indices[k+2]*3
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
    const i=p[c]-p[a],j=p[c+1]-p[a+1],l=p[c+2]-p[a+2]
    const nx=y*l-z*j,ny=z*i-x*l,nz=x*j-y*i
    for(let t=k;t<k+3;t++){
      const v=indices[t]*3
      n[v]+=nx;n[v+1]+=ny;n[v+2]+=nz
    }
  }
  for(let k=0;k<n.length;k+=3){
    const len=Math.hypot(n[k],n[k+1],n[k+2])
    if(len>1e-12&&Number.isFinite(len)){n[k]/=len;n[k+1]/=len;n[k+2]/=len}
    else{n[k]=cutNormals[k];n[k+1]=cutNormals[k+1];n[k+2]=cutNormals[k+2]}
  }
  return n
}
function shapeOf(plan,base,inputs,changed=false){
  const P=resolve(plan,inputs,'positions',3),N=resolve(plan,inputs,'normals',3)
  const pieces=Array.from({length:plan.count},()=>({min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}))
  const parts=plan.parts.map(item=>{
    const positions=remap(P,item.from,3)
    const normals=item.cutNormals?(changed?deformedCaps(item,positions):item.cutNormals):remap(N,item.from,3)
    for(const {id,start,end} of item.ranges){
      const {min,max}=pieces[id]
      for(let i=start*3;i<end*3;i+=3){
        const x=positions[i],y=positions[i+1],z=positions[i+2]
        if(x<min[0])min[0]=x;if(x>max[0])max[0]=x
        if(y<min[1])min[1]=y;if(y>max[1])max[1]=y
        if(z<min[2])min[2]=z;if(z>max[2])max[2]=z
      }
    }
    return {positions,normals}
  })
  for(const p of pieces)p.center=p.min.map((x,j)=>(x+p.max[j])*.5)
  return {base,parts,pieces,span:fractureSpan(base.bounds)}
}
export function prepareFracture(base,count,seed){
  const inputs=channels(base),span=fractureSpan(base.bounds)
  const plan=fractureCuts(inputs,count,seed,span)
  const uv=resolve(plan,inputs,'uvs',2),paint=resolve(plan,inputs,'paintUV',2),colors=resolve(plan,inputs,'colors',4)
  plan.attributes=plan.parts.map(({from,indices,cutNormals},i)=>{
    if(cutNormals)return {indices,fractureInterior:true,fragmentStream:true,uvs:new Float32Array(from.length*2)}
    const {material}=base.model.parts[i]
    return {indices,material,fragmentStream:true,uvs:remap(uv,from,2),paintUV:inputs[i].paintUV?remap(paint,from,2):null,
      colors:inputs[i].colors?remap(colors,from,4):null}
  })
  const random=randomSource(seed+563)
  const dir=()=>unit([2*random()-1,2*random()-1,2*random()-1])
  plan.motion=Array.from({length:plan.count},()=>({axis:dir(),bias:dir(),spin:(.5+random())*(random()<.5?-1:1),speed:.64+.67*random(),lift:.48+random()}))
  plan.bindKey=base.structure
  plan.shape=shapeOf(plan,base,inputs)
  return plan
}
function edgeDistance(ax,ay,az,bx,by,bz){
  const q=clamp(-(ax*bx+ay*by+az*bz)/(bx*bx+by*by+bz*bz||1),0,1)
  return (ax+q*bx)**2+(ay+q*by)**2+(az+q*bz)**2
}
// Squared distance from an impact point to a triangle. Even a small brush
// can strike the face beneath it when its piece's pivot is further away.
function distance(P,a,b,c,p){
  const x=P[a]-p[0],y=P[a+1]-p[1],z=P[a+2]-p[2]
  const ax=P[b]-P[a],ay=P[b+1]-P[a+1],az=P[b+2]-P[a+2]
  const bx=P[c]-P[a],by=P[c+1]-P[a+1],bz=P[c+2]-P[a+2]
  const aa=ax*ax+ay*ay+az*az,bb=bx*bx+by*by+bz*bz,ab=ax*bx+ay*by+az*bz
  const u=-(x*ax+y*ay+z*az),v=-(x*bx+y*by+z*bz),det=aa*bb-ab*ab
  const s=u*bb-v*ab,t=v*aa-u*ab
  if(det>0&&s>=0&&t>=0&&s+t<=det)return Math.max(0,x*x+y*y+z*z-(s*u+t*v)/det)
  return Math.min(edgeDistance(x,y,z,ax,ay,az),edgeDistance(x,y,z,bx,by,bz),edgeDistance(x+ax,y+ay,z+az,bx-ax,by-ay,bz-az))
}
function distances(plan,shape,point,local){
  if(shape.hit?.local===local&&shape.hit.point.every((v,i)=>v===point[i]))return shape.hit
  const centers=shape.pieces.map(p=>Math.hypot(...p.center.map((v,i)=>v-point[i])))
  const near=centers.map(d=>d*d),bias=[0,0,0],extent=shape.span*.21
  // Blend nearby exterior normals across UV seams. The direction follows a
  // keyframed impact point without snapping to individual triangle normals.
  if(local)for(let j=0;j<plan.parts.length;j++){
    const {indices:I,ranges,cutNormals}=plan.parts[j],{positions:P,normals:N}=shape.parts[j]
    for(const {id,first,stop} of ranges){
      let best=near[id]
      for(let i=first;i<stop;i+=3){
        const a=I[i]*3,b=I[i+1]*3,c=I[i+2]*3
        const d=distance(P,a,b,c,point)
        best=Math.min(best,d)
        if(cutNormals||d>extent*extent)continue
        const x=P[b]-P[a],y=P[b+1]-P[a+1],z=P[b+2]-P[a+2]
        const u=P[c]-P[a],v=P[c+1]-P[a+1],w=P[c+2]-P[a+2]
        const area=Math.sqrt((y*w-z*v)**2+(z*u-x*w)**2+(x*v-y*u)**2)
        const weight=area*(1-Math.sqrt(d)/extent)**3
        for(let k=0;k<3;k++)bias[k]+=weight*(N[a+k]+N[b+k]+N[c+k])
      }
      near[id]=best
    }
  }
  const weight=Math.max(shape.span**2*.001,Math.hypot(...bias))
  const outward=bias.map(v=>v/weight)
  return shape.hit={local,point,centers,outward,near:near.map(Math.sqrt),reach:Math.max(.001,...centers)}
}
function movement(plan,shape,v){
  const point=[v.breakX,v.breakY,v.breakZ],{span}=shape
  const local=v.breakMode==='local',radius=v.breakRadius*.01*span,feather=radius*v.breakFeather*.01
  const {near,centers,reach,outward}=distances(plan,shape,point,local)
  return shape.pieces.map(({center},id)=>{
    const m=plan.motion[id]
    const d=centers[id],hit=near[id]
    if(local&&hit>=radius)return null
    const fall=local&&feather?clamp((radius-hit)/feather,0,1):1
    const start=v.breakDelay*.01*(local?hit/radius:d/reach)
    const t=clamp((v.breakProgress*.01-start)/(1-start),0,1)*fall*fall*(3-2*fall)
    if(!t)return null
    const chaos=v.breakScatter*.01
    const dir=unit(center.map((x,i)=>(x-point[i])*(1-chaos)/(d||1)+m.bias[i]*(d?chaos:1)+outward[i]*v.breakPush*.017))
    const target=center.map((x,i)=>x+dir[i]*span*t*v.breakTravel*.01*m.speed)
    target[1]+=span*.01*(t*t*v.breakGravity-t*v.breakLift*m.lift)
    const [x,y,z]=m.axis,angle=v.breakSpin*rad*m.spin*t,c=Math.cos(angle),s=Math.sin(angle),u=1-c
    const matrix=[c+x*x*u,x*y*u-z*s,x*z*u+y*s,y*x*u+z*s,c+y*y*u,y*z*u-x*s,z*x*u-y*s,z*y*u+x*s,c+z*z*u]
    return {matrix,center,target,size:1-v.breakShrink*.01*t}
  })
}
function animate(part,item,moves){
  const P=part.positions.slice(),N=part.normals.slice()
  for(const {id,start,end} of item.ranges){
    if(!moves[id])continue
    const {matrix:m,center:o,target:b,size}=moves[id]
    for(let i=start*3;i<end*3;i+=3){
      const x=P[i]-o[0],y=P[i+1]-o[1],z=P[i+2]-o[2]
      P[i]=b[0]+(m[0]*x+m[1]*y+m[2]*z)*size
      P[i+1]=b[1]+(m[3]*x+m[4]*y+m[5]*z)*size
      P[i+2]=b[2]+(m[6]*x+m[7]*y+m[8]*z)*size
      const a=N[i],c=N[i+1],d=N[i+2]
      N[i]=m[0]*a+m[1]*c+m[2]*d
      N[i+1]=m[3]*a+m[4]*c+m[5]*d
      N[i+2]=m[6]*a+m[7]*c+m[8]*d
    }
  }
  return {positions:P,normals:N}
}
export function moveFracture(plan,base,v,sig){
  if(plan.shape.base!==base)plan.shape=shapeOf(plan,base,channels(base),!!base.pose||base.structure!==plan.bindKey)
  const shape=plan.shape,moves=movement(plan,shape,v),moved=moves.filter(Boolean).length
  const fracture={moved,count:plan.count,dense:plan.dense,complex:plan.complex}
  if(!moved)return {...base,intact:base,sig,fracture}
  let vertices=0,triangles=0
  const parts=plan.attributes.map((item,i)=>{
    const geo=animate(shape.parts[i],plan.parts[i],moves)
    vertices+=geo.positions.length/3;triangles+=item.indices.length/3
    return {...item,...geo,paintBase:item.paintUV?base.model.parts[i]:null}
  })
  const bounds=measureBounds(parts)
  return {...base,model:{...base.model,parts,bounds},scale:idle,vertices,triangles,bounds,sig,fracture,intact:base}
}
