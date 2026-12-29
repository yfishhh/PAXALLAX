export function horizon(p,head,start,end,loop,seconds,budget,cost,includeEmpty=false,slots){
  if(!seconds||end<=start||!includeEmpty&&!p.layers.length||cost<1)return null
  const a=Math.max(start,0),b=Math.min(end,p.frames)
  // When the cursor is parked outside the work area, warm its start.
  const cursor=head>=a&&head<b?head:a
  const capacity=(slots??Math.floor(budget/cost*.85))-1
  const n=Math.min(capacity,seconds<0?b-a:Math.ceil(seconds*p.fps),loop?b-a-1:b-cursor-1)
  if(n<0)return null
  return {doc:p,head:cursor,a,b,n,include:cursor!==head}
}
export function nextCold(h,ready,contiguous){
  if(!h)return
  const {head,a,b,n}=h
  // Skip whole GPU-complete runs. Checking the pending queue separately
  // keeps an unsignalled fence from becoming a blue, playable frame.
  for(let i=h.include?0:1;i<=n;){
    const f=a+(head-a+i)%(b-a)
    const done=contiguous?.(f,n-i+1)||0
    if(done>0){i+=done;continue}
    if(!ready(f))return f
    i++
  }
}

// Only share images if all time-dependent inputs can be excluded. Cuts
// separate holds even when the current layers happen to have equal bounds.
const fixedTypes=new Set(['shape','text','image','null','camera','adjust'])
export function holdCuts(p){
  const cuts=new Set([0,p.frames])
  for(const c of p.cameraCuts||[])if(c.f>0&&c.f<p.frames)cuts.add(c.f)
  for(const l of p.layers){
    if(l.type==='audio')continue
    // Procedural movement continues without any authored keyframes. A
    // control can animate the shake even when the base amplitude is zero.
    if(l.type==='camera'&&(l.handheld||l.breathing||l.shakeAmount||l.links?.length))return null
    if(l.grade?.enabled!==false&&l.grade?.grain>0)return null
    if(!fixedTypes.has(l.type)||l.board||l.depthMap&&Object.keys(l.depthMap.keys).length||l.surfaceTrack||l.planePin?.enabled===true||l.fx?.some(fx=>fx.enabled!==false))return null
    if(l.type==='image'&&!/\.(jpe?g|bmp|png)$/i.test(p.assets?.find(a=>a.id===l.asset)?.name||''))return null
    if(l.type==='text'&&(l.anim!=='none'||l.out!=='none'))return null
    if(l.puppet||l.musicDrive||l.reactive&&l.reactive!=='none'||l.physics&&l.physics!=='off')return null
    if(Object.values(l.k||{}).some(keys=>keys?.length>1)||Object.values(l.expr||{}).some(Boolean))return null
    if(l.start>0)cuts.add(l.start)
    if(l.end>0&&l.end<p.frames)cuts.add(l.end)
  }
  return [...cuts].sort((a,b)=>a-b)
}
export function holdAt(cuts,f){
  if(!cuts)return null
  let i=0,j=cuts.length-1
  while(j-i>1){
    const m=(i+j)>>1
    if(cuts[m]>f)j=m
    else i=m
  }
  return [cuts[i],cuts[j]]
}

// Pin the beginning of a render sweep to its first uncommitted frame.
// Only advance it over *completed* frames. Slow decoders and a fast clock
// may be hundreds of frames apart; a late tick must never discard a hole.
export function orderedHorizon(h,previous,loop,ready){
  if(!h)return null
  const {a,b,head}=h
  let from=previous
  if(from==null||from<a||from>=b||!loop&&from>head)from=head
  const distance=(head-from+b-a)%(b-a)
  const done=distance?ready(from,distance):0
  const next=done>=distance?head:a+(from-a+done)%(b-a)
  return {...h,head:next,include:true}
}

