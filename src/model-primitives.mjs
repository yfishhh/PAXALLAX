import {cross,sub,dot,unit,clamp} from './math.mjs'

const tau=Math.PI*2
export const vaseProfile=[[0,.48],[.12,.4],[.29,.46],[.56,1],[.78,.86],[.96,.54],[1,.6]]
export const newShapes={capsule:'胶囊',diamond:'宝石',star:'星体',helix:'螺旋管',lathe:'旋转体'}
export function dimensionsFor(kind){
  return ({
    cube:{bevel:4},sphere:{modelSeg:64,modelRings:32},torus:{w:510,h:510,d:120,modelSeg:64,modelRings:24},
    plane:{w:560,h:360,d:1},cone:{modelSeg:48},cylinder:{modelSeg:48},
    capsule:{w:272,h:540,d:272,modelSeg:48,modelRings:32},diamond:{w:500,h:342,d:500,modelSeg:10},
    star:{w:460,h:450,d:100,modelSeg:5},helix:{w:368,h:530,d:368,modelSeg:44,modelRings:16},
    lathe:{w:366,h:510,d:366,modelSeg:48,modelRings:40,profile:structuredClone(vaseProfile)}
  })[kind]||{}
}
function stitch(b,start,columns,rows){
  for(let y=0;y<rows;y++)for(let x=0;x<columns;x++){
    const a=start+y*(columns+1)+x,c=a+columns+1
    b.I.push(a,c,a+1,a+1,c,c+1)
  }
}
function roundedBox(b,w,h,d,params){
  const half=[w/2,h/2,d/2],r=Math.min(...half)*clamp(params.bevel*.02,0,.999)
  const steps=clamp(Math.round(params.bevelSteps||4),1,12)
  const line=axis=>{
    const m=half[axis],p=[]
    for(let k=0;k<=steps;k++)p.push(-m+r*k/steps)
    return p.concat(p.slice().reverse().map(x=>-x))
  }
  for(const [side,s,a,as,c,cs] of [[2,-1,0,1,1,1],[2,1,0,-1,1,1],[0,1,2,-1,1,1],[0,-1,2,1,1,1],[1,-1,0,1,2,1],[1,1,0,1,2,-1]]){
    const u=line(a),v=line(c),start=b.P.length/3
    for(const y of v)for(const x of u){
      const p=[0,0,0];p[side]=s*half[side];p[a]=as*x;p[c]=cs*y
      const inner=p.map((q,i)=>clamp(q,-half[i]+r,half[i]-r))
      const n=unit(sub(p,inner))
      b.vert(inner.map((q,i)=>q+n[i]*r),n,[.5+x/(2*half[a]),.5+y/(2*half[c])])
    }
    stitch(b,start,u.length-1,v.length-1)
  }
}
function cap(b,ring,center,n){
  const first=b.vert(center,n,[.5,.5])
  for(let i=0;i<ring.length;i++){
    const t=tau*i/ring.length
    b.vert(ring[i],n,[.5+.5*Math.cos(t),.5+.5*Math.sin(t)])
  }
  for(let i=0;i<ring.length;i++)b.I.push(first,first+1+i,first+1+(i+1)%ring.length)
}
function silhouette(profile,t){
  // C1 Hermite interpolation keeps the outline smooth at profile controls.
  let k=0
  while(k<profile.length-2&&profile[k+1][0]<t)k++
  const a=profile[k],b=profile[k+1],prev=profile[Math.max(0,k-1)],next=profile[Math.min(profile.length-1,k+2)]
  const dt=Math.max(.00001,b[0]-a[0]),f=clamp((t-a[0])/dt,0,1)
  const m=(b[1]-prev[1])*dt/Math.max(.00001,b[0]-prev[0]),n=(next[1]-a[1])*dt/Math.max(.00001,next[0]-a[0])
  return clamp((1-f)*(1-f)*((1+2*f)*a[1]+f*m)+f*f*((3-2*f)*b[1]+(f-1)*n),.001,1.5)
}
function spun(b,w,h,d,seg,rings,kind,params){
  const path=[],profile=params.profile||vaseProfile
  if(kind==='capsule'){
    const capH=clamp(.5*Math.min(w,d),1,h/2)
    const half=Math.max(3,Math.round(rings/2))
    for(let side=0;side<2;side++)for(let j=0;j<=half;j++){
      const theta=(j/half+side)*Math.PI*.5
      path.push([.5*h+(side?1:-1)*(.5*h-capH)-capH*Math.cos(theta),Math.sin(theta)])
    }
  }else for(let i=0;i<=rings;i++)path.push([h*i/rings,silhouette(profile,i/rings)])
  for(let y=0;y<path.length;y++){
    const [h0,r]=path[y],lo=path[Math.max(y-1,0)],hi=path[Math.min(y+1,path.length-1)]
    const ring=[]
    for(let x=0;x<=seg;x++){
      const a=tau*x/seg,c=Math.cos(a),s=Math.sin(a)
      const p=[w*.5*c*r,h0-h/2,d*.5*s*r]
      const n=unit([2*c*(hi[0]-lo[0])/w,lo[1]-hi[1],2*s*(hi[0]-lo[0])/d])
      b.vert(p,n,[x/seg,h0/h]);ring.push(p)
    }
    if(kind==='lathe'&&(y===0||y===path.length-1))path[y].rim=ring.slice(0,-1)
  }
  stitch(b,0,seg,path.length-1)
  if(kind==='lathe'&&params.caps!==false){
    cap(b,path[0].rim,[0,-h/2,0],[0,-1,0]);cap(b,path.at(-1).rim,[0,h/2,0],[0,1,0])
  }
}
function helix(b,w,h,d,seg,rings,params){
  const turns=clamp(params.turns??3, .25,12),steps=Math.min(560,Math.max(10,Math.round(seg*3))) // animated turns must not renumber painted triangles
  const tube=Math.min(w,h,d)*clamp((params.pipe??9)*.01,.006,.4)
  const rx=w/2-tube,rz=d/2-tube,dy=h-2*tube
  const ends=[]
  for(let i=0;i<=steps;i++){
    const v=i/steps,t=v*tau*turns,c=Math.cos(t),s=Math.sin(t)
    const center=[c*rx,(v-.5)*dy,s*rz]
    const T=unit([-s*rx*tau*turns,dy,c*rz*tau*turns]),U=unit([c/rx,0,s/rz]),V=cross(T,U)
    const ring=[]
    for(let j=0;j<=rings;j++){
      const a=j/rings*tau,n=U.map((x,k)=>x*Math.cos(a)+V[k]*Math.sin(a))
      const p=center.map((x,k)=>x+tube*n[k])
      ring.push(p);b.vert(p,n,[j/rings,v])
    }
    if(!i||i===steps)ends.push([ring.slice(0,-1),center,T.map(x=>i?x:-x)])
  }
  stitch(b,0,rings,steps)
  if(params.caps!==false)for(const e of ends)cap(b,...e)
}
function flat(b,a,c,d,dir){
  let n=unit(cross(sub(c,a),sub(d,a)))
  if(dot(n,dir)<0)n=n.map(x=>-x)
  b.tri(a,c,d,n,[.5,0],[0,1],[1,1])
}
function jewel(b,w,h,d,seg){
  seg=clamp(seg,3,32)
  const ring=(i,r,y)=>[w/2*r*Math.cos(i*tau/seg),y*h,d/2*r*Math.sin(i*tau/seg)]
  const top=[]
  for(let j=0;j<seg;j++){
    const a=ring(j,.54,-.5),c=ring(j+1,.54,-.5),e=ring(j-.5,1,-.24),f=ring(j+.5,1,-.24)
    top.push(a)
    flat(b,a,e,f,[0,-1,0]);flat(b,a,f,c,[0,-1,0]);flat(b,e,[0,h/2,0],f,[0,1,0])
  }
  cap(b,top,[0,-h/2,0],[0,-1,0])
}
function star(b,w,h,d,seg,params){
  const n=clamp(seg,3,32)*2
  const pt=(i,sgn)=>{
    const a=tau*i/n-Math.PI/2,r=i%2?clamp(params.inner??46,5,98)/100:1
    return [w*.5*Math.cos(a)*r,h*.5*Math.sin(a)*r,sgn*d/2]
  }
  for(let j=0;j<n;j++){
    const a=pt(j,-1),c=pt(j+1,-1),v=sub(c,a)
    b.quad(a,c,pt(j+1,1),pt(j,1),[[j/n,0],[(j+1)/n,0],[(j+1)/n,1],[j/n,1]],unit([v[1],-v[0],0]))
    for(const s of [-1,1]){
      const u=pt(j,s),v=pt(j+1,s),uv=p=>[p[0]/w+.5,p[1]/h+.5]
      b.tri([0,0,s*d/2],u,v,[0,0,s],[.5,.5],uv(u),uv(v))
    }
  }
}
export function extraPrimitive(b,kind,w,h,d,seg,rings,params){
  if(kind==='cube'&&params.bevel>0){roundedBox(b,w,h,d,params);return true}
  if(kind==='capsule'||kind==='lathe')spun(b,w,h,d,seg,rings,kind,params)
  else if(kind==='helix')helix(b,w,h,d,seg,Math.max(4,rings),params)
  else if(kind==='star')star(b,w,h,d,seg,params)
  else if(kind==='diamond')jewel(b,w,h,d,seg)
  else return false
  // Keep the three dimension controls exact with odd radial segment counts.
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
  for(let i=0;i<b.P.length;i++){let j=i%3;lo[j]=Math.min(lo[j],b.P[i]);hi[j]=Math.max(hi[j],b.P[i])}
  const scale=[w,h,d].map((x,j)=>x/Math.max(.0001,hi[j]-lo[j]))
  for(let i=0;i<b.P.length;i+=3){
    let length=0
    for(let j=0;j<3;j++){
      b.P[i+j]=(b.P[i+j]-(hi[j]+lo[j])*.5)*scale[j]
      b.N[i+j]/=scale[j];length+=b.N[i+j]**2
    }
    length=Math.sqrt(length)||1
    for(let j=0;j<3;j++)b.N[i+j]/=length
  }
  return true
}
