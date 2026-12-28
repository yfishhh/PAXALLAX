// A workspace has one map, but tools with disjoint lifetimes can share a key.
// Composition assignments never leak into mesh, assembly or pose editing.
import {commands,defaults as common,keyText,validKey} from './keymap.mjs'

const commonRows=ids=>ids.split(' ').map(id=>[id,commands.find(c=>c.id===id).name,common[id]])
const groups=[
  ['模型操作','all',[
    ['switchMode','切换全部模型与单独编辑','/'],['rename','重命名模型','F2'],
    ['createCube','新建立方体','Shift+A'],['loadModel','导入模型文件','Ctrl+I'],
    ['previousObject','选择上一个模型','PageUp'],['nextObject','选择下一个模型','PageDown'],
    ['visibility','隐藏或显示所选模型','Shift+H'],['lock','锁定或解锁所选模型','Shift+L'],
    ['duplicate','复制模型','Ctrl+D'],['remove','删除所选模型或骨骼关键帧','Delete'],
    ['shortcuts','修改建模按键','Shift+F1'],['fracture','打开破碎面板','D']
  ]],
  ['模型视图','all',[
    ['reset','视角复位','0'],['front','正面视角','1'],['rear','背面视角','Ctrl+1'],
    ['right','右侧视角','3'],['left','左侧视角','Ctrl+3'],['top','顶部视角','7'],['bottom','底部视角','Ctrl+7'],
    ['angle','斜视视角','9'],['grid','开关地面网格','Shift+G'],['orbit','环绕视角','O'],['pan','平移视角','H']
  ]],
  ['场景变换','scene',[
    ['pick','综合拖柄','V'],['move','移动模型','G'],['rotate','旋转模型','R'],['scale','缩放模型','S'],
    ['cycle','轮换场景拖柄','W'],['frame','聚焦所选模型','F'],['isolate','隔离所选模型','Shift+F'],
    ['auto','模型自动关键帧','A'],['keyTransform','为模型变换打帧','I'],
    ['centerLayer','模型移到合成中心','Ctrl+Home'],['centerAnchor','锚点居中','Ctrl+Alt+Home'],
    ['zeroRotation','重置模型旋转','Alt+R'],['resetScale','重置模型缩放','Alt+S']
  ]],
  ['网格与材质','mesh',[
    ['point','选择顶点','V'],['face','选择面','F'],['extrude','挤出选中面','E'],
    ['clearSelection','清除网格选择','Alt+A'],['brush','绘制笔刷','B'],['fill','填充表面','G'],
    ['erase','擦除笔迹','X'],['sample','吸取颜色','I'],['smaller','减小笔刷','['],['larger','增大笔刷',']'],
    ['geometry','形体面板','Q'],['surface','材质面板','M'],['texture','贴图面板','T'],['skeleton','进入骨骼编辑','K'],
    ['wire','切换线框与上次显示模式','Z'],['cycleView','轮换材质显示模式','Shift+Z']
  ]],
  ['骨骼姿势','pose',[
    ['boneMove','移动关节','G'],['boneRotate','旋转关节','R'],['boneScale','缩放关节','S'],
    ['keyBone','为当前通道打帧','I'],['keyPose','为完整姿势打帧','Shift+I'],
    ['showBones','显示或隐藏骨架','B'],['bonePrev','选择上一个关节','ArrowUp'],['boneNext','选择下一个关节','ArrowDown'],
    ['exitPose','退出骨骼编辑','Q']
  ]],
  ['模型破碎','fracture',[
    ['impact','拾取冲击点','P'],['keyProgress','破碎进度打帧','I'],['exitFracture','退出破碎面板','Q']
  ]],
  ['建模曲线','timeline',[
    ...commonRows('curvePanel copyCurve pasteCurve priorKey nextKey ease graph earlier later earlierTen laterTen zoomIn zoomOut all')
  ]],
  ['建模与播放','all',commonRows('play prev next backTen aheadTen start end undo redo copy paste save saveAs new open settings export')]
]
export const modelCommands=groups.flatMap(([group,mode,rows])=>rows.map(([id,name,key])=>({id,name,key,group,mode})))
export const modelGroups=groups.map(([name])=>name)
export const modelDefaults=Object.fromEntries(modelCommands.map(({id,key})=>[id,key]))
const storage='pax-model-keys-v1'
const byId=new Map(modelCommands.map(c=>[c.id,c]))
const accepts=(mode,scope)=>mode==='all'||mode===scope||mode==='timeline'&&['pose','fracture'].includes(scope)
const overlaps=(a,b)=>accepts(a.mode,b.mode)||accepts(b.mode,a.mode)
export function modelConflicts(map,c,key){
  return !key?[]:modelCommands.filter(d=>d!==c&&d.id!==c.id&&map[d.id]===key&&overlaps(c,d))
}
export function validModelMap(map){
  return modelCommands.every(c=>validKey(map[c.id])&&!modelConflicts(map,c,map[c.id]).length)
}
export function loadModelKeys(){
  const map={...modelDefaults}
  try{
    const data=JSON.parse(localStorage.getItem(storage)||'{}')
    if(data&&!Array.isArray(data))for(const {id} of modelCommands)if(Object.hasOwn(data,id)&&validKey(data[id]))map[id]=data[id]
  }catch{}
  return validModelMap(map)?map:{...modelDefaults}
}
let active=loadModelKeys()
export const currentModelKeys=()=>active
export function setModelKeys(map){
  if(!validModelMap(map))throw Error('按键无效或重复')
  const edits=Object.fromEntries(modelCommands.filter(c=>c.key!==map[c.id]).map(({id})=>[id,map[id]]))
  localStorage.setItem(storage,JSON.stringify(edits))
  active={...modelDefaults,...edits}
}
export const modelLabel=id=>active[id]?keyText(active[id]):''
export const modelTip=(id,title=byId.get(id)?.name)=>title+(active[id]?' ('+modelLabel(id)+')':'')
export const modelScope=s=>s.modelScene&&!s.openRig&&!s.openFracture?'scene':s.fractureFocus&&s.fractureFocus===s.selected?'fracture':s.rigFocus&&s.rigFocus===s.selected?'pose':'mesh'
export function modelCommand(key,scope,map=active){
  if(!key)return
  const direct=modelCommands.find(c=>accepts(c.mode,scope)&&map[c.id]===key)
  if(direct)return direct.id
  if(key==='Backspace'&&map.remove===modelDefaults.remove)return 'remove'
  if(key==='Ctrl+Shift+Z'&&map.redo===modelDefaults.redo)return 'redo'
  if(key==='Shift+='&&accepts('timeline',scope)&&map.zoomIn===modelDefaults.zoomIn)return 'zoomIn'
}
export const modelViews={front:'正面',rear:'背面',left:'左侧',right:'右侧',top:'顶部',bottom:'底部',angle:'斜视'}
export const viewKeys=fromView=>Object.fromEntries(Object.entries(modelViews).map(([k,v])=>[k,()=>fromView(v)]))
