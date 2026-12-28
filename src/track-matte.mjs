export const matteModes={
  alpha:'Alpha 遮罩',alphaInvert:'Alpha 反转遮罩',luma:'亮度遮罩',lumaInvert:'亮度反转遮罩',
  red:'红色通道',redInvert:'红色通道反转',green:'绿色通道',greenInvert:'绿色通道反转',blue:'蓝色通道',blueInvert:'蓝色通道反转'
}
export const matteOps={add:'并集',subtract:'扣除',intersect:'交集',difference:'排除'}
export const matteNames={matteBlack:'遮罩黑场',matteWhite:'遮罩白场',matteBlur:'遮罩柔化',matteMix:'遮罩强度'}
export const matteDefaults={matteBlack:0,matteWhite:100,matteBlur:0,matteMix:100,matteEnabled:true}
export const matteRefs=l=>l.matteSource?[l.matteSource,...(l.matteExt||[]).map(q=>q.id)]:[]
export function activeMattes(l){
  if(!l?.matteSource||l.matteEnabled===false)return []
  return [{id:l.matteSource,mode:l.matteMode||'alpha',op:'add',strength:100},...(l.matteExt||[]).filter(x=>x.enabled!==false)]
}
export function validateMattes(p,map=new Map(p.layers.map(l=>[l.id,l]))){
  const trail=new Set(),memo=new Map()
  function check(id){
    if(trail.has(id))throw Error('遮罩不能循环引用，请换一个来源图层')
    if(memo.has(id))return memo.get(id)
    if(trail.size>7)throw Error('遮罩连续嵌套最多 7 层，可以先做预合成')
    const l=map.get(id)
    if(!l?.matteSource)return {depth:0,count:0}
    const ids=matteRefs(l)
    if(new Set(ids).size!==ids.length)throw Error('此图层已是当前遮罩来源')
    if(ids.length>8)throw Error('每组最多使用 8 个遮罩来源')
    let depth=0,count=0
    trail.add(id)
    for(const ref of ids){
      const info=check(ref)
      depth=Math.max(depth,info.depth+1);count+=info.count+1
    }
    trail.delete(id)
    if(depth>7||count>64)throw Error('遮罩嵌套过多，可以把部分层先做预合成')
    const result={depth,count};memo.set(id,result)
    return result
  }
  for(const l of p.layers)if(l.matteSource)check(l.id)
}
export function filterMattes(l,keep){
  if(!l.matteSource)return
  if(l.matteExt)l.matteExt=l.matteExt.filter(q=>keep(q.id))
  if(keep(l.matteSource))return
  const next=l.matteExt?.shift()
  l.matteSource=next?.id||''
  if(next)l.matteMode=next.mode
}
export function releaseMattes(p){
  const used=new Set(p.layers.flatMap(matteRefs))
  for(const l of p.layers)if(l.matteAutoHidden&&!used.has(l.id)){
    l.hidden=false;delete l.matteAutoHidden
  }
}
export function editMatte(p,target,source,mode,more=false){
  if(source!==undefined){
    const from=p.layers.find(l=>l.id===source)
    if(source&&(!from||['null','light','audio','camera','adjust'].includes(from.type)))throw Error('请选择可见内容作为遮罩来源')
    if(more&&target.matteSource){
      ;(target.matteExt??=[]).push({id:source,mode:mode||'alpha',enabled:true,op:'subtract',strength:100})
    }else{
      target.matteSource=source
      if(!source)target.matteExt=[]
    }
    target.matteEnabled=true
    validateMattes(p)
    if(from&&!from.hidden){from.hidden=true;from.matteAutoHidden=true}
    releaseMattes(p)
  }
  if(mode&&!more)target.matteMode=mode
}
export function restoreMatte(l,p,visual,byId=null){
  l.matteSource??='';l.matteMode??='alpha'
  const invalid=()=>{throw Error('轨道遮罩参数有误')}
  if(typeof l.matteSource!=='string'||!Object.hasOwn(matteModes,l.matteMode))invalid()
  for(const [k,v] of Object.entries(matteDefaults)){
    l[k]??=v
    if(typeof v==='number'&&!Number.isFinite(l[k])||typeof v==='boolean'&&typeof l[k]!=='boolean')invalid()
  }
  if(l.matteExt!=null&&(!Array.isArray(l.matteExt)||l.matteExt.some(m=>!m||typeof m.id!=='string'||!Object.hasOwn(matteModes,m.mode)||!Object.hasOwn(matteOps,m.op)||!Number.isFinite(m.strength))))invalid()
  if(!l.matteSource){if(l.matteExt)l.matteExt=[];return}
  filterMattes(l,id=>{
    const source=byId?byId.get(id):p.layers.find(a=>a.id===id)
    return id!==l.id&&source&&visual(source)&&(visual(l)||l.type==='adjust')
  })
}
