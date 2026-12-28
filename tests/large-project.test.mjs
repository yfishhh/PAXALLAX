import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ProjectChunks,parseLarge,decodeLarge} from '../src/large-project.mjs'
const pause=async()=>{}
const open=(s,unit=31,release=pause,budget=5,active=()=>true)=>parseLarge(s,active,release,budget,unit)
const pages=(s,n)=>new ProjectChunks(Array.from({length:Math.ceil(s.length/n)},(_,i)=>s.slice(i*n,i*n+n)))
const key='__proto__'
test('Large document batches match native JSON at every structural boundary',async()=>{
  const object={text:'开🎬始\n'+'}}"\\[].、\t\\"'.repeat(9),layers:[],children:{},extra:[null,-4.55e-11,true,false,'ü'],[key]:{safe:1},constructor:'keep'}
  for(let i=0;i<14;i++){
    object.layers.push({id:'a'+i,k:{x:[{f:i,v:[i,2.5,4]}]},empty:[],empty2:{}})
    object.children['\u0001'.repeat(i)]={nested:[{x:'🎬'.repeat(i*4)}]}
  }
  const samples=[JSON.stringify(object),JSON.stringify(object,null,1),'{"a":1,"__proto__":2,"a":3,"b":4,"__proto__":5}',
    ' {"\\u0078": ["\\u0041\\uD83C\\uDFAC\\n\\\\u1234", -0, 1e-4000, 2.0E+31], "y":true } \n',
    JSON.stringify({deep:'a\u0001'.repeat(3000)}),'null','false','-0','3.21e+08',JSON.stringify('X'.repeat(77)+'\ud800🎬')]
  for(const s of samples)for(const size of [8,9,16,57,101,221,8192]){
    const expected=JSON.parse(s)
    assert.deepEqual(await open(s,size),expected)
    for(const block of [1,11,164])assert.deepEqual(await open(pages(s,block),size),expected)
  }
  assert.equal({}.safe,undefined)
})
test('Invalid data across batches is rejected without accepting incomplete objects or separators',async()=>{
  const malformed=['{','[]{}','[1,,2]',' [0,]','[\n,\n]','{"a":0,}', '[-.1]','[1 2]','[1 }',
    '{"a":1 "b":2}', '[tru e]', '["a\\"]', '["\\uqqqq"]','{"x":false]','["\\u001"]',
    '{"bad":1, \r\n }','{"x": [0,{},[1,2] }}','{"z": 2, "z":}']
  for(const s of malformed)for(const size of [8,13,32]){
    await assert.rejects(open(pages(' '.repeat(14)+s,3),size),SyntaxError)
    await assert.rejects(open(pages('{"pad":"'+'.'.repeat(95)+'","nested":'+s+'}',7),size),SyntaxError)
  }
  for(const suffix of ['\\','\\z','\\u0z01','\\u012','\0','\n','" abc']){
    const s='["'+'.'.repeat(38)+suffix+'"]'
    await assert.rejects(open(pages(s,5),9),SyntaxError)
  }
})
test('Segmented transfer preserves multi-byte characters and rejects invalid UTF-8 near the end',async()=>{
  const n=512*1024
  const s='{"title":"'+'A'.repeat(n-11)+'🎬'+'波'.repeat(n)+'尾"}'
  const bytes=new TextEncoder().encode('\uFEFF'+s)
  let released=0
  const source=await decodeLarge(bytes,async()=>{released++},0)
  assert.ok(released>=3)
  assert.equal(String(source),s)
  assert.deepEqual(await open(source,192*1024),JSON.parse(s))
  const split=await decodeLarge(new TextEncoder().encode(s))
  assert.equal(String(split),s)
  bytes[bytes.length-1]=255
  await assert.rejects(decodeLarge(bytes,pause),TypeError)
})
test('Cancellation drops the entire partial document at the next slice',async()=>{
  let ok=true,yields=0
  const s=JSON.stringify({layers:Array.from({length:1000},(_,i)=>({i,v:'word'.repeat(12)}))})
  const value=await open(pages(s,64),64,async()=>{if(++yields===4)ok=false},0,()=>ok)
  assert.equal(value,null)
  assert.equal(yields,4)
  const deep='['.repeat(135)+'"hello"'+']'.repeat(135)
  assert.deepEqual(await open(pages(deep,1),8),JSON.parse(deep))
})

test('A split UTF-8 scalar and an embedded page-start BOM survive independently of the file signature',async()=>{
  const n=512*1024,encode=s=>new TextEncoder().encode(s)
  for(const start of ['', '\uFEFF'])for(const letter of ['\uFEFF','🍥','芯','§']){
    const len=encode(letter).length
    for(let i=0;i<len;i++){
      const text=' '.repeat(n-i)+letter+'\uFEFFtail'
      assert.equal(String(await decodeLarge(encode(start+text),pause)),text)
    }
  }
  for(const suffix of [[240,147,125],[240,159,141],[193,135],[254],[128,128,128,128,128]]){
    const bytes=new Uint8Array(n+suffix.length-1)
    bytes.fill(32)
    bytes.set(suffix,n-1)
    await assert.rejects(decodeLarge(bytes,pause),TypeError)
  }
})
