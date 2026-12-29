import {equalValue} from './preview-impact.mjs'

// Paint the original premultiplied compositor bytes. No canvas conversion,
// colour transforms, proxies, speculative decoding or changes to a project.
// Identical tiles share their data across frames. Shared records hold
// immutable typed arrays, never a texture from a disposed WebGL context.
const edge=256
const MB=1024*1024
export const freezeLimit=mb=>Math.floor(mb*MB*.7)
const memoryError=()=>new Error('冻结所需空间超过缓存预算。请缩短范围，或在预览缓存中提高内存上限。')
function sameTile(pixels,stride,x,y,w,h,prior){
  if(!prior)return false
  const a=prior.words
  for(let j=0,t=0;j<h;j++){
    for(let n=(y+j)*stride+x,end=n+w;n<end;n++,t++)if(a[t]!==pixels[n])return false
  }
  return true
}
function solid(pixels,stride,x,y,w,h){
  const word=pixels[y*stride+x]
  for(let j=0;j<h;j++)for(let n=(y+j)*stride+x,end=n+w;n<end;n++)if(pixels[n]!==word)return
  return word
}
export class TileBook{
  constructor(w,h,from,end,budget){
    this.w=w;this.h=h;this.from=from;this.end=end
    this.budget=budget;this.palette=new Map()
    this.runs=[];this.serial=0;this.bytes=0;this.rendered=0
    if(w*h*4>budget||end<=from)throw memoryError()
  }
  charge(n){
    if(this.bytes+n>this.budget)throw memoryError()
    this.bytes+=n
  }
  write(f,until,bytes){
    const previous=this.runs.at(-1),{w:width,h:height}=this
    if(f!==(previous?.end??this.from)||until<=f||until>this.end||bytes.byteLength!==width*height*4)throw Error('冻结帧不连续，请重试。')
    const pixels=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
    const tiles=[]
    let changed=false
    for(let y=0;y<height;y+=edge)for(let x=0;x<width;x+=edge){
      const w=Math.min(edge,width-x),h=Math.min(edge,height-y)
      const prior=previous?.tiles[tiles.length]
      if(sameTile(pixels,width,x,y,w,h,prior)){tiles.push(prior);continue}
      changed=true
      const fill=solid(pixels,width,x,y,w,h)
      const key=fill!=null?fill+'-'+w+'-'+h:null
      if(key&&this.palette.has(key)){tiles.push(this.palette.get(key));continue}
      this.charge(4*w*h+128)
      const words=new Uint32Array(w*h)
      if(fill!=null)words.fill(fill)
      else for(let row=0;row<h;row++){
        const i=(y+row)*width+x
        words.set(pixels.subarray(i,i+w),row*w)
      }
      const tile={id:++this.serial,words,data:new Uint8Array(words.buffer)}
      if(key&&this.palette.size<512)this.palette.set(key,tile)
      tiles.push(tile)
    }
    this.rendered++
    if(!changed&&previous)previous.end=until
    else{
      this.charge(64+8*tiles.length)
      this.runs.push({start:f,end:until,tiles})
    }
  }
  at(f){
    if(!Number.isInteger(f)||f<this.from||f>=this.end)return
    let a=0,b=this.runs.length
    while(a<b){const i=(a+b)>>>1;if(this.runs[i].end<=f)a=i+1;else b=i}
    return this.runs[a]
  }
}
function dependencies(doc,id){
  const nodes=new Set([id]),assets=new Set()
  for(const key of nodes){
    const c=doc.comps[key]
    for(const l of c.layers){
      if(l.type==='comp')nodes.add(l.compId)
      for(const item of [l,...Object.values(l.materials||{})])if(item){
        for(const k of Object.keys(item))if((k==='asset'||k.endsWith('Asset'))&&typeof item[k]==='string')assets.add(item[k])
      }
    }
  }
  return {nodes,assets}
}
export class FreezeBank{
  entries=new Map()
  version=0
  bytes=0
  hits=0
  issue=''
  changed(){
    this.version++
    this.onChange?.(this.bytes)
  }
  commit(doc,id,book){
    const node=doc.comps?.[id]
    if(!node||node.width!==book.w||node.height!==book.h||book.runs.at(-1)?.end!==book.end)throw Error('冻结未完成，请重新生成。')
    const deps=dependencies(doc,id)
    book.palette.clear()
    this.bytes+=book.bytes-(this.entries.get(id)?.book.bytes||0)
    this.entries.set(id,{node,book,token:{},...deps})
    this.issue=''
    this.changed()
  }
  drop(id,reason=''){
    const record=this.entries.get(id)
    if(!record)return false
    this.entries.delete(id)
    this.bytes-=record.book.bytes
    this.issue=reason
    this.changed()
    return true
  }
  clear(){
    this.issue='';this.hits=0
    if(!this.entries.size)return
    this.entries.clear();this.bytes=0;this.changed()
  }
  trim(limit){
    for(const id of this.entries.keys()){
      if(this.bytes<=limit)break
      this.drop(id,'内存上限已调低，部分冻结已释放。')
    }
  }
  invalidateAsset(id){
    for(const [key,entry] of this.entries)if(entry.assets.has(id))this.drop(key,'素材已变化，相关预合成已恢复实时渲染。')
  }
  // State updates create new document shells even for a transform in the
  // parent. Validate only the frozen subtree and its source dependencies.
  sync(prev,next){
    if(!this.entries.size||prev===next)return
    if(!prev||!next){this.clear();return}
    const checked=new Map()
    let a,b
    for(const [id,entry] of this.entries){
      let valid=entry.node===prev.comps?.[id]
      if(valid&&prev.comps!==next.comps)for(const cid of entry.nodes){
        if(!checked.has(cid))checked.set(cid,!!next.comps?.[cid]&&equalValue(prev.comps?.[cid],next.comps?.[cid]))
        if(!checked.get(cid)){valid=false;break}
      }
      if(valid&&prev.assets!==next.assets&&entry.assets.size){
        a??=new Map(prev.assets.map(a=>[a.id,a]))
        b??=new Map(next.assets.map(a=>[a.id,a]))
        for(const asset of entry.assets)if(!equalValue(a.get(asset),b.get(asset))){valid=false;break}
      }
      if(valid)entry.node=next.comps[id]
      else this.drop(id,'预合成内容已变化，已恢复实时渲染。')
    }
  }
  get(p,id){
    const e=this.entries.get(id)
    return e&&e.node===p.comps?.[id]?e:undefined
  }
  // Skip a complete nested video only when the texture is guaranteed.
  covers(p,id,f){
    const e=this.get(p,id)
    return !!(e&&e.book.from===0&&e.book.end===e.node.frames&&e.book.at(f))
  }
}
export const frozen=new FreezeBank()
export function uploadFrozen(gl,cache,record,f){
  const run=record?.book.at(f)
  if(!run)return false
  const {w:width,h:height}=record.book
  const reuse=cache.frozenToken===record.token
  if(!reuse){
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    cache.frozenIds=new Uint32Array(run.tiles.length)
    cache.frozenToken=record.token
  }
  const ids=cache.frozenIds
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false)
  try{
    let i=0
    for(let y=0;y<height;y+=edge)for(let x=0;x<width;x+=edge){
      const tile=run.tiles[i]
      if(ids[i]!==tile.id){
        gl.texSubImage2D(gl.TEXTURE_2D,0,x,y,Math.min(edge,width-x),Math.min(edge,height-y),gl.RGBA,gl.UNSIGNED_BYTE,tile.data)
        ids[i]=tile.id
      }
      i++
    }
  }finally{gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)}
  frozen.hits++
  return true
}
