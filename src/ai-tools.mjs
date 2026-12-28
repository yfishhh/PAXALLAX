// MCP-style editing tools shared by the built-in AI assistant and the local MCP server.
import {get,edit,select,seek,addLayer,removeLayer,toast} from './state.mjs'
import {tr} from './locale/i18n.mjs'
import {id,types,visual,spatial,blends,lightTypes,textLayerName,value as readValue,setValue,key as putTrackKey,toggleKey,shiftLayer} from './project.mjs'
import {trackOf,vectors} from './keyframes.mjs'
import {easePresets,clamp,round} from './math.mjs'
import {specs,presets,impacts,transitions,addFx,fxKey,fontList,animNames,outNames,transitionLayer as transitionLayer2,impactLayer as impactLayer2} from './catalog.mjs'
import {primitiveKinds,modelKinds} from './models.mjs'

const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const r3=v=>typeof v==='number'&&Number.isFinite(v)?Math.round(v*1000)/1000:v

function ready(){
  const s=get()
  if(s.loading)throw Error('工程正在加载，请稍后再试')
  if(s.home)throw Error('PAXALLAX3.0 当前在主页，请先新建或打开一个工程')
  if(s.working)throw Error('正在导出合成，请完成或取消导出后再试')
  return s
}
function needLayer(p,layerId){
  if(typeof layerId!=='string'||!layerId)throw Error('缺少 layerId')
  const l=p.layers.find(x=>x.id===layerId)
  if(!l)throw Error('找不到图层：'+layerId)
  return l
}
function needEditable(l){
  if(l.locked)throw Error('图层「'+l.name+'」已锁定，请先解锁')
  return l
}
function intValue(v,label,min,max){
  const n=typeof v==='string'&&v.trim()!==''?Number(v):v
  if(typeof n!=='number'||!Number.isFinite(n)||Math.round(n)!==n)throw Error(label+' 必须是整数')
  if(n<min||n>max)throw Error(label+' 超出范围（'+min+' ~ '+max+'）')
  return n
}
function numValue(v,label,min,max){
  const n=typeof v==='string'&&v.trim()!==''?Number(v):v
  if(typeof n!=='number'||!Number.isFinite(n))throw Error(label+' 必须是数字')
  return clamp(n,min,max)
}
function boolValue(v,label){
  if(typeof v!=='boolean')throw Error(label+' 必须是布尔值 true / false')
  return v
}
function colorValue(v){
  if(typeof v!=='string'||!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim()))throw Error('颜色需为 #rrggbb 或 #rgb 格式')
  return v.trim()
}
function enumValue(list,label){
  return v=>{
    if(!list.includes(v))throw Error(label+' 可选值：'+list.join(' / '))
    return v
  }
}
function strValue(v,label,max,allowEmpty=false){
  if(typeof v!=='string')throw Error(label+' 必须是字符串')
  const clean=v.replace(/\r\n/g,'\n')
  if(!allowEmpty&&!clean.trim())throw Error(label+' 不能为空')
  if(clean.length>max)throw Error(label+' 过长（最多 '+max+' 字符）')
  return clean
}

const PROPS={
  x:v=>numValue(v,'x',-1000000,1000000),y:v=>numValue(v,'y',-1000000,1000000),z:v=>numValue(v,'z',-1000000,1000000),
  rx:v=>numValue(v,'rx',-3600,3600),ry:v=>numValue(v,'ry',-3600,3600),rz:v=>numValue(v,'rz',-3600,3600),
  ax:v=>numValue(v,'ax',-1000000,1000000),ay:v=>numValue(v,'ay',-1000000,1000000),
  scale:v=>numValue(v,'scale',-10000,10000),scaleX:v=>numValue(v,'scaleX',-10000,10000),scaleY:v=>numValue(v,'scaleY',-10000,10000),
  stretch:v=>numValue(v,'stretch',-1000,1000),opacity:v=>numValue(v,'opacity',0,100),reveal:v=>numValue(v,'reveal',0,100),
  w:v=>numValue(v,'w',1,100000),h:v=>numValue(v,'h',1,100000),d:v=>numValue(v,'d',1,100000),
  radius:v=>numValue(v,'radius',0,100000),stroke:v=>numValue(v,'stroke',0,1000),size:v=>numValue(v,'size',1,5000),
  tracking:v=>numValue(v,'tracking',-500,1000),weight:v=>numValue(v,'weight',100,900),leading:v=>numValue(v,'leading',0.1,10),
  speed:v=>numValue(v,'speed',-100,100),volume:v=>numValue(v,'volume',0,200),fadeIn:v=>numValue(v,'fadeIn',0,100000),fadeOut:v=>numValue(v,'fadeOut',0,100000),muted:v=>boolValue(v,'muted'),
  count:v=>numValue(v,'count',0,20000),seed:v=>numValue(v,'seed',0,999999999),wind:v=>numValue(v,'wind',-2000,2000),flow:v=>numValue(v,'flow',-2000,2000),
  particleSize:v=>numValue(v,'particleSize',0.1,500),spreadX:v=>numValue(v,'spreadX',1,2000000),spreadY:v=>numValue(v,'spreadY',1,2000000),spreadZ:v=>numValue(v,'spreadZ',0,2000000),
  intensity:v=>numValue(v,'intensity',0,2000),lightRadius:v=>numValue(v,'lightRadius',1,2000000),lightFalloff:v=>numValue(v,'lightFalloff',0,20),
  coneAngle:v=>numValue(v,'coneAngle',0,180),coneFeather:v=>numValue(v,'coneFeather',0,100),highlight:v=>numValue(v,'highlight',0,500),
  shininess:v=>numValue(v,'shininess',0,256),ambientFill:v=>numValue(v,'ambientFill',0,500),lightOn:v=>boolValue(v,'lightOn'),
  focal:v=>numValue(v,'focal',5,300),focus:v=>numValue(v,'focus',1,1000000),aperture:v=>numValue(v,'aperture',0,500),dof:v=>boolValue(v,'dof'),
  blurLevel:v=>numValue(v,'blurLevel',0,100),focusLock:v=>boolValue(v,'focusLock'),nodeMode:enumValue(['one','two'],'nodeMode'),
  modelSeg:v=>numValue(v,'modelSeg',3,256),modelRings:v=>numValue(v,'modelRings',3,128),
  texRepeatU:v=>numValue(v,'texRepeatU',-100,100),texRepeatV:v=>numValue(v,'texRepeatV',-100,100),texOffsetU:v=>numValue(v,'texOffsetU',-100,100),texOffsetV:v=>numValue(v,'texOffsetV',-100,100),texRotate:v=>numValue(v,'texRotate',-3600,3600),
  fill:colorValue,outline:colorValue,lightColor:colorValue,
  text:v=>strValue(v,'text',1000),
  font:v=>{const s=strValue(v,'font',80).trim();if(!s)throw Error('font 不能为空');return s},
  align:enumValue(['left','center','right'],'align'),vertical:v=>boolValue(v,'vertical'),italic:v=>boolValue(v,'italic'),reverse:v=>boolValue(v,'reverse'),
  anim:enumValue(Object.keys(animNames),'anim'),out:enumValue(Object.keys(outNames),'out'),
  shape:enumValue(['rect','ellipse'],'shape'),blend:enumValue(Object.keys(blends),'blend'),
  hidden:v=>boolValue(v,'hidden'),locked:v=>boolValue(v,'locked'),motionBlur:v=>boolValue(v,'motionBlur'),three:v=>boolValue(v,'three'),
  modelKind:v=>{if(!primitiveKinds.includes(v))throw Error('modelKind 可选值：'+primitiveKinds.join(' / '));return v},
  lightType:enumValue(Object.keys(lightTypes),'lightType'),
  textureAsset:v=>{if(typeof v!=='string')throw Error('textureAsset 必须是素材 id 字符串');return v}
}
const SAFE_PROPS=Object.keys(PROPS)
const NAME_MAX=80
function cleanName(v){return strValue(v,'name',NAME_MAX).replace(/\s+/g,' ').trim()}

