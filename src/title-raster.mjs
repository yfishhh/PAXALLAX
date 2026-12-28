// A second WebGL context (e.g. export) can reuse the precise letter faces
// already drawn for the same composition. The GPU font atlas may otherwise
// round a handful of antialiased edges differently after a font-size change.
// Entries are source bitmaps, never pre-rendered frames. They are read-only.
// A single budget covers the active document, nested views and undo history.
const recent=[]
const limit=4*1024*1024
let pixels=0
function remove(i){
  const [item]=recent.splice(i,1)
  pixels-=item.pixels
}
export function forgetTitles(p){
  for(let i=recent.length-1;i>=0;i--){
    const owner=recent[i].doc.deref()
    if(!owner||owner===p)remove(i)
  }
}
export function keepTitle(p,cache){
  if(cache.shared||!cache.sig||!cache.box||!p||globalThis.document?.fonts?.status==='loading')return
  const {canvas,sig,box}=cache
  const size=canvas.width*canvas.height
  if(!size||size>limit/2)return
  for(let i=recent.length-1;i>=0;i--){
    const item=recent[i],owner=item.doc.deref()
    if(!owner||owner===p&&item.sig===sig)remove(i)
  }
  while(recent.length>=8||pixels+size>limit)remove(0)
  recent.push({doc:new WeakRef(p),canvas,sig,box,pixels:size})
  pixels+=size
  cache.shared=true
}
export function recallTitle(p,sig){
  if(!sig||!p||globalThis.document?.fonts?.status==='loading')return
  for(let i=recent.length-1;i>=0;i--){
    const entry=recent[i]
    if(entry.sig===sig&&entry.doc.deref()===p){
      recent.splice(i,1)
      recent.push(entry)
      return entry
    }
  }
}
