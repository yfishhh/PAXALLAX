import {enText} from '../locale/i18n.mjs'

import {specs} from '../catalog.mjs'
import {fxMeta} from './index.mjs'

const groups=[
  ['时间','节奏','stepTime'],
  ['时间','光流处理','flowSlow flowBlur'],
  ['色彩','校正','color curves exposure hsl levels vibrance liftGain colorBalance channelShift filmic falseColor posterizeChannel whiteBalance'],
  ['色彩','映射与抠色','splitTone tint tritone mono invert fill threshold poster screenKey chroma duotonePop solarize thermal xray nightVision sepiaFilm bleachBypass dayForNight'],
  ['模糊','散焦与锐化','blur bokeh boxBlur tiltShift variableBlur softFocus sharpen frosted'],
  ['模糊','拖影','zoom spinBlur streak anamorphic ghostEcho'],
  ['光影','发光','glow deepGlow bloom godRays lensFlare starburst lightLeak filmBurn strobe glowEdge lightShafts spotlight'],
  ['光影','投影与遮光','shadow dropShadow longShadow innerShadow blinds lensDirt vignette'],
  ['扭曲','镜头校正','opticalComp lens keystone stabilizer'],
  ['扭曲','形变','waveWarp twirl bulge ripple pinch shear polar mirror flagWave shockwave squeeze meshWarp displaceMap bend mirrorTunnel'],
  ['扭曲','扰动与流动','turbulence noiseWarp liquid'],
  ['色彩','色散','rgb prism colorFringe chromaDrift'],
  ['震动','相机动作','sShake sShakeImpact sShakeTilt sShakeZoom shake quakeX quakeY'],
  ['震动','瞬间跳动','twitch twitchSlide twitchLight twitchColor twitchScale'],
  ['风格','绘制','edge findEdges neonRim inkOutline sketch blueprint chalk emboss oilPaint watercolor woodcut stainedGlass crystallize mosaicHex'],
  ['风格','数码显示','crt vhs ledMatrix lcdGrid pixel asciiDot scan rgbScan interlace hologram neonGrid cyberHud digitalRain staticNoise glitchBlock pixelSort glitch signalTear'],
  ['风格','漫画与网屏','halftone cmykDots lineScreen crossScreen dither retro1bit crossHatch radial speedLines riso'],
  ['质感','胶片','grain oldFilm filmGate projectorFlicker'],
  ['质感','材料','paper ice brushedMetal tileCrack'],
  ['构图','复制与排列','repeater'],
  ['构图','镜像与分屏','tile kaleido mirrorQuad mirrorDiag sliceGrid stripOffset checkerFlip splitScreen rgbGrid'],
  ['构图','遮幅','softFrame cinemaBar filmStrip'],
  ['过渡','擦除与分解','jaws venetian clockWipe irisWipe dissolve tileReveal']
]
const alias={
  repeater:'中继 重复 复制 副本 阵列 网格 平铺 排列 环形 放射 螺旋 变换 位移 形状 克隆 repeater repeat copies tile array grid radial echo clone',
  stepTime:'跳帧 丢帧 卡帧 定格 降帧 低帧率 停格 卡点 一拍二 一拍三 抽格 逐帧 间隔 跳格 posterize time stop motion fps stutter',
  flowSlow:'慢动作 补帧 慢镜头 光流 降速 时间放慢 变速 motion slow',
  flowBlur:'视频 速度 运动模糊 光流 拖影 运动补偿 motion blur',
  opticalComp:'畸变 广角 镜头鱼眼 镜头校正',sShake:'抖动 全能震动 手持 shake',
  screenKey:'一键扣除 一键抠图 去绿幕 绿幕 蓝幕 红幕 白幕 黑幕 自定义 幕布 去背 色键 抠像 扣绿 溢色 keylight chroma key greenscreen',
  chroma:'绿幕 蓝幕 键控 抠像 抠图',stabilizer:'防抖 跟踪 稳定',deepGlow:'柔光 深度辉光 glow',
  tile:'平铺 拓边 扩边 镜像',color:'颜色 饱和度 对比度 亮度',blur:'虚化 柔焦 blur',glow:'发光 辉光'
}
export const categories=['全部','时间','色彩','模糊','光影','震动','扭曲','风格','质感','构图','过渡']
const base=Object.fromEntries(groups.flatMap(([cat,section,types])=>types.split(' ').map(id=>[id,{cat,section}])))
const top='flowSlow flowBlur stepTime repeater opticalComp deepGlow color blur sShake tile levels screenKey chroma pxLinePulse pxCutFilm pxSignalRail pxBendReed pxAirFlake pxGradeSteel pxPanelSnake pxWipeZip pxTrailArc pxPenManga pxPressArch pxLightDawn pxSplitFringe pxGrainBark'.split(' ')
const keys=Object.keys(specs)
export const effects=[...new Set([...top,...keys])].filter(id=>specs[id]).map(id=>{
  const [name,cat]=specs[id],extra=fxMeta[id],info=base[id]||{cat,section:extra?.section||'其他'}
  const fresh=id==='repeater'||id==='screenKey'||!!extra||info.cat==='时间'
  const animated=id==='repeater'||extra?.animated||info.cat==='震动'||info.cat==='时间'
  const translated=[name,info.cat,info.section].map(enText).join(' ')
  return {id,name,...info,fresh,animated,latest:!!extra?.latest,index:(translated+' '+name+' '+id+' '+cat+' '+info.cat+' '+info.section+' '+(alias[id]||'')+' '+(extra?.tag||'')).toLowerCase()}
})
export const facets=cat=>[...new Set(effects.filter(x=>cat==='全部'||x.cat===cat).map(x=>x.section))]
export function matches(query='',cat='全部',section='',shelf='',prefs={}){
  const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean),recent=prefs.recent||[],stars=prefs.stars||[]
  const result=effects.filter(x=>(cat==='全部'||cat===x.cat)&&(!section||x.section===section)&&
    (!shelf||(shelf==='latest'?x.latest:shelf==='fresh'?x.fresh:shelf==='stars'?stars.includes(x.id):recent.includes(x.id)))&&
    terms.every(t=>x.index.includes(t)))
  if(shelf==='recent')result.sort((a,b)=>recent.indexOf(a.id)-recent.indexOf(b.id))
  else if(terms.length){
    const rank=x=>{
      const en=enText(x.name).toLowerCase(),full=terms.join(' ')
      return x.name===full||en===full?0:x.name.startsWith(terms[0])||en.startsWith(terms[0])?1:x.name.includes(terms[0])||en.includes(terms[0])?2:3
    }
    result.sort((a,b)=>rank(a)-rank(b))
  }
  return result
}
const slot='paxallax.fx.v3'
const read=()=>{try{return JSON.parse(localStorage.getItem(slot))||{}}catch{return {}}}
const pref=read()
const clean=list=>Array.isArray(list)?[...new Set(list.filter(id=>Object.hasOwn(specs,id)))]:[]
let current={recent:clean(pref.recent),stars:clean(pref.stars)}
const listeners=new Set()
export const fxPreferences=()=>current
export function subscribeShelf(fn){listeners.add(fn);return()=>listeners.delete(fn)}
function remember(next){
  current={...current,...next}
  try{localStorage.setItem(slot,JSON.stringify(current))}catch{}
  for(const f of listeners)f()
}
export function starEffect(id){
  const stars=current.stars.includes(id)?current.stars.filter(k=>k!==id):[id,...current.stars]
  remember({stars})
}
export function touched(id){if(current.recent[0]!==id)remember({recent:[id,...current.recent.filter(k=>k!==id)].slice(0,40)})}