function sanitizeProps(raw,{allowTiming=false}={}){
  if(raw===undefined||raw===null)return {}
  if(!isObj(raw))throw Error('properties 必须是 JSON 对象')
  const out={}
  for(const [k,v] of Object.entries(raw)){
    if(k==='position'||k==='poi'||k==='spread'){
      const axes=vectors[k]
      if(!Array.isArray(v)||v.length<2||v.length>3)throw Error(k+' 需要 [x, y] 或 [x, y, z] 数字数组')
      const arr=axes.map((axis,i)=>i<v.length?PROPS[axis](v[i]):null)
      if(k==='position'&&arr[2]===null)arr[2]=0
      if(k==='spread'&&arr[2]===null)arr[2]=0
      out[k]=arr
      continue
    }
    if((k==='start'||k==='end')&&allowTiming){out[k]=v;continue}
    if(!has(PROPS,k))throw Error('不支持的图层属性：'+k+'。可用属性：'+SAFE_PROPS.join(', '))
    out[k]=PROPS[k](v)
  }
  return out
}

function layerSummary(l){
  return {
    id:l.id,name:l.name,type:l.type,typeName:types[l.type]||l.type,
    start:l.start,end:l.end,duration:l.end-l.start,hidden:!!l.hidden,locked:!!l.locked,three:!!l.three,parent:l.parent||'',
    x:r3(l.x),y:r3(l.y),z:r3(l.z),opacity:r3(l.opacity),scale:r3(l.scale),rz:r3(l.rz),
    ...(l.text!=null?{text:l.text}:{}),
    fx:(l.fx||[]).map(f=>f.type),
    keyframes:Object.keys(l.k||{}).filter(k=>l.k[k]&&l.k[k].length)
  }
}
function projectSummary(s){
  const p=s.p
  return {
    title:p.title,width:p.width,height:p.height,fps:p.fps,frames:p.frames,durationSeconds:r3(p.frames/p.fps),
    currentFrame:s.frame,currentSeconds:r3(s.frame/p.fps),selectedLayerIds:s.layerIds,markers:p.markers,bpm:p.bpm,beatOffset:p.beatOffset,background:p.bg,
    layerCount:p.layers.length,layers:p.layers.map(layerSummary),
    assets:p.assets.map(a=>({id:a.id,name:a.name,type:a.type,duration:a.duration??null})),
    layersNote:'layers 数组自上而下排列，索引 0 是最上层；画面左上角为 (0,0)，x 向右增大、y 向下增大（向上移动请减小 y）。'
  }
}
function effectSummary(l,fx){
  const spec=specs[fx.type]
  return {
    id:fx.id,type:fx.type,name:spec?spec[0]:fx.type,enabled:fx.enabled!==false,
    params:spec?spec[2].map((a,i)=>({index:i,label:a[0],value:r3(l[fxKey(fx,i)]),min:a[2],max:a[3],unit:a[4]||''})):[],
    colors:fx.colors||[]
  }
}

export function getProjectBrief(){
  const s=get()
  if(s.home)return '当前在主页，尚未打开工程。'
  const p=s.p
  const names=p.layers.slice(0,8).map(l=>l.name+'['+l.id+']').join('、')
  return '「'+p.title+'」'+p.width+'×'+p.height+' '+p.fps+'fps 共 '+p.frames+' 帧（'+r3(p.frames/p.fps)+' 秒），当前第 '+s.frame+' 帧；共 '+p.layers.length+' 个图层'+(names?'：'+names+(p.layers.length>8?' 等':''):'')+'。'
}

