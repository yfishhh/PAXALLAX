// Keep the frame list compatible with earlier projects, snapping, lyrics and
// automation. Only machine-generated marks have a separate owner. An existing
// hand mark wins at a shared frame. Two different tracks can own the same beat.
const owners=new WeakMap()
const sorted=s=>Array.from(s).sort((a,b)=>a-b)
export function beatIndex(p){
  if(!p.beatTracks?.length)return null
  let index=owners.get(p.beatTracks)
  if(!index){
    index=new Map()
    for(const track of p.beatTracks){
      for(const f of track.beats)if(!index.has(f))index.set(f,'beat')
      for(const f of track.accents)index.set(f,'accent')
    }
    owners.set(p.beatTracks,index)
  }
  return index
}
function setTracks(p,tracks){
  const active=tracks.filter(t=>t.beats.length||t.accents.length)
  if(active.length)p.beatTracks=active
  else delete p.beatTracks
}
export function beatSettings(pref){
  const int=(v,min,max,def)=>Number.isInteger(v)&&v>=min&&v<=max?v:def
  return {mode:['all','kick','accent'].includes(pref?.mode)?pref.mode:'all',
    sense:int(pref?.sense,0,100,50),offset:int(pref?.offset,-300,300,0),
    spacing:[50,70,100,125,150,200,250,350,500,750,1000].includes(pref?.spacing)?pref.spacing:100}
}
export function clearAutoBeats(p){
  const index=beatIndex(p)
  if(!index)return false
  p.markers=p.markers.filter(f=>!index.has(f))
  delete p.beatTracks
}
export function cleanBeatTracks(p){
  if(!p.beatTracks)return
  if(!Array.isArray(p.beatTracks))throw Error('自动踩点记录无效，请检查工程副本')
  const markers=new Set(p.markers),ids=new Set()
  const tracks=p.beatTracks.map(t=>{
    if(!t||typeof t.id!=='string'||!t.id||ids.has(t.id)||!Array.isArray(t.beats)||!Array.isArray(t.accents))throw Error('踩点音轨数据无效，请检查工程副本')
    ids.add(t.id)
    const accents=new Set(t.accents.filter(f=>markers.has(f)))
    const beats=new Set(t.beats.filter(f=>markers.has(f)&&!accents.has(f)))
    return {id:t.id,...(t.settings?{settings:beatSettings(t.settings)}:{}),beats:sorted(beats),accents:sorted(accents)}
  })
  setTracks(p,tracks)
}
export function countBeats(p,id,from=0,to=Infinity){
  const t=p.beatTracks?.find(b=>b.id===id)
  if(!t)return 0
  return [t.beats,t.accents].reduce((n,list)=>n+list.reduce((k,f)=>k+(f>=from&&f<to?1:0),0),0)
}
export function writeBeats(p,id,marks,{from=0,to=Infinity,replace=true,settings}={}){
  const existing=beatIndex(p)
  const hand=new Set(p.markers.filter(f=>!existing?.has(f)))
  const tracks=(p.beatTracks||[]).filter(t=>t.id!==id)
  const previous=p.beatTracks?.find(t=>t.id===id)
  const keep=f=>!replace||f<from||f>=to
  const beats=new Set(previous?.beats.filter(keep)),accents=new Set(previous?.accents.filter(keep))
  const added=new Set(),overlap=new Set()
  for(const {f,accent} of marks){
    if(!Number.isInteger(f)||f<0||f>=p.frames||f<from||f>=to)continue
    if(hand.has(f)){overlap.add(f);continue}
    if(accent){accents.add(f);beats.delete(f)}
    else if(!accents.has(f))beats.add(f)
    added.add(f)
  }
  const config=settings||previous?.settings
  tracks.push({id,...(config?{settings:beatSettings(config)}:{}),beats:sorted(beats),accents:sorted(accents)})
  setTracks(p,tracks)
  const union=new Set(hand)
  for(const t of tracks)for(const list of [t.beats,t.accents])for(const f of list)union.add(f)
  p.markers=sorted(union)
  return {count:added.size,overlap:overlap.size}
}
export function removePoint(p,f){
  p.markers=p.markers.filter(t=>t!==f)
  if(p.beatTracks)setTracks(p,p.beatTracks.map(t=>({...t,beats:t.beats.filter(a=>a!==f),accents:t.accents.filter(a=>a!==f)})))
}
export function movePoint(p,f,to){
  if(!Number.isInteger(to)||to<0||to>=p.frames||to===f||!p.markers.includes(f)||p.markers.includes(to))return false
  if(p.songMarks)p.songMarks=p.songMarks.map(m=>m.f===f?{...m,f:to}:m).sort((a,b)=>a.f-b.f)
  removePoint(p,f)
  p.markers.push(to);p.markers.sort((a,b)=>a-b)
  return true
}
export function transformMarkers(p,convert){
  const existing=beatIndex(p)
  const frames=new Set(),hand=new Set()
  for(const f of p.markers){
    const k=convert(f)
    if(k==null)continue
    frames.add(k)
    if(!existing?.has(f))hand.add(k)
  }
  p.markers=sorted(frames)
  if(p.linkedBeats||p.songMarks)reconcileBeats(p,convert)
  if(!existing)return
  setTracks(p,p.beatTracks.map(t=>{
    const accents=new Set(t.accents.map(convert).filter(f=>f!=null&&!hand.has(f)))
    const beats=new Set(t.beats.map(convert).filter(f=>f!=null&&!hand.has(f)&&!accents.has(f)))
    return {id:t.id,...(t.settings?{settings:beatSettings(t.settings)}:{}),beats:sorted(beats),accents:sorted(accents)}
  }))
}
export function markerAfter(markers,from,direction){
  let a=0,b=markers.length
  while(a<b){
    const mid=(a+b)>>>1
    if(markers[mid]<from||direction>0&&markers[mid]===from)a=mid+1
    else b=mid
  }
  return markers[direction>0?a:a-1]
}


