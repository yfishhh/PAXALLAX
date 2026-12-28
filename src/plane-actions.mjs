import {get,edit,applyMotionTrack2D,patch,toast} from './state.mjs'
import {layer,sceneAt,textLayerName} from './project.mjs'
import {buildPointTrack} from './tracking.mjs'
import {dimensions} from './sources.mjs'
import {I3,warp,mm,inv3} from './vision.mjs'
import {applyH,compactTake,matrixOfFrame,quadMap,solvePins,stabilizeMap,validatePlanePin} from './plane-geometry.mjs'

export const canPin=l=>!l.locked&&!l.three&&['image','video','shape','comp','text'].includes(l.type)
export function aspectMap(take,host,p,keep){
  const {w,h}=dimensions(host),q=take.surface
  const length=(a,b)=>Math.hypot((q[a][0]-q[b][0])*p.width,(q[a][1]-q[b][1])*p.height)
  const k=(length(0,1)+length(3,2))/Math.max(.001,length(1,2)+length(0,3))
  const x=keep?Math.min(1,w/h/k):1,y=keep?Math.min(1,h/w*k):1
  return mm(quadMap(q),[x,0,(1-x)/2,0,y,(1-y)/2,0,0,1])
}
export function newPlaneText(p,take,text){
  const name=text.trim()||'跟踪文字'
  return layer(p,'text',take.start,{end:take.end+1,name:textLayerName(name),text:name,
    anim:'none',out:'none',three:false,size:Math.round(Math.min(180,Math.max(45,p.height*.115))),fill:'#ffffff'})
}
export function planarPointKeys(p,take){
  const poses=solvePins(take),base=quadMap(take.surface),points=[[],[]],frames=[]
  for(const [i,h] of poses.entries()){
    const m=mm(h,base),[cx,cy]=warp(m,.5,.5),a=warp(m,.28,.5),b=warp(m,.72,.5)
    for(const j of [0,1]){
      const k=j?1:-1
      points[j].push({x:p.width*(cx+k*(b[0]-a[0])*.5),y:p.height*(cy+k*(b[1]-a[1])*.5)})
    }
    frames.push(take.start+i)
  }
  return buildPointTrack({points:points[0]},{points:points[1]},frames,null,p,{refIndex:take.ref-take.start})
}
export function applyPlane(source,take,options){
  const {p}=get(),{kind,bindId,keep=true,amount=100,zoom=100,text}=options
  if(kind==='null'){
    const result=applyMotionTrack2D(planarPointKeys(p,take),source.id)
    if(result)patch({modal:null,modeling:false,modelScene:false,modelReturn:null,focus:false,view:'camera',graph:null,frame:take.ref})
    return result
  }
  const mode=kind==='text'?'fit':kind
  const host=kind==='text'?newPlaneText(p,take,text):kind==='stabilize'?source:p.layers.find(a=>a.id===bindId)
  if(!host||!canPin(host))throw Error('请选择已解锁的二维画面图层')
  if(kind!=='stabilize'&&host.id===source.id)throw Error('请选另一图层作为贴合目标')
  if(mode==='stabilize'&&solvePins(take).some(h=>!stabilizeMap(h,amount,zoom)))throw Error('部分帧的透视量过大，请降低稳定强度，或校正失锁帧')
  let base=I3()
  if(mode==='fit'){
    const plain={...host,planePin:null}
    const scene=sceneAt({...p,layers:[plain,...p.layers.filter(l=>l.id!==host.id)]},take.ref)
    const l=scene.map.get(host.id),{w,h}=dimensions(l)
    const original=matrixOfFrame(scene.info(l),w,h,p)
    const inv=original&&inv3(original)
    if(!inv)throw Error('贴合目标在参考帧的面积太小，请先检查缩放或锚点')
    base=mm(aspectMap(take,l,p,keep),inv)
  }
  const pin={mode,enabled:true,base,source:source.id,offset:take.start-host.origin,fps:p.fps,
    take:compactTake(take),amount,zoom,keep}
  validatePlanePin({...host,planePin:pin})
  const ok=edit(next=>{
    if(kind==='text')next.layers.unshift(host)
    const target=next.layers.find(l=>l.id===host.id)
    if(!target||target.locked)return false
    target.planePin=pin
    if(kind!=='stabilize'){
      const i=next.layers.indexOf(target),j=next.layers.findIndex(l=>l.id===source.id)
      if(j>=0&&i>j){next.layers.splice(i,1);next.layers.splice(j,0,target)}
    }
  },'',{selected:host.id,layerIds:[host.id],layerAnchor:host.id,inspect:'属性',keySel:null,menu:null,modal:null,
    modeling:false,modelScene:false,modelReturn:null,view:'camera',focus:false,frame:take.ref,graph:null})
  if(ok)toast((mode==='stabilize'?'已锁定平面':'已应用平面跟踪')+' · '+take.rows.length+' 帧，可在属性中继续调整')
  return ok
}
export function changeSurface(take,surface){
  // Preserve manual corrections in plate coordinates when moving the decal.
  const pins=take.pins.map(a=>{
    const old=quadMap(a.quad),base=inv3(quadMap(take.surface))
    return {...a,quad:applyH(mm(old,base),surface)}
  })
  return {...take,pins,surface}
}
