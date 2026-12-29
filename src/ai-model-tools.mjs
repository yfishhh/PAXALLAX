// Local model operations share the editor's authored geometry, TRS offsets,
// animation tracks, validation and undo stack. No code is run from tool input.
import {get,pause,addLayer,addMedia,edit} from './state.mjs'
import {resources} from './media.mjs'
import {evaluate,putKey,value,setValue,LINEAR,SMOOTH} from './keyframes.mjs'
import {boneTrack} from './rig.mjs'
import {primitiveKinds} from './models.mjs'
import {dimensionsFor} from './model-primitives.mjs'
import {surfaceKeys,textureRoles,hasMeshEdits,validateStudio} from './model-spec.mjs'
import {fractureFields} from './fracture-spec.mjs'
import {modelGeometry,editLimit} from './model-geometry.mjs'
import {faceIds,faceNormal,vertex} from './mesh-pick.mjs'
import {tripo,requestFromAssistant} from './tripo.mjs'
import {tripoActions,tripoModels,materials,rigKinds,rigSpecs,motionKinds} from './tripo-contract.mjs'
import {tripoError} from './tripo-errors.mjs'

const fail=message=>{throw Error(message)}
const integer=(n,lo,hi,k)=>Number.isInteger(n)&&n>=lo&&n<=hi?n:fail(k+' must be an integer in ['+lo+', '+hi+']')
const between=(v,lo,hi,k)=>Number.isFinite(v)&&v>=lo&&v<=hi?v:fail(k+' must be a number in ['+lo+', '+hi+']')
const vector=(v,lo,hi,k)=>Array.isArray(v)&&v.length===3?v.map(n=>between(n,lo,hi,k)):fail(k+' requires [x,y,z]')
const select=(v,choices,key)=>choices.includes(v)?v:fail(key+' requires '+choices.join(', '))
function object(v,allowed,key){
  if(!v||typeof v!=='object'||Array.isArray(v))fail(key+' requires an object')
  for(const k of Object.keys(v))if(!allowed.includes(k))fail('Unexpected property '+k+' in '+key)
  return v
}
function project(){
  const s=get()
  if(s.home||s.loading||s.working||s.saving)fail('Open a project and wait for the editor to be ready.')
  return s
}
function model(layerId,write=false){
  const s=project(),p=s.p,l=p.layers.find(a=>a.id===layerId)
  if(!l||l.type!=='model')fail('Select a model layer ID from get_project.')
  if(write&&l.locked)fail('Model layer is locked.')
  const source=resources.get(l.asset)?.model
  return {s,p,l,source,rig:source?.rig}
}
function commit(l,fn,extra={}){
  pause()
  const ok=edit((p,t)=>{
    const item=p.layers.find(x=>x.id===l.id)
    if(!item||item.locked)return false
    fn(item,p)
    validateStudio(item,p)
  },'',{selected:l.id,keySel:null,tool:'select',...extra})
  if(!ok)fail('Could not apply the edit.')
  return {ok:true,layerId:l.id}
}
const uniform=(keys,range)=>Object.fromEntries(keys.split(' ').map(k=>[k,range]))
const ranges={
  ...uniform('w h d',[1,100000]),...uniform('rx ry rz',[-36000,36000]),scale:[.01,10000],opacity:[0,100],
  ...uniform('roughness metallic specular clearcoat rim reflection rigWeight',[0,100]),
  normalStrength:[0,300],emission:[0,500],...uniform('texRepeatU texRepeatV texOffsetU texOffsetV',[-100,100]),texRotate:[-3600,3600],
  bevel:[0,49],twist:[-2160,2160],bend:[-360,360],taper:[-190,190],pipe:[1,40],turns:[.25,12],inner:[5,98],
  ...Object.fromEntries(Object.entries(fractureFields).filter(([k])=>!['breakX','breakY','breakZ'].includes(k)).map(([k,[,,lo,hi]])=>[k,[lo,hi]]))
}
const whole={modelSeg:[3,256],modelRings:[3,128],bevelSteps:[1,12],subdiv:[0,3],breakCount:[2,160],breakSeed:[1,99999]}
const flags=['caps','breakOn','castShadow','receiveShadow','receiveLight']
const colors=['fill','emissionColor','breakColor']
const animatable=['position','breakCenter',...Object.keys(ranges)]
const properties=[...animatable,...Object.keys(whole),...flags,...colors,...textureRoles,'breakMode','uvMode','profile']
const topology=['modelSeg','modelRings','subdiv','bevelSteps','caps','profile','bevel']
function parseProperty(k,v,p,kind){
  if(k==='position'||k==='breakCenter')return vector(v,-100000,100000,k)
  if(Object.hasOwn(ranges,k))return between(v,...ranges[k],k)
  if(Object.hasOwn(whole,k))return integer(v,...whole[k],k)
  if(colors.includes(k))return typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v:fail(k+' needs a #rrggbb color')
  if(flags.includes(k))return select(v,[true,false],k)
  if(textureRoles.includes(k)){
    if(v===''||v==='off'||v==='auto'&&kind==='mesh'||p.assets.some(a=>a.id===v&&a.type==='image'))return v
    fail('Expected image asset ID for '+k)
  }
  if(k==='uvMode')return select(v,['source','front','top','side','cylinder'],k)
  if(k==='breakMode')return select(v,['all','local'],k)
  if(k==='profile'){
    if(kind!=='lathe'||!Array.isArray(v)||v.length<2||v.length>64)fail('lathe requires 2 to 64 profile points')
    return v.map((item,i)=>{
      if(!Array.isArray(item)||item.length!==2||i&&v[i-1][0]>=item[0])fail('Use ascending [height, radius] pairs')
      return [between(item[0],0,1,k),between(item[1],0,2,k)]
    })
  }
  fail('Unknown model property '+k)
}
function props(raw,p,kind,part=false){
  object(raw,part?surfaceKeys:properties,'properties')
  return Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,parseProperty(k,v,p,kind)]))
}
function evaluated({p,l,s}){
  const body=evaluate(l,s.frame,s.frame,p,p.layers.indexOf(l)+1)
  return {...body,rigSeconds:(s.frame-l.origin)/p.fps}
}
function geometry(scope){
  // Mesh IDs refer to the intact source. Transient fracture faces cannot be edited.
  return modelGeometry({...evaluated(scope),breakOn:false},scope.source)||fail('Model geometry is unavailable.')
}
function partAt(g,i){
  return g.model.parts[integer(i,0,g.model.parts.length-1,'part')]
}
function precise(v){return v.map(n=>Math.round(n*10000)/10000)}
function inspect(a){
  const scope=model(a.layerId),{s,l,rig}=scope,obj=evaluated(scope)
  const offset=integer(a.boneOffset??0,0,4096,'boneOffset')
  const limit=integer(a.boneLimit??80,1,160,'boneLimit')
  const out={layerId:l.id,name:l.name,kind:l.modelKind,locked:l.locked,frame:s.frame,
    position:[obj.x,obj.y,obj.z],dimensions:[obj.w,obj.h,obj.d],rotation:[obj.rx,obj.ry,obj.rz],scale:obj.scale,
    properties:Object.fromEntries(properties.filter(k=>!['position','breakCenter','profile'].includes(k)&&obj[k]!=null).map(k=>[k,obj[k]])),
    breakCenter:[obj.breakX,obj.breakY,obj.breakZ],profile:l.profile,editSteps:l.edits.length,
    keyCounts:Object.fromEntries(Object.entries(l.k).slice(0,160).map(([k,v])=>[k,v.length])),
    boneCount:rig?.bones.length||0,clips:rig?.clips.map((c,index)=>({index,name:c.name,duration:c.duration}))||[]}
  if(rig){
    out.playback={clip:l.rigClip,speed:l.rigRate,mode:l.rigPlay,offset:l.rigOffset,inPlace:l.rigInPlace,weight:obj.rigWeight}
    out.bones=rig.bones.slice(offset,offset+limit).map(i=>({index:i,name:rig.nodes[i].name,parent:rig.nodes[i].up,
      rotation:precise(value(l,boneTrack(i,'R'),s.frame)),translation:precise(value(l,boneTrack(i,'T'),s.frame)),scale:precise(value(l,boneTrack(i,'S'),s.frame))}))
  }
  const g=geometry(scope)
  out.triangles=g.triangles;out.vertices=g.vertices;out.partCount=g.model.parts.length
  const start=integer(a.partOffset??0,0,99999,'partOffset')
  out.parts=g.model.parts.slice(start,start+32).map((part,index)=>({part:index+start,name:part.name,
    faces:part.indices.length/3,vertices:part.positions.length/3,material:l.materials[index+start]||{}}))
  if(a.faceOffset!==undefined){
    const part=partAt(g,a.part??0),first=integer(a.faceOffset,0,part.indices.length/3-1,'faceOffset')
    const n=Math.min(integer(a.faceLimit??12,1,60,'faceLimit'),part.indices.length/3-first)
    out.faces=Array.from({length:n},(_,i)=>{
      const index=first+i,vertices=faceIds(part,index)
      return {index,vertices,points:vertices.map(v=>precise(vertex(part,v,g.scale))),normal:precise(faceNormal(part,index))}
    })
  }
  return out
}
function create(a){
  const s=project()
  const start=integer(a.frame??s.frame,0,s.p.frames-1,'frame')
  if(a.assetId!=null){
    if(a.kind!=null||a.properties!=null||a.name!=null)fail('Use assetId alone to place a model, then use model_edit.')
    const asset=s.p.assets.find(m=>m.type==='model'&&m.id===a.assetId)
    if(!asset||!resources.get(asset.id)?.model)fail('Choose an imported model asset.')
    pause()
    if(!addMedia(asset,start))fail('Cannot place the model.')
    return {ok:true,layerId:get().selected,assetId:asset.id}
  }
  const kind=select(a.kind??'cube',primitiveKinds,'kind')
  const supplied=props(a.properties??{},s.p,kind)
  const options={...dimensionsFor(kind),...supplied,modelKind:kind}
  if(a.name!=null){
    if(typeof a.name!=='string'||!a.name.trim()||a.name.length>100)fail('Use a model name with 1 to 100 characters')
    options.name=a.name.trim()
  }
  for(const [name,axes] of [['position',['x','y','z']],['breakCenter',['breakX','breakY','breakZ']]]){
    if(!options[name])continue
    axes.forEach((k,i)=>{options[k]=options[name][i]})
    delete options[name]
  }
  const l=addLayer('model',options,start)
  if(!l||get().selected!==l.id)fail('Could not create model.')
  return {ok:true,layerId:l.id,kind,name:l.name,frame:start}
}
function changeModel(a){
  const scope=model(a.layerId,true),{s,p,l}=scope,part=a.part
  if(part!=null)partAt(geometry(scope),part)
  const next=props(a.properties,p,l.modelKind,part!=null)
  if(!Object.keys(next).length)fail('Provide properties to edit.')
  if(hasMeshEdits(l)&&Object.keys(next).some(k=>topology.includes(k)&&l[k]!==next[k]))fail('Changing topology may invalidate painting or mesh edits.')
  return commit(l,target=>{
    if(part!=null)target.materials[part]={...target.materials[part],...next}
    else for(const [k,v] of Object.entries(next)){
      if(animatable.includes(k))setValue(target,k,s.frame,v,false)
      else target[k]=v
    }
  })
}
function mesh(a){
  const scope=model(a.layerId,true),{l}=scope,part=integer(a.part??0,0,99999,'part')
  const body=partAt(geometry(scope),part),size=body.indices.length/3
  if(l.edits.length>=512||size>editLimit)fail('Mesh exceeds the editing budget.')
  let op
  if(a.operation==='vertex'){
    const i=integer(a.vertex,0,body.positions.length/3-1,'vertex')
    const delta=vector(a.delta,-100000,100000,'delta')
    if(!delta.some(Boolean))fail('Use a nonzero delta.')
    op={kind:'vertex',part,vertex:i,delta}
  }else{
    select(a.operation,['extrude'],'operation')
    if(!Array.isArray(a.faces)||!a.faces.length||a.faces.length>2048)fail('Select 1 to 2048 faces.')
    const faces=[...new Set(a.faces.map(i=>integer(i,0,size-1,'face')))]
    const amount=between(a.amount??0,-100000,100000,'amount'),inset=between(a.inset??0,-200,98,'inset')
    if(!amount&&!inset)fail('Use a nonzero extrusion amount or inset.')
    if(size+6*faces.length>editLimit)fail('Choose a smaller region before extruding.')
    op={kind:'extrude',part,faces,amount,inset}
  }
  return {...commit(l,target=>target.edits.push(op)),editSteps:l.edits.length+1}
}
const playKeys=['clip','speed','offset','mode','inPlace','weight']
function playback(input,rig){
  const data=object(input,playKeys,'playback')
  const out={}
  if(Object.hasOwn(data,'clip'))out.rigClip=integer(data.clip,-1,Math.min(512,rig.clips.length-1),'clip')
  if(Object.hasOwn(data,'speed'))out.rigRate=between(data.speed,-8,8,'speed')
  if(Object.hasOwn(data,'offset'))out.rigOffset=between(data.offset,-86400,86400,'offset')
  if(Object.hasOwn(data,'weight'))out.rigWeight=between(data.weight,0,100,'weight')
  if(Object.hasOwn(data,'mode'))out.rigPlay=select(data.mode,['once','loop','pingpong'],'mode')
  if(Object.hasOwn(data,'inPlace'))out.rigInPlace=select(data.inPlace,[true,false],'inPlace')
  return out
}
function animate(a){
  const {s,p,l,rig}=model(a.layerId,true)
  if((a.playback||a.poses?.length)&&!rig?.bones?.length)fail('This model has no skeleton. Import a rigged GLB or FBX first.')
  const changes=a.playback?playback(a.playback,rig):{}
  const keys=a.keys??[],poses=a.poses??[]
  if(!Array.isArray(keys)||!Array.isArray(poses)||keys.length+poses.length>512)fail('Send up to 512 keys and poses at a time.')
  const rows=[],seen=new Set()
  let picked
  function queue(row,prop,v){
    const f=integer(row.frame,0,p.frames-1,'frame')
    const tag=prop+'@'+f
    if(seen.has(tag))fail('Duplicate key '+tag)
    seen.add(tag)
    const ease=row.ease==null?null:select(row.ease,['linear','hold','ease'],'ease')
    rows.push({prop,f,v,e:ease==='hold'?'hold':ease==='linear'?LINEAR:ease==='ease'?SMOOTH:undefined})
  }
  for(const k of keys){
    object(k,['property','frame','value','ease'],'key')
    const prop=select(k.property,animatable,'property')
    if(hasMeshEdits(l)&&topology.includes(prop))fail('Animated topology can invalidate mesh edits.')
    queue(k,prop,parseProperty(prop,k.value,p,l.modelKind))
  }
  for(const pose of poses){
    object(pose,['bone','frame','rotation','translation','scale','ease'],'pose')
    const index=integer(pose.bone,0,rig.nodes.length-1,'bone index')
    if(!rig.bones.includes(index))fail('Use a bone index returned by model_inspect.')
    const start=rows.length
    for(const [k,axis,min,max] of [['rotation','R',-3600,3600],['translation','T',-1e5,1e5],['scale','S',.01,1e4]]){
      if(!Object.hasOwn(pose,k))continue
      picked={index,axis}
      queue(pose,boneTrack(index,axis),vector(pose[k],min,max,k))
    }
    if(start===rows.length)fail('Please specify a rotation, translation or scale.')
  }
  if(!Object.keys(changes).length&&!rows.length)fail('Provide playback settings, keys or poses.')
  const extra={expanded:{...s.expanded,[l.id]:true}}
  if(picked)Object.assign(extra,{bonePick:{id:l.id,index:picked.index},boneTool:picked.axis,graphProp:boneTrack(picked.index,picked.axis),
    ...(s.modeling?{modelScene:false,openRig:l.id}:{})})
  return {...commit(l,target=>{
    if(Object.hasOwn(changes,'rigWeight')){
      setValue(target,'rigWeight',s.frame,changes.rigWeight,false)
      delete changes.rigWeight
    }
    Object.assign(target,changes)
    for(const {prop,f,v,e} of rows)putKey(target,prop,f,v,e)
  },extra),keysWritten:rows.length,tracks:[...new Set(rows.map(r=>r.prop))]}
}
const text={type:'string'},flag={type:'boolean'},number={type:'number'},index={type:'integer',minimum:0},vec={type:'array',items:number,minItems:3,maxItems:3}
const pick=items=>({type:'string',enum:Array.isArray(items)?items:Object.keys(items)})
const shape=(fields,required=[])=>({type:'object',properties:fields,required,additionalProperties:false})
const def=(name,description,fields,required=[])=>({name,description,inputSchema:shape(fields,required)})
// Advertise the same limits that the editor checks. A free-form object
// makes strict tool clients discard model properties before sending them.
const bounds=(fields,type)=>Object.fromEntries(Object.entries(fields).map(([name,[minimum,maximum]])=>[name,{type,minimum,maximum}]))
const typed=(keys,schema)=>Object.fromEntries(keys.map(k=>[k,schema]))
const propertySchema=shape({
  position:vec,breakCenter:vec,...bounds(ranges,'number'),...bounds(whole,'integer'),
  ...typed(flags,flag),...typed(colors,{type:'string',pattern:'^#[a-fA-F0-9]{6}$'}),
  ...typed(textureRoles,{type:'string',description:'Image asset ID, off or auto (imported meshes only)'}),
  uvMode:pick(['source','front','top','side','cylinder']),breakMode:pick(['all','local']),
  profile:{type:'array',description:'Lathe profile in ascending [height, radius] pairs',minItems:2,maxItems:64,items:{type:'array',items:number,minItems:2,maxItems:2}}
})
const ease=pick(['linear','ease','hold'])
const defineKey=shape({frame:index,property:pick(animatable),value:{anyOf:[number,vec]},ease},['frame','property','value'])
const definePose=shape({bone:index,frame:index,rotation:vec,translation:vec,scale:vec,ease},['bone','frame'])
export const modelToolDefs=[
  def('model_create','在当前合成中新建可编辑的 3D 几何体，或按已有模型素材 ID 添加独立图层。返回 layerId。position 按合成像素计，角度用度。',{kind:pick(primitiveKinds),name:text,frame:index,assetId:text,properties:propertySchema}),
  def('model_inspect','读取模型参数、部件材质、骨骼编号、当前局部偏移和动作片段。给 faceOffset 可查询三角面的顶点编号、局部坐标和法向。面和部件编号从 0 开始。',{layerId:text,partOffset:index,boneOffset:index,boneLimit:{...index,minimum:1,maximum:160},part:index,faceOffset:index,faceLimit:{...index,minimum:1,maximum:60}},['layerId']),
  def('model_edit','调整模型的形体、变形、贴图、材质和破碎选项。指定 part 时只改那个部件的材质。已有曲线按当前帧修改。',{layerId:text,part:index,properties:propertySchema},['layerId','properties']),
  def('model_mesh','按 model_inspect 返回的索引编辑网格。vertex 指定 vertex 和位移 delta，extrude 指定 faces、沿法线的距离 amount 和内缩百分比 inset。拓扑变化后重新查询。',{layerId:text,part:index,operation:pick(['vertex','extrude']),vertex:index,delta:vec,faces:{type:'array',items:index,maxItems:2048},amount:number,inset:number},['layerId','operation']),
  def('model_animate','批量调整模型和骨骼动画，可一次撤销。frame 是合成帧号，position 和 breakCenter 为三元组。骨骼 bone 用 model_inspect 返回的 index。rotation 为局部角度增量，translation 为局部位移，scale 为百分比。clip 从 0 开始，-1 为绑定姿势，offset 单位秒，负 speed 为反向。',{layerId:text,keys:{type:'array',items:defineKey,maxItems:512},poses:{type:'array',items:definePose,maxItems:512},
    playback:shape({clip:{type:'integer',minimum:-1},mode:pick(['once','loop','pingpong']),inPlace:flag,offset:{...number,minimum:-86400,maximum:86400},speed:{...number,minimum:-8,maximum:8},weight:{...number,minimum:0,maximum:100}})},['layerId']),
  def('tripo_request','仅提议 Tripo 云任务，等待用户在软件内确认上传和扣点。不要索要密钥。text 需 prompt，image 及 import 用工程 assetId。check 或 rig 用模型 assetId 或 taskId。animate 需已绑定的 taskId。返回 jobId 后停止并等用户确认，禁止重复提交。',{action:pick(tripoActions),prompt:{...text,maxLength:1024},assetId:text,taskId:text,model:pick(tripoModels),material:pick(materials),faceLimit:{type:'integer',minimum:20000,maximum:100000},rigType:pick(rigKinds),spec:pick(rigSpecs),motion:pick(motionKinds),inPlace:flag},['action']),
  def('tripo_status','查询本机 Tripo 任务及用户确认状态。省略 jobId 列出当前区域的记录。refresh 仅刷新已提交的任务。只在需要时查询，不循环等待。',{jobId:text,refresh:flag}),
  def('tripo_import','下载已经完成的 Tripo 任务并作为新的模型图层导入当前合成。使用本机 jobId，保留已有图层。之后用 model_inspect 查询。',{jobId:text},['jobId'])
]
// The desktop HTTP bridge has a 60 s limit. A slow GLB transfer can
// continue in the task panel and be inspected later without resubmitting.
async function importFromAssistant({jobId}){
  if(typeof jobId!=='string'||!jobId)fail('Expected a jobId from tripo_request.')
  const status=tripo.list(jobId)
  if(status.importing||status.layerId)return status
  let timeout
  try{
    return await Promise.race([tripo.importJob(jobId),new Promise(resolve=>{
      timeout=setTimeout(()=>resolve({jobId,importing:true,next:'Check tripo_status later. Do not repeat the download.'}),12000)
    })])
  }finally{clearTimeout(timeout)}
}
const handlers={model_create:create,model_inspect:inspect,model_edit:changeModel,model_mesh:mesh,model_animate:animate,
  tripo_request:requestFromAssistant,
  tripo_status:async a=>{
    if(a.jobId!==undefined&&(typeof a.jobId!=='string'||!a.jobId))fail('Expected a jobId from tripo_request.')
    if(a.refresh!==undefined&&typeof a.refresh!=='boolean')fail('refresh must be a boolean.')
    const prior=tripo.list(a.jobId)
    if(a.refresh&&a.jobId&&!prior.importing&&prior.taskId)await tripo.poll(a.jobId)
    return tripo.list(a.jobId)
  },
  tripo_import:importFromAssistant}
export const modelHandlers=Object.fromEntries(modelToolDefs.map(({name,inputSchema})=>[name,async a=>{
  project()
  object(a,Object.keys(inputSchema.properties),name)
  for(const k of inputSchema.required)if(!Object.hasOwn(a,k))fail('Missing '+k)
  try{return await handlers[name](a)}catch(e){
    if(e.message?.startsWith('TRIPO_'))throw Error(tripoError(e))
    throw e
  }
}]))
