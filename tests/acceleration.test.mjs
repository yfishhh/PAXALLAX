import assert from 'node:assert/strict'
import test from 'node:test'
import {graphicsDevice,chooseEncoder,rememberEncoder,encoderPreference} from '../src/acceleration.mjs'

test('device summary uses only the active renderer and does not guess acceleration',()=>{
  const show=s=>graphicsDevice(JSON.stringify([s,'WebGL 2','unrelated user agent']))
  assert.deepEqual(show('ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Laptop GPU (0x00002D59) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    {device:'NVIDIA GeForce RTX 5060 Laptop GPU',label:'GPU'})
  assert.equal(show('ANGLE (Intel, Intel(R) Arc(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)').label,'GPU')
  assert.equal(show('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)').label,'软件渲染')
  assert.equal(show('Microsoft Basic Render Driver').label,'软件渲染')
  assert.equal(graphicsDevice(null).label,'WebGL 2')
  assert.equal(graphicsDevice('_').device,'')
  assert.equal(show('unknown device').label,'WebGL 2')
})
test('x264 remains the default. NVENC is MP4-only and requires a successful trial for this exact output',async()=>{
  const mp4={width:1740,height:942,crf:14,fps:120,format:'mp4'}
  const logged=[]
  const probe=async(cmd,opts)=>{logged.push([cmd,opts]);return true}
  for(const format of ['mov','png'])assert.equal(await chooseEncoder({...mp4,format,encoder:'nvenc'},probe),null)
  assert.equal(await chooseEncoder(mp4,probe),'x264')
  assert.equal(await chooseEncoder({...mp4,encoder:'unrecognized'},probe),'x264')
  assert.equal(logged.length,0)
  const hardware={...mp4,encoder:'nvenc',title:'example'}
  assert.equal(await chooseEncoder(hardware,probe),'nvenc')
  assert.equal(await chooseEncoder(hardware,probe),'nvenc')
  assert.deepEqual(logged,[['probeNvenc',{width:1740,height:942,crf:14,fps:120,pixelFormat:'nv12'}]])
  assert.equal(await chooseEncoder({...hardware,width:1742},probe),'nvenc')
  assert.equal(logged[1][1].pixelFormat,'rgba')
  for(const fail of [()=>false,()=>{throw Error('old driver')},()=>null,()=>1,()=>Promise.reject()]){
    assert.equal(await chooseEncoder(hardware,fail),'x264')
  }
})
test('remember only a supported choice in this device profile',()=>{
  assert.equal(encoderPreference(),'x264')
  let value
  globalThis.localStorage={getItem:()=>value,setItem:(k,v)=>{value=v}}
  try{
    rememberEncoder('nvenc');assert.equal(encoderPreference(),'nvenc')
    rememberEncoder('auto');assert.equal(encoderPreference(),'x264')
  }finally{delete globalThis.localStorage}
})

