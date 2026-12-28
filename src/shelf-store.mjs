import {call,native,pick} from './bridge.mjs'
import {basisFile} from './shelf-art.mjs'

const extensions={image:'png jpg jpeg avif bmp webp',video:'mp4 mov m4v mkv webm avi ts mpg wmv',model:'glb',audio:'wav ogg mp3 aac m4a flac opus wma'}
export function shelfType(name){
  const ext=name?.toLowerCase().split('.').at(-1)
  return Object.keys(extensions).find(k=>extensions[k].split(' ').includes(ext))
}
export const canCollect=a=>!!a&&!isManaged(a)&&shelfType(a.name||a.path)===a.type
export const isManaged=a=>!!(a.shelfKey||a.basis)
export const shelfLabel=(s,max=180)=>String(s||'').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,max).trim()
export function packPeaks(peaks){
  if(!peaks?.length)return ''
  const n=Math.min(peaks.length,120)
  const data=[]
  for(let i=0;i<n;i++){
    let v=0
    for(let j=Math.floor(i*peaks.length/n);j<(i+1)*peaks.length/n;j++)v=Math.max(v,peaks[j])
    data.push(Math.min(255,Math.round(v*255)))
  }
  return btoa(String.fromCharCode(...data))
}
export const unpackPeaks=preview=>{
  if(!preview||preview.startsWith('data:'))return []
  try{return Float32Array.from(atob(preview),x=>x.charCodeAt(0)/255)}catch{return []}
}
export async function chooseShelfFiles(sound,files){
  if(native)return await call(files?'drop':'import',{single:false,filter:sound?'sound':'shelf'},files)||[]
  const accept=Object.entries(extensions).filter(([type])=>(type==='audio')===sound).flatMap(([,list])=>list.split(' ').map(t=>'.'+t)).join(',')
  return Array.from(files||await pick(accept,true),file=>({file,type:shelfType(file.name),name:file.name}))
}

// The desktop service owns the authoritative files. For browser use and
// tests keep separate IndexedDB object stores for blobs and the small index.
let connection
async function webDB(){
  if(!connection)connection=new Promise((ok,no)=>{
    const req=indexedDB.open('pax-media-v1',1)
    req.onupgradeneeded=()=>{
      req.result.createObjectStore('files')
      req.result.createObjectStore('index',{keyPath:'key'})
    }
    req.onerror=()=>no(req.error)
    req.onsuccess=()=>{
      const db=req.result
      db.onversionchange=()=>{db.close();connection=null}
      ok(db)
    }
  }).catch(e=>{connection=null;throw e})
  return connection
}
async function transact(stores,mode,perform){
  const db=await webDB()
  return new Promise((ok,no)=>{
    const tx=db.transaction(stores,mode)
    let result,error
    tx.oncomplete=()=>ok(result)
    tx.onabort=()=>no(error||tx.error||Error('写入中断，请重试'))
    perform(tx,v=>{result=v},e=>{error=e;tx.abort()})
  })
}
const fetchRecord=(store,key)=>transact([store],'readonly',(tx,set)=>{
  const req=key?tx.objectStore(store).get(key):tx.objectStore(store).getAll()
  req.onsuccess=()=>set(req.result)
})
export async function listShelf(){
  if(!native)return {items:await fetchRecord('index'),broken:0,directory:''}
  const items=[]
  let after='',broken=0,directory=''
  do{
    const page=await call('shelfList',{after})
    after=page.after;broken+=page.broken;directory=page.directory;items.push(...page.items)
  }while(after)
  return {items,broken,directory}
}
export async function saveShelfFile(a,r,group=''){
  const {name,type}=a
  const preview=type==='audio'?packPeaks(r.peaks):r.thumb||''
  const record={name:shelfLabel(name),type,group:shelfLabel(group,48),preview,duration:a.duration||0,
    width:a.width||0,height:a.height||0,hasAudio:!!a.hasAudio}
  if(native)return call('shelfSave',{...record,path:a.path})
  const res=await fetch(r.url)
  if(!res.ok)throw Error('无法读取源文件，请重新导入。')
  const bytes=await res.arrayBuffer()
  if(!bytes.byteLength)throw Error('无法保存空文件。')
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  const key=Array.from(hash,v=>v.toString(16).padStart(2,'0')).join('')+'.'+name.toLowerCase().split('.').at(-1)
  const blob=new Blob([bytes],{type:res.headers.get('Content-Type')||'application/octet-stream'})
  return transact(['files','index'],'readwrite',(tx,set)=>{
    const index=tx.objectStore('index'),files=tx.objectStore('files'),req=index.get(key)
    req.onsuccess=()=>{
      const old=req.result
      const item=old?{...old,archived:false,revision:crypto.randomUUID()}:
        {...record,key,created:Date.now(),revision:crypto.randomUUID(),size:blob.size,pinned:false,archived:false}
      files.put(blob,key)
      index.put(item)
      set({item,duplicate:!!old&&!old.archived})
    }
  })
}
export async function updateShelfFile(item,updates){
  const {key,revision}=item,patch={}
  if('name' in updates){
    patch.name=shelfLabel(updates.name)
    if(!patch.name)throw Error('请输入名称。')
  }
  if('group' in updates)patch.group=shelfLabel(updates.group,48)
  for(const k of ['archived','pinned'])if(k in updates)patch[k]=!!updates[k]
  if(native)return call('shelfUpdate',{key,revision,...patch})
  return transact(['index'],'readwrite',(tx,set,fail)=>{
    const index=tx.objectStore('index'),req=index.get(key)
    req.onsuccess=()=>{
      if(!req.result||req.result.revision!==revision)return fail(Error('素材已在其他窗口修改，请刷新后重试。'))
      const next={...req.result,...patch,revision:crypto.randomUUID()}
      index.put(next);set(next)
    }
  })
}
export async function shelfSource({shelfKey:key,basis,name,type,hasAudio,width,height}){
  if(basis)return basisFile(basis,name,width,height)
  if(!/^[a-f0-9]{64}\.[a-z0-9]{2,5}$/.test(key)||shelfType(key)!==type)throw Error('库内文件标识无效。')
  if(native){
    const file=await call('shelfRead',{key})
    return {...file,name:name||file.name,shelfKey:key}
  }
  const blob=await fetchRecord('files',key)
  if(!blob)throw Error('库内文件缺失，请重新存入。')
  return {name,type,url:URL.createObjectURL(blob),hasAudio,shelfKey:key}
}
export async function restoredSource(a){
  if(isManaged(a))return shelfSource(a)
  if(a.builtin)return native?call('legacySource',{name:a.builtin}):a
  return call('resolve',{path:a.path})
}

