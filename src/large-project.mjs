// Ordinary projects use a single native JSON.parse. For large documents,
// give input and painting a turn between bounded groups of complete values.
// The grammar for numbers, escapes, property names and the groups themselves
// stays with the native parser. Never install a partially decoded project.
export const slicedSize=6*1024*1024
// scheduler.yield() can immediately resume the same chain at elevated
// priority, starving paints right through a large read. Re-queue normally.
export const releaseUI=()=>globalThis.scheduler?.postTask?.(()=>{},{priority:'user-visible'})??new Promise(resolve=>setTimeout(resolve,0))
// Keep decoded chunks separate when opening in the editor. Flattening a
// 100 MB string on its first indexed access can itself hold up a repaint.
export class ProjectChunks{
  constructor(blocks){
    this.blocks=blocks
    this.length=blocks.reduce((n,b)=>n+b.length,0)
  }
  toString(){return this.blocks.join('')}
}
export async function decodeLarge(view,release=releaseUI,budget=5){
  const bytes=view instanceof Uint8Array?view:new Uint8Array(view)
  const utf8=new TextDecoder('utf-8',{fatal:true}),part=512*1024
  const parts=[]
  let end=performance.now()+budget
  for(let i=0;i<bytes.length;i+=part){
    parts.push(utf8.decode(bytes.subarray(i,i+part),{stream:i+part<bytes.length}))
    if(i+part<bytes.length&&performance.now()>=end){
      await release()
      end=performance.now()+budget
    }
  }
  return new ProjectChunks(parts)
}

function boundary(s,from,end){
  // A comma is a safe cut only between direct children. Complete small
  // subtrees are parsed together. Descend only for a single oversize item.
  let depth=0,quoted=false,last=-1
  for(let j=from;j<end;j++){
    const c=s.charCodeAt(j)
    if(quoted){
      if(c===92)j++
      else if(c===34)quoted=false
    }else if(c===34)quoted=true
    else if(c===91||c===123)depth++
    else if(c===93||c===125){
      if(!depth)return j
      depth--
    }else if(c===44&&!depth)last=j
  }
  return last
}
function setKey(dst,key,value){
  // Same own-data-property semantics as JSON.parse, including __proto__.
  if(key==='__proto__')Object.defineProperty(dst,key,{value,enumerable:true,writable:true,configurable:true})
  else dst[key]=value
}
function* pieces(source,size){
  const parts=source instanceof ProjectChunks?source.blocks:[source]
  let s=parts[0]||'',n=s.length,i=0,offset=0,part=1
  function refill(){
    if(n-i>size||part>=parts.length)return
    offset+=i
    s=s.slice(i)
    i=0
    do{s+=parts[part++]}while(s.length<=size&&part<parts.length)
    n=s.length
  }
  function invalid(){throw new SyntaxError('Invalid JSON at '+(offset+i))}
  function space(){
    refill()
    while(i<n){
      const c=s.charCodeAt(i)
      if(c!==32&&c!==9&&c!==10&&c!==13)break
      if(++i===n)refill()
    }
  }
  function* string(){
    if(s[i++]!=='"')invalid()
    let result=''
    refill()
    while(i<n){
      let end=Math.min(n,i+size)
      const chunk=s.slice(i,end)
      let pos=-1
      while((pos=chunk.indexOf('"',pos+1))!==-1){
        let j=pos-1
        while(j>=0&&chunk.charCodeAt(j)===92)j--
        if((pos-j)%2===0)continue
        i+=pos+1
        return result+JSON.parse('"'+chunk.slice(0,pos+1))
      }
      if(end===n)invalid()
      // Do not split an escape. A Unicode escape can span six code units.
      for(let j=Math.max(i,end-5);j<end;j++){
        if(s.charCodeAt(j)!==92||j+1!==end&&s.charCodeAt(j+1)!==117)continue
        let k=j-1
        while(k>=i&&s.charCodeAt(k)===92)k--
        if((j-k)%2)end=j
      }
      result+=JSON.parse('"'+s.slice(i,end)+'"')
      i=end
      refill()
      yield
    }
    invalid()
  }
  function* value(depth){
    space()
    const open=s[i]
    if(open==='"')return yield* string()
    if(open!=='['&&open!=='{'){
      let number=''
      for(;;){
        const start=i
        while(i<n&&!/[\s,\]}]/.test(s[i]))i++
        number+=s.slice(start,i)
        if(i<n||part===parts.length)return JSON.parse(number)
        refill()
        yield
      }
    }
    // Extremely deep structures are not normal PVX data. Keep native JSON
    // semantics without recursive JS calls for arbitrary added fields.
    if(depth>=96)throw nativeFallback
    const list=open==='[',close=list?']':'}',target=list?[]:{}
    i++;space()
    if(s[i]===close){i++;return target}
    for(;;){
      space()
      if(i>=n||s[i]===close||s[i]===',')invalid()
      const cut=boundary(s,i,Math.min(n,i+size))
      if(cut>=0){
        const batch=JSON.parse(open+s.slice(i,cut)+close)
        if(list){for(const item of batch)target.push(item)}
        else for(const key of Object.keys(batch))setKey(target,key,batch[key])
        i=cut
      }else{
        let key
        if(!list){
          key=yield* string()
          space()
          if(s[i++]!==':')invalid()
        }
        const child=yield* value(depth+1)
        if(list)target.push(child)
        else setKey(target,key,child)
        space()
      }
      yield
      if(s[i]===close){i++;return target}
      if(s[i++]!==',')invalid()
    }
  }
  const result=yield* value(0)
  space()
  if(i!==n)invalid()
  return result
}
const nativeFallback=Symbol('native')
export async function parseLarge(s,active=()=>true,release=releaseUI,budget=5,size=192*1024){
  const work=pieces(s,Math.max(size,8))
  let end=performance.now()+budget
  while(active()){
    let step
    try{step=work.next()}
    catch(e){if(e===nativeFallback)return JSON.parse(String(s));throw e}
    if(step.done)return step.value
    if(performance.now()>=end){
      await release()
      end=performance.now()+budget
    }
  }
  return null
}

