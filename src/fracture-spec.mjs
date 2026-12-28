import {clamp} from './math.mjs'

// Spatial coordinates are in the same local units as the mesh tools. Travel,
// gravity and radius scale with the longest side of the unbroken model.
// Runtime-only reference. A spread into the modeling view keeps the data,
// but saving a project never writes a second copy of the original layer.
export const fractureOrigin=Symbol('intact model')
const stretchFields=['w','h','d','twist','bend','taper','turns','pipe','inner']
export function rememberMesh(input,output){
  if(stretchFields.some(k=>input.k?.[k]?.length||input.expr?.[k]&&!input.exprDisabled?.[k]))
    output[fractureOrigin]=input[fractureOrigin]||input
}
export function restGeometry(l){
  const source=l[fractureOrigin]
  if(!source)return l
  const rest={...l}
  for(const prop of stretchFields)rest[prop]=source.k[prop]?.[0]?.v??source[prop]
  return rest
}
export const fractureFields={
  breakProgress:['破碎进度',36,0,100],
  breakX:['冲击点 X',0,-100000,100000],breakY:['冲击点 Y',0,-100000,100000],breakZ:['冲击点 Z',0,-100000,100000],
  breakRadius:['影响半径',20,0,250],breakFeather:['边缘过渡',28,0,100],breakPush:['表面推力',76,-100,100],
  breakTravel:['飞散距离',78,0,600],breakSpin:['碎片旋转',155,-2160,2160],
  breakLift:['上抛',20,-400,400],breakGravity:['下坠',48,-500,500],
  breakDelay:['扩散延迟',22,0,95],breakScatter:['方向扰动',26,0,100],breakShrink:['碎片收缩',0,0,100]
}
export const fractureNames={breakCenter:'冲击点',...Object.fromEntries(Object.entries(fractureFields).map(([k,[name]])=>[k,name]))}
export const fractureTracks=Object.keys(fractureNames).filter(k=>!['breakX','breakY','breakZ'].includes(k))
export const fractureDefaults={
  breakOn:false,breakMode:'all',breakCount:36,breakSeed:1,breakColor:'#8a8493',
  ...Object.fromEntries(Object.entries(fractureFields).map(([k,[,v]])=>[k,v]))
}
export function fractureSettings(l){
  const v={}
  for(const [key,[,defaultValue,lo,hi]] of Object.entries(fractureFields))v[key]=Number.isFinite(l[key])?clamp(l[key],lo,hi):defaultValue
  v.breakMode=l.breakMode==='local'?'local':'all'
  v.breakCount=clamp(Math.round(l.breakCount??36)||36,2,160)
  v.breakSeed=clamp(Math.round(l.breakSeed??1)||1,1,99999)
  return v
}
export function validateFracture(l){
  if(typeof l.breakOn!=='boolean'||!['all','local'].includes(l.breakMode)||
    typeof l.breakColor!=='string'||!/^#[0-9a-f]{6}$/i.test(l.breakColor)||
    ![...Object.keys(fractureFields),'breakCount','breakSeed'].every(k=>Number.isFinite(l[k])))throw Error('模型破碎参数有误')
  Object.assign(l,fractureSettings(l))
}
export const cutMaterial=l=>({fill:l.breakColor||fractureDefaults.breakColor,ignoreBaseColor:true,
  textureAsset:'off',roughnessAsset:'off',metallicAsset:'off',normalAsset:'off',occlusionAsset:'off',emissiveAsset:'off',
  roughness:73,metallic:0,clearcoat:0,emission:0})
