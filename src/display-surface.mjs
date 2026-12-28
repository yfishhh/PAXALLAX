import {displayContext,basicPrograms} from './renderer.mjs'

// Only the main viewport can borrow this surface. The idle resource holds
// the three linked shaders, never any project, texture, media or frame.
let spare=null
const held=new WeakMap()
function blank(){
  const el=document.createElement('canvas')
  el.width=el.height=1
  return el
}
function keep(el,gl){
  if(!gl||gl.isContextLost())return false
  if(!held.has(el)){
    const links=basicPrograms(gl)
    held.set(el,{gl,links})
    el.addEventListener('webglcontextlost',()=>{
      held.delete(el)
      if(spare===el)spare=null
    },{once:true})
    gl.flush()
  }
  return true
}
export function prepareSurface(){
  if(spare||document.querySelector('#composition'))return
  let gl
  try{
    const el=blank()
    gl=displayContext(el)
    if(keep(el,gl))spare=el
  }catch{
    // Initialization failures are reported by the active viewport, where
    // the user has the retry and recovery controls.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
export function takeSurface(){
  const el=spare
  spare=null
  if(!el||held.get(el)?.gl.isContextLost()!==false)return blank()
  return el
}
export function parkSurface(el,gl){
  if(spare||!keep(el,gl))return false
  // Clearing both dimensions also drops the previous display contents
  // before a different document or workspace can acquire the canvas.
  el.width=el.height=1
  spare=el
  return true
}
export function unparkSurface(el){
  if(spare===el)spare=null
}
export const availableSurface=el=>spare===el