const HANDLERS={
  get_project(args){
    const s=ready()
    const data=projectSummary(s)
    const limit=args.limit===undefined?120:clamp(intValue(args.limit,'limit',1,500),1,500)
    if(args.include_layers===false)delete data.layers
    else if(data.layers.length>limit){data.layers=data.layers.slice(0,limit);data.layersTruncated=true}
    return data
  },
  get_layer(args){
    const s=ready()
    const l=needLayer(s.p,args.layerId)
    const properties={}
    for(const [k,v] of Object.entries(l)){
      if(['k','expr','fx','masks'].includes(k))continue
      if(typeof v==='string'||typeof v==='number'||typeof v==='boolean')properties[k]=v
    }
    const keyframes={}
    for(const [prop,keys] of Object.entries(l.k||{})){
      if(!keys||!keys.length)continue
      keyframes[prop]=keys.map(k=>({
        frame:k.f,value:k.v,
        ease:k.e==='hold'?'hold':(Array.isArray(k.e)&&k.e[0]===k.e[1]&&k.e[2]===k.e[3]?'linear':'ease')
      }))
    }
    return {
      ...layerSummary(l),
      properties,
      expressions:Object.fromEntries(Object.entries(l.expr||{}).filter(([,v])=>!!v)),
      keyframes,
      effects:(l.fx||[]).map(fx=>effectSummary(l,fx)),
      masks:(l.masks||[]).map(m=>({id:m.id,mode:m.mode||'alpha',inverted:!!m.inverted,vertices:Array.isArray(m.path)?Math.floor(m.path.length/6):0}))
    }
  },
  list_catalog(args){
    const s=ready()
    const kind=args.kind||'effects'
    const q=typeof args.query==='string'?args.query.trim().toLowerCase():''
    const limit=args.limit===undefined?60:clamp(intValue(args.limit,'limit',1,150),1,150)
    const match=(...parts)=>!q||parts.filter(x=>x!==undefined&&x!==null).join(' ').toLowerCase().includes(q)
    let items=[],total=0
    if(kind==='effects'){
      const rows=Object.entries(specs).map(([id2,spec])=>({id:id2,name:spec[0],category:spec[1],params:spec[2].map(p=>p[0])}))
      const filtered=rows.filter(x=>match(x.id,x.name,x.category,...x.params))
      total=filtered.length;items=filtered.slice(0,limit)
      return {kind,total,categories:[...new Set(rows.map(x=>x.category))],items,truncated:total>items.length}
    }
    if(kind==='presets'){
      const all=[...presets,...(s.userPresets||[])]
      const rows=all.map((x,i)=>({index:i,name:x.name,label:x.label,category:x.category,builtin:i<presets.length}))
      const filtered=rows.filter(x=>match(x.name,x.label,x.category))
      total=filtered.length;items=filtered.slice(0,limit)
    }else if(kind==='transitions'){
      const rows=transitions.map(([name,,index])=>({index,name}))
      const filtered=rows.filter(x=>match(x.name))
      total=filtered.length;items=filtered.slice(0,limit)
    }else if(kind==='impacts'){
      const rows=impacts.map((x,i)=>({index:i,name:x[0]}))
      const filtered=rows.filter(x=>match(x.name))
      total=filtered.length;items=filtered.slice(0,limit)
    }else if(kind==='models'){
      const rows=Object.entries(modelKinds).map(([kind2,name])=>({kind:kind2,name,addable:primitiveKinds.includes(kind2)}))
      const filtered=rows.filter(x=>match(x.kind,x.name))
      total=filtered.length;items=filtered.slice(0,limit)
    }else if(kind==='blends'){
      const rows=Object.entries(blends).map(([id2,name])=>({id:id2,name}))
      const filtered=rows.filter(x=>match(x.id,x.name))
      total=filtered.length;items=filtered.slice(0,limit)
    }else if(kind==='tools'){
      const rows=toolDefs.map(t=>({name:t.name,description:t.description}))
      const filtered=rows.filter(x=>match(x.name,x.description))
      total=filtered.length;items=filtered.slice(0,limit)
    }else throw Error('kind 可选：effects / presets / transitions / impacts / models / blends / tools')
    return {kind,total,items,truncated:total>items.length}
  },
  add_layer(args){
    const s=ready()
    const type=args.type
    const allowed=['text','shape','adjust','null','particles','model','light','camera']
    if(!allowed.includes(type))throw Error('type 可选：'+allowed.join(' / '))
    const p=s.p
    const start=args.startFrame===undefined?(args.start_frame===undefined?s.frame:args.start_frame):args.startFrame
    const startFrame=intValue(start,'startFrame',0,p.frames-1)
    const rawProps=args.properties===undefined?{}:args.properties
    if(isObj(rawProps)&&(has(rawProps,'start')||has(rawProps,'end')))throw Error('新增图层请用 startFrame / durationFrames 指定时间范围')
    const props=sanitizeProps(rawProps)
    if(args.name!==undefined)props.name=cleanName(args.name)
    if(type==='light'&&props.lightType===undefined)props.lightType='point'
    if(type==='model'&&props.modelKind===undefined)props.modelKind='cube'
    if(type==='shape'&&props.shape===undefined)props.shape='rect'
    let durationFrames=args.durationFrames===undefined?(args.duration_frames===undefined?null:args.duration_frames):args.durationFrames
    let durationClamped=false
    if(durationFrames!==null){
      durationFrames=intValue(durationFrames,'durationFrames',1,p.frames)
      let end=startFrame+durationFrames
      if(end>p.frames){end=p.frames;durationClamped=true}
      props.end=end
    }
    if(props.textureAsset){
      if(!p.assets.some(a=>a.id===props.textureAsset))throw Error('找不到贴图素材：'+props.textureAsset)
    }
    const created=addLayer(type,props,startFrame)
    if(!created)throw Error('创建图层失败')
    const real=needLayer(get().p,created.id)
    return {ok:true,created:layerSummary(real),startFrame,end:real.end,endClamped:durationClamped}
  },
  update_layer(args){
    const s=ready()
    const layerId=args.layerId
    const target=needLayer(s.p,layerId)
    needEditable(target)
    const raw=args.properties===undefined?(args.values===undefined?{}:args.values):args.properties
    if(!isObj(raw))throw Error('properties 必须是 JSON 对象')
    const props=sanitizeProps(raw,{allowTiming:true})
    if(args.name!==undefined)props.name=cleanName(args.name)
    const keys=Object.keys(props)
    if(!keys.length)throw Error('没有提供要修改的属性')
    const frame=s.frame
    const applied=[]
    let changed=false
    edit(doc=>{
      const l=needLayer(doc,layerId)
      needEditable(l)
      if(has(props,'start')||has(props,'end')){
        const start=has(props,'start')?intValue(props.start,'start',0,doc.frames-1):l.start
        const end=has(props,'end')?intValue(props.end,'end',1,doc.frames):l.end
        if(end<=start)throw Error('end 必须大于 start（start='+start+'，end='+end+'）')
        l.start=start;l.end=end;applied.push('start','end');changed=true
      }
      for(const k of keys){
        if(k==='start'||k==='end')continue
        if(k==='textureAsset'&&props[k]&&!doc.assets.some(a=>a.id===props[k]))throw Error('找不到贴图素材：'+props[k])
        if(k==='name'){l.name=props[k]}
        else setValue(l,k,frame,props[k])
        applied.push(k);changed=true
      }
      if(!has(props,'name')&&has(props,'text')&&l.type==='text')l.name=textLayerName(l.text)
      return changed
    },'ai')
    if(!changed)throw Error('修改未生效')
    return {ok:true,applied,layer:layerSummary(needLayer(get().p,layerId))}
  },
  update_project(args){
    ready()
    let changed=false
    edit(doc=>{
      if(args.title!==undefined){doc.title=strValue(args.title,'title',72).trim();changed=true}
      if(args.background!==undefined){doc.bg=colorValue(args.background);changed=true}
      if(args.bg!==undefined){doc.bg=colorValue(args.bg);changed=true}
      if(args.bpm!==undefined){doc.bpm=numValue(args.bpm,'bpm',20,400);changed=true}
      if(args.beatOffset!==undefined){doc.beatOffset=intValue(args.beatOffset,'beatOffset',-doc.frames,doc.frames);changed=true}
      return changed
    },'ai')
    if(!changed)throw Error('没有提供要修改的工程属性（title / background / bpm / beatOffset）')
    const p=get().p
    return {ok:true,title:p.title,width:p.width,height:p.height,fps:p.fps,frames:p.frames,bg:p.bg,bpm:p.bpm}
  },
  delete_layer(args){
    const s=ready()
    const l=needLayer(s.p,args.layerId)
    needEditable(l)
    select(l.id)
    removeLayer()
    if(get().p.layers.some(x=>x.id===args.layerId))throw Error('删除图层失败')
    return {ok:true,deleted:args.layerId,name:l.name}
  },
  duplicate_layer(args){
    const s=ready()
    const src=needLayer(s.p,args.layerId)
    needEditable(src)
    const newId=id()
    let madeName=src.name
    edit(doc=>{
      const l=needLayer(doc,args.layerId)
      const c=structuredClone(l)
      c.id=newId;c.locked=false
      if(args.name!==undefined)c.name=cleanName(args.name)
      else if(l.type!=='text'&&l.type!=='null'&&l.type!=='comp')c.name=(l.name||'图层')+' 副本'
      madeName=c.name
      doc.layers.splice(doc.layers.indexOf(l),0,c)
    },'ai',{selected:newId,layerIds:[newId],layerAnchor:newId,keySel:null})
    return {ok:true,layer:layerSummary(needLayer(get().p,newId))}
  },
  move_layer(args){
    const s=ready()
    const p=s.p
    const l=needLayer(p,args.layerId)
    needEditable(l)
    let delta
    if(args.toStartFrame!==undefined){
      const target=intValue(args.toStartFrame,'toStartFrame',0,p.frames-1)
      delta=target-l.start
    }else if(args.deltaFrames!==undefined){
      delta=intValue(args.deltaFrames,'deltaFrames',-p.frames,p.frames)
    }else throw Error('需要 toStartFrame 或 deltaFrames')
    const actual=clamp(delta,-l.start,p.frames-l.end)
    if(actual===0)return {ok:true,moved:0,layer:layerSummary(l)}
    edit(doc=>{
      const target=needLayer(doc,args.layerId)
      needEditable(target)
      shiftLayer(target,actual)
    },'ai')
    return {ok:true,moved:actual,layer:layerSummary(needLayer(get().p,args.layerId))}
  },
  split_layer(args){
    const s=ready()
    const p=s.p
    const l=needLayer(p,args.layerId)
    needEditable(l)
    const frame=intValue(args.frame===undefined?s.frame:args.frame,'frame',0,p.frames-1)
    if(frame<=l.start||frame>=l.end)throw Error('分割帧必须位于图层内部（'+l.start+' < frame < '+l.end+'）')
    const copyId=id()
    const extra={selected:copyId,layerIds:[copyId],layerAnchor:copyId,keySel:null}
    edit(doc=>{
      const target=needLayer(doc,args.layerId)
      needEditable(target)
      const copy=structuredClone(target)
      copy.id=copyId
      copy.start=frame
      target.end=frame
      doc.layers.splice(doc.layers.indexOf(target),0,copy)
    },'ai',extra)
    const next=needLayer(get().p,copyId)
    return {ok:true,splitFrame:frame,head:layerSummary(needLayer(get().p,args.layerId)),tail:layerSummary(next)}
  },
  set_keyframe(args){
    const s=ready()
    const p=s.p
    const l=needLayer(p,args.layerId)
    needEditable(l)
    const propArg=typeof args.property==='string'?args.property.trim():''
    if(!propArg)throw Error('缺少 property')
    const prop=trackOf(propArg)
    const axisEntry=Object.entries(vectors).find(entry=>entry[1].includes(propArg))
    const scalarAxis=!!axisEntry
    const isVector=!scalarAxis&&!!vectors[prop]
    const isFx=/^fx[^_]+_\d+$/.test(prop)
    if(!(prop in l)&&!Object.prototype.hasOwnProperty.call(PROPS,prop)&&!Object.prototype.hasOwnProperty.call(PROPS,propArg)&&!isFx&&!vectors[prop])throw Error('图层「'+l.name+'」不支持属性：'+propArg)
    const frame=intValue(args.frame===undefined?s.frame:args.frame,'frame',l.start,l.end-1)
    let v
    if(has(args,'value')){
      if(isVector){
        const axes=vectors[prop]
        if(!Array.isArray(args.value)||(args.value.length!==2&&args.value.length!==3))throw Error(prop+' 的 value 需为 [x, y] 或 [x, y, z] 数组')
        v=axes.map((axis,i)=>i<args.value.length?(PROPS[axis]?PROPS[axis](args.value[i]):Number(args.value[i])):(i===2?0:Number(args.value[i])))
        if(v.some(n=>!Number.isFinite(n)))throw Error(prop+' 的 value 包含无效数字')
      }else{
        if(Array.isArray(args.value))throw Error(propArg+' 的 value 需为数字；动画多轴请把 property 设为 '+prop+' 并传入数组')
        const n=Number(args.value)
        if(!Number.isFinite(n))throw Error('value 必须是数字')
        if(Math.abs(n)>10000000)throw Error('value 超出合理范围')
        v=n
      }
    }else{
      v=readValue(l,scalarAxis?propArg:prop,frame)
      if(isVector&&Array.isArray(v))v=v.slice()
    }
    const easeName=args.easing||args.ease||'ease'
    let e=easePresets['缓入缓出']
    if(easeName==='linear')e=easePresets['线性']
    else if(easeName==='hold')e='hold'
    else if(easeName!=='ease'&&easeName!=='smooth')throw Error('easing 可选：linear / ease / hold')
    edit(doc=>{
      const target=needLayer(doc,args.layerId)
      needEditable(target)
      putTrackKey(target,scalarAxis?propArg:prop,frame,v,e)
    },'ai')
    const after=needLayer(get().p,args.layerId)
    return {ok:true,layerId:args.layerId,property:scalarAxis?propArg:prop,storageKey:prop,frame,value:v,easing:easeName,keyframeCount:after.k[prop]?.length||0}
  },
  remove_keyframe(args){
    const s=ready()
    const p=s.p
    const l=needLayer(p,args.layerId)
    needEditable(l)
    const propArg=typeof args.property==='string'?args.property.trim():''
    if(!propArg)throw Error('缺少 property')
    const prop=trackOf(propArg)
    const frame=intValue(args.frame===undefined?s.frame:args.frame,'frame',0,p.frames-1)
    if(!(l.k[prop]||[]).some(k=>k.f===frame))throw Error('属性 '+prop+' 在第 '+frame+' 帧没有关键帧')
    edit(doc=>{
      const target=needLayer(doc,args.layerId)
      needEditable(target)
      toggleKey(target,prop,frame)
    },'ai')
    const after=needLayer(get().p,args.layerId)
    return {ok:true,layerId:args.layerId,property:prop,frame,remaining:after.k[prop]?.length||0}
  },
  add_effect(args){
    const s=ready()
    const layerId=args.layerId
    const l=needLayer(s.p,layerId)
    needEditable(l)
    if(!(visual(l)||l.type==='adjust'))throw Error('图层「'+l.name+'」不支持添加特效')
    const type=args.effectType||args.type
    const spec=specs[type]
    if(!spec)throw Error('未知特效类型：'+type+'，请先调用 list_catalog(kind="effects") 查询')
    const params=args.params===undefined?[]:args.params
    if(!Array.isArray(params))throw Error('params 必须是按参数顺序排列的数字数组')
    const vals=spec[2].map((p,i)=>{
      if(i>=params.length||params[i]===undefined)return p[1]
      return clamp(Number(params[i]),p[2],p[3])
    })
    if(vals.some(v=>!Number.isFinite(v)))throw Error('params 包含无效数字')
    let colors=[]
    if(args.colors!==undefined){
      if(!Array.isArray(args.colors))throw Error('colors 必须是颜色数组')
      colors=args.colors.map(colorValue)
    }
    let made=null
    const extra={selected:layerId,layerIds:[layerId],layerAnchor:layerId,inspect:'效果',keySel:null}
    edit(doc=>{
      const target=needLayer(doc,layerId)
      needEditable(target)
      if(!(visual(target)||target.type==='adjust'))throw Error('图层「'+target.name+'」不支持添加特效')
      made=addFx(target,type,vals,colors)
    },'ai',extra)
    const after=needLayer(get().p,layerId)
    const fx=after.fx.find(f=>f.id===made.id)
    toast('已添加「'+spec[0]+'」到 '+after.name)
    return {ok:true,layerId,effect:effectSummary(after,fx)}
  },
  set_effect_param(args){
    const s=ready()
    const p=s.p
    const l=needLayer(p,args.layerId)
    needEditable(l)
    const fx=(l.fx||[]).find(f=>f.id===args.effectId)
    if(!fx)throw Error('图层「'+l.name+'」上找不到特效：'+args.effectId)
    const spec=specs[fx.type]
    if(!spec)throw Error('未知特效类型：'+fx.type)
    let index=null
    if(args.index!==undefined){index=intValue(args.index,'index',0,spec[2].length-1)}
    else if(typeof args.label==='string'&&args.label.trim()){
      const q=args.label.trim()
      index=spec[2].findIndex(a=>a[0]===q)
      if(index<0)index=spec[2].findIndex(a=>a[0].includes(q))
      if(index<0)throw Error('特效「'+spec[0]+'」没有参数：'+q+'。可用参数：'+spec[2].map((a,i)=>i+':'+a[0]).join('、'))
    }
    const setEnabled=has(args,'enabled')
    if(args.value===undefined&&!setEnabled)throw Error('需要 value 或 enabled')
    if(args.value!==undefined&&index===null)throw Error('修改参数需要 index 或 label')
    const frame=intValue(args.frame===undefined?s.frame:args.frame,'frame',0,p.frames-1)
    let val=null
    if(args.value!==undefined){
      const def=spec[2][index]
      val=numValue(args.value,'value',def[2],def[3])
    }
    edit(doc=>{
      const target=needLayer(doc,args.layerId)
      needEditable(target)
      const item=target.fx.find(f=>f.id===args.effectId)
      if(!item)throw Error('找不到特效：'+args.effectId)
      if(setEnabled)item.enabled=boolValue(args.enabled,'enabled')
      if(args.value!==undefined)setValue(target,fxKey(item,index),frame,val)
    },'ai')
    const after=needLayer(get().p,args.layerId)
    const item=after.fx.find(f=>f.id===args.effectId)
    return {ok:true,layerId:args.layerId,effect:effectSummary(after,item)}
  },
  remove_effect(args){
    const s=ready()
    const l=needLayer(s.p,args.layerId)
    needEditable(l)
    const fx=(l.fx||[]).find(f=>f.id===args.effectId)
    if(!fx)throw Error('图层「'+l.name+'」上找不到特效：'+args.effectId)
    const name=specs[fx.type]?specs[fx.type][0]:fx.type
    edit(doc=>{
      const target=needLayer(doc,args.layerId)
      needEditable(target)
      const idx=target.fx.findIndex(f=>f.id===args.effectId)
      if(idx<0)throw Error('找不到特效：'+args.effectId)
      const item=target.fx[idx],spec=specs[item.type]
      if(spec)spec[2].forEach((_,i)=>{const k=fxKey(item,i);delete target[k];if(target.k)delete target.k[k];if(target.expr)delete target.expr[k]})
      target.fx.splice(idx,1)
    },'ai')
    return {ok:true,layerId:args.layerId,removed:{id:fx.id,type:fx.type,name}}
  },
  apply_text_preset(args){
    const s=ready()
    const all=[...presets,...(s.userPresets||[])]
    let preset=null
    if(args.index!==undefined){
      const idx=intValue(args.index,'index',0,all.length-1)
      preset=all[idx]
    }else if(typeof args.name==='string'&&args.name.trim()){
      const q=args.name.trim()
      preset=all.find(x=>x.name===q)||null
      if(!preset){
        const loose=all.filter(x=>x.name.includes(q))
        if(loose.length===1)preset=loose[0]
        else if(loose.length>1)throw Error('找到多个文字预设匹配「'+q+'」，请使用 index 指定')
      }
      if(!preset)throw Error('找不到文字预设：'+q+'。请先调用 list_catalog(kind="presets") 查询')
    }else throw Error('需要 name 或 index 指定文字预设')
    const text=args.text===undefined?undefined:strValue(args.text,'text',1000)
    if(args.layerId!==undefined){
      const l=needLayer(s.p,args.layerId)
      needEditable(l)
      if(l.type!=='text')throw Error('图层「'+l.name+'」不是文字图层，不能套用文字预设')
      edit(doc=>{
        const target=needLayer(doc,args.layerId)
        needEditable(target)
        Object.assign(target,structuredClone(preset.props))
        for(const prop of Object.keys(preset.props)){
          if(target.k)delete target.k[prop]
          if(target.expr)delete target.expr[prop]
        }
        if(text!==undefined){target.text=text;target.name=textLayerName(text)}
      },'ai',{selected:l.id,inspect:'动效',keySel:null})
      return {ok:true,appliedTo:args.layerId,preset:preset.name,layer:layerSummary(needLayer(get().p,args.layerId))}
    }
    const p=s.p
    const startFrame=args.startFrame===undefined?s.frame:intValue(args.startFrame,'startFrame',0,p.frames-1)
    const opts={...structuredClone(preset.props),text:text===undefined?preset.label:text}
    if(args.durationFrames!==undefined){
      const dur=intValue(args.durationFrames,'durationFrames',1,p.frames)
      opts.end=Math.min(p.frames,startFrame+dur)
    }
    const created=addLayer('text',opts,startFrame)
    if(!created)throw Error('创建文字图层失败')
    return {ok:true,preset:preset.name,layer:layerSummary(needLayer(get().p,created.id))}
  },
  add_transition(args){
    const s=ready()
    const p=s.p
    let index=null
    if(args.index!==undefined){
      const id=intValue(args.index,'index',0,29)
      index=transitions.findIndex(q=>q[2]===id)
      if(index<0)throw Error('该转场已从预设库移除，请通过 list_catalog(kind="transitions") 选择其他转场')
    }
    else if(typeof args.name==='string'&&args.name.trim()){
      const q=args.name.trim()
      index=transitions.findIndex(x=>x[0]===q)
      if(index<0)index=transitions.findIndex(x=>(x[0]+'转场').includes(q))
      if(index<0)throw Error('找不到转场预设：'+q+'。请先调用 list_catalog(kind="transitions") 查询')
    }else throw Error('需要 index 或 name 指定转场预设')
    const at=args.frame===undefined?s.frame:intValue(args.frame,'frame',0,p.frames-1)
    if(at>=p.frames-1)throw Error('转场需要至少 2 帧空间，请把 frame 放在合成结束之前')
    let dur=args.durationFrames===undefined?12:intValue(args.durationFrames,'durationFrames',2,p.frames-at)
    dur=Math.max(2,Math.min(dur,p.frames-at))
    const extra={inspect:'效果',keySel:null}
    let made=null
    edit(doc=>{
      made=transitionLayer2(doc,index,at,dur)
      if(!made)throw Error('创建转场失败')
      doc.layers.unshift(made)
      extra.selected=made.id;extra.layerIds=[made.id];extra.layerAnchor=made.id
    },'ai',extra)
    toast('已添加转场「'+tr(transitions[index][0])+'」')
    return {ok:true,transition:transitions[index][0],layer:layerSummary(needLayer(get().p,made.id))}
  },
  add_impact(args){
    const s=ready()
    const p=s.p
    let index=null
    if(args.index!==undefined)index=intValue(args.index,'index',0,impacts.length-1)
    else if(typeof args.name==='string'&&args.name.trim()){
      const q=args.name.trim()
      index=impacts.findIndex(x=>x[0]===q)
      if(index<0)index=impacts.findIndex(x=>x[0].includes(q))
      if(index<0)throw Error('找不到冲击预设：'+q+'。请先调用 list_catalog(kind="impacts") 查询')
    }else throw Error('需要 index 或 name 指定冲击预设')
    const at=args.frame===undefined?s.frame:intValue(args.frame,'frame',0,p.frames-1)
    const dur=args.durationFrames===undefined?1:intValue(args.durationFrames,'durationFrames',1,p.frames-at)
    const extra={inspect:'效果',keySel:null}
    let made=null
    edit(doc=>{
      made=impactLayer2(doc,index,at,Math.min(dur,p.frames-at))
      if(!made)throw Error('创建冲击失败')
      doc.layers.unshift(made)
      extra.selected=made.id;extra.layerIds=[made.id];extra.layerAnchor=made.id
    },'ai',extra)
    toast('已添加冲击「'+tr(impacts[index][0])+'」')
    return {ok:true,impact:impacts[index][0],layer:layerSummary(needLayer(get().p,made.id))}
  },
  set_markers(args){
    const s=ready()
    const p=s.p
    if(!Array.isArray(args.frames))throw Error('frames 必须是帧号数组')
    if(args.frames.length>1000)throw Error('标记数量不能超过 1000')
    const frames=[...new Set(args.frames.map((f,i)=>intValue(f,'frames['+i+']',0,p.frames-1)))].sort((a,b)=>a-b)
    edit(doc=>{doc.markers=frames;delete doc.beatTracks},'ai')
    return {ok:true,markers:frames}
  },
  seek(args){
    const s=ready()
    const p=s.p
    let frame
    if(args.frame!==undefined)frame=intValue(args.frame,'frame',0,p.frames-1)
    else if(args.seconds!==undefined){
      const sec=numValue(args.seconds,'seconds',0,p.frames/p.fps)
      frame=clamp(Math.round(sec*p.fps),0,p.frames-1)
    }else if(args.time!==undefined){
      const sec=numValue(args.time,'time',0,p.frames/p.fps)
      frame=clamp(Math.round(sec*p.fps),0,p.frames-1)
    }else throw Error('需要 frame 或 seconds')
    seek(frame)
    return {ok:true,frame,seconds:r3(frame/p.fps)}
  },
  select_layer(args){
    const s=ready()
    const l=needLayer(s.p,args.layerId)
    select(l.id)
    return {ok:true,selected:layerSummary(l)}
  }
}

