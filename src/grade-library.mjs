import {cleanGrade} from './grade.mjs'
import {native,call,download} from './bridge.mjs'

// This collection is independent of any open composition. Each entry can
// contain a table as large as 65³, so it stays out of localStorage.
async function access(write,fn){
  const db=await new Promise((ok,fail)=>{
    const request=indexedDB.open('pax-grade-presets',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('looks',{keyPath:'id'})
    request.onsuccess=()=>ok(request.result)
    request.onerror=()=>fail(request.error)
  })
  try{
    return await new Promise((ok,fail)=>{
      const tx=db.transaction('looks',write?'readwrite':'readonly')
      const request=fn(tx.objectStore('looks'))
      tx.oncomplete=()=>ok(request.result)
      tx.onabort=()=>fail(tx.error||Error('调色预设读写失败'))
    })
  }finally{db.close()}
}
export async function personalGrades(){
  const items=await access(false,s=>s.getAll())
  return items.sort((a,b)=>b.date-a.date).flatMap(item=>{
    try{return [{...item,grade:cleanGrade(item.grade)}]}catch{return []}
  })
}
export async function storeGrade(title,grade,mix){
  const name=title.trim().slice(0,50)
  if(!name)throw Error('请填写预设名称')
  const item={name,id:crypto.randomUUID(),date:Date.now(),group:'我的',mix,grade:cleanGrade({...grade,name,enabled:true})}
  await access(true,s=>s.put(item))
  return item
}
export async function removeGrade(id){await access(true,s=>s.delete(id))}
export async function writeCube(engine,g,mix){
  if(!engine)throw Error('请等待预览加载完成')
  const text=engine.gradePass().bake(engine,g,mix)
  const name=g.name.replace(/[\\/:*?"<>|\r\n]/g,' ').trim()||'PAXALLAX'
  if(native)return call('saveGradeCube',{text,name})
  download(name+'.cube',new Blob([text],{type:'text/plain;charset=utf-8'}))
  return true
}
