import {connections,reconnect32} from './links.mjs'
import {cleanCuts,cutAt} from './cine.mjs'
import {pruneSheets,sheetStart} from './music-envelope.mjs'
import {transformMarkers} from './beat-marks.mjs'
import {cadenceOf,pictureClocks} from './cadence.mjs'
import {sizeError,MAX_EDGE,MAX_PIXELS} from './resolutions.mjs'
import {layer,id,shiftLayer,reframeProject,setParent,sourceTime,visual} from './project.mjs'
import {matteRefs,activeMattes,filterMattes,releaseMattes,matteDefaults} from './track-matte.mjs'
import {retimed,videoFx} from './retime.mjs'
import {clamp} from './math.mjs'

export const sections=doc=>[doc,...Object.values(doc.comps||{})]
export function compView(doc,key){
  if(!key)return doc
  const node=doc.comps?.[key]
  if(!node)throw Error('找不到子合成')
  return {...node,assets:doc.assets,comps:doc.comps}
}
export function canInsert(doc,parent,source){
  if(!source||!Object.hasOwn(doc.comps||{},source))return false
  const visited=new Set([source])
  for(const k of visited){
    if(k===parent)return false
    for(const l of doc.comps[k].layers)if(l.type==='comp')visited.add(l.compId)
  }
  return true
}
export function checkComps(doc){
  const active=new Set(),sizes=new Map()
  function visit(node){
    if(active.has(node))throw Error('合成不能循环嵌套')
    if(sizes.has(node))return sizes.get(node)
    active.add(node)
    let size=1
    for(const l of node.layers)if(l.type==='comp'){
      if(typeof l.compId!=='string'||!Object.hasOwn(doc.comps,l.compId))throw Error('缺少预合成来源')
      const child=doc.comps[l.compId]
      if(l.speed!==1||!Number.isFinite(l.source))throw Error('预合成时间参数有误')
      if(l.keepSourceBox!==true||sizeError(l.w,l.h)){
        delete l.keepSourceBox
        l.w=child.width;l.h=child.height
      }
      size+=visit(child)
      if(size>10000)throw Error('嵌套实例数过多')
    }
    active.delete(node);sizes.set(node,size)
    return size
  }
  for(const s of sections(doc))visit(s)
}
export function storeView(doc,key,view){
  if(!key)return
  const {assets,comps,...node}=view,old=doc.comps[key]
  doc.assets=assets
  doc.comps[key]=node
  if(old.title===node.title&&old.width===node.width&&old.height===node.height&&old.frames/old.fps===node.frames/node.fps)return
  for(const c of sections(doc))for(const l of c.layers)if(l.type==='comp'&&l.compId===key){
    if(l.name===old.title)l.name=node.title
    if(!l.keepSourceBox){l.w=node.width;l.h=node.height}
    const end=d=>l.origin+Math.ceil((d.frames/d.fps-l.source)*c.fps-1e-7)
    if(l.end>=end(old)||l.end>end(node))l.end=Math.max(l.start+1,Math.min(c.frames,end(node)))
  }
}
export function compLayer(p,key,start=0){
  const c=p.comps[key]
  return layer(p,'comp',start,{compId:key,name:c.title,w:c.width,h:c.height,three:false,
    end:start+Math.ceil(c.frames/c.fps*p.fps-1e-7)})
}
export function childFrame(p,l,f,continuous=false){
  const c=p.comps[l.compId]
  const time=sourceTime(p,l,f)*c.fps
  if(!continuous&&!retimed(l))return Math.floor(time+1e-7)
  return Math.abs(time-Math.round(time))<1e-7?Math.round(time):time
}
export function related(p,ids){
  const set=new Set(ids)
  let changed=true
  while(changed){
    changed=false
    for(const l of p.layers)for(const k of [l.parent,l.target,l.lightTarget,l.reactSource,...connections(l),...matteRefs(l)]){
      if(k&&set.has(k)!==set.has(l.id)){
        set.add(l.id);set.add(k);changed=true
      }
    }
  }
  return p.layers.filter(l=>set.has(l.id)).map(l=>l.id)
}
export const canLeave=l=>visual(l)&&!l.pathFollow&&!l.links?.length&&l.type!=='model'&&!(l.type==='particles'&&l.three)&&l.physics!=='layer'&&l.reactive==='none'&&!l.musicDrive
export function compSize(p,a,leave){
  if(leave&&['video','image','comp'].includes(a.type)){
    // Preserve source resolution when a large image is scaled down in its parent.
    const w=Math.max(1,a.w),h=Math.max(1,a.h),k=Math.min(1,MAX_EDGE/w,MAX_EDGE/h,Math.sqrt(MAX_PIXELS/(w*h)))
    return {width:Math.max(1,Math.floor(w*k)),height:Math.max(1,Math.floor(h*k))}
  }
  return {width:p.width,height:p.height}
}
export function precompose(p,ids,{name,trim=true,leave=false,frame=0,width,height}){
  const selected=new Set(ids),inside=p.layers.filter(l=>selected.has(l.id))
  if(!inside.length||inside.some(l=>l.locked))throw Error('请选择未锁定的图层')
  if(leave&&(inside.length!==1||!canLeave(inside[0])))throw Error('此选择不支持保留外层属性')
  const first=p.layers.indexOf(inside[0]),start=trim?clamp(Math.min(...inside.map(l=>l.start)),0,p.frames-1):0
  const end=trim?clamp(Math.max(...inside.map(l=>l.end)),start+1,p.frames):p.frames
  const key=id(),{assets,comps,layers,...settings}=p
  const child={...settings,title:name,frames:end-start,layers:inside,beatOffset:p.beatOffset-start,
    markers:p.markers}
  if(p.rhythms){
    child.rhythms={}
    for(const s of Object.values(p.rhythms)){
      const keep=selected.has(s.anchor)
      child.rhythms[s.id]={...s,anchor:keep?s.anchor:'',start:sheetStart(p,s)-start/p.fps,
        origin:keep?(inside.find(l=>l.id===s.anchor).origin-start)/p.fps:0}
    }
    pruneSheets(child)
  }
  transformMarkers(child,f=>f>=start&&f<end?f-start:null)
  const base=compSize(p,inside[0],leave)
  width??=base.width;height??=base.height
  const error=sizeError(width,height)
  if(error)throw Error(error)
  if(leave)Object.assign(child,{width,height})
  p.comps??={};p.comps[key]=child
  const wrapper=compLayer(p,key,start)
  // Keep the parent marks associated with the new nested audio path.
  // Markers copied into the child still refer to its local layer IDs.
  if(p.beatTracks)p.beatTracks=p.beatTracks.map(t=>selected.has(t.id.split('/')[0])?
    {...t,id:wrapper.id+'/'+t.id}:t)
  wrapper.motionBlur=inside.some(l=>l.motionBlur===true)
  if(leave){
    const a=inside[0],base=layer(p,a.type)
    const props=['x','y','z','rx','ry','rz','scale','scaleX','scaleY','scaleLink','stretch','opacity','ax','ay','three','parent','bind','blend','matteSource','matteMode','matteExt','matteAutoHidden',...Object.keys(matteDefaults),'hidden',
      'mask','maskX','maskY','maskW','maskH','feather','maskInvert','masks','fx','motionBlur']
    const plateFx=a.fx.filter(f=>videoFx(f.type))
    a.fx=a.fx.filter(f=>!videoFx(f.type))
    const prefixes=[...a.masks,...a.fx].map(m=>m.id+'_')
    const transfer=k=>props.includes(k)||prefixes.some(prefix=>k.startsWith(prefix))
    for(const k of Object.keys(a))if(transfer(k)){
      wrapper[k]=a[k]
      if(k in base)a[k]=base[k];else delete a[k]
    }
    for(const k of Object.keys(a.k))if(k==='position'||transfer(k)){
      wrapper.k[k]=a.k[k];delete a.k[k]
    }
    for(const k of Object.keys(a.expr||{}))if(k==='position'||transfer(k)){
      wrapper.expr[k]=a.expr[k];delete a.expr[k]
      if(a.exprDisabled?.[k]){(wrapper.exprDisabled??={})[k]=true;delete a.exprDisabled[k]}
    }
    a.fx=plateFx
    a.x=child.width/2;a.y=child.height/2
    a.three=false;a.blend='normal';a.hidden=false;a.opacity=100
    // Keep the old layer ID outside, so all its dependents still follow it.
    const innerId=wrapper.id;wrapper.id=a.id;a.id=innerId
    if(a.reactSource&&!inside.some(b=>b.id===a.reactSource))a.reactSource=''
  }else{
    for(const a of p.layers){
      const crossed=k=>k&&selected.has(a.id)!==selected.has(k)
      if(crossed(a.parent))setParent(p,a,'',frame)
      reconnect32(a,id=>crossed(id)?'':id)
      if(crossed(a.target))a.target=''
      if(crossed(a.lightTarget))a.lightTarget=''
      if(crossed(a.reactSource))a.reactSource=''
      filterMattes(a,k=>!crossed(k))
    }
  }
  if(!leave)reframeProject(child,width,height)
  wrapper.w=width;wrapper.h=height
  p.layers=layers.filter(l=>!inside.includes(l))
  p.layers.splice(first,0,wrapper)
  pruneSheets(p)
  for(const s of Object.values(p.rhythms||{}))if(selected.has(s.anchor)){
    const src=inside.find(l=>l.id===s.anchor)
    if(src)s.start+=src.origin/p.fps-s.origin
    s.origin=wrapper.origin/p.fps;s.anchor=wrapper.id;s.track=wrapper.id+'/'+s.track
  }
  const entry=cutAt(child.cameraCuts,start)
  cleanCuts(child,f=>f===entry?.f?0:f-start)
  cleanCuts(p)
  releaseMattes(p);releaseMattes(child)
  for(const a of inside)shiftLayer(a,-start)
  return wrapper
}

