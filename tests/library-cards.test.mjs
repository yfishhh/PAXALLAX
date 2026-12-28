import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {builtInProof,openLibrary} from '../src/fx3/proof-archive.mjs'
import {effects} from '../src/fx3/browse.mjs'
import {impacts,transitions} from '../src/catalog.mjs'

test('All standard, impact and transition cards are present in the offline archive',async()=>{
  const bytes=readFileSync(new URL('../src/fx3/library.pxt',import.meta.url))
  const find=await openLibrary(new Blob([bytes]))
  const expected=[...effects.map(e=>'f'+e.id),...impacts.map((_,i)=>'i'+i),...transitions.map((_,i)=>'t'+i)]
  const first=bytes.readUInt32LE(4)+8
  const index=JSON.parse(bytes.subarray(8,first))
  assert.deepEqual(Object.keys(index).sort(),expected.sort())
  let end=0
  for(const [key,[offset,size]] of Object.entries(index)){
    assert.equal(offset,end)
    const image=find(key)
    assert.equal(image.size,size)
    const head=Buffer.from(await image.slice(0,16).arrayBuffer())
    if(image.type==='image/webp'){
      assert.equal(head.toString('ascii',0,4),'RIFF')
      assert.equal(head.toString('ascii',8,12),'WEBP')
      assert.equal(head.readUInt32LE(4)+8,size)
    }else{
      assert.equal(image.type,'image/png')
      assert.equal(head.toString('hex',0,8),'89504e470d0a1a0a')
    }
    end+=size
  }
  assert.equal(end+first,bytes.length)
  assert.equal(find('missing'),null)
  assert.equal(find('constructor'),null)
})
test('Hover animations, frame samples and user presets always go to the live renderer',()=>{
  for(const options of [{id:'color',time:0},{id:'flowBlur',source:{}},{type:'用户预设',id:4},{type:'单帧',id:7,preset:{}}]){
    assert.equal(builtInProof(options,()=>true),null)
  }
})
test('Missing or truncated archives never cause reads outside the matching entry',async()=>{
  await assert.rejects(openLibrary(new Blob([])))
  await assert.rejects(openLibrary(new Blob(['not a pack at all'])))
  const directory=JSON.stringify({bad:[-1,12],other:[0,99],text:[0,'10'],good:[0,16]})
  const prefix=Buffer.alloc(8)
  prefix.write('PXT1');prefix.writeUInt32LE(directory.length,4)
  const find=await openLibrary(new Blob([prefix,directory,new Uint8Array(16)]))
  for(const key of ['bad','other','text','toString'])assert.equal(find(key),null)
  assert.equal(find('good').size,16)
})

