// Compound 2D pin or character positions share a timestamp and easing.
// Color uses a three-channel track so interpolation happens in RGB.
const detail=/^((?:gc|pp)[a-z0-9]{4,30}_(pos|tint))([xyz])?$/
export function detailTrack(k){
  return typeof k==='string'&&(k.startsWith('gc')||k.startsWith('pp'))?detail.exec(k):null
}
export const detailSize=k=>detailTrack(k)?.[2]==='pos'?2:3
export const channelNames=k=>detailTrack(k)?.[2]==='tint'?'RGB':'XYZ'
export function checkDetail(l,token,fields){
  for(const field of fields){
    const k=token+'_'+field,v=l[k]
    if(v==null)continue
    const track=detailTrack(k)
    if(track?(!Array.isArray(v)||v.length!==detailSize(k)||!v.every(Number.isFinite)):!Number.isFinite(v))throw Error('局部动画参数有误，请恢复上一个工程版本')
  }
}
export function removeDetail(l,token,fields){
  for(const field of fields){
    const prop=token+'_'+field
    delete l[prop];delete l.k[prop]
    if(l.expr)delete l.expr[prop]
    if(l.exprDisabled)delete l.exprDisabled[prop]
  }
}
