// Slice a solid in object space. The cutting pattern depends only on the
// intact mesh, count and seed. Later frames reuse the same edge intersections.
import {dot,cross,unit} from './math.mjs'

export function randomSource(seed){
  let x=(Math.imul(seed,2654435761)^0x6d2b79f5)>>>0
  return ()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296}
}
// Wide overlapping seams and nested contours can generate far more
// intersections than the source triangle count suggests. Use deterministic
// work limits so preview, scrubbing and offline rendering choose the same
// partition, even on machines with very different frame times.
const complex=Symbol('surface partition')
const xyz=[0,1,2]
function blank(){
  return {lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]}
}
function include(box,x,y,z){
  const {lo,hi}=box
  if(x<lo[0])lo[0]=x;if(x>hi[0])hi[0]=x
  if(y<lo[1])lo[1]=y;if(y>hi[1])hi[1]=y
  if(z<lo[2])lo[2]=z;if(z>hi[2])hi[2]=z
}
function finish(box,random){
  const {lo,hi}=box
  box.size=xyz.map(i=>hi[i]-lo[i])
  box.center=xyz.map(i=>(hi[i]+lo[i])/2)
  const [a,b,c]=box.size.slice().sort((a,b)=>b-a)
  box.score=a*(b+.16*a)*(c+.1*a)*(.8+.4*random())
  return box
}
function plane(box,random){
  const {size}=box,k=size.indexOf(Math.max(...size))
  return unit(xyz.map(i=>i===k?1:(random()-.5)*1.65))
}
function partition(root,count,split){
  const cells=[root]
  while(cells.length<count){
    let j=-1
    for(let i=0;i<cells.length;i++)if(cells[i].score>0&&(j<0||cells[i].score>cells[j].score))j=i
    if(j<0)break
    const pair=split(cells[j])
    if(!pair){cells[j].score=0;continue}
    cells[j]=pair[0];cells.push(pair[1])
  }
  return cells
}
function boundFaces(faces,random){
  const box=blank()
  for(const face of faces)for(const p of face.points)include(box,p[0],p[1],p[2])
  return {...finish(box,random),faces}
}

