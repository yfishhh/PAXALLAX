// Folders are a presentation hierarchy. Never shuffle layers to group them:
// doing that would change adjustment layers, parenting and composite order.
export const folderLimit=24
export const tags=['','#dc9393','#e5b577','#9fb9e8','#c2a1e4','#9dccda']
const safeId=/^[a-z0-9_-]{1,80}$/i
const fieldFlags=['hidden','locked']
export const inFolder=(l,id)=>!!l.folders?.some(f=>f.id===id)
export const inherited=(l,key)=>!!l.folders?.some(f=>f[key]===true)
export function setFolders(l,path){
  for(const key of fieldFlags){
    const saved=key==='hidden'?'personalHidden':'personalLocked'
    if(path.some(f=>f[key])){
      if(!(saved in l))l[saved]=!!l[key]
      l[key]=true
    }else if(saved in l){
      l[key]=!!l[saved]
      delete l[saved]
    }
  }
  if(path.length)l.folders=path
  else delete l.folders
}
export function readFolders(l,registry=new Map()){
  if(l.folders==null)return
  if(!Array.isArray(l.folders)||l.folders.length>folderLimit)throw Error('图层文件夹层级有误')
  const seen=new Set()
  const path=l.folders.map(f=>{
    if(!f||typeof f.id!=='string'||!safeId.test(f.id)||f.id in Object.prototype||seen.has(f.id)||typeof f.name!=='string')throw Error('图层文件夹信息有误')
    seen.add(f.id)
    if(!registry.has(f.id))registry.set(f.id,{id:f.id,name:f.name.slice(0,128),tag:tags.includes(f.tag)?f.tag:'',hidden:!!f.hidden,locked:!!f.locked})
    return registry.get(f.id)
  })
  setFolders(l,path)
}
export function folderTree(layers){
  const tree=new Map()
  for(const l of layers){
    if(!l.folders)continue
    let depth=0
    for(const f of l.folders){
      let row=tree.get(f.id)
      if(!row){
        row={...f,depth,path:l.folders.slice(0,depth+1),ids:[],start:l.start,end:l.end}
        tree.set(f.id,row)
      }
      row.ids.push(l.id)
      row.start=Math.min(row.start,l.start)
      row.end=Math.max(row.end,l.end)
      depth++
    }
  }
  return tree
}
export function changeFolder(p,id,props){
  let count=0
  for(const l of p.layers)if(inFolder(l,id)){
    const next=props?l.folders.map(f=>f.id===id?{...f,...props}:f):l.folders.filter(f=>f.id!==id)
    setFolders(l,next)
    count++
  }
  return count>0
}
export function groupLayers(p,ids,descriptor){
  const picked=new Set(ids),items=p.layers.filter(l=>picked.has(l.id))
  if(!items.length)return false
  // Wrap whole existing subfolders; grouping a subset creates a subgroup.
  let depth=0
  const tree=folderTree(p.layers)
  for(const f of items[0].folders||[]){
    if(!items.every(l=>l.folders?.[depth]?.id===f.id)||tree.get(f.id).ids.length===items.length)break
    depth++
  }
  if(items.some(l=>(l.folders?.length||0)>=folderLimit))return false
  const members=new Set(items.map(l=>l.id)),whole=new Set([...tree.values()].filter(f=>f.ids.every(id=>members.has(id))).map(f=>f.id))
  for(const l of items){
    const old=l.folders||[]
    const parent=old.slice(0,depth)
    // Partial branches cannot acquire two different parents.
    const tail=old.slice(depth).filter(f=>whole.has(f.id))
    setFolders(l,[...parent,descriptor,...tail])
  }
  return true
}
export function moveToFolder(p,ids,target){
  const picked=new Set(ids),path=target?folderTree(p.layers).get(target)?.path:[]
  if(!path)return false
  let count=0
  for(const l of p.layers)if(picked.has(l.id)){
    setFolders(l,[...path]);count++
  }
  return !!count
}
export function folderRows(layers,folded){
  const all=folderTree(layers),covered=new Set()
  if(!all.size)return null
  let prev=[]
  return layers.map(l=>{
    const path=l.folders||[],heads=[],now=[]
    let closed=false
    for(let j=0;j<path.length;j++){
      const {id}=path[j]
      now.push(id)
      closed=folded?.[id]===true
      if(prev[j]!==id&&(!closed||!covered.has(id)))heads.push(all.get(id))
      if(closed){covered.add(id);break}
    }
    prev=now
    return {heads,closed}
  })
}
