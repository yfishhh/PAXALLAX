import {clockFx} from '../retime.mjs'
import {pictureClocks} from '../cadence.mjs'
import {depthStamp,depthBytes} from './data.mjs'
import {projectBytes} from './draft.mjs'
import {clamp} from '../math.mjs'

export function pictureAt(p,l,f){
  if(l.type!=='video')return f
  return pictureClocks(p,f)?.get(l.id)?.picture??f
}
export function shotAt(p,l,f){
  const at=pictureAt(p,l,f)
  return {f,at,stamp:depthStamp(p,l,at)}
}

// Analyse once per source time. Process in source order so a cut barrier
// belongs to the later sample even for reversed and remapped clips.
export function analysisPlan(p,l,start,last,step){
  const frames=new Map()
  const add=f=>{
    const item=shotAt(p,l,f)
    if(!Number.isSafeInteger(item.stamp))throw Error('无效的素材时间。')
    if(!frames.has(item.stamp))frames.set(item.stamp,item)
  }
  if(!Number.isInteger(step)||step<1||last<start||last-start>2160000)throw Error('分析范围无效。')
  for(let f=start;f<last;f+=step){
    if(frames.size>=49999)throw Error('范围过长，请缩短分析范围或增大帧间隔。')
    add(f)
  }
  add(last)
  return [...frames.values()].sort((a,b)=>a.stamp-b.stamp)
}
export function clipRange(s,l){
  const start=Math.max(l.start,0),last=Math.min(l.end,s.p.frames)-1
  const from=Math.max(start,s.workStart),to=Math.min(last,(s.workEnd??s.p.frames)-1)
  return {start,last,initial:clamp(Math.round(s.frame),start,last),from:from<=to?from:start,to:from<=to?to:last}
}
export function depthLayer(l,config,id,name){
  const {depthMap,board,grade,masks,matteExt,...source}=l
  const copy=structuredClone(source)
  copy.fx=copy.fx.filter(f=>clockFx(f.type))
  for(const map of [copy.k,copy.expr,copy.exprDisabled]){
    if(!map)continue
    for(const k of Object.keys(map))if(k==='opacity'||k==='gradeMix'||k.startsWith('mask')||k.startsWith('matte')||
      l.fx.some(f=>!clockFx(f.type)&&k.startsWith(f.id+'_')))delete map[k]
  }
  return {...copy,id,name,locked:false,hidden:false,muted:true,opacity:100,blend:'normal',
    matteSource:'',masks:[],mask:'none',shadowOnly:false,receiveLight:false,receiveShadow:false,
    depthMap:{...config,mode:'map',strength:100,enabled:true}}
}
export function outputBudget(doc,source,limit){
  const prior=source.depthMap?depthBytes(source.depthMap):0
  return limit-projectBytes(doc)+prior
}
export function captureStroke(tool,brush,frame,size,at){
  return {tool,size:clamp(brush.size/size,1/size,2),amount:brush.opacity*.01,soft:brush.softness*.01,
    value:brush.value*.01,at:frame?at:null,points:[]}
}
export function addPoint(line,x,y,pressure,shortSide){
  const prev=line.points.at(-1)
  const point=[x,y,pressure].map(v=>Math.round(clamp(v,0,1)*100000)/100000)
  if(prev&&Math.hypot(prev[0]-point[0],prev[1]-point[1])<Math.max(.4/shortSide,.019*line.size)
       &&Math.abs(prev[2]-pressure)<.06)return
  if(line.tool==='ramp'&&prev)line.points[1]=point
  else line.points.push(point)
}
export function distribution(samples){
  const bins=new Uint32Array(128)
  for(let i=0;i<samples.length;i+=Math.max(1,Math.floor(samples.length/65536)))bins[samples[i]>>>9]++
  const total=bins.reduce((a,b)=>a+b,0)
  const rank=p=>{
    let count=0
    for(let i=0;i<bins.length;i++)if((count+=bins[i])>=p*total)return i
    return bins.length-1
  }
  const low=rank(.01),high=rank(.99)
  const peak=Math.max(...bins,1)
  return {bars:Array.from(bins,x=>Math.pow(x/peak,.43)),low:low*100/128,high:(high+1)*100/128}
}

