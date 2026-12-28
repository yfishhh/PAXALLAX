// A driver name belongs to the live context. Keep the rest of the cache
// fingerprint (browser version and user agent) out of the interface.
export function graphicsDevice(fingerprint){
  const unknown={label:'WebGL 2',device:''}
  if(!fingerprint)return unknown
  let raw
  try{raw=JSON.parse(fingerprint)?.[0]}catch{return unknown}
  if(typeof raw!=='string'||!raw.trim())return unknown
  const device=raw.replace(/^ANGLE\s*\([^,]+,\s*/i,'').replace(/\s+\(0x[\da-f]+\).*$/i,'')
    .replace(/\s+(?:Direct3D|D3D|Metal Renderer:|Vulkan |OpenGL ES ).*$/i,'').replace(/,\s*[^,]+\)$/,'').trim().slice(0,130)
  const soft=/SwiftShader|llvmpipe|softpipe|Microsoft Basic Render|\bWARP\b|software rasterizer/i.test(raw)
  const gpu=/NVIDIA|GeForce|AMD|Radeon|Intel|Apple [MA]\d|Adreno|Arc\(TM\)/i.test(raw)
  return {label:soft?'软件渲染':gpu?'GPU':'WebGL 2',device}
}

export const engineText={
  web:'网页预览 · 光流',idle:'本地分析待命',loading:'正在加载本地模型…',
  gpu:'本地分析 · GPU',cpu:'本地分析 · CPU',fallback:'本地模型不可用，已自动切回光流'
}
export const videoEncoders={x264:'x264 · CPU',nvenc:'NVIDIA NVENC · GPU'}
const preference='paxallax.export.h264'
export function encoderPreference(){
  try{if(localStorage.getItem(preference)==='nvenc')return 'nvenc'}catch{}
  return 'x264'
}
export function rememberEncoder(choice){
  try{localStorage.setItem(preference,choice==='nvenc'?'nvenc':'x264')}catch{}
}
// Reuse only a recent successful preflight for the same local host and
// parameters. A manual retry after a driver error must run a fresh check.
let trial
export function forgetEncoder(){trial=null}
export async function chooseEncoder(options,probe){
  const {format,encoder,width,height,crf,fps}=options
  if(format!=='mp4')return null
  if(encoder==='nvenc'){
    const pixelFormat=options.pixelFormat??(width%4===0?'nv12':'rgba')
    const key=[width,height,crf,fps,pixelFormat].join('/')
    if(trial?.probe!==probe||trial.key!==key||performance.now()>trial.until){
      const item={probe,key,until:performance.now()+20000}
      trial=item
      item.ready=Promise.resolve().then(()=>probe('probeNvenc',{width,height,crf,fps,pixelFormat}))
        .then(ok=>ok===true,()=>false)
    }
    const item=trial
    if(await item.ready)return 'nvenc'
    if(item===trial)forgetEncoder()
  }
  return 'x264'
}

