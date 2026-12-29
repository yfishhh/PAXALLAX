import {beatIndex,nearbyMarkers,movePoint} from './beat-marks.mjs'
import {shiftLayer} from './project.mjs'

// Links store the marker frame on the key, keeping interpolation data,
// tangents, axis values and intentional offsets on the original key.
const signature=r=>JSON.stringify([r.id,r.prop,r.f])
const problem=error=>({error})
const hit='这次移动会让同一轨道的关键帧重合，请换一个标记或保留偏移。'
const bound='移动后会超出时间范围，请换一个标记。'
const locked='有联动图层被锁定，请先解锁。'
export function targetMarks(p,filter='all'){
  if(filter==='all')return p.markers
  const index=beatIndex(p)
  return p.markers.filter(f=>filter==='hand'?!index?.has(f):index?.get(f)==='accent')
}
export function closest(list,f){
  const [a,b]=nearbyMarkers(list,f)
  return b==null||f-a<=b-f?a:b
}
function keyChanges(track,keys,changes){
  if(!keys.length)return
  const frames=new Set()
  for(const k of track){
    const dest=changes.get(k)?.to??k.f
    if(frames.has(dest))return hit
    frames.add(dest)
  }
}
function commit(changes,tracks){
  for(const [k,{to,beat}] of changes){
    k.f=to
    if(beat==null)delete k.beat
    else k.beat=beat
  }
  for(const track of tracks)track.sort((a,b)=>a.f-b.f)
}
export function linkKeys(p,refs,{mode='snap',filter='all',from=0,step=1}={}){
  const list=targetMarks(p,filter).filter(f=>f>=0&&f<p.frames&&(mode!=='sequence'||f>=from))
  if(mode!=='off'&&!list.length)return problem('没有可用的标记，请先打点或运行自动踩点。')
  if(!refs?.length)return problem('请先框选要关联的关键帧。')
  const byId=new Map()
  for(const r of refs){
    if(!byId.has(r.id))byId.set(r.id,new Map())
    const groups=byId.get(r.id)
    if(!groups.has(r.prop))groups.set(r.prop,new Set())
    groups.get(r.prop).add(r.f)
  }
  const order=new Map([...new Set(refs.map(r=>r.f))].sort((a,b)=>a-b).map((f,i)=>[f,i*step]))
  const tracks=[],changes=new Map(),mapped=new Map()
  for(const l of p.layers){
    const groups=byId.get(l.id)
    if(!groups)continue
    if(l.locked)return problem(locked)
    for(const [prop,frames] of groups){
      const keys=l.k[prop]||[]
      const chosen=keys.filter(k=>frames.has(k.f))
      if(!chosen.length)continue
      for(const k of chosen){
        const beat=mode==='off'?null:mode==='sequence'?list[order.get(k.f)]:closest(list,k.f)
        if(beat==null&&mode!=='off')return problem('后面的标记不够，请把播放头往前移或缩小间隔。')
        const to=mode==='offset'||mode==='off'?k.f:beat
        if(to!==k.f&&(to<l.start||to>=l.end))return problem('标记落在图层时长以外，请改用保留偏移。')
        changes.set(k,{to,beat})
        mapped.set(signature({id:l.id,prop,f:k.f}),to)
      }
      const error=keyChanges(keys,chosen,changes)
      if(error)return problem(error)
      tracks.push(keys)
    }
  }
  if(!changes.size)return problem('找不到选中的关键帧。')
  commit(changes,tracks)
  p.linkedBeats=true
  return {count:changes.size,refs:refs.map(r=>({...r,f:mapped.get(signature(r))??r.f}))}
}
export function followBeat(p,f,to){
  if(!p.linkedBeats)return {moved:movePoint(p,f,to)}
  if(to===f||p.markers.includes(to)||!p.markers.includes(f)||!Number.isInteger(to)||to<0||to>=p.frames)return {moved:false}
  const delta=to-f,shifts=[],tracks=[],changes=new Map(),movedKeys=new Map()
  for(const l of p.layers){
    const shift=l.cueBeat===f
    if(shift){
      if(l.locked)return problem(locked)
      if(l.start+delta<0||l.start+delta>=p.frames||l.end+delta>2160000)return problem(bound)
      shifts.push(l)
    }
    for(const [prop,track] of Object.entries(l.k)){
      const moved=[]
      for(const k of track){
        if(k.beat!==f&&!shift)continue
        if(l.locked)return problem(locked)
        const dest=k.f+delta
        if(!shift&&k.f>=l.start&&k.f<l.end&&(dest<l.start||dest>=l.end||dest>=p.frames))return problem(bound)
        moved.push(k)
        changes.set(k,{to:dest,beat:k.beat===f?to:k.beat})
        movedKeys.set(signature({id:l.id,prop,f:k.f}),dest)
      }
      if(!moved.length)continue
      const error=keyChanges(track,moved,changes)
      if(error)return problem(error)
      tracks.push(track)
    }
  }
  if(!movePoint(p,f,to))return {moved:false}
  for(const l of shifts){
    shiftLayer(l,delta);l.cueBeat=to
    p.frames=Math.max(p.frames,l.end)
  }
  commit(changes,tracks)
  return {moved:true,key:r=>({...r,f:movedKeys.get(signature(r))??r.f}),count:changes.size,layers:shifts.length}
}
export function arrangeLayers(p,ids,{from=0,step=1,filter='all',reverse=false,link=true,remove=false}={}){
  const wanted=new Set(ids),layers=p.layers.filter(l=>wanted.has(l.id)&&l.type!=='audio')
  if(!layers.length)return problem('请先选择要入场的画面图层。')
  if(layers.some(l=>l.locked))return problem(locked)
  if(remove){
    for(const l of layers)delete l.cueBeat
    return {count:layers.length}
  }
  if(reverse)layers.reverse()
  const marks=targetMarks(p,filter).filter(f=>f>=from&&f<p.frames)
  if(!Number.isInteger(step)||step<1||marks.length<1+step*(layers.length-1))return problem('后面的标记不够，请把播放头往前移或缩小间隔。')
  if(layers.some((l,i)=>marks[i*step]+l.end-l.start>2160000))return problem(bound)
  for(const [i,l] of layers.entries()){
    const beat=marks[i*step]
    shiftLayer(l,beat-l.start)
    p.frames=Math.max(p.frames,l.end)
    if(link)l.cueBeat=beat
    else delete l.cueBeat
  }
  if(link)p.linkedBeats=true
  return {count:layers.length}
}
