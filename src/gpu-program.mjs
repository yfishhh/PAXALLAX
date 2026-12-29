// WebGL links are scoped to one context. The display, preview queues and
// nested renderers may all draw on that same context. They keep their own
// textures, framebuffer state and per-renderer LRU handles. Only the linked
// shader and its immutable uniform locations are shared.
const pools=new WeakMap()

function poolFor(gl){
  let pool=pools.get(gl)
  if(!pool){
    pool=new Map()
    pools.set(gl,pool)
    // Request non-blocking links where the driver supports it. Uniform and
    // status queries are deferred until a pass is actually drawn.
    pool.completion=gl.getExtension('KHR_parallel_shader_compile')?.COMPLETION_STATUS_KHR
    gl.canvas?.addEventListener?.('webglcontextlost',()=>{
      if(pool===pools.get(gl))pools.delete(gl)
    },{once:true})
  }
  return pool
}

const units={inkMap:3,cutMap:4,shadowAtlas:5,normalMap:6,metalMap:7,emissiveMap:8,
  environmentMap:9,roughMap:10,occlusionMap:11,paintMap:12,sceneZ:13,goboAtlas:14,
  shadowFiltered:15,matte:2,base:1,trackMatte:3}
function firstUse(gl,p){
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
    const logs=[gl.getProgramInfoLog(p),...(gl.getAttachedShaders(p)||[]).map(s=>gl.getShaderInfoLog(s))]
    throw Error(logs.filter(Boolean).join('\n')||'WebGL link failed')
  }
  gl.useProgram(p)
  const uniforms={},count=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS)
  for(let i=0;i<count;i++){
    const {name}=gl.getActiveUniform(p,i),loc=gl.getUniformLocation(p,name)
    uniforms[name]=loc
    if(name.endsWith('[0]'))uniforms[name.slice(0,-3)]=loc
  }
  for(const [name,slot] of Object.entries(units)){
    if(uniforms[name]!=null)gl.uniform1i(uniforms[name],slot)
  }
  return uniforms
}

function link(gl,v,f){
  const p=gl.createProgram()
  if(!p)throw Error('WebGL resource unavailable')
  try{
    for(const [type,source] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
      const shader=gl.createShader(type)
      if(!shader)throw Error('WebGL shader unavailable')
      try{
        gl.shaderSource(shader,source)
        gl.compileShader(shader)
        gl.attachShader(p,shader)
      }finally{gl.deleteShader(shader)}
    }
    gl.linkProgram(p)
    return {p,refs:0,uniforms:null}
  }catch(e){gl.deleteProgram(p);throw e}
}

export function program(gl,v,f){
  if(gl.nativeProgram)return gl.nativeProgram(v,f,units)
  const pool=poolFor(gl)
  let variants=pool.get(v)
  if(!variants){variants=new Map();pool.set(v,variants)}
  let item=variants.get(f)
  if(!item){item=link(gl,v,f);variants.set(f,item)}
  item.refs++
  let closed=false
  return {
    ready(){
      if(closed||pools.get(gl)!==pool||item.uniforms||item.complete||!pool.completion)return true
      return item.complete=!!gl.getProgramParameter(item.p,pool.completion)
    },
    use(){
      if(closed||pools.get(gl)!==pool)throw Error('WebGL program expired')
      if(!item.uniforms)item.uniforms=firstUse(gl,item.p)
      else gl.useProgram(item.p)
      return item.uniforms
    },
    free(){
      if(closed)return
      closed=true
      if(--item.refs)return
      variants.delete(f)
      if(!variants.size)pool.delete(v)
      if(pools.get(gl)===pool)gl.deleteProgram(item.p)
    }
  }
}

export function colorProgram(gl,vertex,order,compile){
  return gl.orderedProgram?gl.orderedProgram(order,units,vertex):program(gl,vertex,compile(order))
}