export const toolDefs=[
  {name:'get_project',description:'读取当前 PAXALLAX3.0 工程的名称、尺寸、帧率、总帧数、当前播放头、选中图层、素材与图层列表。首次操作或工程可能变化时先调用。',inputSchema:{type:'object',properties:{include_layers:{type:'boolean',description:'是否返回图层列表，默认 true'},limit:{type:'integer',minimum:1,maximum:500,description:'最多返回多少个图层，默认 120'}},additionalProperties:false}},
  {name:'get_layer',description:'读取指定图层的完整属性、效果参数、蒙版与全部关键帧。',inputSchema:{type:'object',properties:{layerId:{type:'string',description:'图层 id'}},required:['layerId'],additionalProperties:false}},
  {name:'list_catalog',description:'查询 PAXALLAX3.0 可用的特效、文字预设、转场、冲击、模型类型、混合模式或工具列表。添加特效/预设/转场前先查询准确的 id、index 或名称。',inputSchema:{type:'object',properties:{kind:{type:'string',enum:['effects','presets','transitions','impacts','models','blends','tools'],description:'目录类别，默认 effects'},query:{type:'string',description:'可选关键词过滤，例如 模糊、glow、故障、标题'},limit:{type:'integer',minimum:1,maximum:150,description:'最多返回条数，默认 60'}},additionalProperties:false}},
  {name:'add_layer',description:'新建图层。type 可选 text（文字）、shape（形状）、adjust（调整层，用于承载特效）、null（空对象）、particles（粒子）、model（3D 模型）、light（3D 灯光）、camera（摄像机）。时间以帧为单位；默认从当前播放头开始。',inputSchema:{type:'object',properties:{type:{type:'string',enum:['text','shape','adjust','null','particles','model','light','camera']},name:{type:'string',description:'可选图层名称（文字图层名默认取自文字内容）'},startFrame:{type:'integer',minimum:0,description:'起始帧，默认当前播放头'},durationFrames:{type:'integer',minimum:1,description:'持续帧数；文字默认 4 秒，其余默认到合成结束'},properties:{type:'object',description:'图层属性，如 {text:"逐光", size:160, fill:"#ffffff", x:960, y:540, opacity:100, three:true, w:400, h:200, lightType:"spot", modelKind:"cube", shape:"ellipse"}'}},required:['type'],additionalProperties:false}},
  {name:'update_layer',description:'修改图层属性（按图层 id）。支持位置 x/y/z、缩放、旋转、不透明度、填色、文字、尺寸、字体、3D 开关等；若属性已有关键帧，会在当前播放头写入关键帧。也可用 start/end 调整图层入出点，或直接改名。',inputSchema:{type:'object',properties:{layerId:{type:'string',description:'图层 id'},name:{type:'string',description:'可选新图层名称'},properties:{type:'object',description:'要修改的属性键值对象，例如 {opacity:80, x:960, y:420, fill:"#ffcc66"}；颜色用 #rrggbb'}},required:['layerId'],additionalProperties:false}},
  {name:'update_project',description:'修改当前工程的基础设置：名称 title、背景色 background/bg、节拍 bpm、首拍偏移 beatOffset。不会改变合成尺寸与帧率。',inputSchema:{type:'object',properties:{title:{type:'string'},background:{type:'string',description:'#rrggbb'},bpm:{type:'number',minimum:20,maximum:400},beatOffset:{type:'integer'}},additionalProperties:false}},
  {name:'delete_layer',description:'删除指定图层。',inputSchema:{type:'object',properties:{layerId:{type:'string'}},required:['layerId'],additionalProperties:false}},
  {name:'duplicate_layer',description:'复制指定图层（可指定新名称），复制体放在原图层上方并自动选中。',inputSchema:{type:'object',properties:{layerId:{type:'string'},name:{type:'string'}},required:['layerId'],additionalProperties:false}},
  {name:'move_layer',description:'整体平移图层（连同关键帧），可用 toStartFrame 指定新的起始帧，或用 deltaFrames 指定相对位移。',inputSchema:{type:'object',properties:{layerId:{type:'string'},toStartFrame:{type:'integer',minimum:0},deltaFrames:{type:'integer'}},required:['layerId'],additionalProperties:false}},
  {name:'split_layer',description:'在指定帧（默认当前播放头）把图层切成上下两个，保留关键帧连续性。返回 head 与 tail 两段图层。',inputSchema:{type:'object',properties:{layerId:{type:'string'},frame:{type:'integer',minimum:0,description:'分割帧，需位于图层内部，默认当前播放头'}},required:['layerId'],additionalProperties:false}},
  {name:'set_keyframe',description:'为图层属性在指定帧设置关键帧。property 可用 x/y/z、position、scale、scaleX/scaleY、rz/rx/ry、opacity、w/h、size、tracking、reveal、光源参数、特效参数键名（get_layer 的 effects.params 可查）等；position 的 value 为 [x,y,z]。easing 可选 linear / ease / hold。省略 value 时会按当前值打帧。',inputSchema:{type:'object',properties:{layerId:{type:'string'},property:{type:'string'},frame:{type:'integer',minimum:0,description:'帧号（默认当前播放头）'},value:{description:'数字或 [x,y,z] 数组；x/y/z 单轴可只传数字'},easing:{type:'string',enum:['linear','ease','hold']}},required:['layerId','property'],additionalProperties:false}},
  {name:'remove_keyframe',description:'删除图层属性在指定帧的关键帧。',inputSchema:{type:'object',properties:{layerId:{type:'string'},property:{type:'string'},frame:{type:'integer',minimum:0}},required:['layerId','property','frame'],additionalProperties:false}},
  {name:'add_effect',description:'为画面图层或调整图层添加一个特效。effectType 必须是用 list_catalog(kind="effects") 查到的 id（如 blur、glow、chroma、sShake、vhs）。params 可选，按特效参数顺序传入数字数组。',inputSchema:{type:'object',properties:{layerId:{type:'string'},effectType:{type:'string'},params:{type:'array',items:{type:'number'},description:'可选参数值数组'},colors:{type:'array',items:{type:'string'},description:'可选颜色数组，如 ["#ffcc00"]'}},required:['layerId','effectType'],additionalProperties:false}},
  {name:'set_effect_param',description:'调整图层上某个特效的参数或开关。先用 get_layer 查看 effects[].id 与 params[].index/label。',inputSchema:{type:'object',properties:{layerId:{type:'string'},effectId:{type:'string'},index:{type:'integer',minimum:0},label:{type:'string',description:'参数名称（可用中文标签匹配）'},value:{type:'number'},enabled:{type:'boolean'},frame:{type:'integer',minimum:0,description:'若参数已有关键帧，在指定帧写入，默认当前播放头'}},required:['layerId','effectId'],additionalProperties:false}},
  {name:'remove_effect',description:'移除图层上的指定特效。',inputSchema:{type:'object',properties:{layerId:{type:'string'},effectId:{type:'string'}},required:['layerId','effectId'],additionalProperties:false}},
  {name:'apply_text_preset',description:'套用文字预设（含入场/出场动效）。可用 name 或 index 从 list_catalog(kind="presets") 选择；不传 layerId 会新建文字图层，传 layerId 则覆盖现有文字图层的预设属性；text 可覆盖文字内容。',inputSchema:{type:'object',properties:{name:{type:'string'},index:{type:'integer',minimum:0},layerId:{type:'string'},text:{type:'string'},startFrame:{type:'integer',minimum:0},durationFrames:{type:'integer',minimum:1}},additionalProperties:false}},
  {name:'add_transition',description:'在指定帧（默认当前播放头）添加调整图层形式的转场预设。用 list_catalog(kind="transitions") 查询 index 或名称；durationFrames 默认 12。',inputSchema:{type:'object',properties:{index:{type:'integer',minimum:0},name:{type:'string'},durationFrames:{type:'integer',minimum:2},frame:{type:'integer',minimum:0}},additionalProperties:false}},
  {name:'add_impact',description:'在指定帧（默认当前播放头）添加单帧/短冲击特效图层。用 list_catalog(kind="impacts") 查询 index 或名称；durationFrames 默认 1。',inputSchema:{type:'object',properties:{index:{type:'integer',minimum:0},name:{type:'string'},durationFrames:{type:'integer',minimum:1},frame:{type:'integer',minimum:0}},additionalProperties:false}},
  {name:'set_markers',description:'替换时间轴标记（打点）帧号列表，用于节拍或段落对齐。',inputSchema:{type:'object',properties:{frames:{type:'array',items:{type:'integer',minimum:0}}},required:['frames'],additionalProperties:false}},
  {name:'seek',description:'移动播放头到指定帧或秒数。',inputSchema:{type:'object',properties:{frame:{type:'integer',minimum:0},seconds:{type:'number',minimum:0}},additionalProperties:false}},
  {name:'select_layer',description:'选中指定图层（便于后续操作或用户查看）。',inputSchema:{type:'object',properties:{layerId:{type:'string'}},required:['layerId'],additionalProperties:false}}
]

export async function runAiTool(name,args={}){
  if(typeof name!=='string'||!Object.prototype.hasOwnProperty.call(HANDLERS,name))throw Error('未知工具：'+name)
  let input=args
  if(input===null||input===undefined)input={}
  else if(typeof input==='string'){
    if(!input.trim())input={}
    else throw Error('工具参数必须是 JSON 对象')
  }
  if(!isObj(input))throw Error('工具参数必须是 JSON 对象')
  return HANDLERS[name](input)
}
