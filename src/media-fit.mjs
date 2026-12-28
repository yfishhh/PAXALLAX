import {sceneAt,setValue,isSplitScale,ensureSplitScale,value} from './project.mjs'
import {round,localFromScreen,pos} from './math.mjs'
import {centerLayer} from './transform.mjs'

export const canFrame=l=>['video','image','comp'].includes(l?.type)
function scaleToView(p,l,frame,mode,amp){
  const sc=sceneAt(p,frame,amp),t=sc.map.get(l.id),{mat,zoom}=sc.info(t)
  const sx=t.scale*t.scaleX/10000,sy=t.scale*t.scaleY/10000
  const halfW=t.w/2,halfH=t.h/2
  if(!(halfW>0&&halfH>0&&sx>0&&sy>0))throw Error('素材尺寸或缩放无效，请先检查图层属性')
  const m=mat.slice()
  // Derive the plane at 100%, keeping the current parent, camera and orientation.
  for(let i=0;i<3;i++){m[i]/=sx;m[i+4]/=sy}
  m[12]=m[13]=0
  const depth=m[14]<1?zoom:m[14]
  m[14]=depth
  let factor=0
  for(const a of [-1,1])for(const b of [-1,1]){
    if(mode==='cover'){
      // All four composition corners must be within the projected layer, even after rotation.
      const [x,y]=localFromScreen(m,p,zoom,(1+a)*p.width/2,(1+b)*p.height/2)
      if(pos(m,x,y)[2]<=.5)throw Error('当前透视角度无法覆盖整个画面，请减小倾斜角度')
      factor=Math.max(factor,Math.abs(x)/halfW,Math.abs(y)/halfH)
    }else{
      const [x,y,z]=pos(m,a*halfW,b*halfH,0,0)
      const size=Math.max(mode==='height'?0:2*Math.abs(x)/p.width,mode==='width'?0:2*Math.abs(y)/p.height)
      factor=Math.max(factor,(size*zoom-z)/depth)
    }
  }
  return {ratio:mode==='cover'?factor:1/factor,depth}
}
export function frameMedia(p,l,mode,frame,auto=false,amp){
  if(!canFrame(l)||l.locked)return false
  // Mirror the image itself. Children, timing and scale animation are independent.
  if(mode==='mirrorX'||mode==='mirrorY'){l[mode]=!l[mode];return true}
  if(l.planePin&&l.planePin.enabled!==false)throw Error('请先在属性里暂停平面贴合，再调整画面大小')
  const assertFree=keys=>{
    if(keys.some(k=>l.expr?.[k]&&!l.exprDisabled?.[k]))throw Error('当前变换由表达式控制，请先暂停相应表达式')
  }
  if(['cw','ccw'].includes(mode)){
    assertFree(['rz'])
    setValue(l,'rz',frame,value(l,'rz',frame)+(mode==='cw'?90:-90),auto)
    return true
  }
  assertFree(['position','x','y','z'])
  let depth
  if(mode!=='center'){
    if(!['contain','cover','width','height','native','stretch'].includes(mode))return false
    assertFree(['scale','scaleX','scaleY','stretch'])
    const set=(k,v,arm=auto)=>{if(Math.abs(value(l,k,frame)-v)>1e-8)setValue(l,k,frame,v,arm)}
    set('stretch',100,false)
    const stretch=mode==='stretch'
    const {ratio,depth:previousDepth}=mode==='native'?{ratio:1}:stretch?{ratio:p.width/l.w}:scaleToView(p,l,frame,mode,amp)
    depth=previousDepth
    const sx=round(ratio*100,6),sy=stretch?round(100*p.height/l.h,6):sx
    if(![sx,sy].every(n=>Number.isFinite(n)&&n>=.001&&n<=100000))throw Error('缩放幅度过大，请检查摄像机或图层角度')
    // Keep a linked scale animation on its original track. Do not create
    // separate X/Y tracks for a proportional fit.
    if(stretch||isSplitScale(l)){
      if(stretch&&!isSplitScale(l))ensureSplitScale(l)
      set('scale',100,false);set('scaleX',sx);set('scaleY',sy)
    }else set('scale',sx)
    l.scaleLink=!stretch
  }
  centerLayer(p,l,frame,auto,false,amp,depth)
  return true
}
