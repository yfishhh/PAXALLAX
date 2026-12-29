import {get,patch,pause,selected,seek,update,toast} from './state.mjs'
import {id,live} from './project.mjs'
import {sourceOf} from './media.mjs'
import {canPuppet,maxPins} from './puppet.mjs'
import {joints,figureBounds,layoutPoints,installFigure,alignFigure,applyControls} from './figure.mjs'
import {figureFit} from './figure-fit.mjs'

export function characterTool(layerId){
  const s=get(),l=s.p.layers.find(a=>a.id===layerId)
  if(!canPuppet(l)||l.locked)return
  pause()
  patch({selected:layerId,tool:'puppet',figure:true,figBind:!l.puppet?.actor,figJoint:'rHand',figBox:'',
    figLabels:false,figMirror:false,layerMenu:null,inspect:'属性',pathView:false,focus:false,
    keySel:null,keySelection:[],view:'camera',viewLayout:'1',graph:null,showHandles:true,
    figSavedView:{view:s.view,viewLayout:s.viewLayout,views:s.views,activeSlot:s.activeSlot,showHandles:s.showHandles}})
  if(!live(l,s.frame)&&!l.hidden)seek(l.start)
  if(l.hidden)toast('请先显示图层，再布置关节')
}
export function leaveFigure(){
  const s=get()
  patch({...s.figSavedView,tool:'select',figure:false,figBox:'',figBind:false,figSavedView:null})
}
export const isBinding=s=>s.tool==='puppet'&&s.figure&&(s.figBind||!!s.figBox)&&!s.playing&&!s.ramBuilding&&!s.review
export const roleAt=(l,s)=>l.puppet?.actor?.ids[s.figJoint]?s.figJoint:'rHand'
export function setupFigure(kind,box){
  pause()
  const l=selected(),s=get(),rig=l?.puppet
  if(!canPuppet(l)||l.locked||!s.figure||!live(l,s.frame))return toast('请先显示图层，再布置关节')
  if(!rig?.actor&&(rig?.pins.length||0)+joints(kind).length>maxPins)return toast('剩余控制钉不足，请先移除部分自由钉')
  const alpha=!box&&figureFit(l,kind,sourceOf(l))
  const points=alpha||layoutPoints(kind,box||figureBounds(l))
  const ok=update(t=>t.puppet?.actor?alignFigure(t,points):installFigure(t,kind,points,()=> 'pp'+id()),
    '',{figBind:true,figBox:'',figJoint:'rHand',graph:null,keySel:null})
  if(!ok)return toast('无法布置关节')
  if(alpha)toast('已按透明轮廓初排，请将关节对齐人物')
  else if(!box)toast('已按图层尺寸初排，也可框定人物')
}
export function writePose(values,mode='auto',group=''){
  const s=get(),l=selected()
  if(!l||!l.puppet?.actor||l.locked)return
  if(!live(l,s.frame))return toast('请先把播放头移到图层范围内')
  pause()
  return update(t=>applyControls(t,values,s.frame,mode),group,{keySel:null,figBox:''})
}
export const dragMode=s=>s.pinKeys!==false||s.auto?'auto':'base'
