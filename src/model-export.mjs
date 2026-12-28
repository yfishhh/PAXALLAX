import {writeRig} from './rig-export.mjs'
import {cutMaterial} from './fracture-spec.mjs'
import {paintBuffers,paintSource,layoutFor,tileAt} from './mesh-paint.mjs'
import {clamp,rad,cross,sub,dot} from './math.mjs'
import {vertex} from './mesh-pick.mjs'
import {resources} from './media.mjs'
import {native,call,download} from './bridge.mjs'

function channels(color){
  const n=parseInt((color||'#ffffff').slice(1),16)
  return [(n>>16)/255,((n>>8)&255)/255,(n&255)/255]
}
function canvas(w,h){
  const e=document.createElement('canvas');e.width=w;e.height=h
  return e
}
function mappedUV(part,l){
  const a=part.uvs,u=new Float32Array(a.length)
  const t=(l.texRotate||0)*rad,c=Math.cos(t),s=Math.sin(t)
  for(let i=0;i<a.length;i+=2){
    const x=a[i]-.5,y=a[i+1]-.5
    u[i]=(c*x-s*y)*(l.texRepeatU??1)+.5+(l.texOffsetU||0)
    u[i+1]=(s*x+c*y)*(l.texRepeatV??1)+.5+(l.texOffsetV||0)
  }
  return u
}
function toCanvas(el){
  if(el instanceof HTMLCanvasElement)return el
  const w=el.naturalWidth||el.width,h=el.naturalHeight||el.height
  const k=Math.min(1,4096/Math.max(w,h))
  const c=canvas(Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k)))
  c.getContext('2d').drawImage(el,0,0,c.width,c.height)
  return c
}
// Bake the source UVs into the padded paint atlas. Material and brush keep
// their alignment even in viewers supporting a single TEXCOORD attribute.
function flatten(source,part,uv,paint,tint){
  const grid=layoutFor(part),image=canvas(grid.size,grid.size)
  const g=image.getContext('2d',{willReadFrequently:true})
  if(source){
    const tex=toCanvas(source),pattern=g.createPattern(tex,'repeat'),w=tex.width,h=tex.height
    g.fillStyle=pattern
    const I=part.indices
    for(let f=0;f<I.length/3;f++){
      const {ox,oy,pad,inner,tile}=tileAt(grid,f),a=I[3*f]*2,b=I[3*f+1]*2,c=I[3*f+2]*2
      const ux=w*(uv[b]-uv[a])/inner,uy=w*(uv[c]-uv[a])/inner
      const vx=h*(uv[b+1]-uv[a+1])/inner,vy=h*(uv[c+1]-uv[a+1])/inner
      const x=ox+pad,y=oy+pad
      const m=new DOMMatrix([ux,vx,uy,vy,w*uv[a]-ux*x-uy*y,h*uv[a+1]-vx*x-vy*y])
      if(Math.abs(ux*vy-uy*vx)>1e-11){
        pattern.setTransform(m.inverse())
        g.fillRect(ox,oy,tile,tile)
      }else{
        const fx=((uv[a]%1)+1)%1,fy=((uv[a+1]%1)+1)%1
        g.drawImage(tex,Math.floor(fx*w),Math.floor(fy*h),1,1,ox,oy,tile,tile)
      }
    }
    if(tint?.some(v=>v<.99999)){
      const img=g.getImageData(0,0,image.width,image.height),d=img.data
      for(let i=0;i<d.length;i+=4){d[i]*=tint[0];d[i+1]*=tint[1];d[i+2]*=tint[2]}
      g.putImageData(img,0,0)
    }
  }else{
    g.fillStyle='rgb('+tint.map(x=>Math.round(255*x)).join(',')+')'
    g.fillRect(0,0,grid.size,grid.size)
  }
  if(paint){g.globalCompositeOperation='source-atop';g.drawImage(paint,0,0)}
  return image
}
function packedSurface(r,m,fromPacked){
  const w=Math.min(4096,Math.max(r?.width||0,m?.width||0)),h=Math.min(4096,Math.max(r?.height||0,m?.height||0))
  const canvasOut=canvas(w,h),g=canvasOut.getContext('2d',{willReadFrequently:true})
  if(r)g.drawImage(r,0,0,w,h)
  const img=g.getImageData(0,0,w,h),d=img.data
  let metal=null
  if(m){g.clearRect(0,0,w,h);g.drawImage(m,0,0,w,h);metal=g.getImageData(0,0,w,h).data}
  for(let i=0;i<d.length;i+=4){
    d[i]=255;d[i+1]=r?d[i+1]:255;d[i+2]=metal?metal[i+(fromPacked?2:0)]:255;d[i+3]=255
  }
  g.putImageData(img,0,0);return canvasOut
}
const bytesOf=async el=>{
  const blob=await new Promise((resolve,reject)=>toCanvas(el).toBlob(b=>b?resolve(b):reject(Error('贴图编码失败')),'image/png'))
  return new Uint8Array(await blob.arrayBuffer())
}
const pad4=n=>(n+3)&~3
export async function glbBytes(data,l,progress=()=>{},motion=null){
  if(motion&&l.breakOn)throw Error('破碎模型可导出当前帧的静态 GLB，导出骨骼动作请先关闭破碎。')
  if(!data||!data.triangles)throw Error('没有可以导出的网格')
  const primitives=[],chunks=[],doc={
    asset:{version:'2.0',generator:'PAXALLAX3.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:l.name,mesh:0}],
    meshes:[{name:l.name,primitives}],accessors:[],bufferViews:[],materials:[],textures:[],images:[]
  }
  let offset=0
  function append(bytes,target){
    const view={buffer:0,byteOffset:offset,byteLength:bytes.byteLength}
    if(target)view.target=target
    chunks.push({offset,bytes});offset=pad4(offset+bytes.byteLength)
    if(offset>42*1024*1024)throw Error('模型超过单次导出上限 42 MB，请降低细分或贴图分辨率')
    return doc.bufferViews.push(view)-1
  }
  function attr(arr,n,bounds=false){
    const bufferView=append(new Uint8Array(arr.buffer,arr.byteOffset,arr.byteLength),n===1?34963:34962)
    const spec={bufferView,count:arr.length/n,componentType:n===1?5125:5126,type:n===1?'SCALAR':'VEC'+n}
    if(bounds){
      const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x)
      for(let i=0;i<arr.length;i++){const j=i%3;min[j]=Math.min(min[j],arr[i]);max[j]=Math.max(max[j],arr[i])}
      spec.min=min;spec.max=max
    }
    return doc.accessors.push(spec)-1
  }
  const textureCache=new Map()
  async function image(el){
    if(textureCache.has(el))return {index:textureCache.get(el)}
    const bufferView=append(await bytesOf(el))
    const source=doc.images.push({mimeType:'image/png',bufferView})-1
    const index=doc.textures.push({source})-1
    textureCache.set(el,index);return {index}
  }
  const parts=data.model.parts
  const bind=motion?await writeRig(doc,append,data.source,motion,progress):null
  for(let i=0;i<parts.length;i++){
    progress(i,parts.length)
    const part=parts[i],override=part.fractureInterior?cutMaterial(l):l.materials?.[i]||{},m={...l,...override},material=part.material||{}
    if(!part.indices.length)continue
    const base=channels(m.fill).map((v,k)=>v*(override.fill||m.ignoreBaseColor?1:Math.max(0,material.color?.[k]??1)**(material.linearFactor?1/2.2:1)))
    const alpha=material.color?.[3]??1
    const surface=part.paintBase||part,paint=paintSource(surface,l.paint?.[i])
    const ref=bind?data.source.parts[i]:null
    if(bind&&(!ref?.bindP||ref.bindP.length!==part.positions.length||ref.indices.length!==part.indices.length))throw Error('模型拓扑已变更，请导出静态姿势或还原网格。')
    const raw=bind?{...part,positions:ref.bindP,normals:ref.bindN}:part
    const geo=paint&&!raw.paintUV?paintBuffers(raw):raw
    if(!geo)throw Error('绘制贴图面数过多，请先减少细分。')
    const {scale}=data,positions=bind?geo.positions:geo.positions.map((x,k)=>x*scale[k%3]*(k%3?-1:1)/100)
    const normals=bind?geo.normals.slice():geo.normals.map((x,k)=>x*(k%3?-1:1)/scale[k%3])
    for(let j=0;j<normals.length;j+=3){
      const size=Math.hypot(normals[j],normals[j+1],normals[j+2])
      if(!size)normals[j+2]=1
      else for(let k=j;k<j+3;k++)normals[k]/=size
    }
    const indices=new Uint32Array(geo.indices)
    for(let j=0;j<indices.length;j+=3){
      const a=indices[j],b=indices[j+1],c=indices[j+2]
      const v=vertex(geo,a)
      const n=cross(sub(vertex(geo,b),v),sub(vertex(geo,c),v))
      if(dot(n,geo.normals.subarray(a*3,a*3+3))<0){indices[j+1]=c;indices[j+2]=b}
    }
    const uv=mappedUV(surface,m)
    const attributes={POSITION:attr(positions,3,true),NORMAL:attr(normals,3),TEXCOORD_0:attr(paint?geo.paintUV:uv,2)}
    if(geo.colors)attributes.COLOR_0=attr(geo.colors,4)
    const pbr={baseColorFactor:[...(paint?[1,1,1]:base.map(x=>clamp(x,0,1)**2.2)),alpha],
      metallicFactor:clamp(m.metallic*.01,0,1),roughnessFactor:clamp(m.roughness*.01,0,1)}
    const mat={name:material.name||l.name+' '+(i+1),pbrMetallicRoughness:pbr,doubleSided:true}
    const source=(slot,key)=>{
      if(m[slot]==='off')return null
      if(m[slot]&&m[slot]!=='auto'){
        const entry=resources.get(m[slot])?.el
        if(!entry)throw Error('请先重新链接模型使用的贴图')
        return entry
      }
      return slot==='textureAsset'&&m[slot]!=='auto'?null:material[key]
    }
    const main=source('textureAsset','texture')
    if(paint||main)pbr.baseColorTexture=await image(paint?flatten(main,surface,uv,paint,base):main)
    if(alpha<1||main)mat.alphaMode='BLEND'
    const mapped=el=>paint?flatten(el,surface,uv):el
    const r=source('roughnessAsset','ormImage'),metal=source('metallicAsset','ormImage')
    if(r||metal){
      const combined=packedSurface(r,metal,!!metal&&metal===material.ormImage)
      pbr.metallicRoughnessTexture=await image(mapped(combined))
    }
    for(const [key,name,field] of [['normalAsset','normalImage','normalTexture'],['occlusionAsset','aoImage','occlusionTexture'],['emissiveAsset','emissiveImage','emissiveTexture']]){
      const el=source(key,name)
      if(el)mat[field]=await image(mapped(el))
    }
    if(mat.normalTexture)mat.normalTexture.scale=m.normalStrength*.01
    if(m.emission||mat.emissiveTexture)mat.emissiveFactor=channels(m.emissionColor).map(c=>clamp(c**2.2*m.emission*.01,0,1))
    const materialIndex=doc.materials.push(mat)-1
    const primitive={attributes,indices:attr(indices,1),material:materialIndex}
    if(bind)bind(i,primitive,paint)
    else primitives.push(primitive)
  }
  if(!doc.images.length){delete doc.images;delete doc.textures}
  doc.buffers=[{byteLength:offset}]
  const json=new TextEncoder().encode(JSON.stringify(doc))
  const start=20+pad4(json.length),bytes=new Uint8Array(start+8+offset),view=new DataView(bytes.buffer)
  const write=(j,v)=>view.setUint32(j,v,true)
  write(0,0x46546c67);write(4,2);write(8,bytes.length);write(12,pad4(json.length));write(16,0x4e4f534a)
  bytes.fill(32,20,start);bytes.set(json,20)
  write(start,offset);write(start+4,0x004e4942)
  for(const item of chunks)bytes.set(item.bytes,start+8+item.offset)
  return bytes
}
export async function saveModel(data,l,progress,motion=null){
  const bytes=await glbBytes(data,l,progress,motion)
  const name=l.name.replace(/\.(?:glb|gltf|obj|fbx)$/i,'')+(motion?'-motion':'')+'.glb',blob=new Blob([bytes],{type:'model/gltf-binary'})
  if(!native){download(name,blob);return name}
  const base64=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.onerror=()=>reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return call('meshSave',{name,base64})
}
