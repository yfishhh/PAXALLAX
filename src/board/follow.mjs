import {matteAt,unpack} from './data.mjs'
import {bounds} from './mask.mjs'
const centers=new WeakMap()
export function locate(cut,entry){
  if(!entry||entry.empty||entry.occluded)return null
  if(entry.track)return entry.track
  if(!centers.has(entry)){
    const b=bounds(unpack(entry.map,cut.w,cut.h),cut.w,cut.h)
    centers.set(entry,b?[b.x,b.y]:null)
  }
  return centers.get(entry)
}
export function followed(line,key,w,h,cut){
  if(!cut||line.ref==null||line.at!=null||line.ref===key)return line
  const first=matteAt(cut,line.ref,true),now=matteAt(cut,key,true)
  if(!first)return line
  if(!now||now.occluded||cut.breaks?.some(v=>(v<=key)!==(v<=line.ref)))return null
  const a=locate(cut,first),b=locate(cut,now)
  if(!a||!b)return null
  const dx=(b[0]-a[0])*w/cut.w,dy=(b[1]-a[1])*h/cut.h
  if(!dx&&!dy)return line
  return {...line,dx,dy,pts:line.pts.map(([x,y,p])=>[x+dx,y+dy,p])}
}
