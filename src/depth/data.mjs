import {clamp,mix} from '../math.mjs'
import {sourceTime} from '../retime.mjs'
import {decodeDepth} from './codec.mjs'
import {validateRegion} from './fill.mjs'

export const depthEligible=l=>!!l&&['image','video'].includes(l.type)
export const depthModes={map:'灰度图',focus:'景深虚化',fog:'空间雾化',matte:'深度选区',parallax:'视差位移'}
export const depthKeys=['focal','band','radius','density','shiftX','shiftY']
export const depthNumbers={
  low:[0,99.9,0],high:[.1,100,100],gamma:[.1,5,1],edge:[0,100,70],smooth:[0,8,.7],
  expand:[-10,10,0],detail:[0,100,0],temporal:[0,100,65],step:[1,120,1],
  focal:[0,100,65],band:[0,100,18],falloff:[0,100,18],radius:[0,100,20],
  density:[0,100,65],shiftX:[-500,500,25],shiftY:[-500,500,0],strength:[0,100,100]
}
const choices={
  mode:Object.keys(depthModes),sampling:['nearest','blend','hold'],outside:['keep','off'],
  quality:['fast','normal','fine'],device:['auto','cpu'],side:['both','far','near']
}
export const depthStamp=(p,l,f)=>l.type==='video'?Math.round(1e5*sourceTime(p,l,f)):0
export const depthTick=(l,f)=>Math.round(f-l.origin)
export const linearCurve=()=>[[0,0],[.25,.25],[.5,.5],[.75,.75],[1,1]]
export function createDepth(){
  const values=Object.fromEntries(Object.entries(depthNumbers).map(([k,v])=>[k,v[2]]))
  return {version:1,enabled:true,mode:'map',frames:{},strokes:[],keys:{},curve:linearCurve(),quality:'normal',device:'auto',invert:false,
    fogColor:'#d5dce8',sampling:'nearest',outside:'keep',matteInvert:false,side:'both',...values}
}
function validate(d){
  const check=ok=>{if(!ok)throw Error('深度图设置无效。')}
  const group=obj=>!!obj&&typeof obj==='object'&&!Array.isArray(obj)
  const unit=x=>Number.isFinite(x)&&x>=0&&x<=1
  const inside=(k,v)=>Number.isFinite(v)&&v>=depthNumbers[k][0]&&v<=depthNumbers[k][1]
  check(group(d)&&d.version===1&&group(d.frames)&&Array.isArray(d.strokes)&&group(d.keys))
  for(const key of Object.keys(depthNumbers))check(inside(key,d[key]))
  for(const [key,list] of Object.entries(choices))check(list.includes(d[key]))
  for(const k of ['enabled','invert','matteInvert'])check(typeof d[k]==='boolean')
  check(d.high>d.low&&Number.isInteger(d.step)&&/^#[0-9a-f]{6}$/i.test(d.fogColor))
  check(Array.isArray(d.curve)&&d.curve.length>=2&&d.curve.length<=16)
  check(d.curve.every((q,i)=>Array.isArray(q)&&q.length===2&&q.every(unit)&&(!i||q[0]-d.curve[i-1][0]>=.009)))
  check(d.curve[0][0]===0&&d.curve.at(-1)[0]===1)
  for(const [key,track] of Object.entries(d.keys)){
    check(depthKeys.includes(key)&&Array.isArray(track)&&track.length<100000)
    check(track.every((v,j)=>Array.isArray(v)&&v.length===2&&Number.isSafeInteger(v[0])&&(!j||v[0]>track[j-1][0])&&inside(key,v[1])))
  }
  check(Object.keys(d.frames).length<50000)
  for(const [key,frame] of Object.entries(d.frames)){
    check(Number.isSafeInteger(+key)&&String(+key)===key&&group(frame))
    check(frame.cut==null||typeof frame.cut==='boolean')
    decodeDepth(frame,true)
  }
  let total=0
  for(const line of d.strokes){
    check(line&&['set','near','far','erase','blur','ramp','fill'].includes(line.tool))
    if(line.tool==='fill')validateRegion(line.region)
    else check(line.region==null)
    check(Number.isFinite(line.size)&&line.size>0&&line.size<=2&&[line.soft,line.amount,line.value].every(unit))
    check(line.at==null||Number.isSafeInteger(line.at))
    check(Array.isArray(line.points)&&line.points.length>=1&&line.points.every(p=>Array.isArray(p)&&p.length===3&&p.every(unit)))
    check((total+=line.points.length)<=1000000)
  }
}
export function validateDepth(l){
  if(l.depthMap==null)return
  if(!depthEligible(l))throw Error('深度图需要图片或视频图层。')
  validate(l.depthMap)
}
const sortedFrames=new WeakMap()
export function sampleTimes(records){
  if(!sortedFrames.has(records))sortedFrames.set(records,Object.keys(records).map(Number).sort((a,b)=>a-b))
  return sortedFrames.get(records)
}
function lower(list,k,track=false){
  let lo=0,hi=list.length
  while(lo<hi){
    const m=(lo+hi)>>1
    if((track?list[m][0]:list[m])<k)lo=m+1
    else hi=m
  }
  return lo
}
export function depthPair(d,t){
  const frames=d.frames
  if(frames[t])return {one:frames[t],two:null,mix:0,time:t,exact:true}
  const sorted=sampleTimes(frames),i=lower(sorted,t)
  if(!sorted.length||d.outside==='off'&&(!i||i===sorted.length))return null
  const a=sorted[Math.max(0,i-1)],b=sorted[Math.min(i,sorted.length-1)]
  if(a!==b&&d.sampling==='blend'&&!frames[b].cut){
    return {one:frames[a],two:frames[b],mix:(t-a)/(b-a),time:a,exact:false}
  }
  const time=(d.sampling==='hold'||t-a<=b-t)?a:b
  return {one:frames[time],two:null,mix:0,time,exact:false}
}
export function depthAt(d,tick){
  const next={...d}
  for(const [key,list] of Object.entries(d.keys)){
    if(!list.length)continue
    const i=lower(list,tick,true)
    const [a,v]=list[Math.max(0,i-1)],[b,u]=list[Math.min(i,list.length-1)]
    next[key]=a===b?v:mix(v,u,(tick-a)/(b-a))
  }
  return next
}
export function setDepthKey(d,k,tick,value){
  if(!depthKeys.includes(k))return d
  const list=(d.keys[k]||[]).filter(q=>q[0]!==tick)
  if(value!=null)list.push([tick,clamp(value,...depthNumbers[k])])
  list.sort((a,b)=>a[0]-b[0])
  const keys={...d.keys}
  if(list.length)keys[k]=list
  else delete keys[k]
  return {...d,keys}
}
export function mapValue(d,k,tick,value){
  return d.keys[k]?.length?setDepthKey(d,k,tick,value):{...d,[k]:value}
}
// PCHIP-style monotone cubic interpolation per segment. Local extrema have
// horizontal tangents. The output cannot overshoot the edited endpoints.
export function depthCurve(points){
  const slope=[]
  for(let i=1;i<points.length;i++)slope.push((points[i][1]-points[i-1][1])/(points[i][0]-points[i-1][0]))
  const m=points.map((p,i)=>{
    if(!i)return slope[0]
    if(i===points.length-1)return slope.at(-1)
    const a=slope[i-1],b=slope[i]
    if(a*b<=0)return 0
    const left=p[0]-points[i-1][0],right=points[i+1][0]-p[0]
    return 3*(left+right)/((left+2*right)/a+(2*left+right)/b)
  })
  return x=>{
    if(x<=0)return points[0][1]
    if(x>=1)return points.at(-1)[1]
    const i=lower(points,x,true),[a,v]=points[i-1],[b,u]=points[i]
    const t=(x-a)/(b-a),q=1-t
    return clamp((1+2*t)*q*q*v+t*t*(3-2*t)*u+(b-a)*t*q*(q*m[i-1]-t*m[i]),0,1)
  }
}
export function levelTable(d){
  const curve=depthCurve(d.curve),data=new Uint8Array(65536*2)
  for(let i=0;i<65536;i++){
    const x=clamp((100*i/65535-d.low)/(d.high-d.low),0,1)
    const y=curve(Math.pow(x,1/d.gamma)),v=Math.round(65535*(d.invert?1-y:y))
    data[2*i]=v>>>8;data[i*2+1]=v&255
  }
  return data
}
export function depthBytes(d){
  return Object.values(d.frames).reduce((n,frame)=>n+frame.bytes.length+100,0)+
    d.strokes.reduce((n,line)=>n+(line.tool==='fill'?line.region.mask.bytes.length+160:0),0)
}


