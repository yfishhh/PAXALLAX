import assert from 'node:assert/strict'
import test from 'node:test'
import {fixedPicture} from '../src/still-format.mjs'
import {converting,prepareImage,releaseImage,pendingImage,stillImage} from '../src/still-images.mjs'
const header=Buffer.from('89504e470d0a1a0a','hex')
const chunk=(name,body='')=>{
  const b=Buffer.alloc(12+body.length)
  b.writeUInt32BE(body.length)
  b.write(name,4)
  b.write(body,8)
  return b
}
test('Animated, unrecognised, oversized-metadata and incomplete images keep their original element',async()=>{
  const picture=(...chunks)=>new Blob([header,chunk('IHDR'),...chunks])
  assert.ok(await fixedPicture(picture(chunk('tEXt','acTL'),chunk('IDAT'))))
  assert.ok(!await fixedPicture(picture(chunk('acTL'),chunk('IDAT'))))
  assert.ok(!await fixedPicture(picture(chunk('tEXt','x'.repeat(66500)),chunk('IDAT'))))
  assert.ok(!await fixedPicture(picture(chunk('IDAT','abc').subarray(0,9))))
  assert.ok(!await fixedPicture(new Blob(['GIF89a...'])))
  assert.ok(!await fixedPicture(new Blob(['x'])))
  assert.ok(await fixedPicture(new Blob([Buffer.from('ffd8ffe000102000','hex')])))
})
test('Static image pool keeps full pixel dimensions, rejects excess reservations and closes dead bitmaps',async t=>{
  const globalNames=['Worker','OffscreenCanvas']
  const before=globalNames.map(k=>Object.getOwnPropertyDescriptor(globalThis,k))
  const workers=[]
  let closed=0
  globalThis.OffscreenCanvas=class{}
  globalThis.Worker=class{
    constructor(url){assert.equal(url,'still-worker.js');workers.push(this)}
    terminate(){this.dead=true}
    postMessage(file){assert.ok(file instanceof Blob)}
    supply(width=4096){this.onmessage({data:{width,height:4096,close(){closed++}}})}
  }
  const elements=Array.from({length:5},()=>({naturalWidth:4096,naturalHeight:4096}))
  const [a,b,c,d,e]=elements
  t.after(()=>{
    elements.forEach(releaseImage)
    globalNames.forEach((name,i)=>before[i]?Object.defineProperty(globalThis,name,before[i]):delete globalThis[name])
  })
  const add=el=>prepareImage(el,{name:'still.png',width:4096,height:4096},new Blob(['sample']))
  add(a);add(b);add(c)
  assert.equal(workers.length,1)
  assert.equal(stillImage(a),a)
  assert.ok(pendingImage(a))
  assert.equal(pendingImage(b),null,'do not wait for unrelated jobs')
  const current=pendingImage(a)
  workers[0].supply()
  await current
  assert.equal(workers.length,2)
  assert.equal(stillImage(a).width,4096)
  assert.equal(workers[0].dead,true)
  const second=pendingImage(b)
  workers[1].supply(2048)
  await second
  assert.ok(!converting())
  assert.equal(stillImage(b),b)
  assert.equal(closed,1)
  assert.equal(workers.length,2)
  releaseImage(a)
  assert.equal(closed,2)
  add(d)
  const aborted=pendingImage(d)
  releaseImage(d)
  await aborted
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(!converting())
  assert.equal(stillImage(d),d)
  assert.ok(workers[2].dead)
  add(e)
  const failed=pendingImage(e)
  workers[3].onerror({preventDefault(){}})
  await failed
  assert.equal(stillImage(e),e)
  assert.equal(workers[3].dead,true)
})
test('Restore can convert a large still during element decode and drops a stale size without replacing the source',async t=>{
  const names=['Worker','OffscreenCanvas'],was=names.map(k=>Object.getOwnPropertyDescriptor(globalThis,k))
  const tasks=[],image={naturalWidth:0,naturalHeight:0},file=new Blob(['sample'])
  const asset={width:3552,height:4736,name:'portrait.png'}
  let closed=0
  globalThis.OffscreenCanvas=class{}
  globalThis.Worker=class{
    constructor(){tasks.push(this)}
    postMessage(data){assert.equal(data,file)}
    terminate(){this.terminated=true}
    send(width){this.onmessage({data:{width,height:asset.height,close:()=>closed++}})}
  }
  t.after(()=>{
    releaseImage(image)
    names.forEach((k,i)=>was[i]?Object.defineProperty(globalThis,k,was[i]):delete globalThis[k])
  })
  prepareImage(image,asset,file)
  for(const width of [0,NaN,-3552,3552.5,9000])prepareImage(image,{...asset,width},file,true)
  assert.equal(tasks.length,0)
  prepareImage(image,asset,file,true)
  const ready=pendingImage(image)
  assert.ok(ready)
  tasks[0].send(4096)
  await ready
  assert.equal(closed,1)
  assert.equal(stillImage(image),image)
  prepareImage(image,asset,file,true)
  const ok=pendingImage(image)
  tasks[1].send(3552)
  await ok
  assert.equal(stillImage(image).width,3552)
  assert.equal(stillImage(image).height,4736)
  releaseImage(image)
  assert.equal(closed,2)
  assert.equal(stillImage(image),image)
})
