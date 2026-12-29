// Only rewrite the shared asset table. Layer IDs, nested scenes, art generated
// from the built-in library and embedded masks remain in the document.
const slash=path=>String(path||'').replaceAll('\\','/')
const clean=n=>n.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().replace(/[. ]+$/,'')
const reserved=/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
export function portableName(s,fallback='Project'){
  let n=clean(Array.from(s||fallback).slice(0,60).join(''))||fallback
  return reserved.test(n)?'_'+n:n
}
export function relativeMedia(path){
  const parts=slash(path).split('/')
  return parts[0]==='.'&&parts[1]==='Media'&&parts.length>=4&&parts.slice(2).every(n=>
    !!n&&clean(n)===n&&!reserved.test(n)&&n!=='.'&&n!=='..')
}
const kind={video:'Video',audio:'Audio',image:'Images',model:'Models'}
export function collectPlan(doc,resources){
  const seen=new Map(),used=new Set(),files=[],missing=[]
  let embedded=0
  const assets=doc.assets.map(asset=>{
    const {path,previewStamp,shelfKey,url,builtin,...item}=asset
    if(item.basis){embedded++;return item}
    const media=resources.get(item.id)
    // Use the actually opened file, including resolved voice and shelf media.
    const from=media?.asset?.path||path
    if(!media||!from||!kind[item.type]){missing.push(asset.name);return item}
    const identity=slash(from).toLowerCase()
    let dest=seen.get(identity)
    if(!dest){
      const leaf=slash(from).split('/').pop(),dot=leaf.lastIndexOf('.')
      if(dot<0){missing.push(asset.name);return item}
      const base=portableName(leaf.slice(0,dot),'Asset'),ext=leaf.slice(dot)
      const dir='./Media/'+kind[asset.type]+'/'+(asset.type==='model'?String(files.length+1).padStart(4,'0')+'/':'')
      dest=dir+base+ext
      for(let n=2;used.has(dest.toLowerCase());n++)dest=dir+base+' ('+n+')'+ext
      if(!relativeMedia(dest)){missing.push(asset.name);return item}
      used.add(dest.toLowerCase());seen.set(identity,dest)
      files.push({path:from,dest})
    }
    return {...item,path:dest}
  })
  return {project:{...doc,assets},name:portableName(doc.title),files,missing,embedded}
}
// Recovery snapshots must still use absolute paths. A normal Save inside
// a package keeps its links relative even after moving the entire folder.
export function projectForSave(doc,file){
  if(!file||!doc.assets?.length)return doc
  const base=slash(file).replace(/[^/]*$/,'')
  if(!base)return doc
  const prefix=(base+'Media/').toLowerCase()
  let changed=false
  const assets=doc.assets.map(a=>{
    const path=slash(a.path)
    if(a.shelfKey||a.basis||!path.toLowerCase().startsWith(prefix))return a
    const local='./'+path.slice(base.length)
    if(!relativeMedia(local))return a
    changed=true
    return {...a,path:local}
  })
  return changed?{...doc,assets}:doc
}
