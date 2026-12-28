import test from 'node:test'
import assert from 'node:assert/strict'
import {program} from '../src/gpu-program.mjs'

function driver(){
  const calls={links:0,checks:0,deletions:0,used:[],units:[]}
  const gl={
    canvas:new EventTarget(),LINK_STATUS:1,ACTIVE_UNIFORMS:2,
    VERTEX_SHADER:10,FRAGMENT_SHADER:11,
    getExtension(k){assert.equal(k,'KHR_parallel_shader_compile')},
    createProgram:()=>({}),createShader:()=>({}),shaderSource(){},compileShader(){},attachShader(){},deleteShader(){},
    linkProgram(){calls.links++},
    deleteProgram(){calls.deletions++},
    getProgramParameter(p,key){
      if(key===gl.LINK_STATUS){calls.checks++;return !gl.fail}
      assert.equal(key,gl.ACTIVE_UNIFORMS)
      return 2
    },
    getActiveUniform(p,i){return {name:i?'base':'lights[0]'}},
    getUniformLocation:(p,k)=>({p,k}),
    uniform1i(location,i){calls.units.push([location.k,i])},
    useProgram(p){calls.used.push(p)},
    getProgramInfoLog:()=>'',getAttachedShaders:()=>[{}],getShaderInfoLog:()=>'bad fragment',
  }
  return {gl,calls}
}
test('First use waits for the link once, per-context handles and sampler bindings remain independent',()=>{
  const {gl,calls}=driver(),other=driver()
  const a=program(gl,'v','f'),b=program(gl,'v','f'),c=program(other.gl,'v','f')
  a.used=12
  assert.equal(b.used,undefined)
  assert.equal(calls.links,1)
  assert.equal(calls.checks,0)
  assert.equal(calls.used.length,0)
  const u=a.use(),v=b.use(),w=c.use()
  assert.equal(u.lights,u['lights[0]'])
  assert.equal(u,v)
  assert.notEqual(v,w)
  assert.equal(calls.checks,1)
  assert.deepEqual(calls.units,[['base',1]])
  a.free();a.free()
  assert.equal(calls.deletions,0)
  assert.throws(()=>a.use(),/expired/)
  b.use();b.free()
  assert.equal(calls.deletions,1)
  c.free()
  assert.equal(other.calls.deletions,1)
})
test('A lost WebGL context invalidates all old programs without deleting their replacements',()=>{
  const {gl,calls}=driver()
  const old=program(gl,'x','a')
  old.use()
  gl.canvas.dispatchEvent(new Event('webglcontextlost'))
  const current=program(gl,'x','a')
  assert.throws(()=>old.use(),/expired/)
  old.free()
  current.use()
  assert.equal(calls.links,2)
  assert.equal(calls.deletions,0)
  const other=program(gl,'y','a')
  assert.equal(calls.links,3)
  other.free();current.free()
  assert.equal(calls.deletions,2)
})
test('Deferred link errors include the shader log and release the failed program',()=>{
  const {gl,calls}=driver()
  gl.fail=true
  const a=program(gl,'x','y')
  assert.throws(()=>a.use(),/bad fragment/)
  assert.equal(calls.used.length,0)
  a.free()
  assert.equal(calls.deletions,1)
})
