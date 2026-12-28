import {mul,inverse,pos,translate,round} from './math.mjs'
import {setValue} from './keyframes.mjs'
export const anchorNames=['左上','上中','右上','左中','居中','右中','左下','下中','右下']
export function gridPivot(index,box){
  const u=(index%3)*.5,v=Math.floor(index/3)*.5
  const left=box.min?.[0]??-box.w*.5,top=box.min?.[1]??-box.h*.5
  const right=box.max?.[0]??box.w*.5,bottom=box.max?.[1]??box.h*.5
  return [round(left+(right-left)*u,7),round(top+(bottom-top)*v,7)]
}
export function targetPoint(owner,target){
  const t=owner?.targetPivot
  return t?.id===target&&Number.isFinite(t.x)&&Number.isFinite(t.y)?[t.x,t.y,0]:[0,0,0]
}
export function offsetPivot(p,layer,scene,xy,frame,auto=false,keep=true){
  const l=scene.map.get(layer.id)
  const [x,y]=xy,dx=x-l.ax,dy=y-l.ay
  if(![dx,dy].every(Number.isFinite))throw Error('当前图层的尺寸无效')
  if(Math.abs(dx)+Math.abs(dy)<1e-7)return false
  const expr=k=>l.expr?.[k]&&!l.exprDisabled?.[k]
  if(expr('ax')||expr('ay'))throw Error('请先暂停「'+l.name+'」的锚点表达式')
  // Shift existing animation as a whole when auto-key is off. Bezier
  // handles are relative to each key and need no changes for translation.
  for(const [i,k] of ['ax','ay'].entries()){
    const d=xy[i]-l[k]
    if(auto)setValue(layer,k,frame,xy[i],true)
    else{
      layer[k]=round(layer[k]+d,7)
      for(const key of layer.k[k]||[])key.v=round(key.v+d,7)
    }
  }
  if(keep){
    const local=mul(inverse(scene.parentMatrix(l)),scene.world(l.id))
    const delta=pos(local,dx,dy,0,0)
    if(expr('position'))layer.bind=mul(layer.bind,translate(...delta))
    else if(auto)setValue(layer,'position',frame,delta.map((v,i)=>round(l['xyz'[i]]+v,7)),true)
    else{
      for(const [i,d] of delta.entries())layer['xyz'[i]]=round(layer['xyz'[i]]+d,7)
      for(const k of layer.k.position||[])k.v=k.v.map((v,i)=>round(v+delta[i],7))
    }
    for(const child of p.layers){
      if(child.parent===l.id)child.bind=mul(translate(-dx,-dy,0),child.bind)
      if(child.target===l.id||child.lightTarget===l.id){
        const [a,b]=targetPoint(child,l.id)
        child.targetPivot={id:l.id,x:a-dx,y:b-dy}
      }
    }
  }
  return true
}
