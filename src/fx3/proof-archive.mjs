// Local, built-in sample charts only. Loading a card must never ask for
// project media, initialize a WebGL context or delay the main viewport.
let book
function keyFor({type,id,preset,source,time}){
  if(preset||source||time!=null)return null
  if(!type)return 'f'+id
  if(type==='单帧')return 'i'+id
  if(type==='转场')return 't'+id
  return null
}
export async function openLibrary(blob){
  if(blob.size<12||blob.size>64*1024*1024)throw Error('Invalid card archive size')
  const prefix=new DataView(await blob.slice(0,8).arrayBuffer())
  const base=8+prefix.getUint32(4,true)
  if(prefix.getUint32(0)!==0x50585431||base<10||base>512*1024||base>=blob.size)throw Error('Invalid card archive')
  const index=JSON.parse(await blob.slice(8,base).text())
  return key=>{
    const loc=Object.hasOwn(index,key)&&index[key]
    if(!Array.isArray(loc))return null
    const [offset,length]=loc,start=base+offset
    if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(length)||length<16||start+length>blob.size)return null
    return blob.slice(start,start+length,loc[2]===1?'image/png':'image/webp')
  }
}
async function loadLibrary(){
  const file=new URL('./library.pxt',document.baseURI)
  if(typeof PROOF_VERSION!=='undefined')file.searchParams.set('v',PROOF_VERSION)
  const result=await fetch(file,{signal:AbortSignal.timeout(2400)})
  if(!result.ok)return null
  return openLibrary(await result.blob())
}
function dataUrl(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.onerror=()=>reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
export function builtInProof(params,active){
  const key=keyFor(params)
  if(!key)return null
  book??=loadLibrary().catch(()=>null)
  return book.then(lookup=>{
    const image=lookup?.(key)
    if(!image||!active())return null
    return params.type?dataUrl(image):createImageBitmap(image)
  }).catch(()=>null)
}
