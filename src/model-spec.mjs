import {fractureDefaults,validateFracture} from './fracture-spec.mjs'
import {rigDefaults,boneMatch} from './rig.mjs'
import {clamp} from './math.mjs'

export const roleNames={
  textureAsset:'基础色',normalAsset:'法线',roughnessAsset:'粗糙度',metallicAsset:'金属度',
  occlusionAsset:'环境遮蔽',emissiveAsset:'自发光',environmentAsset:'环境反射'
}
export const textureRoles=Object.keys(roleNames)
export const surfaceKeys=['fill','roughness','metallic','specular','clearcoat','rim','reflection','normalStrength','emission','emissionColor','texRepeatU','texRepeatV','texOffsetU','texOffsetV','texRotate',...textureRoles]
export const meshDefaults=()=>({
  ...rigDefaults(),...fractureDefaults,bevel:0,bevelSteps:4,twist:0,bend:0,taper:0,subdiv:0,uvMode:'source',caps:true,turns:3,pipe:9,inner:46,
  edits:[],materials:{},paint:{},normalAsset:'',roughnessAsset:'',metallicAsset:'',occlusionAsset:'',emissiveAsset:'',environmentAsset:''
})
const index=x=>Number.isInteger(x)&&x>=0&&x<8000000
const color=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x)
const list=x=>Array.isArray(x)&&x.length>0&&x.length<=180000&&x.every(index)
const table=x=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>/^(0|[1-9]\d{0,4})$/.test(k))
export function validateStudio(l,p){
  for(const [key,v] of Object.entries(meshDefaults()))l[key]??=v
  for(const [key,min,max] of [['twist',-2160,2160],['bend',-360,360],['taper',-190,190],['bevel',0,49],['bevelSteps',1,12],['subdiv',0,3],['pipe',1,40],['turns',.25,12],['inner',5,98]]){
    if(!Number.isFinite(l[key]))throw Error('模型变形参数有误')
    l[key]=clamp(l[key],min,max)
  }
  validateFracture(l)
  if(l.rigBaked&&(!table(l.rigBaked)||!Object.values(l.rigBaked).every(v=>v===true)))throw Error('骨骼烘焙记录无效')
  if(!Number.isInteger(l.rigClip)||l.rigClip< -1||l.rigClip>512||!['once','loop','pingpong'].includes(l.rigPlay)
    ||typeof l.rigInPlace!=='boolean'||![l.rigRate,l.rigOffset,l.rigWeight].every(Number.isFinite))throw Error('骨骼动画参数无效')
  l.rigRate=clamp(l.rigRate,-8,8);l.rigOffset=clamp(l.rigOffset,-86400,86400);l.rigWeight=clamp(l.rigWeight,0,100)
  for(const [k,v] of Object.entries(l)){
    const m=boneMatch(k)
    if(m&&(m[3]||!Array.isArray(v)||v.length!==3||!v.every(a=>Number.isFinite(a)&&Math.abs(a)<1e8)))throw Error('骨骼姿势参数无效')
  }
  if(!['source','front','top','side','cylinder'].includes(l.uvMode))l.uvMode='source'
  if(l.profile&&(!Array.isArray(l.profile)||l.profile.length<2||l.profile.length>64||l.profile.some((pt,i)=>!Array.isArray(pt)||pt.length!==2||!pt.every(Number.isFinite)||pt[0]<0||pt[0]>1||pt[1]<0||pt[1]>2||i&&pt[0]<=l.profile[i-1][0])))throw Error('旋转体的轮廓点无效')
  if(!Array.isArray(l.edits)||l.edits.length>512)throw Error('模型编辑步骤无效')
  let steps=0
  for(const e of l.edits){
    if(!e||!index(e.part))throw Error('网格编辑部件无效')
    if(e.kind==='vertex'&&index(e.vertex)&&Array.isArray(e.delta)&&e.delta.length===3&&e.delta.every(v=>Number.isFinite(v)&&Math.abs(v)<=100000))continue
    if(e.kind==='extrude'&&list(e.faces)&&Number.isFinite(e.amount)&&Math.abs(e.amount)<=100000&&Number.isFinite(e.inset)){
      steps+=e.faces.length
      if(steps<=250000)continue
    }
    throw Error('模型挤出或顶点编辑数据有误')
  }
  if(!table(l.materials)||!table(l.paint))throw Error('材质分组有误')
  for(const m of Object.values(l.materials)){
    if(!m||typeof m!=='object'||Array.isArray(m))throw Error('部件材质无效')
    for(const k of Object.keys(m)){
      if(!surfaceKeys.includes(k)){delete m[k];continue}
      if(textureRoles.includes(k))continue
      if(k==='fill'||k==='emissionColor'){if(!color(m[k]))delete m[k]}
      else if(!Number.isFinite(m[k]))delete m[k]
    }
  }
  for(const m of [l,...Object.values(l.materials)])for(const role of textureRoles){
    if(!m[role]||m[role]==='off'||m[role]==='auto'&&l.modelKind==='mesh')continue
    if(!p.assets.some(a=>a.id===m[role]&&a.type==='image'))m[role]=''
  }
  let points=0
  for(const strokes of Object.values(l.paint)){
    if(!Array.isArray(strokes)||strokes.length>4096)throw Error('绘制笔画数量异常')
    for(const item of strokes){
      if(!item||!color(item.color)||!Number.isFinite(item.opacity))throw Error('绘制颜色数据无效')
      if(item.type==='fill'&&list(item.faces))continue
      if(!['brush','erase'].includes(item.type)||!Number.isFinite(item.radius)||item.radius<=0||item.radius>2||!Number.isFinite(item.hardness)||!Array.isArray(item.points))throw Error('绘制笔刷参数无效')
      points+=item.points.length
      if(points>300000||!item.points.every(pt=>Array.isArray(pt)&&pt.length===3&&index(pt[0])&&pt.slice(1).every(v=>Number.isFinite(v)&&Math.abs(v)<1.01)))throw Error('绘制坐标无效')
    }
  }
}
export function usesImage(l,id){
  return l.particleAsset===id||l.goboAsset===id||[l,...Object.values(l.materials||{})].some(m=>textureRoles.some(k=>m[k]===id))
}
export function remapImages(l,previous,next){
  if(l.particleAsset===previous)l.particleAsset=next
  if(l.goboAsset===previous)l.goboAsset=next
  for(const m of [l,...Object.values(l.materials||{})])for(const k of textureRoles)if(m[k]===previous)m[k]=next
}


export const hasMeshEdits=l=>!!l.edits?.length||Object.values(l.paint||{}).some(x=>x?.length)
export function sameTopology(a,b){
  if(!a?.parts||a.parts.length!==b?.parts?.length)return false
  return a.parts.every((p,i)=>{
    const q=b.parts[i]
    if(p.positions.length!==q.positions.length||p.indices.length!==q.indices.length)return false
    for(let k=0;k<p.indices.length;k++)if(p.indices[k]!==q.indices[k])return false
    return true
  })
}

