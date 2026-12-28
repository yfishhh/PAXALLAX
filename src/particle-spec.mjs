import {clamp} from './math.mjs'

export const maxParticles=8000
export const particleShapes={spark:'星芒',dot:'光点',petal:'花瓣',mist:'柔光',hoop:'光环',prism:'菱晶',streak:'光丝',chip:'纸片',flake:'雪花',star:'五角星',image:'自定义贴图'}
export const emitters={box:'长方体',sphere:'实心球',shell:'球壳',ring:'圆环',tunnel:'隧道',spiral:'双螺旋',cone:'锥体',point:'一点'}
export const emissions={field:'常驻场',stream:'连续发射',burst:'单次爆发',markers:'所有标记触发',accents:'重拍触发'}
export const particleTints={solid:'单色',random:'随机双色',depth:'近处到远处',age:'出生到消散'}
export const particleNames={wind:'横向风速',flow:'上升速度',flowZ:'纵深速度',pLaunch:'向外速度',pGravity:'粒子重力',pDrag:'空气阻力',
  pOrbit:'环绕速度',pSpin:'自旋速度',pNoise:'扰动幅度',pFreq:'扰动频率',pGlow:'粒子光晕',pTrail:'运动拖尾',pTint:'双色强度',
  pTwinkle:'闪烁程度',pEndSize:'结束大小',pRadius:'发射半径',pDensity:'粒子浓度'}
