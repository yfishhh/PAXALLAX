import {releaseUI} from './large-project.mjs'

export const projectBudget=192*1024*1024
const block=64*1024
const spaceError='工程超过 192 MB，请缩短抠图和烘焙范围。原文件保持不变。'

// PVX is a tree of plain JSON values. Keep the native serializer for each
// bounded subtree. A large mask, pose list or brush stroke must not turn a
// recovery write into a single uninterruptible walk of the entire project.
function allowance(v,left,depth=0){
  if(typeof v==='string')return left-v.length-4
  if(!v||typeof v!=='object')return left-16
  if(depth>=48)return -1
  left-=16
  if(Array.isArray(v)){
    if(v.length*4>left)return -1
    for(let i=0;i<v.length&&left>=0;i++)left=allowance(v[i],left,depth+1)
  }else{
    for(const k of Object.keys(v)){
      left=allowance(v[k],left-8-k.length,depth+1)
      if(left<0)break
    }
  }
  return left
}
function* valueParts(v,path){
  if(typeof v==='string'&&v.length>block){
    yield '"'
    for(let i=0;i<v.length;){
      let end=Math.min(v.length,i+block)
      // A valid pair must stay intact, but JSON.stringify must still escape
      // a lone surrogate exactly as it would in the original whole string.
      if(end<v.length&&(v.charCodeAt(end-1)&0xfc00)===0xd800)end--
      yield JSON.stringify(v.slice(i,end)).slice(1,-1)
      i=end
    }
    yield '"'
    return
  }
  if(!v||typeof v!=='object'||allowance(v,block)>=0||typeof v.toJSON==='function'){
    yield JSON.stringify(v)
    return
  }
  if(path.has(v))throw TypeError('Circular project data')
  path.add(v)
  if(Array.isArray(v)){
    yield '['
    for(let i=0;i<v.length;){
      let end=i,left=block
      while(end<v.length&&(left=allowance(v[end],left))>=0)end++
      if(i)yield ','
      if(end===i)yield* valueParts(v[i++],path)
      else{
        yield JSON.stringify(v.slice(i,end)).slice(1,-1)
        i=end
      }
    }
    yield ']'
  }else{
    yield '{'
    let comma=''
    for(const k of Object.keys(v)){
      const item=v[k],kind=typeof item
      if(kind==='undefined'||kind==='function'||kind==='symbol')continue
      yield comma+JSON.stringify(k)+':'
      yield* valueParts(item,path)
      comma=','
    }
    yield '}'
  }
  path.delete(v)
}

// Keep the bytes segmented until the shared view is available. Joining a
// 100 MB string or concatenating the bytes here would undo the time slicing.
export class ProjectUpload{
  constructor(chunks,length){this.chunks=chunks;this.length=length}
  async copy(view,release=releaseUI,budget=2){
    if(view.byteLength!==this.length)throw RangeError('Invalid project buffer')
    const dst=new Uint8Array(view)
    let at=0,until=performance.now()+budget
    for(const bytes of this.chunks){
      dst.set(bytes,at)
      at+=bytes.length
      if(at<this.length&&performance.now()>=until){
        await release()
        until=performance.now()+budget
      }
    }
    if(at!==this.length)throw RangeError('Incomplete project buffer')
  }
}
export async function encodeProject(doc,release=releaseUI,budget=2,limit=projectBudget){
  const enc=new TextEncoder(),chunks=[]
  let length=0,text='',until=performance.now()+budget
  function flush(){
    const bytes=enc.encode(text)
    length+=bytes.length
    if(length>limit)throw Error(spaceError)
    chunks.push(bytes)
    text=''
  }
  for(const part of valueParts(doc,new Set())){
    text+=part
    if(text.length>=block)flush()
    if(performance.now()>=until){
      await release()
      until=performance.now()+budget
    }
  }
  if(!chunks.length&&text.length*3<=limit)return text
  if(text)flush()
  return new ProjectUpload(chunks,length)
}
