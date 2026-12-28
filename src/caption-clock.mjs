import {boundaryTime} from './retime.mjs'
import {clamp} from './math.mjs'

// Decode words once in the original, forward audio. Project them onto the
// edited intervals so a ramp is intelligible, a hold is quiet, and repeated
// passages receive their own captions.
export function captionClock(project,source){
  const {start,end,mapped:l,a}=source
  if(!l)return source
  const fps=project.fps,duration=a.duration*1000,at=f=>clamp(boundaryTime(project,l,f)*1000,0,duration)
  const clock=new Float64Array(Math.max(0,end-start)*2)
  let lo=Infinity,hi=-Infinity,left=at(start)
  for(let f=start,i=0;f<end;f++,i+=2){
    const right=at(f+1),mid=at(f+.5)
    if(Math.abs(left-mid)>1e-6&&Math.abs(right-mid)>1e-6&&Math.abs(right-left)>1e-6){
      lo=Math.min(lo,left,right);hi=Math.max(hi,left,right)
      clock[i]=left;clock[i+1]=right
    }
    left=right
  }
  if(!(hi>lo))throw Error('所选范围是定格或静音片段，请选择有声音的区间。')
  return {...source,from:lo*.001,seconds:(hi-lo)*.001,ms:Math.round(lo),speed:1,clock,fps}
}
export function listenRange(source,row){
  if(source.clock){
    const {clock,start,fps}=source
    let min=Infinity,max=0
    const a=Math.max(0,Math.round(row.start*fps/1000)-start),b=Math.min(clock.length/2,Math.round(row.end*fps/1000)-start)
    for(let f=a;f<b;f++){
      const x=clock[f*2],y=clock[f*2+1]
      if(x===y)continue
      min=Math.min(min,x,y);max=Math.max(max,x,y)
    }
    if(!(max>min))return null
    return {offset:min*.001,ms:max-min,rate:1}
  }
  const rate=clamp(source.speed,.25,4)
  return {offset:Math.max(0,source.from+(row.start-source.ms)*source.speed*.001),ms:(row.end-row.start)*source.speed/rate,rate}
}
export function projectCaptions(rows,source){
  if(!source.clock)return rows
  const {clock,start,fps}=source
  const stamp=i=>Math.round((start+i/2)*1000/fps)
  const out=[]
  function identify(t){
    let a=0,b=rows.length
    while(a<b){const m=(a+b)>>1;if(rows[m].end>t)b=m;else a=m+1}
    return rows[a]?.start<=t?rows[a]:null
  }
  for(let i=0;i<clock.length;){
    const direction=Math.sign(clock[i+1]-clock[i])
    const r=direction&&identify((clock[i+1]+clock[i])*.5)
    if(!r){i+=2;continue}
    let j=i+2
    while(j<clock.length&&Math.sign(clock[j+1]-clock[j])===direction){
      const t=(clock[j]+clock[j+1])*.5
      if(t<r.start||t>=r.end)break
      j+=2
    }
    const q={...r,start:stamp(i),end:stamp(j),timing:null}
    if(direction>0&&r.timing){
      let k=i
      q.timing=r.timing.map(v=>{
        const sourceTime=r.start+(r.end-r.start)*v
        while(k<j-2&&clock[k+1]<sourceTime)k+=2
        const ratio=clamp((sourceTime-clock[k])/(clock[k+1]-clock[k]),0,1)
        return clamp((k-i+2*ratio)/(j-i),0,.99999)
      })
    }
    if(q.end>q.start)out.push(q)
    i=j
  }
  return out
}
