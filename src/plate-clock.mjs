import {clamp} from './math.mjs'
// The media element's currentTime can be ahead of or behind the image that
// WebGL will actually upload. Read the timestamp of that image, without a copy.
export function videoStamp(el){
  if(el?._frame)return [el._frame.timestamp,el._frame.duration||0]
  if(!el||el.readyState<2||el.seeking||typeof VideoFrame!=='function')return null
  let decoded
  try{
    decoded=new VideoFrame(el)
    if(!Number.isFinite(decoded.timestamp))return null
    return [decoded.timestamp,decoded.duration||0]
  }catch{return null}
  finally{decoded?.close()}
}
export function matchesStamp(stamp,target){
  if(!stamp||!(stamp[1]>0))return false
  const delta=target*1e6-stamp[0]
  return delta>=-4&&delta<stamp[1]
}
export function plateTiming(plan,video,p,stamps){
  const keys=plan.keys
  const begin=video.source+(plan.start-video.origin)/p.fps*video.speed
  const entries=[]
  if(stamps?.length===keys.length)for(let i=0;i<keys.length;i++){
    const dt=keys[i].f-plan.start
    const pts=stamps[i]?.[0]??Math.round((begin+dt/p.fps*video.speed)*1e6)
    if(pts>=0&&Number.isFinite(pts)&&(!entries.length||pts>=entries.at(-1)[1]))entries.push([dt,pts])
  }
  return {id:video.id,fps:p.fps,speed:video.speed,begin,entries,enabled:true}
}
export function decodeClock(clock,pts,requested){
  const {entries:a}=clock
  const guess=(pts/1e6-clock.begin)*clock.fps/clock.speed
  if(!a.length)return Math.round(guess)
  let lo=0,hi=a.length
  while(lo<hi){const mid=(lo+hi)>>1;if(a[mid][1]<pts-4)lo=mid+1;else hi=mid}
  if(lo<a.length&&Math.abs(a[lo][1]-pts)<=4){
    let last=lo
    while(last+1<a.length&&Math.abs(a[last+1][1]-pts)<=4)last++
    return clamp(requested,a[lo][0],a[last][0])
  }
  if(lo===0||lo===a.length)return clamp(guess,0,a.at(-1)[0])
  const from=a[lo-1],to=a[lo]
  return from[0]+(to[0]-from[0])*clamp((pts-from[1])/(to[1]-from[1]),0,1)
}
export function matchPlate(p,f,getElement,previous){
  const camera=p.layers.find(l=>l.type==='camera'&&!l.hidden&&f>=l.start&&f<l.end)
  const clock=camera?.plateSync
  if(!clock?.enabled)return null
  const plate=p.layers.find(l=>l.id===clock.id&&l.type==='video'&&!l.hidden)
  if(!plate||plate.remapOn||plate.reversed||plate.fx?.some(q=>q.type==='flowSlow'&&q.enabled)||f<plate.start||f>=plate.end||plate.speed!==clock.speed)return null
  // If a user slid or retimed only one layer, preserve that deliberate change.
  const t=plate.source+(camera.origin-plate.origin)*plate.speed/p.fps
  if(Math.abs(t-clock.begin)>.55/p.fps*plate.speed)return null
  const el=getElement(plate)
  const stamp=videoStamp(el)
  let frame=f
  if(stamp){
    const offset=decodeClock(clock,stamp[0],(f-camera.origin)*clock.fps/p.fps)
    frame=clamp(camera.origin+offset*p.fps/clock.fps,camera.start,camera.end-1e-4)
  }else if(el?.seeking&&previous?.camera===camera.id&&previous.plate===plate.id)frame=previous.frame
  else if(!Number.isInteger(f))frame=Math.floor(f)
  return {camera:camera.id,plate:plate.id,frame}
}
export function validateTracking(l){
  const a=l.plateSync,b=l.surfaceTrack
  const finite=x=>Number.isFinite(x)&&Math.abs(x)<1e14
  const rowsOK=(v,size)=>Array.isArray(v)&&v.length<=40000&&v.every((row,i)=>Array.isArray(row)&&row.length===size&&row.every(finite)&&(!i||row[0]>v[i-1][0]))
  if(a&&(l.type!=='camera'||typeof a.id!=='string'||typeof a.enabled!=='boolean'||!(a.fps>0&&a.fps<=1000)||!finite(a.begin)||!finite(a.speed)||!(a.speed>0)||!rowsOK(a.entries,2)||a.entries.some((r,i)=>i&&a.entries[i-1][1]>r[1])))throw Error('视频帧同步数据无效')
  if(b&&(l.type!=='null'||!finite(l.pinWeight)||!(b.fps>0&&b.fps<=1000)||!rowsOK(b.offsets,4)||!b.offsets.length||!['surface','feature'].includes(b.mode)||![b.before,b.after,b.coverage].every(finite)))throw Error('跟踪点校正数据无效')
}
export function pinOffset(layer,f,fps){
  const track=layer.surfaceTrack
  if(!track||!layer.pinWeight)return null
  const time=(f-layer.origin)*track.fps/fps,a=track.offsets
  let lo=0,hi=a.length
  while(lo<hi){const mid=(lo+hi)>>1;if(a[mid][0]<=time)lo=mid+1;else hi=mid}
  const x=a[Math.max(0,lo-1)],y=a[Math.min(lo,a.length-1)]
  const t=clamp((time-x[0])/(y[0]-x[0]||1),0,1)
  return [1,2,3].map(i=>(x[i]+t*(y[i]-x[i]))*clamp(layer.pinWeight/100,0,1))
}