// A cut across a hollow or concave surface may contain multiple contours.
// Weld coincident boundaries (including UV seams), reject open chains, then
// sweep the remaining contours using even/odd parity. Each output patch is
// convex, so it can be sliced again without building a polygon with holes.
function ears(ring,eps,budget){
  // A single concave contour can often be closed without adding vertices.
  // Keep the sweep below as a bounded fallback for holes and degeneracies.
  if(ring.length>512)return null
  const side=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
  let area=0
  for(let i=1;i<ring.length-1;i++)area+=side(ring[0],ring[i],ring[i+1])
  if(area<0)ring.reverse()
  const tris=[],min=eps*eps
  let j=0,miss=0
  while(ring.length>3){
    const n=ring.length
    j%=n
    const a=ring[(j+n-1)%n],b=ring[j],c=ring[(j+1)%n]
    let clear=side(a,b,c)>min
    if(clear&&((budget.tests-=ring.length)<0))throw complex
    if(clear)for(const p of ring){
      if(p===a||p===b||p===c)continue
      if(side(a,b,p)>=-min&&side(b,c,p)>=-min&&side(c,a,p)>=-min){clear=false;break}
    }
    if(!clear){if(++miss===n)return null;j++;continue}
    tris.push([a.p,b.p,c.p]);ring.splice(j,1);miss=0
  }
  tris.push(ring.map(v=>v.p))
  return tris
}
function closeCut(edges,n,eps,budget,make,emit){
  if(edges.length<3)return
  const axis=unit(cross(n,Math.abs(n[0])>.7?[0,1,0]:[1,0,0]))
  const up=cross(n,axis),nodes=new Map(),segments=[]
  const snap=p=>{
    const x=dot(p,axis),y=dot(p,up),qx=Math.round(x/eps),qy=Math.round(y/eps)
    if(!Number.isSafeInteger(qx)||!Number.isSafeInteger(qy))throw complex
    const k=qx+','+qy
    const same=nodes.get(k)
    if(same)return same
    // A near-identical intersection can round to the next grid cell.
    // Check the neighbours before treating the two ends as an open chain.
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const r=nodes.get((qx+i)+','+(qy+j))
      if(r&&Math.abs(r.x-x)<=eps&&Math.abs(r.y-y)<=eps)return r
    }
    const r={p,x,y,links:[]}
    nodes.set(k,r)
    return r
  }
  for(const [p,q] of edges){
    const a=snap(p),b=snap(q)
    if(a===b)continue
    // Dozens of coincident faces at one boundary are a non-manifold seam.
    if(a.links.length>=64||b.links.length>=64)throw complex
    const edge={a,b,visited:false}
    a.links.push(edge);b.links.push(edge);segments.push(edge)
  }
  const sets=[]
  for(const first of segments){
    if(first.visited)continue
    first.visited=true
    const queue=[first]
    let closed=true,simple=true,left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
    for(const edge of queue)for(const v of [edge.a,edge.b]){
      if(v.seen)continue
      v.seen=true
      if(v.links.length%2)closed=false
      if(v.links.length!==2)simple=false
      left=Math.min(left,v.x);right=Math.max(right,v.x);top=Math.min(top,v.y);bottom=Math.max(bottom,v.y)
      for(const e of v.links)if(!e.visited){e.visited=true;queue.push(e)}
    }
    if(closed&&queue.length>=3)sets.push({queue,simple,left,right,top,bottom})
  }
  // Adjacent solids (for example, fingers or a jacket and an arm) are
  // independent. Sweeping every contour together would split every surface
  // at every unrelated vertex. Only nested contours can introduce holes.
  const encloses=(a,b)=>a.left<=b.left&&a.right>=b.right&&a.top<=b.top&&a.bottom>=b.bottom
  const pending=[]
  for(const set of sets){
    const {queue}=set
    if(set.simple&&sets.length<=256&&!sets.some(b=>set!==b&&(encloses(set,b)||encloses(b,set)))){
      const start=queue[0].a,loop=[]
      let v=start,last=null
      do{
        loop.push(v)
        const edge=v.links[0]===last?v.links[1]:v.links[0]
        v=edge.a===v?edge.b:edge.a;last=edge
      }while(v!==start)
      const ring=[],m=loop.length
      let sign=0,convex=true
      for(let i=0;i<m;i++){
        const a=loop[(i+m-1)%m],b=loop[i],c=loop[(i+1)%m]
        const area=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x)
        if(Math.abs(area)<=eps*.001*Math.hypot(c.x-a.x,c.y-a.y))continue
        if(area*sign<0)convex=false
        sign=Math.sign(area);ring.push(b)
      }
      if(sign&&ring.length>=3){
        if(convex){emit((sign>0?ring:ring.reverse()).map(v=>v.p));continue}
        const triangles=ears(ring,eps,budget)
        if(triangles){for(const tri of triangles)emit(tri);continue}
      }
    }
    pending.push(set)
  }
  if(!pending.length)return
  const events=[]
  for(const {queue} of pending)for(const e of queue){
    if(e.a.x>e.b.x)[e.a,e.b]=[e.b,e.a]
    if(e.b.x-e.a.x<=eps)continue
    events.push({x:e.a.x,e,begin:true},{x:e.b.x,e,begin:false})
  }
  if(events.length<4)return
  events.sort((a,b)=>a.x-b.x)
  const active=new Set()
  const at=(e,x)=>{
    const {a,b}=e
    if(x-a.x<=eps)return a.p
    if(b.x-x<=eps)return b.p
    if(e.lastX===x)return e.point
    e.lastX=x
    return e.point=make(a.p,b.p,(x-a.x)/(b.x-a.x))
  }
  for(let i=0;i<events.length;){
    const x=events[i].x
    do{
      const {e,begin}=events[i++]
      if(begin)active.add(e);else active.delete(e)
    }while(i<events.length&&events[i].x-x<=eps)
    if(!active.size||i===events.length)continue
    const right=events[i].x,mid=(x+right)*.5
    budget.scan-=active.size
    if(budget.scan<0)throw complex
    const lines=Array.from(active)
    for(const e of lines)e.y=e.a.y+(e.b.y-e.a.y)*(mid-e.a.x)/(e.b.x-e.a.x)
    lines.sort((a,b)=>a.y-b.y)
    for(let j=1;j<lines.length;j+=2){
      const a=lines[j-1],b=lines[j]
      if(b.y-a.y<=eps)continue
      const points=[at(a,x),at(a,right),at(b,right),at(b,x)]
      if(points[1]===points[2])points.splice(2,1)
      if(points[0]===points[points.length-1])points.pop()
      if(points.length>=3)emit(points)
    }
  }
}
function sliced(inputs,count,random,span){
  const faces=[],links=[],budget={tests:4000000,scan:200000,caps:48000,faces:830000}
  let offset=0
  for(const [index,part] of inputs.entries()){
    const P=part.positions,I=part.indices,pool=new Array(P.length/3)
    const point=i=>{
      if(pool[i])return pool[i]
      const p=[P[3*i],P[3*i+1],P[3*i+2]]
      p.id=offset+i
      return pool[i]=p
    }
    for(let i=0;i<I.length;i+=3)faces.push({index,points:[point(I[i]),point(I[i+1]),point(I[i+2])]})
    offset+=pool.length
  }
  const make=(a,b,t)=>{
    const p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]
    if(links.length>=288000)throw complex
    p.id=offset+links.length/3
    links.push(a.id,b.id,t)
    return p
  }
  const eps=span*1e-8
  const cells=partition(boundFaces(faces,random),count,box=>{
    budget.faces-=box.faces.length
    if(budget.faces<0)throw complex
    const n=plane(box,random)
    let lo=Infinity,hi=-Infinity
    for(const {points} of box.faces)for(const p of points){
      const value=p[0]*n[0]+p[1]*n[1]+p[2]*n[2]
      p.dist=value
      if(value<lo)lo=value;if(value>hi)hi=value
    }
    if(hi-lo<10*eps)return null
    const d=lo+(hi-lo)*(.36+.28*random())
    const negative=[],positive=[],edges=[]
    for(const face of box.faces){
      const {points,index,normal}=face
      let below=false,above=false
      for(const p of points){if(p.dist<=d)below=true;else above=true}
      if(!above){negative.push(face);continue}
      if(!below){positive.push(face);continue}
      let prev=points[points.length-1]
      const a=[],b=[],edge=[]
      for(const next of points){
        if((prev.dist<=d)!==(next.dist<=d)){
          const p=make(prev,next,(d-prev.dist)/(next.dist-prev.dist))
          a.push(p);b.push(p);edge.push(p)
        }
        if(next.dist<=d)a.push(next);else b.push(next)
        prev=next
      }
      negative.push({index,points:a,normal});positive.push({index,points:b,normal})
      if(edge.length===2)edges.push(edge)
    }
    if(!negative.length||!positive.length)return null
    const inverse=n.map(v=>-v)
    closeCut(edges,n,eps,budget,make,points=>{
      budget.caps-=points.length-2
      if(budget.caps<0)throw complex
      negative.push({index:inputs.length,points,normal:n})
      positive.push({index:inputs.length,points:points.slice().reverse(),normal:inverse})
    })
    return [boundFaces(negative,random),boundFaces(positive,random)]
  })
  return {cells,links:Float64Array.from(links),total:offset+links.length/3,dense:false}
}