export function nearbyMarkers(list,f){
  let lo=0,hi=list.length
  while(lo<hi){const m=(lo+hi)>>>1;if(list[m]<f)lo=m+1;else hi=m}
  return list.slice(Math.max(0,lo-1),lo+1)
}
export function visibleMarkers(p,left,right,px){
  let lo=0,hi=p.markers.length
  while(lo<hi){const m=(lo+hi)>>>1;if(p.markers[m]<left)lo=m+1;else hi=m}
  const kinds=beatIndex(p),items=[]
  for(let i=lo;i<p.markers.length&&p.markers[i]<=right;i++){
    const f=p.markers[i],kind=kinds?.get(f)||'manual',last=items.at(-1)
    const priority=kind==='manual'?3:kind==='accent'?2:1
    // On very long timelines group sub-pixel marks only for display. Frame
    // navigation, lyrics and snapping always use the full, sorted list.
    if(last&&(f-last.f)*px<4){
      last.count++
      if(priority>last.priority)Object.assign(last,{f,kind,priority})
    }else items.push({f,kind,priority,count:1})
  }
  return items
}

// Markers may also be cleared by the tempo panel, automatic re-analysis,
// trimming, nesting or an older project. Never leave a hidden association
// that could be reactivated by a later mark on the same frame.
export function reconcileBeats(p,convert=null){
  const marks=new Set(p.markers)
  if(p.songMarks){
    if(!Array.isArray(p.songMarks))throw Error('歌曲段落数据无效。')
    const items=new Map()
    for(const m of p.songMarks){
      if(!Number.isInteger(m?.f)||!['intro','verse','chorus','peak','break','outro','part'].includes(m.kind))continue
      const f=convert?convert(m.f):m.f
      if(marks.has(f))items.set(f,{f,kind:m.kind})
    }
    if(items.size)p.songMarks=[...items.values()].sort((a,b)=>a.f-b.f)
    else delete p.songMarks
  }
  let linked=false
  function sync(owner,key){
    if(owner[key]==null)return
    const frame=convert?convert(owner[key]):owner[key]
    if(!marks.has(frame))delete owner[key]
    else{owner[key]=frame;linked=true}
  }
  for(const l of p.layers){
    sync(l,'cueBeat')
    for(const keys of Object.values(l.k||{}))for(const k of keys)sync(k,'beat')
  }
  if(linked)p.linkedBeats=true
  else delete p.linkedBeats
}