// Physical media have a unique playback element per path through the graph.
// Layer origin maps to parent time independently of the visible trim window.
// A hidden video (or a precomp containing video) may still feed a track
// matte. Decode its pixels, but never add its soundtrack to the mix.
function playbackLayers(c){
  if(!c.layers.some(l=>l.matteSource&&l.matteEnabled!==false))return c.layers
  const refs=new Set(c.layers.filter(l=>!l.hidden&&l.matteSource).flatMap(l=>activeMattes(l).map(q=>q.id)))
  const byId=new Map(c.layers.map(l=>[l.id,l]))
  for(const id of refs){
    const l=byId.get(id)
    for(const m of activeMattes(l))refs.add(m.id)
  }
  return c.layers.map(l=>l.hidden&&refs.has(l.id)?{...l,hidden:false,muted:true,matteOnly:true}:l)
}
// Sound, waveform analysis and encoder plans use mediaTracks on the live
// clock. Only decoders take pictureTracks, including nested comp instances.
export const hasCadence=p=>p.layers.some(cadenceOf)||Object.values(p.comps||{}).some(c=>c.layers.some(cadenceOf))
export const pictureTracks=(p,f,continuous=false,omit)=>mediaTracks(p,f,continuous,false,hasCadence(p),omit)
export function mediaTracks(p,frame,continuous=false,includeLayers=false,picture=false,omit=null){
  if(!picture&&!p.layers.some(l=>l.type==='comp')){
    const layers=playbackLayers(p)
    return includeLayers?layers:layers.filter(l=>l.asset)
  }
  const tracks=[]
  function visit(c,prefix,offset,low,high,gain,muted,local,active,warped=false,held=false,mayHold=false){
    const view={...c,assets:p.assets,comps:p.comps}
    const clocks=picture&&local!=null?pictureClocks(view,local):null
    for(const l of playbackLayers(c)){
      if(picture&&l.type==='adjust'&&!l.hidden&&cadenceOf(l))mayHold=true
      if(l.hidden||(!includeLayers&&!l.asset&&l.type!=='comp'))continue
      const at=f=>offset+f/c.fps
      const a=warped?low:Math.max(at(l.start),low),b=warped?high:Math.min(at(l.end),high)
      if(b-a<1e-9)continue
      const shown=active&&local>=l.start&&local<l.end
      const clock=clocks?.get(l.id),time=clock?.picture??local,stepped=held||!!clock
      const detached=picture&&(mayHold||!!cadenceOf(l))
      if(l.type==='comp'){
        const child=p.comps[l.compId],start=at(l.origin)-l.source
        const bend=warped||retimed(l)
        if(omit&&!bend&&shown&&omit(p,l.compId,childFrame(view,l,time,continuous)))continue
        visit(child,prefix+l.id+'/',start,bend?a:Math.max(a,start),bend?b:Math.min(b,start+child.frames/child.fps),gain*l.volume/100,muted||l.muted,time==null?null:childFrame(view,l,time,continuous||retimed(l)),shown,bend,stepped,detached)
      }else{
        const unit=t=>Math.round(t*p.fps*1e7)/1e7
        const sample=time!=null&&['video','audio'].includes(l.type)?{sampleFrame:unit(at(time)),sampleLocalFrame:time,sampleActive:shown,sampleSeconds:sourceTime(view,l,time)}:{}
        // A still inside a reversed, stretched or frozen precomp has the
        // child's local lifetime, not the whole warped parent interval.
        if(l.type==='image'&&time!=null)sample.sampleActive=shown
        if(detached&&l.type==='video')sample._detached=true
        if(stepped){
          sample._stepped=true
          sample.sampleEffectFrame=clock?.pose??local
        }
        if(warped)sample.pathRetime=true
        tracks.push({...l,...sample,id:prefix+l.id,origin:unit(at(l.origin)),start:unit(at(l.start)),end:unit(at(l.end)),
          playIn:unit(a),playOut:unit(b),muted:muted||l.muted,volume:gain*l.volume})
      }
    }
  }
  visit(p,'',0,0,p.frames/p.fps,1,false,frame,true)
  return tracks
}
export const playingAt=(l,f)=>l.sampleActive??(!l.hidden&&(l.playIn??l.start)<=f&&f<(l.playOut??l.end))