// On very dense imports, keep original triangles and partition their centres.
// All partitions share one compact index array, including across materials.
function surface(inputs,count,random){
  const n=inputs.reduce((a,p)=>a+p.indices.length/3,0),order=new Uint32Array(n)
  const cx=new Float32Array(n),cy=new Float32Array(n),cz=new Float32Array(n)
  const partId=new Uint32Array(n),start=[],vertexStart=[]
  let j=0,total=0
  for(const [index,part] of inputs.entries()){
    const P=part.positions,I=part.indices
    start.push(j);vertexStart.push(total);total+=P.length/3
    for(let k=0;k<I.length;k+=3,j++){
      const a=I[k]*3,b=I[k+1]*3,c=I[k+2]*3
      cx[j]=(P[a]+P[b]+P[c])/3;cy[j]=(P[a+1]+P[b+1]+P[c+1])/3;cz[j]=(P[a+2]+P[b+2]+P[c+2])/3
      order[j]=j;partId[j]=index
    }
  }
  const box=(first,end)=>{
    const r=blank()
    for(let i=first;i<end;i++){const k=order[i];include(r,cx[k],cy[k],cz[k])}
    return {...finish(r,random),first,end}
  }
  const cells=partition(box(0,n),count,r=>{
    if(r.end-r.first<2)return null
    const [x,y,z]=plane(r,random),value=k=>x*cx[k]+y*cy[k]+z*cz[k]
    let lo=Infinity,hi=-Infinity
    for(let i=r.first;i<r.end;i++){const d=value(order[i]);if(d<lo)lo=d;if(d>hi)hi=d}
    if(!(hi>lo))return null
    const d=lo+(hi-lo)*(.39+.22*random())
    let j=r.first
    for(let i=j;i<r.end;i++)if(value(order[i])<=d){
      const a=order[i];order[i]=order[j];order[j++]=a
    }
    if(j===r.first||j===r.end)return null
    return [box(r.first,j),box(j,r.end)]
  })
  return {cells,total,links:new Float64Array(),dense:true,order,partId,start,vertexStart}
}

