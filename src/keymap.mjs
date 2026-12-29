// Commands use stable IDs. Only deviations from factory assignments are stored.
const categories=[
  ['工程',[
    ['new','新建项目','Ctrl+N'],['open','打开工程','Ctrl+O'],['save','保存工程','Ctrl+S'],['saveAs','另存为','Ctrl+Shift+S'],
    ['import','导入素材','Ctrl+I'],['settings','合成设置','Ctrl+K'],['export','导出合成','Ctrl+M'],
    ['paint','打开画板',''],['captions','智能字幕',''],['voice','录制配音',''],['cache','预览缓存设置','']
  ]],
  ['播放',[
    ['play','播放 / 暂停','Space'],['preview','缓存工作区','0'],['prev','上一帧','ArrowLeft'],['next','下一帧','ArrowRight'],
    ['backTen','后退十帧','Shift+ArrowLeft'],['aheadTen','前进十帧','Shift+ArrowRight'],['start','跳到工作区开头','Home'],['end','跳到工作区末帧','End'],
    ['in','设为工作区起点','B'],['out','设为工作区终点','N'],['mark','添加或移除标记','M'],
    ['review','回看改动或退出',''],['reviewMore','切换完整改动与短段',''],['reviewCompare','切换回看比较方式',''],
    ['reviewPrevious','回看上一处改动',''],['reviewNext','回看下一处改动',''],['reviewGap','定位首个缺帧',''],
    ['autoBeat','音乐自动踩点','Shift+M'],['prevMark','上一个标记','Shift+J'],['nextMark','下一个标记','Shift+K']
  ]],
  ['图层',[
    ['add','添加组件','Shift+A'],['shape','新建形状图层',''],['text','新建文字图层',''],['null','新建空对象',''],['adjust','新建调整图层',''],
    ['camera','新建摄像机',''],['model','进入建模工作区',''],['light','新建灯光',''],['find','查找图层','Ctrl+F'],['findFx','搜索特效','Ctrl+Space'],
    ['duplicate','复制图层','Ctrl+D'],['split','在播放头处分割','Ctrl+Shift+D'],['nest','预合成','Ctrl+Shift+C'],['group','整理到文件夹','Ctrl+G'],['ungroup','解散文件夹','Ctrl+Shift+G'],
    ['parent','返回上级合成','Alt+ArrowLeft'],['toStart','图层起点移至当前帧','['],['toEnd','图层终点移至当前帧',']'],
    ['trimStart','裁剪入点','Alt+['],['trimEnd','裁剪出点','Alt+]'],['centerAnchor','锚点居中','Ctrl+Alt+Home'],['centerLayer','图层居中','Ctrl+Home'],
    ['reverse','倒放 / 恢复正放','Ctrl+Alt+R'],['retime','时间重映射','Ctrl+Alt+T'],['blur','图层运动模糊','Shift+B'],['stepTime','添加抽帧特效','']
  ]],
  ['关键帧',[
    ['position','显示位置','P'],['rotation','显示旋转','R'],['scale','显示缩放','S'],['opacity','显示不透明度','T'],['anchor','显示锚点','A'],
    ['expand','展开或收起属性','U'],['priorKey','上一个关键帧','J'],['nextKey','下一个关键帧','K'],
    ['ease','应用缓动','F9'],['graph','切换曲线编辑器','F3'],['fitKeys','放大选中关键帧','Shift+F'],
    ['curvePanel','自定义曲线','Shift+F3'],['copyCurve','复制曲线','Ctrl+Alt+C'],['pasteCurve','粘贴曲线','Ctrl+Alt+V'],
    ['earlier','关键帧前移一帧','Ctrl+ArrowLeft'],['later','关键帧后移一帧','Ctrl+ArrowRight'],['earlierTen','关键帧前移十帧','Ctrl+Shift+ArrowLeft'],['laterTen','关键帧后移十帧','Ctrl+Shift+ArrowRight']
  ]],
  ['工具',[
    ['select','选择与移动','V'],['hand','平移画布','H'],['orbit','运镜','C'],['gizmo','切换 3D 拖柄模式','W'],
    ['pen','钢笔蒙版','G'],['mask','矩形 / 椭圆蒙版','Q'],['snap','吸附','Shift+S'],['handles','显示或隐藏控制框','Ctrl+Shift+H'],
    ['focus','聚焦所选对象','F'],['solo','专注预览','`'],['zoomIn','放大时间轴','='],['zoomOut','缩小时间轴','-']
  ]],
  ['编辑',[
    ['undo','撤销','Ctrl+Z'],['redo','重做','Ctrl+Y'],['copy','复制','Ctrl+C'],['paste','粘贴','Ctrl+V'],
    ['all','全选关键帧','Ctrl+A'],['remove','删除所选','Delete']
  ]]
]
export const commands=categories.flatMap(([group,rows])=>rows.map(([id,name,key])=>({id,name,group,key})))
export const commandGroups=categories.map(([g])=>g)
export const defaults=Object.fromEntries(commands.map(({id,key})=>[id,key]))
const byKey=Object.fromEntries(commands.filter(c=>c.key).map(c=>[c.key,c.id]))
const db='pax-custom-keys-v1'
const fixed={
  'Ctrl+,':'偏好设置','Ctrl+Alt+0':'复位布局',F1:'快捷键帮助','Shift+/':'快捷键帮助','Alt+Enter':'最大化视图',
  'Alt+F4':'关闭窗口','Ctrl+W':'关闭窗口','Ctrl+R':'重新加载','Ctrl+Shift+R':'强制刷新','Ctrl+Shift+W':'关闭窗口',
  F5:'重新加载',F11:'全屏',F12:'开发者工具','Ctrl+F5':'重新加载','Ctrl+Alt+Delete':'系统安全选项','Ctrl+Shift+Escape':'任务管理器'
}
const fallbacks={Backspace:'remove','Ctrl+Shift+Z':'redo','Shift+=':'zoomIn'}
const symbols={ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',Space:'空格',PageUp:'PgUp',PageDown:'PgDn'}
const basePattern=/^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Arrow(?:Left|Right|Up|Down)|PageUp|PageDown|Home|End|Delete|Backspace|Insert|Space|[\[\]\\=\-;'`,.\/])$/
export const validKey=k=>typeof k==='string'&&(!k||basePattern.test(k)&&!Object.hasOwn(fixed,k))
export function eventKey(e){
  if(e.isComposing||e.keyCode===229||e.metaKey)return ''
  const {key,code}=e
  // An on-screen keyboard can emit the already shifted symbol without a
  // physical Shift modifier. Keep the '?' help action usable in that case.
  if((key==='?'||key==='？')&&!e.ctrlKey&&!e.altKey)return 'Shift+/'
  if(!key||['Shift','Control','Alt','Meta','Dead','Unidentified','Process','AltGraph'].includes(key))return ''
  const special={Space:' ',Backquote:'`',Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Backslash:'\\',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/'}
  let k=/^Key[A-Z]$/.test(code)?code.slice(3):/^Digit\d$/.test(code)?code.slice(5):special[code]||key
  if(k===' ')k='Space'
  if(k.length===1)k=k.toUpperCase()
  if(k==='+')k='='
  return (e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+k
}
export function keyText(k){
  return k?k.split('+').map(t=>symbols[t]||t).join('+'):'未绑定'
}
export function keyError(k){
  if(!k)return ''
  if(Object.hasOwn(fixed,k))return k+' 已用于'+fixed[k]+'，请换一个组合。'
  if(!validKey(k))return '请用字母、数字、方向键或功能键，可搭配 Ctrl、Alt、Shift。'
  return ''
}
export function loadKeys(){
  let data
  try{data=JSON.parse(localStorage.getItem(db)||'{}')}catch{}
  const result={...defaults},used=new Set()
  for(const c of commands){
    if(data&&!Array.isArray(data)&&Object.hasOwn(data,c.id)&&validKey(data[c.id]))result[c.id]=data[c.id]
    const k=result[c.id]
    if(k&&used.has(k))return {...defaults}
    if(k)used.add(k)
  }
  return result
}
let active=loadKeys()
export const currentKeys=()=>active
export const changes=()=>commands.filter(c=>active[c.id]!==c.key)
export function setKeys(map){
  const entries=commands.map(c=>map[c.id])
  if(!entries.every(validKey)||entries.filter(Boolean).length!==new Set(entries.filter(Boolean)).size)throw Error('按键无效或重复')
  const custom=Object.fromEntries(commands.filter(c=>map[c.id]!==c.key).map(c=>[c.id,map[c.id]]))
  localStorage.setItem(db,JSON.stringify(custom))
  active={...defaults,...custom}
}
export function bindingFor(map,key){
  if(!key)return null
  return commands.find(c=>map[c.id]===key)||null
}
export function commandFor(e,standard=false){
  const k=eventKey(e)
  if(!k)return
  const map=standard?defaults:active
  const direct=bindingFor(map,k)
  if(direct)return direct.id
  const alt=Object.hasOwn(fallbacks,k)?fallbacks[k]:null
  return alt&&map[alt]===defaults[alt]?alt:undefined
}
export function hintFor(key){
  const id=Object.hasOwn(byKey,key)?byKey[key]:null
  return id&&active[id]!==key?(active[id]?keyText(active[id]):''):key
}
export function bindingTip(tip){
  if(!tip||typeof tip!=='string')return tip
  return tip.replace(/ \(([^()]+)\)/g,(all,key)=>{
    const canonical=key.replaceAll('空格','Space')
    const next=hintFor(canonical)
    return next===canonical?all:next?' ('+next+')':''
  })
}

// Factory labels are compact (some share a modifier). Expand a group when
// any member changes so that each shortcut stays unambiguous after a swap.
const helpGroups=new Map([
  ['Ctrl + Z / Y',['undo','redo']],['Ctrl + N / O',['new','open']],
  ['Ctrl + S / Ctrl + Shift + S',['save','saveAs']],['Ctrl + 空格',['findFx']],
  ['空格 / ← →',['play','prev','next']],['V / H / C',['select','hand','orbit']],
  ['P / R / S / T / A',['position','rotation','scale','opacity','anchor']],
  ['U / J / K',['expand','priorKey','nextKey']],['F9 / F3',['ease','graph']],
  ['Ctrl + ← →',['earlier','later']],['Ctrl + Shift + ← →',['earlierTen','laterTen']],
  ['Ctrl + Alt + C / V',['copyCurve','pasteCurve']],['Shift + F3',['curvePanel']],
  ['Ctrl + C / V',['copy','paste']],['Ctrl + D / Ctrl + Shift + D',['duplicate','split']],
  ['[ / ]',['toStart','toEnd']],['Alt + [ / ]',['trimStart','trimEnd']],
  ['B / N',['in','out']],['Home / End',['start','end']],['Shift + ← →',['backTen','aheadTen']],
  ['M / Shift + S',['mark','snap']],['G / Q',['pen','mask']]
])
export function helpBinding(label){
  const ids=helpGroups.get(label)
  if(ids)return ids.some(id=>active[id]!==defaults[id])?ids.map(id=>keyText(active[id])).join(' / '):label
  if(label==='双击预合成 / Alt + ←'&&active.parent!==defaults.parent)return '双击预合成 / '+keyText(active.parent)
  if(label==='C 后拖动'&&active.orbit!==defaults.orbit)return '运镜 · '+keyText(active.orbit)
  const raw=label.replaceAll(' ',''),mapped=hintFor(raw)
  return raw===mapped?label:mapped||'未绑定'
}
export function commandLabel(id,spaced=false){
  const k=active[id]
  return !k?'':spaced?keyText(k).replaceAll('+',' '):keyText(k)
}
