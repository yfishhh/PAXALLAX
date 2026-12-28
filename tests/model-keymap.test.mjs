import {test} from 'node:test'
import assert from 'node:assert/strict'
import {currentKeys} from '../src/keymap.mjs'
import {modelCommands,modelDefaults,modelCommand,modelScope,validModelMap,modelConflicts,loadModelKeys,setModelKeys,modelTip} from '../src/model-keymap.mjs'

test('Each model shortcut is reachable in its workspace and stays separate from the composition',()=>{
  assert.equal(modelCommands.length,Object.keys(modelDefaults).length)
  assert.ok(validModelMap(modelDefaults))
  for(const {mode,id,key} of modelCommands){
    for(const scope of ['scene','mesh','pose','fracture'])if(mode==='all'||scope===mode||mode==='timeline'&&['pose','fracture'].includes(scope))assert.equal(modelCommand(key,scope,modelDefaults),id)
  }
  assert.equal(modelScope({modelScene:true,selected:'model'}),'scene')
  assert.equal(modelScope({modelScene:false,selected:'model',rigFocus:'model'}),'pose')
  assert.equal(modelScope({modelScene:false,selected:'a',rigFocus:'b'}),'mesh')
  assert.deepEqual(['scene','mesh','pose'].map(v=>modelCommand('G',v,modelDefaults)),['move','fill','boneMove'])
  const map={...modelDefaults,move:'U',fill:'U',boneMove:'U'}
  assert.ok(validModelMap(map))
  assert.ok(!validModelMap({...map,grid:'U'}))
  assert.deepEqual(modelConflicts(map,modelCommands.find(c=>c.id==='grid'),'U').map(c=>c.id),['move','fill','boneMove'])
  assert.ok(!validModelMap({...map,rotate:'U'}))
  assert.ok(!validModelMap({...map,move:'Ctrl+R'}))
  assert.equal(modelCommand('Backspace','scene',{...map,remove:''}),undefined)
})
test('Overrides, unbinding and a damaged settings record cannot replace composition bindings',()=>{
  const prop=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),prior=currentKeys()
  let raw=''
  try{
    Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>raw,setItem:(k,x)=>{raw=x}},configurable:true})
    const map={...modelDefaults,move:'T',grid:'',boneMove:'T',point:'F',face:'V'}
    setModelKeys(map)
    assert.deepEqual(loadModelKeys(),map)
    assert.equal(modelTip('point'),'选择顶点 (F)')
    assert.equal(modelTip('grid'),'开关地面网格')
    assert.equal(currentKeys(),prior)
    assert.throws(()=>setModelKeys({...map,move:'R'}))
    raw='{"move":"Ctrl+S"}'
    assert.deepEqual(loadModelKeys(),modelDefaults)
    raw='null'
    assert.deepEqual(loadModelKeys(),modelDefaults)
  }finally{
    setModelKeys(modelDefaults)
    if(prop)Object.defineProperty(globalThis,'localStorage',prop)
    else delete globalThis.localStorage
  }
})
