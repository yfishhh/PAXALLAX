import {cross,sub,dot,unit,clamp} from './math.mjs'
import {triangle,faceNormal,neighbours} from './mesh-pick.mjs'
import {measureBounds} from './models.mjs'

// A second UV set unpacks every triangle to its own padded tile. Original
// material UVs, mirrored islands and meshes with no UVs all remain paintable.
// Brush centres are stored in barycentric coordinates, never screen pixels.
export const paintLimit=65536
const cache=new WeakMap()
const layouts=new WeakMap()
// Distribute texels by geometric area. On bevelled models a handful of broad
// planar triangles share space with hundreds of tiny bevel triangles. Equal
// tiles would leave the largest faces with only a few dozen pixels.
export function layoutFor(part){
  if(layouts.has(part))return layouts.get(part)
  const n=part.indices.length/3,size=n<=4?1024:2048
  const cells=new Float32Array(3*n),weights=new Float32Array(n),rank=new Uint32Array(n)
  let sum=0
  for(let i=0;i<n;i++){
    const [a,b,c]=triangle(part,i),x=sub(b,a),y=sub(c,a)
    const area=.5*Math.hypot(...cross(x,y))
    const weight=Math.sqrt(area)+.08*Math.max(Math.hypot(...x),Math.hypot(...y))
    weights[i]=weight;sum+=weight*weight;rank[i]=i
  }
  rank.sort((a,b)=>weights[b]-weights[a])
  const factor=size/Math.sqrt(sum||1),max=size/2
  const width=(i,k)=>Math.min(max,Math.max(8,2**Math.floor(Math.log2(Math.max(1,weights[i]*k)))))
  let lo=0,hi=4*factor
  for(let trial=0;trial<14;trial++){
    const k=(lo+hi)*.5
    let total=0
    for(let i=0;i<n;i++){const w=width(i,k);total+=w*w}
    if(total<=size*size)lo=k
    else hi=k
  }
  // Descending dyadic squares are always aligned in Morton order.
  function spread(v){
    v&=0x55555555;v=(v|v>>>1)&0x33333333;v=(v|v>>>2)&0x0f0f0f0f
    v=(v|v>>>4)&0x00ff00ff;return (v|v>>>8)&0xffff
  }
  let offset=0
  for(const i of rank){
    const w=width(i,lo)
    cells[3*i]=spread(offset);cells[3*i+1]=spread(offset>>>1);cells[3*i+2]=w
    offset+=w*w
  }
  const layout={size,cells};layouts.set(part,layout);return layout
}
export function tileAt(grid,face){
  const i=face*3,a=grid.cells,tile=a[i+2],pad=Math.min(tile*.23,2.25)
  return {ox:a[i],oy:a[i+1],tile,pad,inner:tile-2*pad}
}
export function paintBuffers(part,wire=false){
  const {indices:I}=part,N=I.length
  if(N/3>paintLimit&&!wire)return null
  const grid=part.painted&&N/3<=paintLimit?layoutFor(part):null
  const unpack=(data,n)=>{
    if(!data)return null
    const a=new Float32Array(N*n)
    for(let i=0;i<N;i++)for(let j=0;j<n;j++)a[i*n+j]=data[I[i]*n+j]
    return a
  }
  const paintUV=new Float32Array(N*2),indices=new Uint32Array(N)
  for(let i=0;i<N;i++){
    const face=Math.floor(i/3)
    if(grid){
      const {ox,oy,pad,inner}=tileAt(grid,face)
      paintUV[2*i]=(ox+pad+(i%3===1?inner:0))/grid.size
      paintUV[2*i+1]=(oy+pad+(i%3===2?inner:0))/grid.size
    }
    indices[i]=i
  }
  return {positions:unpack(part.positions,3),normals:unpack(part.normals,3),uvs:unpack(part.uvs,2),colors:unpack(part.colors,4),indices,paintUV:part.paintUV?unpack(part.paintUV,2):paintUV}
}
export function positionOnFace(part,face,u,v){
  const [a,b,c]=triangle(part,face)
  return a.map((x,j)=>x*(1-u-v)+b[j]*u+c[j]*v)
}
function stamp(rec,part,stroke,[face,u,v]){
  if(face*3>=part.indices.length)return
  const center=positionOnFace(part,face,u,v),ref=faceNormal(part,face)
  const {ctx}=rec,r=rec.span*stroke.radius
  if(!Number.isFinite(r)||r<=0)return
  neighbours(part,center,r,f=>{
    const [A,B,C]=triangle(part,f),normal=faceNormal(part,f)
    if(f!==face&&dot(normal,ref)<.04)return
    for(let j=0;j<3;j++){
      if(Math.min(A[j],B[j],C[j])>center[j]+r||Math.max(A[j],B[j],C[j])<center[j]-r)return
    }
    const ab=sub(B,A),ac=sub(C,A),w=sub(center,A)
    const plane=dot(w,normal)
    if(Math.abs(plane)>=r)return
    const x=unit(ab),y=unit(cross(normal,x))
    const bx=dot(ab,x),cx=dot(ac,x),cy=dot(ac,y)
    if(Math.abs(bx*cy)<1e-7)return
    const {ox,oy,pad,inner,tile}=tileAt(rec,f)
    const m=inner/bx,n=-cx*m/cy,k=inner/cy
    const px=dot(w,x),py=dot(w,y),radius=Math.sqrt(Math.max(0,r*r-plane*plane))
    ctx.save()
    ctx.beginPath();ctx.rect(ox,oy,tile,tile);ctx.clip()
    ctx.setTransform(m,0,n,k,ox+pad,oy+pad)
    if(stroke.hardness<99){
      const grad=ctx.createRadialGradient(px,py,radius*clamp(stroke.hardness*.01,0,.99),px,py,radius)
      grad.addColorStop(0,stroke.color);grad.addColorStop(1,stroke.color+'00')
      ctx.fillStyle=grad
    }
    ctx.beginPath();ctx.arc(px,py,radius,0,Math.PI*2);ctx.fill()
    ctx.restore()
  })
}
function apply(rec,part,stroke,from=0){
  const {ctx}=rec
  ctx.globalAlpha=clamp(stroke.opacity*.01,0,1)
  ctx.globalCompositeOperation=stroke.type==='erase'?'destination-out':'source-over'
  ctx.fillStyle=stroke.color
  if(stroke.type==='fill'){
    for(const f of stroke.faces)if(f<part.indices.length/3){const {ox,oy,tile}=tileAt(rec,f);ctx.fillRect(ox,oy,tile,tile)}
  }else{
    for(let i=from;i<stroke.points.length;i++)stamp(rec,part,stroke,stroke.points[i])
  }
}
export function paintSource(part,strokes){
  if(!strokes?.length||part.indices.length/3>paintLimit)return null
  let rec=cache.get(part)
  if(!rec){
    const grid=layoutFor(part),canvas=document.createElement('canvas')
    canvas.width=canvas.height=grid.size;canvas.paintVersion=0
    const b=measureBounds([part])
    rec={...grid,canvas,span:Math.max(1,b.w,b.h,b.d),ctx:canvas.getContext('2d'),commands:[]}
    cache.set(part,rec)
  }
  // During a single mouse stroke update the texture incrementally. When
  // history goes backwards rebuild from the canonical list to keep undo exact.
  const keys=strokes.map(s=>s.id||JSON.stringify(s))
  const last=rec.commands.length-1
  const same=last<strokes.length&&rec.commands.every((v,i)=>keys[i]===v)
  const tail=same&&last>=0?strokes[last]?.points?.length||0:0
  let at=last+1,changed=false
  if(!same||tail<rec.points){
    rec.ctx.clearRect(0,0,rec.size,rec.size);at=0;changed=true
  }else if(last>=0&&tail>rec.points){
    apply(rec,part,strokes[last],rec.points);changed=true
  }
  for(let i=at;i<strokes.length;i++){apply(rec,part,strokes[i]);changed=true}
  rec.commands=keys;rec.points=strokes.at(-1)?.points?.length||0
  if(changed)rec.canvas.paintVersion++
  return rec.canvas
}

