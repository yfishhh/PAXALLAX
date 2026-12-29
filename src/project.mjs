import {restoreFlow,guideTable,followerPose,morphPaths,followsAny,verifyFollowers} from './path-flow.mjs'
import {cineDefaults,cineNames,restoreCine,activeCamera,cleanCuts,ride,drift} from './cine.mjs'
import {restoreLinks,controllerReader,applyLinks} from './links.mjs'
import {driveLayer,verifyRhythms} from './music-envelope.mjs'
import {transformMarkers,cleanBeatTracks,reconcileBeats} from './beat-marks.mjs'
import {pictureClocks} from './cadence.mjs'
import {sizeError} from './resolutions.mjs'
import {sourceTime,rate,clipFrames,moveSourcePicks,slowOf} from './retime.mjs'
export {sourceTime}
import {pinnedMatrix,validatePlanePin} from './plane-geometry.mjs'
import {pinOffset,validateTracking} from './plate-clock.mjs'
import {boneMatch} from './rig.mjs'
import {checkComps} from './comps.mjs'
import {defaults, sampleCounts} from './motion-blur.mjs'
import {validateDepth} from './depth/data.mjs'
import {validateBoard} from './board/data.mjs'
import {shapeStyle,shapeLabels,shapeTrack,restoreStyle} from './shape-style.mjs'
import {targetPoint} from './pivot.mjs'
import {value,key,setValue,toggleKey,evaluate,putKey,splitVectors,unifyVectors,vectors,baseValue,isPath} from './keyframes.mjs'
export {value,key,setValue,toggleKey,evaluate}
import {clamp,round,easePresets,ident,chain,mul,inverse,translate,rotate,scale,lookAt,pos,fall} from './math.mjs'
import {fractureNames} from './fracture-spec.mjs'
import {meshDefaults,validateStudio} from './model-spec.mjs'
import {modelKinds} from './models.mjs'
const legacyColors={comp:'#a895ff',text:'#c6a4fc',image:'#83b5ee',video:'#6baaf8',audio:'#b2a3ff',camera:'#f4b574',null:'#ff8e91',adjust:'#ef90bf',shape:'#84bdff',particles:'#f6cd7e',light:'#f2c879',model:'#84bdff'}
export const colors={comp:'#c5c5c5',text:'#eeeeee',image:'#bdbdbd',video:'#d6d6d6',audio:'#b5b5b5',camera:'#ffffff',null:'#aaaaaa',adjust:'#cccccc',shape:'#dddddd',particles:'#cacaca',light:'#e3d6bb',model:'#c9d3dd'}
export const labelColor=l=>l.color===legacyColors[l.type]?colors[l.type]:l.color
export const types={comp:'预合成',text:'文字',image:'图片',video:'视频',audio:'音频',camera:'摄像机',null:'空对象',adjust:'调整图层',shape:'形状',particles:'粒子',light:'灯光',model:'3D 模型'}
export const lightPatterns={none:'无',blinds:'百叶窗',panes:'窗格',blades:'辐射光束',stripe:'窄缝',image:'图片投影'}
export const lightTypes={point:'点光源',spot:'聚光灯',parallel:'平行光',ambient:'环境光',area:'面光源'}
export function textLayerName(text=''){
  const clean=String(text??'').replace(/\s+/g,' ').trim()
  if(!clean)return types.text
  return Array.from(clean).slice(0,28).join('')
}
export const blends={
  normal:'正常',darken:'变暗',multiply:'正片叠底',colorBurn:'颜色加深',linearBurn:'线性加深',
  lighten:'变亮',screen:'屏幕 (滤色)',colorDodge:'颜色减淡',add:'线性减淡 (相加)',
  overlay:'叠加',soft:'柔光',hardLight:'强光',vividLight:'亮光',linearLight:'线性光',pinLight:'点光',hardMix:'实色混合',
  difference:'差值',exclusion:'排除',subtract:'减去',divide:'划分',
  hue:'色相',saturation:'饱和度',color:'颜色',luminosity:'明度'
}
import {matteModes,matteDefaults,matteNames,restoreMatte,validateMattes} from './track-matte.mjs'
export {matteModes}
import {particleDefaults,particleNames,restoreParticles,maxParticles} from './particle-spec.mjs'
import {cleanGrade} from './grade.mjs'
export const names={...cineNames,count:'粒子数量',followProgress:'路径进度',followNormal:'法线偏移',followSpan:'分布跨度',morphAmount:'变形进度',gradeMix:'调色强度',...particleNames,timeRemap:'时间重映射',
  ...shapeLabels,...matteNames,position:'位置',spread:'分布范围',particleSize:'粒子大小',poi:'目标点',poiX:'目标点 X',poiY:'目标点 Y',poiZ:'目标点 Z',x:'位置 X',y:'位置 Y',z:'位置 Z',ax:'锚点 X',ay:'锚点 Y',rx:'旋转 X',ry:'旋转 Y',rz:'旋转 Z',scale:'缩放',scaleX:'缩放 X',scaleY:'缩放 Y',stretch:'宽高比',opacity:'不透明度',
  size:'字号',tracking:'字距',stroke:'描边',focal:'焦距',focus:'对焦距离',aperture:'光圈',blurLevel:'模糊量',w:'宽度',h:'高度',radius:'圆角',maskX:'蒙版 X',maskY:'蒙版 Y',maskW:'蒙版宽',maskH:'蒙版高',feather:'羽化',reveal:'显现进度',
  ...fractureNames,bevel:'圆角比例',twist:'扭转',bend:'弯曲',taper:'锥化',pipe:'管粗',turns:'圈数',inner:'内半径',
  patternAngle:'图案角度',patternScale:'图案缩放',patternSoftness:'图案柔化',patternMix:'图案强度',patternX:'图案横移',patternY:'图案纵移',
  shadowMix:'接影强度',shadowDensity:'阴影浓度',shadowBias:'阴影偏移',shadowSoftness:'阴影柔度',scattering:'体积光',areaWidth:'发光面宽',areaHeight:'发光面高',temperature:'色温',
  roughness:'粗糙度',metallic:'金属度',specular:'镜面反射',clearcoat:'清漆',emission:'自发光',reflection:'环境反射',rim:'边缘光',normalStrength:'法线强度',
  intensity:'强度',lightRadius:'衰减半径',lightFalloff:'衰减曲线',coneAngle:'外锥角',coneFeather:'锥角羽化',highlight:'高光强度',shininess:'高光锐度',ambientFill:'环境补光',
  pinWeight:'贴附强度',rigWeight:'原动作权重',d:'深度',modelSeg:'径向细分',modelRings:'纬向细分',texRepeatU:'横向平铺',texRepeatV:'纵向平铺',texOffsetU:'横向偏移',texOffsetV:'纵向偏移',texRotate:'贴图旋转'
}
export const isSplitScale=l=>l.scaleLink===false||(l.scaleX??100)!==100||(l.scaleY??100)!==100||Boolean(l.k?.scaleX?.length||l.k?.scaleY?.length||l.expr?.scaleX||l.expr?.scaleY)
export function ensureSplitScale(l){
  l.scaleX??=100;l.scaleY??=100
  if(l.scale===100&&!l.k?.scale?.length&&!l.expr?.scale)return l
  const ox=l.scaleX,oy=l.scaleY,s=l.scale
  l.scaleX=round(ox*s/100,4)
  l.scaleY=round(oy*s/100,4)
  if(l.k?.scale?.length){
    const cloneTrack=mult=>l.k.scale.map(k=>{
      const next={...structuredClone(k),v:round(k.v*mult,4)}
      if(next.h?.[0])next.h={0:[next.h[0][0],next.h[0][1]*mult,next.h[0][2],next.h[0][3]*mult]}
      return next
    })
    if(!l.k.scaleX?.length)l.k.scaleX=cloneTrack(ox/100)
    if(!l.k.scaleY?.length)l.k.scaleY=cloneTrack(oy/100)
    delete l.k.scale
  }
  if(l.expr?.scale){
    l.expr.scaleX??=l.expr.scale
    l.expr.scaleY??=l.expr.scale
    if(l.exprDisabled?.scale){l.exprDisabled.scaleX=true;l.exprDisabled.scaleY=true;delete l.exprDisabled.scale}
    delete l.expr.scale
  }
  l.scale=100
  return l
}
export const id=()=>Math.random().toString(36).slice(2,11)+Date.now().toString(36).slice(-4)
import {tr} from './locale/i18n.mjs'
import {detailTrack,detailSize} from './detail-tracks.mjs'
import {validatePuppet} from './puppet.mjs'
import {validateLetters} from './letters.mjs'
import {readFolders} from './folders.mjs'
export const empty=()=>({format:'Tideframe',version:2,...defaults,floatColors:true,blurLayers:true,title:tr('未命名合成'),width:1920,height:1080,fps:30,frames:450,bg:'#0c0c0c',bpm:120,beatOffset:0,markers:[],assets:[],comps:{},layers:[]})
export const live=(l,f)=>l.start<=f&&f<l.end&&!l.hidden
export const visual=l=>!['camera','audio','adjust','null','light'].includes(l.type)
export const spatial=l=>!['audio','adjust'].includes(l.type)
export const focalDistance=p=>p.width*35/36
const lampDefaults={lightPattern:'none',goboAsset:'',patternAngle:0,patternScale:100,patternMix:100,patternSoftness:7,patternX:0,patternY:0,shadows:true,shadowDensity:78,shadowBias:.45,shadowSoftness:2.4,scattering:0,areaWidth:420,areaHeight:240,useTemperature:false,temperature:6500}
const surfaceDefaults=model=>({shadowOnly:false,shadowTint:'#080810',shadowMix:85,castShadow:true,receiveShadow:true,receiveLight:true,roughness:model?42:69,metallic:0,specular:model?60:36,clearcoat:0,emission:0,emissionColor:'#ffffff',rim:0,reflection:model?50:0,normalStrength:100})
export function layer(p,type,start=0,extras={}){
  const f=clamp(start,0,p.frames-1)
  let l={id:id(),type,name:tr(types[type]),motionBlur:false,color:colors[type],hidden:false,locked:false,three:['particles','camera','light','model'].includes(type),parent:'',bind:ident(),start:f,origin:f,end:p.frames,source:0,speed:1,volume:100,fadeIn:0,fadeOut:0,muted:false,
    k:{},expr:{},fx:[],gradeMix:100,masks:[],blend:'normal',matteSource:'',matteMode:'alpha',...matteDefaults,mask:'none',maskX:0,maskY:0,maskW:100,maskH:100,feather:0,maskInvert:false,
    x:p.width/2,y:p.height/2,z:0,rx:0,ry:0,rz:0,ax:0,ay:0,scale:100,scaleX:100,scaleY:100,scaleLink:true,stretch:100,opacity:100,
    fill:'#ffffff',outline:'#101021',stroke:0,size:Math.round(p.height*.095),tracking:6,font:'Microsoft YaHei',weight:600,align:'center',leading:1.22,vertical:false,italic:false,
    text:tr('在这里写下歌词'),anim:'none',animDur:.82,out:'none',outDur:.26,stagger:.55,reverse:false,reveal:100,
    physics:'off',gravity:2300,distance:Math.round(p.height*.48),velocity:0,bounce:.46,delay:.075,drift:0,spin:0,
    w:480,h:260,radius:0,shape:'rect',count:62,seed:17,wind:20,flow:42,particleSize:4,particle:'spark',
    reactive:'none',strength:8,reactSource:''}
  if(type==='camera')Object.assign(l,{...cineDefaults,z:-focalDistance(p),focal:35,focus:focalDistance(p),aperture:32,dof:false,blurLevel:100,focusLock:false,nodeMode:extras.target?'two':'one',poiX:p.width/2,poiY:p.height/2,poiZ:0,target:''})
  if(type==='shape')Object.assign(l,shapeStyle)
  if(type==='text')l.end=Math.min(p.frames,f+p.fps*4)
  if(type==='particles')Object.assign(l,particleDefaults,{w:p.width,h:p.height,blend:'screen',spreadX:p.width,spreadY:p.height,spreadZ:Math.round(p.width*.8),flowZ:0,count:180,particleSize:6})
  if(visual(l)&&type!=='particles')Object.assign(l,surfaceDefaults(type==='model'))
  if(type==='light')Object.assign(l,lampDefaults,{lightType:'point',lightColor:'#fff2d6',lightOn:true,intensity:100,lightRadius:Math.max(120,Math.round(Math.min(p.width,p.height)*.85)),lightFalloff:2,coneAngle:60,coneFeather:50,highlight:50,shininess:24,ambientFill:0,lightTarget:'',z:-Math.round(Math.min(p.width,p.height)*.3),three:true})
  if(type==='model')Object.assign(l,meshDefaults(),{w:420,h:420,d:420,modelKind:'cube',modelSeg:32,modelRings:16,textureAsset:'',texRepeatU:1,texRepeatV:1,texOffsetU:0,texOffsetV:0,texRotate:0,fill:'#cbd2dc',three:true})
  Object.assign(l,extras)
  if(type==='text')l.name=textLayerName(l.text)
  if(type==='light'){l.three=true;if(!extras.name)l.name=tr(lightTypes[l.lightType]||types.light)}
  if(type==='model'&&!extras.name)l.name=tr(modelKinds[l.modelKind]||types.model)
  return l
}
export function shiftLayer(l,delta){
  moveSourcePicks(l,f=>f+delta)
  l.start+=delta;l.end+=delta;l.origin+=delta
  if(l.slowSpan){l.slowSpan.start+=delta;l.slowSpan.end+=delta}
  for(let keys of Object.values(l.k))for(let k of keys)k.f+=delta
}
export function setParent(p,l,parent,f){
  if(!spatial(l)||!canParent(p,l,parent))return false
  const scene=sceneAt(p,f)
  const old=scene.parentMatrix(l)
  l.bind=parent?mul(inverse(scene.world(parent)),old):old
  l.parent=parent
  return true
}
export function canParent(p,l,parent,byId=null,verified=null){
  if(!parent)return true
  const seen=new Set([l.id])
  while(parent){
    const item=byId?byId.get(parent):p.layers.find(i=>i.id===parent)
    if(!item||!spatial(item)||seen.has(parent))return false
    if(!verified&&item.pathFollow&&followsAny(p,seen,item.pathFollow.source,byId))return false
    if(verified?.has(parent))break
    seen.add(parent);parent=item.parent
  }
  // Only used while importing a fixed scene. Never cache a failed chain or
  // reuse one across edits, especially after repairing a circular link.
  if(verified)for(const id of seen)verified.add(id)
  return true
}
import {presentationLayers,sceneItem} from './presentation-layers.mjs'
// The inspector and renderer share the exact same pre-transform evaluation.
// Only evaluate the selected row and its controllers for the live readout.
function layerProperties(l,at,frame,p,index,controls){
  let item=evaluate(l,at,frame,p,index)
  if(l.musicDrive)item=driveLayer(item,p,at)
  return l.links?.length?applyLinks(item,controls()):item
}
export function linkedPropertiesAt(p,l,f){
  const clocks=pictureClocks(p,f)
  const timeFor=t=>clocks?.get(t.id)?.pose??f,at=timeFor(l)
  return layerProperties(l,at,at,p,p.layers.indexOf(l)+1,()=>controllerReader(p,f,timeFor))
}
export function sceneAt(p,f,amplitude=()=>0,reference=null,observer=null,match=null,onDemand=false){
  // Cuts, single-frame adjustments and camera activation stay frame-exact.
  const frame=reference?.f??f
  const clocks=reference?reference.clocks:pictureClocks(p,frame)
  const timeFor=l=>clocks?.get(l.id)?.pose??(match&&(l.id===match.camera||l.id===match.plate||l.surfaceTrack?.camera===match.camera)?match.frame:f)
  let controllers
  const controls=()=>controllers??=controllerReader(p,frame,timeFor)
  const calculate=(l,i)=>{
    const step=clocks?.get(l.id),at=timeFor(l)
    let item=layerProperties(l,at,step?.pose!=null||match&&at!==f?at:frame,p,i+1,controls)
    if(l.type==='camera'&&l.rail)item=ride(item,at,p)
    if(item.morph&&item.morph.enabled!==false)item={...item,_pathBlend:morphPaths(item)}
    if(l.pathFollow)item={...item}
    if(step)item={...item,_pictureFrame:step.picture,_poseFrame:step.pose}
    return item.type==='model'&&item.modelKind==='mesh'?{...item,rigSeconds:((step?.pose??f)-item.origin)/p.fps}:item
  }
  const include=typeof onDemand==='function'?onDemand:null
  const partial=include||onDemand&&p.layers.length>=32?presentationLayers(p.layers,frame,f,live,calculate,include):null
  const layers=partial?partial.candidates:p.layers.map(calculate)
  const map=partial?null:new Map(layers.map(l=>[l.id,l])),cache=new Map()
  const lookup=partial?partial.lookup:id=>map.get(id)
  const camera=activeCamera(p,frame,layers)
  function parentMatrix(l){
    const m=l.parent?mul(world(l.parent),l.bind):l.bind
    // Flatten inherited depth for a 2D child without baking over its bind.
    // Keep expression values available to other layers in the document.
    if(l.three||!(m[2]||m[6]||m[8]||m[9]||m[14]))return m
    return [m[0],m[1],0,0,m[4],m[5],0,0,0,0,1,0,m[12],m[13],0,1]
  }
  let guides
  function world(id,grid=false){
    if(!grid&&cache.has(id))return cache.get(id)
    const l=lookup(id)
    if(!l)return ident()
    if(!grid)cache.set(id,ident())
    let {x,y,z,rz,scale:s}=l
    if(l.surfaceTrack){const d=pinOffset(l,timeFor(l),p.fps);if(d){x+=d[0];y+=d[1];z+=d[2]}}
    const t=Math.max(0,((l._poseFrame??f)-l.origin)/p.fps)
    if(l.physics==='layer'){
      const r=fall(t,l.distance,l.gravity,l.velocity,l.bounce)
      y+=r.y-l.distance
      x+=t*l.drift
      rz+=l.spin*t
    }
    if(l.reactive!=='none'){
      const pow=amplitude(l.reactSource,l._poseFrame)*l.strength
      if(l.reactive==='scale')s+=pow
      if(l.reactive==='jump')y-=pow
      if(l.reactive==='roll')rz+=pow
      if(l.reactive==='dolly')z+=pow
    }
    const baseS=Math.max(.0001,s/100)
    const kx=Math.max(.0001,(l.scaleX??100)/100),ky=Math.max(.0001,(l.scaleY??100)/100)
    const sx=baseS*kx*(l.stretch/100),sy=baseS*ky,sz=baseS*Math.sqrt(kx*ky)
    const parent=parentMatrix(l)
    const guide=l.pathFollow&&l.pathFollow.enabled!==false&&lookup(l.pathFollow.source)
    let basis=parent
    if(guide?.type==='shape'&&guide!==l){
      const tab=guideTable(guides??=new Map(),guide,l.pathFollow.index)
      const guideWorld=world(guide.id),inv=inverse(parent)
      ;[x,y,z,rz]=followerPose(l,guide,tab,guideWorld,inv,grid,x,y,z,rz)
      if(l._pathRun){
        const point=pos(parent,x,y,l.three?z:0)
        basis=guideWorld.slice()
        if(!l.three){basis[2]=basis[6]=basis[8]=basis[9]=0;basis[10]=1}
        basis.splice(12,3,...point);x=y=z=0
      }
    }
    const m=chain(basis,translate(x,y,l.three?z:0),grid?ident():rotate(l.three?l.rx:0,l.three?l.ry:0,rz),
      l.type==='camera'?ident():scale(sx,sy,sz))
    if(!grid)cache.set(id,m)
    return m
  }
  const base=translate(p.width/2,p.height/2,-focalDistance(p))
  let eye=camera?world(camera.id):base
  let poi=null
  if(camera?._heading){
    poi=pos(eye).map((v,i)=>v+pos(parentMatrix(camera),...camera._heading,0)[i]*Math.max(camera.focus,1))
    eye=mul(lookAt(pos(eye),poi),rotate(camera.rx,camera.ry,camera.rz))
  }else if(camera?.nodeMode==='two'){
    poi=lookup(camera.target)&&camera.target!==camera.id?pos(world(camera.target),...targetPoint(camera,camera.target)):
      pos(parentMatrix(camera),camera.poiX,camera.poiY,camera.poiZ)
    eye=mul(lookAt(pos(eye),poi),rotate(camera.rx,camera.ry,camera.rz))
  }
  if(camera)eye=drift(eye,camera,timeFor(camera),p.fps)
  const actualEye=eye
  if(observer)eye=observer.eye
  const view=inverse(eye),flat=inverse(base),focal=observer?observer.focal:camera?p.width*clamp(camera.focal,1,500)/36:focalDistance(p)
  const subject=camera?.focusTarget&&camera.focusTarget!==camera.id&&lookup(camera.focusTarget)
  const focusPoint=subject?pos(world(subject.id)):poi&&camera?.focusLock?poi:null
  const focus=Math.max(.01,(focusPoint?pos(observer?inverse(actualEye):view,...focusPoint)[2]:camera?.focus??focalDistance(p))+(camera?.focusOffset||0))
  const ortho=observer?.ortho||0
  const display=observer?.frame?{...p,...observer.frame}:p
  const aperture=!observer&&camera?.dof?Math.max(0,camera.aperture*camera.blurLevel*.01):0
  function info(l,grid=false){
    if(reference&&l.motionBlur!==true)return reference.info(l,grid)
    const baseMatrix=mul(l.three?view:flat,world(l.id,grid))
    const zoom=l.three?focal:focalDistance(p)
    const placed=mul(baseMatrix,translate(-l.ax,-l.ay,0))
    const mat=l.planePin&&!l.three?pinnedMatrix(l,p,timeFor(l),zoom,placed):placed
    const m=mat===placed?baseMatrix:mat
    const project=(x,y,z=0)=>{
      const [X,Y,Z]=pos(mat,x,y,z)
      return [X*zoom/(ortho||Math.max(Z,.01))+display.width/2,Y*zoom/(ortho||Math.max(Z,.01))+display.height/2,Z]
    }
    // Compare plane depth at a common ray, never the layer centres. Panning or
    // orbiting a camera must not swap coplanar layers at different X/Y offsets.
    const nx=m[1]*m[6]-m[2]*m[5],ny=m[2]*m[4]-m[0]*m[6],nz=m[0]*m[5]-m[1]*m[4]
    const rayDepth=Math.abs(nz)>1e-7?m[14]+(nx*m[12]+ny*m[13])/nz:m[14]
    // Inverse depth varies linearly across an image of a planar layer.
    const plane=nx*m[12]+ny*m[13]+nz*m[14]
    const inverseDepth=Math.abs(plane)<1e-9?[0,0,1/Math.max(m[14],.001)]:[nx*p.width/(zoom*plane),ny*p.height/(zoom*plane),nz/plane]
    return {mat,zoom,project,ortho,inverseDepth,depth:m[14],sortDepth:Math.round((ortho?m[14]:rayDepth)*1e5)/1e5}
  }
  for(const l of layers)if(l.pathFollow)world(l.id)
  const visible=layers.filter(l=>live(l,frame)&&(!observer||l.three)&&(visual(l)||l.type==='adjust')).map(l=>
    reference&&(l.motionBlur!==true||l.type==='adjust')?sceneItem(reference,l.id):l)
  // Respect 2D and adjustment-layer boundaries. Sort each 3D stack front to back.
  const order=[]
  for(let i=0;i<visible.length;){
    if(!visible[i].three){order.push(visible[i++]);continue}
    let j=i+1
    while(visible[j]?.three)j++
    const items=visible.slice(i,j).map(l=>({l,d:info(l).sortDepth}))
    items.sort((a,b)=>a.d-b.d)
    order.push(...items.map(a=>a.l))
    i=j
  }
  const scene={p:display,f,reference,clocks,camera,world,parentMatrix,view,flat,eye,info,focal,order,poi,focus,aperture,ortho}
  if(!partial){scene.layers=layers;scene.map=map;return scene}
  scene.candidates=layers
  scene.lookup=lookup
  Object.defineProperties(scene,{layers:{get:partial.layers,enumerable:true},map:{get:partial.map,enumerable:true}})
  return scene
}
export function volumeAt(p,l,f){
  let gain=l.volume/100
  if(l.fadeIn>0)gain*=clamp((f-l.start)/(p.fps*l.fadeIn),0,1)
  if(l.fadeOut>0)gain*=clamp((l.end-f)/(p.fps*l.fadeOut),0,1)
  return clamp(gain,0,1)
}
export function trimRange(p,l,assets){
  if(l.remapOn)return [0,p.frames]
  let lo,hi
  if(l.type==='comp'){
    const c=p.comps[l.compId]
    lo=l.origin-Math.round(l.source*p.fps)
    hi=l.origin+Math.ceil((c.frames/c.fps-l.source)*p.fps-1e-7)
  }else if(l.type==='video'||l.type==='audio'){
    const asset=assets?assets.get(l.asset):p.assets.find(a=>a.id===l.asset)
    if(!asset?.duration)return [0,p.frames]
    const speed=rate(l)
    lo=Math.round(l.origin-l.source*p.fps/speed)
    hi=l.origin+clipFrames(asset.duration-l.source,p.fps,speed)
  }else return [0,p.frames]
  // Reversed sources can reveal their tail at the left and their head at
  // the right. Mirror the source interval before clipping to the comp.
  if(l.reversed){
    const sum=l.start+l.end
    ;[lo,hi]=[sum-hi,sum-lo]
  }
  return [Math.max(0,lo),Math.min(p.frames,hi)]
}
export function normalize(p,restoreEffects){
  const work=projectSteps(p,restoreEffects)
  while(!work.next().done){}
  return p
}
import {releaseUI} from './large-project.mjs'
// The project under validation stays local until it is complete. A late
// result from an older open must never replace the user's newer selection.
export async function normalizeResponsive(p,active=()=>true,release=releaseUI,start=performance.now(),budget=6,restoreEffects){
  const work=projectSteps(p,restoreEffects)
  let end=start+budget
  for(;;){
    if(!active())return null
    if(performance.now()>=end){
      await release()
      if(!active())return null
      end=performance.now()+budget
    }
    if(work.next().done)return p
  }
}
function* projectSteps(p,restoreEffects){
  yield* normalizeScene(p,restoreEffects)
  p.comps??={}
  if(typeof p.comps!=='object'||Array.isArray(p.comps))throw Error('预合成清单有误')
  for(const [key,child] of Object.entries(p.comps)){
    if(!/^[a-z0-9_-]{1,80}$/i.test(key)||key in Object.prototype)throw Error('预合成编号有误')
    const {assets,comps,...node}=yield* normalizeScene({...child,assets:p.assets,format:'Tideframe',version:2},restoreEffects)
    p.comps[key]=node
  }
  checkComps(p)
  return p
}
function* normalizeScene(p,restoreEffects){
  if(!p||p.format!=='Tideframe'||![1,2].includes(p.version)||!Array.isArray(p.layers)||!Array.isArray(p.assets))throw Error('请选择 PAXALLAX3.2 .pvx 工程')
  if(sizeError(p.width,p.height))throw Error('合成参数超出范围，'+sizeError(p.width,p.height))
  for(let [k,min,max] of [['fps',1,120],['frames',1,2160000]])if(!Number.isInteger(p[k])||p[k]<min||p[k]>max)throw Error('合成参数超出范围')
  if(typeof p.title!=='string'||!/^#[0-9a-f]{6}$/i.test(p.bg)||!Number.isFinite(p.bpm)||p.bpm<=0||!Number.isFinite(p.beatOffset)||!Array.isArray(p.markers)||p.markers.some(n=>!Number.isInteger(n))||p.layers.length>10000)throw Error('合成设置或标记数据有误')
  p.markers=Array.from(new Set(p.markers)).sort((a,b)=>a-b)
  cleanBeatTracks(p)
  const byId=new Map(p.layers.map(l=>[l.id,l])),verified=new Set()
  if(byId.size!==p.layers.length)throw Error('工程中存在重复图层')
  const legacyBlur=p.blurLayers!==true,masterBlur=p.motionBlur===true
  // Existing projects keep the original per-effect 8-bit intermediate values.
  p.floatColors=p.floatColors===true
  p.blurLayers=true
  delete p.motionBlur
  if(!Number.isFinite(p.shutterAngle)||p.shutterAngle<1||p.shutterAngle>360)p.shutterAngle=defaults.shutterAngle
  if(!sampleCounts.includes(p.blurSamples))p.blurSamples=defaults.blurSamples
  const assetIds=new Set()
  for(const a of p.assets){
    if(typeof a.id!=='string'||!['image','video','audio','model'].includes(a.type)||typeof a.name!=='string'||assetIds.has(a.id))throw Error('素材清单不正确')
    if(a.builtin&&!['skyline.png','skyline.wav'].includes(a.builtin))throw Error('内置素材不可用')
    if(a.psd!=null){
      const q=a.psd
      if(a.type!=='image'||typeof q.book!=='string'||!/^[a-z0-9_-]{1,80}$/i.test(q.book)||
          ![q.key,q.fallback,q.name].every(s=>typeof s==='string'&&s.length<=50000)||
          ![q.x,q.y].every(Number.isFinite)||typeof q.merged!=='boolean'||
          (q.png!=null&&(typeof q.png!=='string'||!q.png.startsWith('data:image/png;base64,')))||
          (!q.png&&(typeof a.path!=='string'||!/[.]psd$/i.test(a.path))))throw Error('PSD 内嵌图片有误')
    }
    assetIds.add(a.id)
  }
  const folders=new Map()
  let n=0,effectCount=0
  for(let l of p.layers){
    if(++n%24===0)yield
    if(!Object.hasOwn(types,l.type)||!Number.isFinite(l.start)||!Number.isFinite(l.end)||l.start>=l.end||!Array.isArray(l.fx)||!l.k||!Array.isArray(l.bind)||l.bind.length!==16)throw Error('图层数据有误')
    if(typeof l.name!=='string'||typeof l.id!=='string'||!l.bind.every(Number.isFinite)||typeof l.text!=='string'||typeof l.font!=='string'||typeof l.fill!=='string'||typeof l.outline!=='string'||typeof l.color!=='string'||l.fx.length>300)throw Error('图层属性有误')
    if(['image','video','audio'].includes(l.type)&&!assetIds.has(l.asset))throw Error('工程缺少对应素材条目')
    delete l._pictureFrame;delete l._poseFrame
    if(l.mirrorX!=null)l.mirrorX=l.mirrorX===true
    if(l.mirrorY!=null)l.mirrorY=l.mirrorY===true
    readFolders(l,folders)
    validateLetters(l)
    validatePuppet(l)
    validateBoard(l)
    validateDepth(l)
    validatePlanePin(l)
    l.gradeMix=Number.isFinite(l.gradeMix)?clamp(l.gradeMix,0,100):100
    if(l.grade!=null)l.grade=cleanGrade(l.grade)
    if(l.type==='shape')restoreStyle(l)
    if(l.remapOn||l.k.timeRemap){l.timeRemap??=0;if(!Number.isFinite(l.timeRemap)||!['video','audio','comp'].includes(l.type))throw Error('时间重映射数据有误')}
    const picks=slowOf(l)?.framePicks
    if(picks!=null&&(typeof picks!=='object'||Array.isArray(picks)||Object.entries(picks).some(([k,v])=>
      !Number.isSafeInteger(+k)||String(+k)!==k||!['earlier','later'].includes(v))))throw Error('慢放的原帧修正数据有误')
    if(l.slowPercent!=null&&(!Number.isFinite(l.slowPercent)||l.slowPercent<1||l.slowPercent>100))throw Error('慢放速度不正确')
    l.scaleX??=100;l.scaleY??=100;l.scaleLink=l.scaleLink!==false
    if(!Number.isInteger(l.count)||l.count<0||l.count>(l.type==='particles'?maxParticles:1800)||!(l.gravity>=1)||!(l.speed>=.25&&l.speed<=4)||!['x','y','z','scale','scaleX','scaleY','rx','ry','rz','origin','w','h','opacity','size','tracking'].every(k=>Number.isFinite(l[k])))throw Error('图层数值不正确')
    l.motionBlur=legacyBlur?masterBlur&&l.motionBlur!==false:l.motionBlur===true
    if(l.type==='text')l.name=textLayerName(l.text)
    if(visual(l)&&l.type!=='particles'){
      for(const [key,v] of Object.entries(surfaceDefaults(l.type==='model'))){
        if(typeof v==='number'?!Number.isFinite(l[key]):typeof l[key]!==typeof v)l[key]=v
      }
    }
    if(l.type==='light'){
      for(const [key,v] of Object.entries(lampDefaults)){
        if(typeof v==='number'?!Number.isFinite(l[key]):typeof l[key]!==typeof v)l[key]=key==='shadows'?false:v
      }
      l.three=true
      if(!Object.hasOwn(lightPatterns,l.lightPattern))l.lightPattern='none'
      if(l.goboAsset&&!p.assets.some(a=>a.type==='image'&&a.id===l.goboAsset))l.goboAsset=''
      l.lightType??='point';l.lightColor??='#fff2d6';l.lightOn=l.lightOn!==false;l.lightTarget??=''
      l.intensity??=100;l.lightRadius??=Math.max(120,Math.round(Math.min(p.width,p.height)*.85));l.lightFalloff??=2
      l.coneAngle??=60;l.coneFeather??=50;l.highlight??=50;l.shininess??=24;l.ambientFill??=0
      if(!Object.hasOwn(lightTypes,l.lightType)||!/^#[0-9a-f]{6}$/i.test(l.lightColor)||!['intensity','lightRadius','lightFalloff','coneAngle','coneFeather','highlight','shininess','ambientFill'].every(k=>Number.isFinite(l[k])))throw Error('灯光参数有误')
      if(typeof l.lightTarget!=='string'||l.lightTarget&&(!byId.has(l.lightTarget)||l.lightTarget===l.id))l.lightTarget=''
    }
    if(l.type==='model'){
      l.three=true
      if(!Object.hasOwn(modelKinds,l.modelKind))l.modelKind='cube'
      l.d=Number.isFinite(l.d)&&l.d>0?l.d:Math.max(1,l.h||420)
      l.modelSeg=Math.round(clamp(Number.isFinite(l.modelSeg)?l.modelSeg:32,3,128))
      l.modelRings=Math.round(clamp(Number.isFinite(l.modelRings)?l.modelRings:16,2,64))
      l.textureAsset=typeof l.textureAsset==='string'?l.textureAsset:''
      if(l.textureAsset!=='auto'&&l.textureAsset!==''&&!p.assets.some(a=>a.id===l.textureAsset&&a.type==='image'))l.textureAsset=''
      if(l.textureAsset==='auto'&&l.modelKind!=='mesh')l.textureAsset=''
      l.texRepeatU=Number.isFinite(l.texRepeatU)?clamp(l.texRepeatU,.05,64):1
      l.texRepeatV=Number.isFinite(l.texRepeatV)?clamp(l.texRepeatV,.05,64):1
      l.texOffsetU=Number.isFinite(l.texOffsetU)?clamp(l.texOffsetU,-64,64):0
      l.texOffsetV=Number.isFinite(l.texOffsetV)?clamp(l.texOffsetV,-64,64):0
      l.texRotate=Number.isFinite(l.texRotate)?l.texRotate:0
      validateStudio(l,p)
      if(l.modelKind==='mesh'&&!p.assets.some(a=>a.id===l.asset&&a.type==='model'))throw Error('工程缺少对应模型素材')
    }
    if(!Object.hasOwn(blends,l.blend))l.blend='normal'
    restoreMatte(l,p,visual,byId)
    l.expr??={}
    if(typeof l.expr!=='object'||!l.expr||Array.isArray(l.expr))throw Error('表达式数据有误')
    for(const [prop,code] of Object.entries(l.expr)){
      if(!code){delete l.expr[prop];continue}
      const match=boneMatch(prop)
      const valid=match?(!match[3]&&l.type==='model'&&+match[1]<16000):Object.hasOwn(vectors,prop)||Object.hasOwn(l,prop)&&typeof l[prop]==='number'
      if(typeof code!=='string'||code.length>4000||isPath(prop)||!valid)throw Error('表达式属性有误')
    }
    if(l.exprDisabled!=null)l.exprDisabled=Object.fromEntries(Object.keys(l.expr).filter(k=>l.exprDisabled[k]===true).map(k=>[k,true]))
    if(!canParent(p,l,l.parent,byId,verified)){l.parent='';l.bind=ident()}
    if(l.type==='camera'){
      l.nodeMode??=l.target?'two':'one';l.poiX??=p.width/2;l.poiY??=p.height/2;l.poiZ??=0
      l.dof??=l.aperture>0||!!l.k.aperture?.length;l.focusLock??=false;l.blurLevel??=100
      if(!['one','two'].includes(l.nodeMode)||!['poiX','poiY','poiZ','focus','aperture','blurLevel','focal'].every(k=>Number.isFinite(l[k])))throw Error('摄像机参数有误')
    }
    if(l.type==='particles'){
      if(l.spreadZ==null)l.legacyPlane=true
      l.spreadX??=l.w;l.spreadY??=l.h;l.spreadZ??=0;l.flowZ??=0
      restoreParticles(l,p)
      if(!['spreadX','spreadY','spreadZ','flowZ','wind','flow','seed','particleSize'].every(k=>Number.isFinite(l[k])))throw Error('粒子分布参数有误')
    }
    l.masks??=[]
    const isCurve=c=>c==='hold'||(Array.isArray(c)&&c.length===4&&c.every(Number.isFinite)&&c[0]>=0&&c[0]<=1&&c[2]>=0&&c[2]<=1)
    if(!Array.isArray(l.masks)||new Set(l.masks.map(m=>m.id)).size!==l.masks.length)throw Error('蒙版列表有误')
    for(const m of l.masks){
      const a=l[m.id+'_path']
      for(const k of ['mx','my','angle']){
        l[m.id+'_'+k]??=k==='angle'?0:100
        if(!Number.isFinite(l[m.id+'_'+k]))throw Error('蒙版变换参数有误')
      }
      if(m.space!=null&&!['layer','frame'].includes(m.space))throw Error('蒙版坐标系有误')
      if(!/^ms[a-z0-9]{4,24}$/.test(m.id)||typeof m.name!=='string'||!['add','subtract','intersect','difference'].includes(m.mode)||!Array.isArray(a)||a.length<18||a.length%6||!a.every(Number.isFinite)||!['feather','opacity','expand','x','y'].every(k=>Number.isFinite(l[m.id+'_'+k])))throw Error('蒙版参数有误')
    }
    if(l.type==='shape'&&l.shape==='path'&&(!Array.isArray(l.path)||!l.path.length||l.path.length>2000||l.path.some(a=>!Array.isArray(a)||a.length<(l.openPath?12:18)||a.length%6||!a.every(Number.isFinite))))throw Error('路径形状数据有误')
    if(l.lyricTime!=null&&(!Array.isArray(l.lyricTime)||l.lyricTime.length>3000||!l.lyricTime.every(t=>Number.isFinite(t)&&t>=0&&t<=1)))throw Error('歌词时间标记无效')
    restoreCine(l)
    restoreLinks(l)
    restoreFlow(l)
    validateTracking(l)
    for(const [prop,keys] of Object.entries(l.k)){
      const base=baseValue(l,prop),array=Array.isArray(base),match=boneMatch(prop)
      const bone=match&&!match[3]&&l.type==='model'&&Number(match[1])<16000
      if(match&&!bone)throw Error('关键帧骨骼通道无效')
      if((!Object.hasOwn(l,prop)&&!Object.hasOwn(vectors,prop)&&!bone)||!Array.isArray(keys)||(!array&&!Number.isFinite(base))||
        (array&&!((Object.hasOwn(vectors,prop)||bone||detailTrack(prop)&&base.length===detailSize(prop))&&base.every(Number.isFinite))&&!(isPath(prop)&&(l.masks.some(m=>m.id+'_path'===prop)||l.type==='shape'&&shapeTrack(prop)))))throw Error('关键帧属性有误')
      for(const [n,k] of keys.entries()){
        if(n&&n%2048===0)yield
        if(!Number.isInteger(k.f)||(n>0&&keys[n-1].f>=k.f)||!(array?Array.isArray(k.v)&&k.v.length===base.length&&k.v.every(Number.isFinite):Number.isFinite(k.v))||
          !isCurve(k.e)||(k.h&&Object.values(k.h).some(h=>!isCurve(h))))throw Error('关键帧数据有误')
      }
    }
    unifyVectors(l)
    if(l.fx.length&&typeof restoreEffects==='function'){
      restoreEffects(l)
      effectCount+=l.fx.length
      if(effectCount>=384){effectCount=0;yield}
    }
  }
  cleanCuts(p)
  verifyFollowers(p,byId)
  validateMattes(p,byId)
  verifyRhythms(p)
  reconcileBeats(p)
  p.version=2
  if(n>0&&n<24)yield
  return p
}
// Reframe without retiming fractional keys or changing layer lengths. A child
// canvas and its parent may have entirely different aspect ratios.
export function reframeProject(p,w,h){
  const error=sizeError(w,h)
  if(error)throw Error(error)
  if(p.width===w&&p.height===h)return
  const dx=(w-p.width)/2,dy=(h-p.height)/2
  for(const l of p.layers){
    unifyVectors(l)
    for(const [prop,axis] of Object.entries(vectors)){
      if(prop==='spread'||prop==='poi'&&l.type!=='camera')continue
      const delta=[dx,dy,prop==='position'&&l.type==='camera'?-((w-p.width)*35/36):0]
      axis.forEach((a,i)=>{l[a]+=delta[i];for(const k of l.k[prop]||[])k.v[i]+=delta[i]})
    }
    if(l.pathFollow){l.pathFollow.origin[0]+=dx;l.pathFollow.origin[1]+=dy}
    if(l.type==='camera'){
      const dz=(w-p.width)*35/36
      l.focus=Math.max(.01,l.focus+dz)
      for(const k of l.k.focus||[])k.v=Math.max(.01,k.v+dz)
    }
    // A parent's world transform already carries the canvas shift. Cancel
    // the child's local offset before the bind, even when a parent rotates.
    if(l.parent)l.bind=mul(l.bind,translate(-dx,-dy,0))
    else if(l.bind.some((v,i)=>v!==ident()[i]))l.bind=chain(translate(dx,dy,0),l.bind,translate(-dx,-dy,0))
  }
  p.width=w;p.height=h
}
export function resizeProject(p,w,h,fps,frames){
  const old=p.frames,ratio=fps/p.fps,retime=f=>Math.round(f*ratio)
  reframeProject(p,w,h)
  for(const l of p.layers){
    unifyVectors(l)
    if(ratio===1&&old===frames)continue
    const followsEnd=l.end===old&&!['video','audio','text','comp'].includes(l.type)&&l.end-l.start>1
    const single=l.type==='adjust'&&l.end-l.start===1
    if(ratio!==1)moveSourcePicks(l,retime)
    if(ratio!==1&&l.depthMap)for(const [k,list] of Object.entries(l.depthMap.keys)){
      l.depthMap.keys[k]=[...new Map(list.map(([f,v])=>[retime(l.origin+f)-retime(l.origin),v]))]
    }
    l.origin=retime(l.origin)
    l.start=retime(l.start)
    l.end=single?l.start+1:Math.max(l.start+1,followsEnd?frames:retime(l.end))
    for(let [prop,keys] of Object.entries(l.k)){
      l.k[prop]=Array.from(new Map(keys.map(k=>[retime(k.f),{...k,f:retime(k.f)}])).values())
    }
  }
  cleanCuts(p,retime,frames)
  if(ratio!==1){transformMarkers(p,retime);p.beatOffset=retime(p.beatOffset)}
  Object.assign(p,{width:w,height:h,fps,frames})
}


export const shotNames={dolly:'缓推',back:'拉远',pan:'横移',rise:'上升',orbit:'环绕',roll:'倾转',hit:'冲击回弹',shake:'手持震动'}
export function applyShot(p,l,start,type,seconds=1.5,strength=100,reverse=false){
  if(!l||!['camera','null'].includes(l.type)||!live(l,start)||l.locked)return false
  const frames=Math.min(Math.max(2,Math.round(seconds*p.fps)),l.end-start-1,p.frames-start-1)
  if(frames<1)return false
  const amount=(reverse?-1:1)*strength/100
  const width=p.width
  const normal='缓入缓出',out='缓出',linear='线性'
  const curves={
    dolly:{z:[[0,0,normal],[1,width*.16]]},
    back:{z:[[0,0,out],[1,-width*.17]]},
    pan:{x:[[0,0,normal],[1,width*.16]]},
    rise:{y:[[0,0,normal],[1,-p.height*.2]]},
    orbit:{ry:[[0,0,normal],[1,12]]},
    roll:{rz:[[0,0,normal],[1,8]]},
    hit:{z:[[0,0,out],[.17,width*.11,normal],[.45,-width*.022,normal],[.7,width*.014,out],[1,0]],
      rz:[[0,0,out],[.17,-2,normal],[.45,.8,normal],[1,0]]},
    shake:{x:[],y:[],rz:[]}
  }
  if(type==='orbit'&&l.type==='camera'){
    if(!amount)return false
    // Orbit in the camera's parent coordinates. A target layer can move in
    // another hierarchy, so resolve its centre at each sample of the shot.
    const two=l.nodeMode==='two',origin=value(l,'position',start)
    function targetAt(f){
      if(l.target&&l.target!==l.id&&p.layers.some(o=>o.id===l.target)){
        const scene=sceneAt(p,f),parent=scene.parentMatrix(l)
        return pos(inverse(parent),...pos(scene.world(l.target),...targetPoint(l,l.target)))
      }
      return value(l,'poi',f)
    }
    const heading=value(l,'ry',start),dist=Math.max(1,value(l,'focus',start))
    const forward=(f,phase)=>pos(rotate(value(l,'rx',f),heading+12*phase*amount,value(l,'rz',f)),0,0,dist,0)
    const initial=two?targetAt(start):forward(start,0).map((v,i)=>origin[i]+v)
    const dx=origin[0]-initial[0],dz=origin[2]-initial[2]
    const n=Math.min(frames,Math.max(12,Math.ceil(12*Math.abs(amount))))
    curves.orbit=two?{x:[],y:[],z:[]}:{x:[],y:[],z:[],ry:[]}
    const offsets=new Set(Array.from({length:n+1},(_,i)=>Math.round(frames*i/n)))
    const pivotLayer=l.target?p.layers.find(o=>o.id===l.target):l
    for(const k of pivotLayer?.k[l.target?'position':'poi']||[])if(two&&k.f>start&&k.f<start+frames)offsets.add(k.f-start)
    for(const offset of [...offsets].sort((a,b)=>a-b)){
      const t=offset/frames,phase=.5-.5*Math.cos(Math.PI*t),a=12*amount*Math.PI/180*phase
      const f=start+offset
      let next
      if(two){
        const center=targetAt(f)
        next=[center[0]+dx*Math.cos(a)+dz*Math.sin(a),center[1]+origin[1]-initial[1],center[2]-dx*Math.sin(a)+dz*Math.cos(a)]
      }else{
        next=forward(f,phase).map((v,i)=>initial[i]-v)
        curves.orbit.ry.push([t,12*phase,linear])
      }
      for(let j=0;j<3;j++)curves.orbit['xyz'[j]].push([t,(next[j]-origin[j])/amount,linear])
    }
  }
  if(type==='shake'){
    const n=Math.min(frames,Math.max(2,Math.round(seconds*12)))
    for(let i=0;i<=n;i++){
      const k=i===0||i===n?0:Math.pow(1-i/n,1.85)
      curves.shake.x.push([i/n,k*width*.022*Math.sin(i*90),normal])
      curves.shake.y.push([i/n,k*p.height*.022*Math.cos(i*61),normal])
      curves.shake.rz.push([i/n,k*1.7*Math.sin(i*11),normal])
    }
  }
  if(!curves[type]||!amount)return false
  const originals=Object.fromEntries(Object.keys(curves[type]).map(k=>[k,value(l,k,start)]))
  splitVectors(l)
  for(const [prop,points] of Object.entries(curves[type])){
    const original=originals[prop]
    if(l.k[prop])l.k[prop]=l.k[prop].filter(k=>k.f<start||k.f>start+frames)
    for(const [t,d,e] of points)putKey(l,prop,start+Math.round(t*frames),round(original+d*amount,4),easePresets[e||normal])
  }
  unifyVectors(l)
  return true
}

export function bakeGravity(p,l){
  if(l.physics!=='layer')return false
  const end=Math.min(l.end,p.frames)
  if(end-l.start>3600||end<=l.start)return false
  const props=['y',...(l.drift?['x']:[]),...(l.spin?['rz']:[])]
  const baked={}
  for(const prop of props)baked[prop]=[]
  for(let f=l.start;f<end;f++){
    const t=Math.max(0,((l._poseFrame??f)-l.origin)/p.fps),dy=fall(t,l.distance,l.gravity,l.velocity,l.bounce).y-l.distance
    for(const prop of props){
      const v=round(value(l,prop,f)+(prop==='y'?dy:(prop==='x'?l.drift:l.spin)*t),4)
      const keys=baked[prop]
      if(keys.length>=2){
        const d1=keys.at(-1).v-keys.at(-2).v,d2=v-keys.at(-1).v
        if(Math.abs(d2-d1/(keys.at(-1).f-keys.at(-2).f))<.00001)keys.pop()
      }
      keys.push({f,v,e:easePresets['线性']})
    }
  }
  splitVectors(l)
  for(const prop of props){
    const outside=(l.k[prop]||[]).filter(k=>k.f<l.start||k.f>=end)
    l.k[prop]=outside.concat(baked[prop]).sort((a,b)=>a.f-b.f)
  }
  unifyVectors(l)
  l.physics='off'
  return true
}
