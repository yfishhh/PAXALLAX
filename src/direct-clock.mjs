// The on-demand transport owns a single program monitor. Explicit RAM builds
// and before/after review keep their own transport, settings and cache rules.
const preference='paxallax.preview.nativeLive'
const gpuPreference='paxallax.preview.d3d11'
export function directGpuPreference(){
  try{return localStorage.getItem(gpuPreference)!=='off'}catch{return true}
}
export function storeGpuPreference(enabled){
  try{localStorage.setItem(gpuPreference,enabled?'on':'off')}catch{}
}
export function directPreference(desktop=false){
  // The native range bridge is available on the desktop. A standalone
  // browser can opt in as well, retaining its previous default otherwise.
  try{
    const saved=localStorage.getItem(preference)
    if(saved==='on'||saved==='off')return saved==='on'
  }catch{}
  return desktop
}
export function saveDirectPreference(enabled){
  try{localStorage.setItem(preference,enabled?'on':'off')}catch{}
}
export function supportsDirect(s){
  return !s.review&&!s.ramBuilding&&!s.modeling&&s.voiceMix==null&&s.viewLayout==='1'&&s.view==='camera'
}
export function directMonitor(s){
  return !!s.nativeLive&&supportsDirect(s)
}
export function directSurface(p){
  return {width:p.width,height:p.height,displayWidth:p.width,displayHeight:p.height}
}
let owner=null
export const directAttached=()=>!!owner
export function bindDisplay(display){
  owner=display
  return ()=>{if(owner===display)owner=null}
}
export function directProgress(s,now,due,refresh=true){
  return owner?.progress(s,now,due,refresh)??true
}
// Start the current timestamp's I/O before the workbench commits its visual
// update. Stage.show deduplicates this request during the following layout.
export function presentDue(s,update){
  return owner?.presentDue(s,update)
}
export function directStop(s,now){
  if(!s.playing||!directMonitor(s))return s.frame
  return owner?.stopFrame(s,now)??s.frame
}
export const directStride=()=>owner?.pace?.stride||1
export function directMetrics(){
  return owner?.snapshot()||null
}

// A live soundtrack has its own clock. Without sound, do not advance
// several frames at once after waiting for a costly source or a GPU fence.
export function directStep(f,due,available,followClock){
  if(due<=f||followClock)return {frame:due,wait:false,reset:false}
  if(!available)return {frame:f,wait:true,reset:false}
  // A delayed vsync must not skip a silent composition frame. Keep at
  // most one frame of timing debt, so a quick frame can absorb the delay.
  return {frame:f+1,wait:false,reset:due>f+2}
}
