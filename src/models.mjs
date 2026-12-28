import {clamp} from './math.mjs'
import {finishRig} from './rig.mjs'
import {readGLTFRig,bindGLTFPart} from './gltf-rig.mjs'
import {extraPrimitive,newShapes} from './model-primitives.mjs'

export const modelKinds={cube:'立方体',plane:'平面',sphere:'球体',cylinder:'圆柱',cone:'圆锥',torus:'圆环',pyramid:'四棱锥',...newShapes,mesh:'导入模型'}
export const primitiveKinds=['cube','plane','sphere','cylinder','cone','torus','pyramid',...Object.keys(newShapes)]

const X=[1,0,0],Y=[0,1,0],Z=[0,0,1]
const sub3=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const unit3=(x,y,z)=>{const n=Math.hypot(x,y,z)||1;return [x/n,y/n,z/n]}

function builder(){
  const P=[],N=[],U=[],I=[]
  return {
    P,N,U,I,
    vert(p,n,uv){P.push(p[0],p[1],p[2]);N.push(n[0],n[1],n[2]);U.push(uv[0],uv[1]);return P.length/3-1},
    quad(a,b,c,d,uvs=[[0,0],[1,0],[1,1],[0,1]],n=Z){
      const i0=this.vert(a,n,uvs[0]),i1=this.vert(b,n,uvs[1]),i2=this.vert(c,n,uvs[2]),i3=this.vert(d,n,uvs[3])
      I.push(i0,i1,i2,i0,i2,i3)
    },
    tri(a,b,c,n,uvA,uvB,uvC){
      const i0=this.vert(a,n,uvA),i1=this.vert(b,n,uvB),i2=this.vert(c,n,uvC)
      I.push(i0,i1,i2)
    },
    finish(){return {positions:new Float32Array(P),normals:new Float32Array(N),uvs:new Float32Array(U),indices:new Uint32Array(I),material:{color:[1,1,1,1],texture:null,textureKey:''}}}
  }
}
function flatTri(b,a,c,d,uvA,uvB,uvC){
  let n=cross3(sub3(c,a),sub3(d,a))
  const len=Math.hypot(n[0],n[1],n[2])
  if(len<1e-9)n=[0,0,1];else n=[n[0]/len,n[1]/len,n[2]/len]
  const cx=(a[0]+c[0]+d[0])/3,cy=(a[1]+c[1]+d[1])/3,cz=(a[2]+c[2]+d[2])/3
  if(n[0]*cx+n[1]*cy+n[2]*cz<0)n=[-n[0],-n[1],-n[2]]
  b.tri(a,c,d,n,uvA,uvB,uvC)
}
export function measureBounds(parts){
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity
  for(const part of parts){
    const p=part.positions
    for(let i=0;i<p.length;i+=3){
      if(p[i]<minX)minX=p[i];if(p[i]>maxX)maxX=p[i]
      if(p[i+1]<minY)minY=p[i+1];if(p[i+1]>maxY)maxY=p[i+1]
      if(p[i+2]<minZ)minZ=p[i+2];if(p[i+2]>maxZ)maxZ=p[i+2]
    }
  }
  if(minX===Infinity)return {min:[0,0,0],max:[0,0,0],w:0,h:0,d:0,cx:0,cy:0,cz:0}
  return {min:[minX,minY,minZ],max:[maxX,maxY,maxZ],w:maxX-minX,h:maxY-minY,d:maxZ-minZ,cx:(minX+maxX)/2,cy:(minY+maxY)/2,cz:(minZ+maxZ)/2}
}
export function primitiveMesh(kind,params={}){
  const w=Math.max(1,Number(params.w)||420),h=Math.max(1,Number(params.h)||420),d=Math.max(1,Number(params.d)||420)
  const seg=clamp(Math.round(Number(params.seg)||32),3,128),rings=clamp(Math.round(Number(params.rings)||16),2,64)
  const b=builder()
  if(extraPrimitive(b,kind,w,h,d,seg,rings,params)){}
  else if(kind==='cube'){
    const x=w/2,y=h/2,z=d/2
    b.quad([-x,-y,-z],[x,-y,-z],[x,y,-z],[-x,y,-z],undefined,[0,0,-1])
    b.quad([x,-y,z],[-x,-y,z],[-x,y,z],[x,y,z],undefined,[0,0,1])
    b.quad([x,-y,z],[x,-y,-z],[x,y,-z],[x,y,z],undefined,[1,0,0])
    b.quad([-x,-y,-z],[-x,-y,z],[-x,y,z],[-x,y,-z],undefined,[-1,0,0])
    b.quad([-x,-y,-z],[x,-y,-z],[x,-y,z],[-x,-y,z],undefined,[0,-1,0])
    b.quad([-x,y,z],[x,y,z],[x,y,-z],[-x,y,-z],undefined,[0,1,0])
  }else if(kind==='plane'){
    const x=w/2,y=h/2
    b.quad([-x,-y,0],[x,-y,0],[x,y,0],[-x,y,0],undefined,[0,0,-1])
  }else if(kind==='sphere'){
    const rx=w/2,ry=h/2,rz=d/2
    for(let i=0;i<=rings;i++){
      const th=Math.PI*i/rings,sinT=Math.sin(th),cosT=Math.cos(th)
      for(let j=0;j<=seg;j++){
        const ph=Math.PI*2*j/seg,sx=sinT*Math.cos(ph),sz=sinT*Math.sin(ph)
        const px=rx*sx,py=-ry*cosT,pz=rz*sz
        const n=unit3(px/(rx*rx),py/(ry*ry),pz/(rz*rz))
        b.vert([px,py,pz],n,[j/seg,i/rings])
      }
    }
    for(let i=0;i<rings;i++)for(let j=0;j<seg;j++){
      const a=i*(seg+1)+j,c=a+seg+1,bb=a+1,dd=c+1
      b.I.push(a,bb,c,bb,dd,c)
    }
  }else if(kind==='cylinder'){
    const rx=w/2,rz=d/2,y=h/2
    for(let i=0;i<2;i++)for(let j=0;j<=seg;j++){
      const ph=Math.PI*2*j/seg,co=Math.cos(ph),si=Math.sin(ph)
      b.vert([rx*co,i?y:-y,rz*si],unit3(co/Math.max(rx,1e-4),0,si/Math.max(rz,1e-4)),[j/seg,i])
    }
    for(let j=0;j<seg;j++){
      const a=j,c=j+1,bb=seg+1+j,dd=seg+2+j
      b.I.push(a,bb,c,c,bb,dd)
    }
    const top=b.vert([0,-y,0],[0,-1,0],[.5,.5]),topRing=b.P.length/3
    for(let j=0;j<=seg;j++){
      const ph=Math.PI*2*j/seg,px=rx*Math.cos(ph),pz=rz*Math.sin(ph)
      b.vert([px,-y,pz],[0,-1,0],[.5+px/(2*rx),.5+pz/(2*rz)])
    }
    for(let j=0;j<seg;j++)b.I.push(top,topRing+j,topRing+j+1)
    const bot=b.vert([0,y,0],[0,1,0],[.5,.5]),botRing=b.P.length/3
    for(let j=0;j<=seg;j++){
      const ph=Math.PI*2*j/seg,px=rx*Math.cos(ph),pz=rz*Math.sin(ph)
      b.vert([px,y,pz],[0,1,0],[.5+px/(2*rx),.5-pz/(2*rz)])
    }
    for(let j=0;j<seg;j++)b.I.push(bot,botRing+j+1,botRing+j)
  }else if(kind==='cone'){
    const rx=w/2,rz=d/2,y=h/2
    const sideNormal=ph=>unit3(Math.cos(ph)/Math.max(rx,1e-4),-1/h,Math.sin(ph)/Math.max(rz,1e-4))
    for(let j=0;j<seg;j++){
      const p0=Math.PI*2*j/seg,p1=Math.PI*2*(j+1)/seg,pm=(p0+p1)/2
      b.tri([0,-y,0],[rx*Math.cos(p0),y,rz*Math.sin(p0)],[rx*Math.cos(p1),y,rz*Math.sin(p1)],sideNormal(pm),[(j+.5)/seg,0],[j/seg,1],[(j+1)/seg,1])
    }
    const bot=b.vert([0,y,0],[0,1,0],[.5,.5]),botRing=b.P.length/3
    for(let j=0;j<=seg;j++){
      const ph=Math.PI*2*j/seg,px=rx*Math.cos(ph),pz=rz*Math.sin(ph)
      b.vert([px,y,pz],[0,1,0],[.5+px/(2*rx),.5-pz/(2*rz)])
    }
    for(let j=0;j<seg;j++)b.I.push(bot,botRing+j+1,botRing+j)
  }else if(kind==='torus'){
    const minor=clamp(Math.round(rings),4,64)
    const r=Math.max(1,Math.min(d/2,Math.min(w,h)*.46))
    const R=Math.max(1,w/2-r),ky=Math.max(.05,h/Math.max(1,w))
    for(let i=0;i<=minor;i++)for(let j=0;j<=seg;j++){
      const u=Math.PI*2*j/seg,v=Math.PI*2*i/minor
      const cu=Math.cos(u),su=Math.sin(u),cv=Math.cos(v),sv=Math.sin(v)
      b.vert([(R+r*cv)*cu,(R+r*cv)*su*ky,r*sv],unit3(cv*cu,cv*su/Math.max(ky,.05),sv),[j/seg,i/minor])
    }
    for(let i=0;i<minor;i++)for(let j=0;j<seg;j++){
      const a=i*(seg+1)+j,c=a+seg+1,bb=a+1,dd=c+1
      b.I.push(a,bb,c,bb,dd,c)
    }
  }else if(kind==='pyramid'){
    const x=w/2,y=h/2,z=d/2
    const apex=[0,-y,0],FL=[-x,y,-z],FR=[x,y,-z],BR=[x,y,z],BL=[-x,y,z]
    flatTri(b,apex,FL,FR,[.5,0],[0,1],[1,1])
    flatTri(b,apex,FR,BR,[.5,0],[0,1],[1,1])
    flatTri(b,apex,BR,BL,[.5,0],[0,1],[1,1])
    flatTri(b,apex,BL,FL,[.5,0],[0,1],[1,1])
    flatTri(b,FL,FR,BR,[0,0],[1,0],[1,1])
    flatTri(b,FL,BR,BL,[0,0],[1,1],[0,1])
  }else throw Error('未知的基础模型类型')
  const part=b.finish()
  return {parts:[part],bounds:measureBounds([part])}
}