export const particleDefaults={
  emitter:'box',emissionMode:'field',particleTint:'solid',particleEnd:'#91b6ff',particleAsset:'',pWarm:true,
  pRadius:100,pLife:3,pLifeVar:0,pFadeIn:8,pFadeOut:26,pLaunch:0,pDrag:0,pGravity:0,pOrbit:0,pSpin:0,
  pNoise:0,pFreq:.36,pGlow:0,pTrail:0,pEndSize:100,pSizeVar:100,pTwinkle:100,pDensity:100,pTint:100,pWidth:12,pTurns:3
}
const picks={particle:particleShapes,emitter:emitters,emissionMode:emissions,particleTint:particleTints}
export function restoreParticles(l,p){
  for(const [prop,v] of Object.entries(particleDefaults)){
    l[prop]??=v
    if(typeof v==='number'&&!Number.isFinite(l[prop]))throw Error('粒子参数有误')
  }
  if(!Number.isFinite(l.count))throw Error('粒子数量有误')
  l.count=clamp(Math.round(l.count),1,maxParticles)
  for(const [prop,items] of Object.entries(picks))if(!Object.hasOwn(items,l[prop]))l[prop]=Object.keys(items)[0]
  if(!/^#[a-f0-9]{6}$/i.test(l.particleEnd))l.particleEnd=particleDefaults.particleEnd
  if(l.particleAsset&&!p.assets.some(a=>a.type==='image'&&a.id===l.particleAsset))l.particleAsset=''
  l.pWarm=!!l.pWarm
}

// All parameters are authored at a 1080-pixel short edge. A preset leaves the
// user's volume, pose, parenting, masks, seed, blend and animated tracks intact.
export const particlePresets=[
  ['dust','浮游星尘',{count:540,particleSize:4.2,fill:'#fff5db',particleEnd:'#799eff',particleTint:'depth',wind:18,flow:42,pGlow:32,pNoise:9}],
  ['mist','失焦灯海',{count:110,particle:'mist',particleSize:43,fill:'#ffb690',particleEnd:'#7174ee',particleTint:'random',wind:12,flow:20,pTwinkle:72,pDensity:56,pNoise:25,pFreq:.1}],
  ['snow','微风细雪',{count:680,particle:'flake',particleSize:6.2,particleTint:'depth',wind:80,flow:-135,pTwinkle:26,pNoise:16,pFreq:.24,pSpin:85,pGlow:16}],
  ['rain','斜雨',{count:1300,particle:'streak',particleSize:1.8,fill:'#cadaff',wind:255,flow:-1130,pTwinkle:42,pDensity:75,pTrail:32}],
  ['petals','暮色花雨',{count:260,particle:'petal',particleSize:9.4,fill:'#ffe5ee',particleEnd:'#d369a7',particleTint:'random',wind:115,flow:-103,pTwinkle:20,pNoise:36,pFreq:.31,pSpin:93}],
  ['embers','金色余烬',{count:470,particle:'prism',particleSize:5,fill:'#fff2b3',particleEnd:'#fb4824',particleTint:'age',wind:80,flow:230,emissionMode:'stream',pRadius:65,pLife:3.2,pLifeVar:45,pSpin:100,pGlow:83,pNoise:46,pFreq:.38,pEndSize:8,pTwinkle:67}],
  ['orbit','星环',{count:1500,emitter:'ring',particleSize:3.9,fill:'#ffe4bb',particleEnd:'#7d80ff',particleTint:'depth',pWidth:6,pRadius:74,pOrbit:27,pNoise:12,pGlow:46,pTrail:22,pTwinkle:72}],
  ['helix','双生螺旋',{count:2300,emitter:'spiral',particle:'dot',particleSize:3.6,fill:'#7aa0ff',particleEnd:'#ffd9a1',particleTint:'depth',pWidth:7,pTurns:2.4,pRadius:78,pOrbit:32,pNoise:7,pGlow:60,pTwinkle:68}],
  ['tunnel','穿梭光隧',{count:1450,emitter:'tunnel',particle:'streak',particleSize:3.3,particleTint:'depth',fill:'#e9efff',particleEnd:'#5857ef',pWidth:55,pRadius:64,flowZ:-1080,pTwinkle:55,pTrail:138,pGlow:51}],
  ['globe','微光星球',{count:3000,emitter:'shell',particle:'dot',particleSize:3.1,fill:'#ffe8c4',particleEnd:'#6e7ef4',particleTint:'depth',pRadius:66,pOrbit:17,pTwinkle:48,pGlow:47}],
  ['cloud','云核',{count:950,emitter:'sphere',particle:'mist',particleSize:14,fill:'#ffd3b7',particleEnd:'#7462ee',particleTint:'random',pDensity:38,pRadius:52,pOrbit:18,pNoise:60,pFreq:.14,pTwinkle:65}],
  ['fountain','弧光喷泉',{count:860,emitter:'point',emissionMode:'stream',particle:'dot',particleSize:4.5,fill:'#fff3d4',particleEnd:'#6db7f1',particleTint:'age',pLife:1.85,pLifeVar:18,pLaunch:175,pGravity:990,flow:800,pTrail:57,pGlow:42,pTwinkle:23,pEndSize:30}],
  ['flare','炽焰锥',{count:680,emitter:'cone',emissionMode:'stream',particle:'mist',particleSize:15,fill:'#ffe6b5',particleEnd:'#ef4433',particleTint:'age',pLife:1.8,pRadius:17,pLifeVar:34,pLaunch:190,flow:350,pNoise:30,pEndSize:24,pDensity:56,pGlow:60,pTwinkle:40}],
  ['confetti','纸屑礼炮',{count:340,emitter:'point',emissionMode:'burst',particle:'chip',particleSize:11,fill:'#ffe6a0',particleEnd:'#fa74cc',particleTint:'random',pLife:2.8,pFadeIn:0,pLaunch:890,pDrag:32,pGravity:1270,flow:760,pSpin:350,pNoise:14,pTwinkle:0}],
  ['flash','放射闪爆',{count:720,emitter:'point',emissionMode:'burst',particle:'streak',particleSize:5.8,fill:'#fffbe9',particleEnd:'#ec6b36',particleTint:'age',pLife:1.4,pFadeIn:0,pLaunch:1100,pDrag:28,pTrail:63,pGlow:70,pTwinkle:14,pEndSize:0}],
  ['pulse','节拍光波',{count:165,emitter:'ring',emissionMode:'markers',particle:'prism',particleSize:6.8,fill:'#fff6e3',particleEnd:'#9086ff',particleTint:'age',pRadius:9,pLife:.7,pWidth:8,pFadeIn:0,pLaunch:1040,pDrag:20,pTrail:42,pGlow:60,pTwinkle:7,pEndSize:5}],
  ['impact','重拍火花',{count:490,emitter:'point',emissionMode:'accents',particle:'spark',particleSize:5.5,fill:'#fffadf',particleEnd:'#ff7740',particleTint:'age',pLife:1.1,pFadeIn:0,pLaunch:1030,pDrag:28,pGravity:800,pTrail:49,pGlow:54,pTwinkle:49,pEndSize:8}],
  ['classic','初始星芒',{count:180,particleSize:6,wind:20,flow:42}]
]
export function particleRecipe(p,id){
  const match=particlePresets.find(([key])=>key===id)
  if(!match)return null
  const props={...particleDefaults,particle:'spark',wind:0,flow:0,flowZ:0,fill:'#ffffff',...match[2]}
  const scale=clamp(Math.min(p.width,p.height)/1080,.04,12)
  if(id!=='classic')for(const k of ['particleSize','wind','flow','flowZ','pNoise','pLaunch','pGravity'])props[k]=Math.round(props[k]*scale*100)/100
  return props
}
export function applyParticlePreset(l,p,id){
  const props=particleRecipe(p,id)
  if(!props)return
  for(const [k,v] of Object.entries(props))if(!l.k?.[k]?.length&&!l.expr?.[k])l[k]=v
  delete l.legacyPlane
}
