import {id,layer} from './project.mjs'
import {setFolders} from './folders.mjs'
import {matchArtwork} from './psd-layers.mjs'
import {textureRoles} from './model-spec.mjs'
import {sections} from './comps.mjs'

const maxFile=512*1024*1024
export async function readArtwork(file,{signal,merged=false,progress}={}){
  signal?.throwIfAborted()
  const response=file.file?null:await fetch(file.url,{signal,cache:'no-store'})
  if(response&&!response.ok)throw Error('无法读取 PSD，请重新选择源文件')
  if((file.file?.size||Number(response?.headers.get('content-length')))>maxFile)throw Error('PSD 超过 512 MB，请分成多个文件导入')
  const buffer=await (file.file||response).arrayBuffer()
  if(buffer.byteLength>maxFile)throw Error('PSD 超过 512 MB，请分成多个文件导入')
  signal?.throwIfAborted()
  const worker=new Worker(new URL('psd-worker.js',import.meta.url))
  let cancel
  try{return await new Promise((resolve,reject)=>{
    cancel=()=>reject(new DOMException('Cancelled','AbortError'))
    signal?.addEventListener('abort',cancel,{once:true})
    worker.onerror=e=>{e.preventDefault();reject(Error(e.message||'PSD 解码中断，请检查文件大小和格式'))}
    worker.onmessage=({data})=>{
      if(data.progress)progress?.(data.progress)
      else if(data.error)reject(Error(data.error))
      else resolve(data.result)
    }
    worker.postMessage({buffer,merged,inline:!file.path},[buffer])
  })}finally{worker.terminate();signal?.removeEventListener('abort',cancel)}
}
export async function psdSource(file,item,register,assetId){
  const inline=typeof item.image==='string'
  const url=inline?item.image:URL.createObjectURL(item.image)
  if(inline&&!url.startsWith('data:image/png;base64,'))throw Error('PSD 内嵌图片有误')
  try{return await register({type:'image',name:item.name,path:file.path,url,id:assetId})}
  catch(e){if(!inline)URL.revokeObjectURL(url);throw e}
}
export function psdRestore(register,resolve,active,assets){
  const groups=new Map()
  for(const a of assets)if(a.psd&&!a.psd.png){
    if(!groups.has(a.psd.book))groups.set(a.psd.book,[])
    groups.get(a.psd.book).push(a)
  }
  // One PSD decode serves every layer of a source, even if restore runs in parallel.
  const sources=new Map()
  return async asset=>{
    if(asset.psd.png){
      if(active())await psdSource({}, {name:asset.name,image:asset.psd.png},register,asset.id)
      return
    }
    const key=(asset.psd.merged?'merged/':'layers/')+asset.path
    if(!sources.has(key))sources.set(key,(async()=>{
      const file=await resolve(asset)
      if(!active())return
      return {file,decoded:await readArtwork(file,{merged:!!asset.psd.merged}),books:new Map()}
    })())
    const data=await sources.get(key)
    if(!data||!active())return
    const book=asset.psd.book
    if(!data.books.has(book)){
      const pairs=matchArtwork(groups.get(book),data.decoded.items)
      data.books.set(book,new Map([...pairs].map(([item,a])=>[a.id,item])))
    }
    const item=data.books.get(book).get(asset.id)
    if(!item)throw Error('PSD 中找不到原图层，请重新链接')
    const {file}=data
    if(file.path)asset.path=file.path
    // Keep the edit's original geometry until Sync applies the new offsets and dimensions.
    await psdSource(file,item,register,asset.id)
  }
}

export function placeArtwork(p,doc,{decoded,file,assets,book,frame,refresh,scaleMode},remap){
  const previous=p.assets.filter(a=>a.psd?.book===book)
  const sourceName=file.name.replace(/\.psd$/i,'')
  const root={id:book,name:sourceName,tag:''},groups=new Map()
  const size=scaleMode==='actual'?1:Math.min(1,p.width/decoded.width,p.height/decoded.height)
  const rows=[],updates=new Map(),used=new Set()
  const matches=refresh?matchArtwork(previous,decoded.items):null
  for(const [index,item] of decoded.items.entries()){
    const a=assets[index],match=matches?.get(item)
    if(!a)continue
    a.psd={book,key:item.key,fallback:item.fallback,name:file.name,merged:decoded.merged,
      x:item.left+item.w/2-decoded.width/2,y:item.top+item.h/2-decoded.height/2}
    if(!file.path)a.psd.png=item.image
    if(match&&!used.has(match.id)){
      used.add(match.id)
      updates.set(match.id,{a,item,match})
      continue
    }
    if(refresh)continue
    const path=[root,...item.folders.map(f=>{
      if(!groups.has(f.key))groups.set(f.key,{id:id(),name:f.name,hidden:f.hidden})
      return groups.get(f.key)
    })]
    const l=layer(p,'image',frame,{asset:a.id,name:item.name,blend:item.blend,opacity:item.opacity,hidden:item.hidden,
      w:item.w,h:item.h,x:p.width/2+a.psd.x*size,y:p.height/2+a.psd.y*size,scale:size*100})
    setFolders(l,path)
    rows.push(l)
  }
  if(refresh){
    if(!updates.size)throw Error('没有匹配的原图层，请检查 PSD 或作为新文件导入')
    const map=new Map(p.assets.map((a,i)=>[a.id,i]))
    for(const [k,{a}] of updates)p.assets[map.get(k)]=a
    for(const c of sections(doc))for(const l of c.layers){
      const change=updates.get(l.asset)
      // Visit only referenced texture slots, even for a very large PSD.
      const refs=new Set([l.particleAsset,l.goboAsset])
      for(const item of [l,...Object.values(l.materials||{})])for(const name of textureRoles)if(item?.[name])refs.add(item[name])
      for(const ref of refs)if(ref&&updates.has(ref))remap(l,ref,updates.get(ref).a.id)
      if(!change)continue
      const {a,item,match}=change
      l.asset=a.id
      if(l.name===match.name)l.name=item.name
      if(l.w===match.width)l.w=a.width
      if(l.h===match.height)l.h=a.height
      for(const axis of ['x','y']){
        const d=(a.psd[axis]-match.psd[axis])*l.scale/100
        if(!Number.isFinite(d)||!d)continue
        l[axis]+=d
        for(const k of l.k.position||[])k.v[axis==='x'?0:1]+=d
      }
    }
    return {updated:updates.size,missing:previous.length-updates.size,extra:assets.length-updates.size,used,keep:new Set([...updates.values()].map(q=>q.a.id))}
  }
  if(p.layers.length+rows.length>10000)throw Error('图层数量超出上限，请分批导入')
  p.assets.push(...assets)
  p.layers.unshift(...rows)
  return {rows}
}