function dataUriBytes(uri){
  const comma=uri.indexOf(',')
  if(comma<0)throw Error('模型内嵌数据格式有误')
  const meta=uri.slice(0,comma),body=uri.slice(comma+1)
  const mime=(/^data:([^;,]+)/i.exec(meta)||[])[1]||'application/octet-stream'
  if(/;base64/i.test(meta)){
    let bin
    if(typeof atob==='function')bin=atob(body.replace(/\s+/g,''))
    else bin=Buffer.from(body,'base64').toString('binary')
    const out=new Uint8Array(bin.length)
    for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)
    return {bytes:out,mime}
  }
  return {bytes:new TextEncoder().encode(decodeURIComponent(body)),mime}
}
function computeNormals(positions,indices){
  const n=new Float32Array(positions.length)
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
    const e1=[positions[b]-positions[a],positions[b+1]-positions[a+1],positions[b+2]-positions[a+2]]
    const e2=[positions[c]-positions[a],positions[c+1]-positions[a+1],positions[c+2]-positions[a+2]]
    const fn=cross3(e1,e2)
    for(const k of [a,b,c]){n[k]+=fn[0];n[k+1]+=fn[1];n[k+2]+=fn[2]}
  }
  for(let i=0;i<n.length;i+=3){
    const u=unit3(n[i],n[i+1],n[i+2])
    n[i]=u[0];n[i+1]=u[1];n[i+2]=u[2]
  }
  return n
}
export function normalizeParts(parts,target=640){
  const b=measureBounds(parts)
  const maxDim=Math.max(b.w,b.h,b.d)
  if(maxDim<1e-6)throw Error('模型尺寸无效')
  const s=target/maxDim
  for(const part of parts){
    const p=part.positions
    for(let i=0;i<p.length;i+=3){
      p[i]=(p[i]-b.cx)*s;p[i+1]=(p[i+1]-b.cy)*s;p[i+2]=(p[i+2]-b.cz)*s
    }
  }
  const nb=measureBounds(parts)
  return {w:nb.w,h:nb.h,d:nb.d}
}
const MODEL_LIMIT=2400000
export function parseOBJ(text,library=null){
  const vs=[],vts=[],vns=[],faces=[],vertexColors=[],groups=new Map()
  let active='',colored=false
  const lines=String(text||'').split(/\r?\n/)
  let faceCount=0
  for(const raw of lines){
    const line=raw.split('#',1)[0].trim()
    if(!line||line[0]==='#')continue
    const parts=line.split(/\s+/)
    const tag=parts[0]
    if(tag==='v'){
      const x=Number(parts[1]),y=Number(parts[2]),z=Number(parts[3])
      if(![x,y,z].every(Number.isFinite))throw Error('OBJ 顶点数据有误')
      if(vs.length>=MODEL_LIMIT)throw Error('模型顶点过多，请先简化模型')
      vs.push([x,-y,-z])
      const color=parts.length===7||parts.length===8?parts.slice(4,7).map(Number):null
      if(color&&color.every(Number.isFinite)){
        const k=color.some(v=>v>1)?255:1
        vertexColors[vs.length-1]=color.map(v=>clamp(v/k,0,1)**2.2)
        colored=true
      }
    }else if(tag==='vt'){
      const u=Number(parts[1])||0,v=parts[2]!==undefined?Number(parts[2])||0:0
      vts.push([u,1-v])
    }else if(tag==='vn'){
      const x=Number(parts[1])||0,y=Number(parts[2])||0,z=Number(parts[3])||0
      vns.push([x,-y,-z])
    }else if(tag==='usemtl'){
      active=parts.slice(1).join(' ').slice(0,300)
    }else if(tag==='f'){
      if(!groups.has(active)){
        if(groups.size>=2048)throw Error('OBJ 材质分组过多，请合并材质')
        groups.set(active,[])
      }
      const group=groups.get(active)
      const tokens=parts.slice(1)
      if(tokens.length<3)continue
      const poly=tokens.map(tok=>{
        const seg=tok.split('/')
        const vi=resolveObjIndex(seg[0],vs.length)
        const ti=seg[1]?resolveObjIndex(seg[1],vts.length):-1
        const ni=seg[2]?resolveObjIndex(seg[2],vns.length):-1
        if(vi<0||vi>=vs.length)throw Error('OBJ 面引用了不存在的顶点')
        if(seg[1]&&(ti<0||ti>=vts.length))throw Error('OBJ 贴图坐标数据有误')
        if(seg[2]&&(ni<0||ni>=vns.length))throw Error('OBJ 法线数据有误')
        return {vi,ti,ni}
      })
      for(let i=1;i<poly.length-1;i++){
        const face=[poly[0],poly[i],poly[i+1]]
        faces.push(face);group.push(face)
        if(++faceCount>MODEL_LIMIT)throw Error('模型面数过多，请先简化模型')
      }
    }
  }
  if(!vs.length||!faces.length)throw Error('OBJ 文件中没有可用网格')
  if(vs.length>MODEL_LIMIT)throw Error('模型顶点过多，请先简化模型')
  let smooth=null
  if(vns.length===0||faces.some(f=>f.some(p=>p.ni<0))){
    smooth=vs.map(()=>[0,0,0])
    for(const f of faces){
      const a=vs[f[0].vi],b=vs[f[1].vi],c=vs[f[2].vi]
      const n=cross3(sub3(b,a),sub3(c,a))
      for(const p of f){const s=smooth[p.vi];s[0]+=n[0];s[1]+=n[1];s[2]+=n[2]}
    }
    smooth=smooth.map(n=>n[0]||n[1]||n[2]?unit3(n[0],n[1],n[2]):[0,0,1])
  }
  const parts=[]
  let vertexCount=0
  for(const [name,group] of groups){
  if(!group.length)continue
  const positions=[],normals=[],uvs=[],indices=[],colors=[],map=new Map()
  const get=p=>{
    const key=p.vi+'/'+p.ti+'/'+p.ni
    let idx=map.get(key)
    if(idx===undefined){
      idx=positions.length/3
      map.set(key,idx)
      const v=vs[p.vi]
      if(colored)colors.push(...(vertexColors[p.vi]||[1,1,1]),1)
      positions.push(v[0],v[1],v[2])
      const n=p.ni>=0?vns[p.ni]:(smooth?.[p.vi]||[0,0,1])
      normals.push(n[0],n[1],n[2])
      const uv=p.ti>=0?vts[p.ti]:[0,0]
      uvs.push(uv[0],uv[1])
    }
    return idx
  }
  for(const f of group){const a=get(f[0]),b=get(f[1]),c=get(f[2]);indices.push(a,b,c)}
  const material=library?.materials?.get(name)||{name,color:[1,1,1,1],texture:null,textureKey:null}
  parts.push({positions:new Float32Array(positions),normals:new Float32Array(normals),uvs:new Float32Array(uvs),indices:new Uint32Array(indices),colors:colored?new Float32Array(colors):undefined,material})
  vertexCount+=positions.length/3
  if(vertexCount>MODEL_LIMIT)throw Error('模型顶点过多，请先简化模型')
  }
  const bounds=normalizeParts(parts,640)
  return {format:'obj',parts,bounds,textures:library?.textures||{},notes:library?.notes||[],vertexCount,triCount:faceCount}
}
function resolveObjIndex(str,len){
  const n=parseInt(str,10)
  if(!Number.isFinite(n)||n===0)return -1
  return n<0?len+n:n-1
}
const GLTF_COMPONENTS={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16}
const GLTF_COMP_SIZE={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}
function accessorData(json,buffers,index,asInt=false){
  const acc=json.accessors?.[index]
  if(!acc)throw Error('模型数据结构缺失')
  const count=acc.count|0,n=GLTF_COMPONENTS[acc.type]
  if(count<=0||!n||!Number.isSafeInteger(acc.count)||acc.count!==count||count*n>MODEL_LIMIT*3||asInt&&n!==1)throw Error('模型数据结构有误或顶点数量过多')
  const out=asInt?new Uint32Array(count):new Float32Array(count*n)
  if(acc.sparse){
    const {count:m,indices:ix,values:val}=acc.sparse
    if(!Number.isInteger(m)||m<1||m>count||ix?.bufferView==null||val?.bufferView==null||![5121,5123,5125].includes(ix.componentType))throw Error('GLTF 稀疏数据结构无效')
    const load=(accessor,ints=false)=>accessorData({...json,accessors:[accessor]},buffers,0,ints)
    if(acc.bufferView!=null)out.set(load({...acc,sparse:null},asInt))
    const ids=load({...ix,count:m,type:'SCALAR',sparse:null},true)
    const data=load({...acc,count:m,sparse:null,bufferView:val.bufferView,byteOffset:val.byteOffset||0},asInt)
    for(let i=0;i<m;i++){
      if(ids[i]>=count||i&&ids[i]<=ids[i-1])throw Error('GLTF 稀疏顶点索引无效')
      out.set(data.subarray(i*n,(i+1)*n),ids[i]*n)
    }
    return out
  }
  if(acc.bufferView==null)return out
  const bv=json.bufferViews?.[acc.bufferView]
  if(!bv)throw Error('模型数据结构有误')
  const buf=buffers[bv.buffer]
  if(!buf)throw Error('模型引用的数据缺失')
  const size=GLTF_COMP_SIZE[acc.componentType]
  if(!size)throw Error('模型使用了不支持的顶点格式')
  const stride=bv.byteStride||size*n
  const base=(bv.byteOffset||0)+(acc.byteOffset||0)
  const end=base+(count-1)*stride+n*size
  if(!Number.isSafeInteger(base)||!Number.isSafeInteger(stride)||stride<n*size||base<0||end>buf.byteLength)throw Error('模型数据长度异常')
  const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength)
  const norm=!!acc.normalized
  for(let i=0;i<count;i++){
    const off=base+i*stride
    for(let c=0;c<n;c++){
      const o=off+c*size
      let v
      switch(acc.componentType){
        case 5120:v=dv.getInt8(o);if(norm)v=Math.max(v/127,-1);break
        case 5121:v=dv.getUint8(o);if(norm)v=v/255;break
        case 5122:v=dv.getInt16(o,true);if(norm)v=Math.max(v/32767,-1);break
        case 5123:v=dv.getUint16(o,true);if(norm)v=v/65535;break
        case 5125:v=dv.getUint32(o,true);break
        default:v=dv.getFloat32(o,true)
      }
      if(!Number.isFinite(v)||Math.abs(v)>1e12)throw Error('模型数据包含无效数值')
      out[i*n+c]=v
    }
  }
  return out
}
function nodeMatrix(node){
  if(Array.isArray(node.matrix)&&node.matrix.length===16)return node.matrix.slice()
  const t=node.translation||[0,0,0],r=node.rotation||[0,0,0,1],s=node.scale||[1,1,1]
  const [x,y,z,w]=r,x2=x+x,y2=y+y,z2=z+z
  const xx=x*x2,xy=x*y2,xz=x*z2,yy=y*y2,yz=y*z2,zz=z*z2,wx=w*x2,wy=w*y2,wz=w*z2
  return [
    (1-(yy+zz))*s[0],(xy+wz)*s[0],(xz-wy)*s[0],0,
    (xy-wz)*s[1],(1-(xx+zz))*s[1],(yz+wx)*s[1],0,
    (xz+wy)*s[2],(yz-wx)*s[2],(1-(xx+yy))*s[2],0,
    t[0],t[1],t[2],1
  ]
}
function mulMat(a,b){
  const out=new Array(16)
  for(let i=0;i<16;i++){
    const c=i&12,r=i&3
    out[i]=a[r]*b[c]+a[4+r]*b[c+1]+a[8+r]*b[c+2]+a[12+r]*b[c+3]
  }
  return out
}
function transformPos(m,x,y,z){
  return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]]
}
function transformNormal(m,x,y,z){
  const c0=[m[0],m[1],m[2]],c1=[m[4],m[5],m[6]],c2=[m[8],m[9],m[10]]
  const a=cross3(c1,c2),b=cross3(c2,c0),c=cross3(c0,c1),det=dot3(c0,a)
  if(Math.abs(det)<1e-12)return unit3(x,y,z)
  return unit3((x*a[0]+y*b[0]+z*c[0])/det,(x*a[1]+y*b[1]+z*c[1])/det,(x*a[2]+y*b[2]+z*c[2])/det)
}
function gltfImage(json,buffers,index,external){
  const img=json.images?.[index]
  if(!img)return null
  if(img.bufferView!=null){
    const bv=json.bufferViews?.[img.bufferView],buf=bv?buffers[bv.buffer]:null
    if(!bv||!buf)return null
    const start=bv.byteOffset||0,len=bv.byteLength||0
    if(start<0||start+len>buf.byteLength)return null
    return {bytes:buf.subarray(start,start+len),mime:img.mimeType||'image/png'}
  }
  if(img.uri&&/^data:/i.test(img.uri))return dataUriBytes(img.uri)
  if(img.uri&&external?.has(img.uri))return external.get(img.uri)
  return null
}
export function parseGLTF(json,binChunk=null,external=null){
  if(!json||typeof json!=='object')throw Error('GLTF 数据有误')
  const version=String(json.asset?.version||'')
  if(version&&!/^2\./.test(version))throw Error('仅支持 glTF 2.0 模型')
  if((json.extensionsRequired||[]).some(e=>/draco|meshopt/i.test(String(e))))throw Error('暂不支持 Draco / Meshopt 压缩模型，请导出未压缩的 GLB')
  const buffers=[]
  for(const [i,b] of (json.buffers||[]).entries()){
    if(b.uri){
      if(/^data:/i.test(b.uri))buffers[i]=dataUriBytes(b.uri).bytes
      else if(external?.has(b.uri))buffers[i]=external.get(b.uri).bytes
      else throw Error('GLTF 引用了外部文件 '+b.uri+'，请将 .bin 放回模型目录或导出内嵌 GLB')
    }else if(i===0&&binChunk)buffers[i]=binChunk
    else throw Error('GLTF 缺少缓冲区数据')
  }
  const notes=[],textures={},matCache=new Map()
  const materialFor=mi=>{
    if(mi==null||!json.materials?.[mi])return {color:[1,1,1,1],textureKey:null,texture:null}
    if(matCache.has(mi))return matCache.get(mi)
    const srcMat=json.materials[mi],pbr=srcMat.pbrMetallicRoughness||{}
    const color=Array.isArray(pbr.baseColorFactor)&&pbr.baseColorFactor.length===4?pbr.baseColorFactor.slice():[1,1,1,1]
    function picture(slot){
      const src=json.textures?.[slot?.index]?.source
      if(src==null)return null
      const key='t'+src
      if(textures[key])return key
      const data=gltfImage(json,buffers,src,external)
      if(!data){if(!notes.includes('已忽略外部贴图引用'))notes.push('已忽略外部贴图引用');return null}
      textures[key]={bytes:data.bytes,mime:data.mime||'image/png'}
      return key
    }
    const mat={color,linearFactor:true,name:String(srcMat.name||''),textureKey:picture(pbr.baseColorTexture),texture:null,
      normalKey:picture(srcMat.normalTexture),ormKey:picture(pbr.metallicRoughnessTexture),aoKey:picture(srcMat.occlusionTexture),
      emissiveKey:picture(srcMat.emissiveTexture),normalStrength:clamp(srcMat.normalTexture?.scale??1,0,4)*100,
      roughness:clamp(pbr.roughnessFactor??(pbr.metallicRoughnessTexture?1:.5),0,1)*100,
      metallic:clamp(pbr.metallicFactor??(pbr.metallicRoughnessTexture?1:0),0,1)*100}
    if(Array.isArray(srcMat.emissiveFactor)){
      const v=srcMat.emissiveFactor.slice(0,3),k=Math.max(...v)
      if(k>0&&v.length===3){
        mat.emission=k*100
        mat.emissionColor='#'+v.map(x=>Math.round(clamp(x/k,0,1)**(1/2.2)*255).toString(16).padStart(2,'0')).join('')
      }
    }else if(mat.emissiveKey)mat.emission=100
    matCache.set(mi,mat)
    return mat
  }
  const parts=[]
  let totalIndices=0,totalVertices=0
  const read=index=>accessorData(json,buffers,index)
  const rig=readGLTFRig(json,read,notes)
  const appendPrimitive=(prim,world,material,nodeIndex=-1)=>{
    const attrs=prim.attributes||{}
    if(attrs.POSITION==null)return
    if(json.accessors?.[attrs.POSITION]?.type!=='VEC3')throw Error('模型位置格式需要为 VEC3')
    const pos=accessorData(json,buffers,attrs.POSITION)
    const count=pos.length/3
    if(!count)return
    const idx=prim.indices!=null?accessorData(json,buffers,prim.indices,true):null
    if(idx){
      for(let i=0;i<idx.length;i++)if(idx[i]>=count)throw Error('模型索引数据异常')
    }
    const normSrc=attrs.NORMAL!=null?accessorData(json,buffers,attrs.NORMAL):null
    const uvSrc=attrs.TEXCOORD_0!=null?accessorData(json,buffers,attrs.TEXCOORD_0):null
    const positions=new Float32Array(count*3),normals=new Float32Array(count*3),uvs=new Float32Array(count*2)
    for(let i=0;i<count;i++){
      const x=pos[i*3],y=pos[i*3+1],z=pos[i*3+2]
      const p=transformPos(world,x,y,z)
      positions[i*3]=p[0];positions[i*3+1]=-p[1];positions[i*3+2]=-p[2]
      if(normSrc){
        const n=transformNormal(world,normSrc[i*3],normSrc[i*3+1],normSrc[i*3+2])
        normals[i*3]=n[0];normals[i*3+1]=-n[1];normals[i*3+2]=-n[2]
      }
      if(uvSrc){uvs[i*2]=uvSrc[i*2];uvs[i*2+1]=uvSrc[i*2+1]}
    }
    if(normSrc&&normSrc.length!==3*count||uvSrc&&uvSrc.length!==2*count)throw Error('模型顶点属性长度不一致')
    let colors
    if(attrs.COLOR_0!=null){
      const raw=accessorData(json,buffers,attrs.COLOR_0),step=raw.length/count
      if(step!==3&&step!==4)throw Error('模型顶点颜色数据无效')
      colors=new Float32Array(4*count)
      for(let j=0;j<count;j++)for(let c=0;c<4;c++)colors[4*j+c]=c===3&&step===3?1:raw[step*j+c]
    }
    const indices=idx?new Uint32Array(idx):(()=>{const a=new Uint32Array(count);for(let i=0;i<count;i++)a[i]=i;return a})()
    if(indices.length%3)throw Error('模型三角面索引不完整')
    totalIndices+=indices.length;totalVertices+=count
    if(totalIndices>MODEL_LIMIT*3)throw Error('模型面数过多，请先简化模型')
    if(totalVertices*3>MODEL_LIMIT)throw Error('模型顶点过多，请先简化模型')
    if(!normSrc)normals.set(computeNormals(positions,indices))
    else for(let i=0;i<normals.length;i+=3){const u=unit3(normals[i],normals[i+1],normals[i+2]);normals[i]=u[0];normals[i+1]=u[1];normals[i+2]=u[2]}
    if(parts.length>=4096)throw Error('模型部件过多，请先合并网格')
    const part={positions,normals,uvs,indices,material,colors}
    if(rig&&nodeIndex>=0)bindGLTFPart(part,rig,nodeIndex,json.nodes[nodeIndex].skin,attrs,pos,normSrc||computeNormals(pos,indices),read,notes)
    parts.push(part)
  }
  const nodes=json.nodes||[],meshes=json.meshes||[]
  const scene=json.scenes?.[json.scene??0]
  const children=new Set(nodes.flatMap(node=>node.children||[]))
  const roots=scene?.nodes?.length?scene.nodes:nodes.map((_,i)=>i).filter(i=>!children.has(i))
  const ident=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
  if(nodes.length){
    let walked=0
    const walk=(idx,parent,stack)=>{
      if(idx<0||idx>=nodes.length||stack.has(idx))return
      if(stack.size>96||++walked>100000)throw Error('模型节点层级过深或节点过多')
      const node=nodes[idx]
      const world=mulMat(parent,nodeMatrix(node))
      if(node.mesh!=null){
        const mesh=meshes[node.mesh]
        for(const prim of mesh?.primitives||[]){
          if((prim.mode??4)!==4){if(!notes.includes('已跳过非三角形图元'))notes.push('已跳过非三角形图元');continue}
          appendPrimitive(prim,world,materialFor(prim.material),idx)
        }
      }
      stack.add(idx)
      for(const c of node.children||[])walk(c,world,stack)
      stack.delete(idx)
    }
    for(const r of roots)walk(r,ident,new Set())
  }
  if(!parts.length&&meshes.length){
    for(const mesh of meshes)for(const prim of mesh.primitives||[]){
      if((prim.mode??4)!==4)continue
      appendPrimitive(prim,ident,materialFor(prim.material))
    }
  }
  if(!parts.length)throw Error('模型中不包含可用网格')
  const bounds=rig?finishRig(parts,rig,measureBounds):normalizeParts(parts,640)
  let vertexCount=0,triCount=0
  for(const p of parts){vertexCount+=p.positions.length/3;triCount+=p.indices.length/3}
  return {format:'gltf',parts,bounds,textures,notes,vertexCount,triCount,rig}
}
export function parseGLB(input){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input)
  if(bytes.length<12||bytes[0]!==0x67||bytes[1]!==0x6c||bytes[2]!==0x54||bytes[3]!==0x46)throw Error('GLB 文件头不正确')
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const version=dv.getUint32(4,true)
  if(version!==2)throw Error('仅支持 glTF 2.0 模型')
  let off=12,json=null,bin=null
  const total=Math.min(bytes.byteLength,dv.getUint32(8,true)||bytes.byteLength)
  while(off+8<=total){
    const len=dv.getUint32(off,true),type=dv.getUint32(off+4,true)
    off+=8
    if(off+len>bytes.byteLength)throw Error('GLB 数据不完整')
    if(type===0x4e4f534a)json=JSON.parse(new TextDecoder().decode(bytes.subarray(off,off+len)))
    else if(type===0x004e4942)bin=bytes.subarray(off,off+len)
    off+=len
  }
  if(!json)throw Error('GLB 缺少模型描述')
  const model=parseGLTF(json,bin)
  model.format='glb'
  return model
}
export function parseModel(input,name=''){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input)
  const ext=(/\.([a-z0-9]+)$/i.exec(name||'')||[])[1]?.toLowerCase()||''
  if(ext==='obj')return parseOBJ(new TextDecoder().decode(bytes))
  if(ext==='gltf'){
    let json
    try{json=JSON.parse(new TextDecoder().decode(bytes))}catch{throw Error('GLTF 文件不是有效的 JSON')}
    const model=parseGLTF(json)
    model.format='gltf'
    return model
  }
  if(ext==='glb')return parseGLB(bytes)
  if(bytes.length>=4&&bytes[0]===0x67&&bytes[1]===0x6c&&bytes[2]===0x54&&bytes[3]===0x46)return parseGLB(bytes)
  throw Error('仅支持 .glb、.gltf 和 .obj 格式的 3D 模型')
}