// Keep a material's fragments together in a single indexed draw. Interior
// faces have independent normals and a separate, texture-free cut material.
function pack(inputs,tree){
  const parts=Array.from({length:inputs.length+1},()=>({indices:[],from:[],ranges:[]}))
  const normal=[],last=new Int32Array(tree.total).fill(-1),local=new Uint32Array(tree.total)
  let active=0
  function put(part,id){
    if(last[id]!==active){last[id]=active;local[id]=part.from.length;part.from.push(id)}
    part.indices.push(local[id])
  }
  const {cells,order,partId,start,vertexStart}=tree
  for(const cell of cells){
    const touched=new Set()
    const touch=part=>{
      if(!touched.has(part)){
        touched.add(part)
        part.ranges.push({id:active,start:part.from.length,first:part.indices.length})
      }
    }
    if(tree.dense){
      for(let k=cell.first;k<cell.end;k++){
        const f=order[k],pi=partId[f],part=parts[pi],I=inputs[pi].indices
        const j=3*(f-start[pi]),base=vertexStart[pi]
        touch(part)
        put(part,I[j]+base);put(part,I[j+1]+base);put(part,I[j+2]+base)
      }
    }else{
      for(const face of cell.faces){
        const {points,index}=face,part=parts[index]
        touch(part)
        if(face.normal){
          const start=part.from.length
          for(const p of points){part.from.push(p.id);normal.push(...face.normal)}
          for(let j=2;j<points.length;j++)part.indices.push(start,start+j-1,start+j)
        }else for(let j=2;j<points.length;j++){
          put(part,points[0].id);put(part,points[j-1].id);put(part,points[j].id)
        }
      }
    }
    for(const part of touched){
      const r=part.ranges[part.ranges.length-1]
      r.end=part.from.length;r.stop=part.indices.length
    }
    active++
  }
  const caps=parts[inputs.length]
  if(caps.indices.length)caps.cutNormals=new Float32Array(normal)
  else parts.pop()
  for(const p of parts){p.indices=new Uint32Array(p.indices);p.from=new Uint32Array(p.from)}
  return parts
}
export const sliceLimit=32000
export function fractureCuts(inputs,count,seed,span){
  const faces=inputs.reduce((n,p)=>n+p.indices.length/3,0)
  let tree
  if(faces<=sliceLimit){
    try{tree=sliced(inputs,count,randomSource(seed),span)}
    catch(e){if(e!==complex)throw e}
  }
  tree??=surface(inputs,count,randomSource(seed))
  const parts=pack(inputs,tree)
  return {parts,dense:tree.dense,complex:tree.dense&&faces<=sliceLimit,links:tree.links,total:tree.total,count:tree.cells.length}
}
