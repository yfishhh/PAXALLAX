import {clamp} from './math.mjs'

// Sweep from each manual observation in both directions, only to the next
// observation. Work is bounded by two traversals regardless of pin count.
export function guidedPoints(frames,w,h,seed,options,solve){
  const n=frames.length,ref=clamp(Math.round(options.refIndex||0),0,n-1)
  const pins=new Map([[ref,{f:ref,x:seed.x,y:seed.y}]])
  for(const g of options.guides){
    if(Number.isInteger(g.f)&&g.f>=0&&g.f<n&&Number.isFinite(g.x)&&Number.isFinite(g.y))pins.set(g.f,{...g,manual:true})
  }
  const anchors=[...pins.values()].sort((a,b)=>a.f-b.f)
  for(const a of anchors){
    a.x=clamp(a.x,1,w-2);a.y=clamp(a.y,1,h-2)
  }
  const span=(from,to,pin)=>{
    const options2={...options,guides:null,poses:options.poses?.slice(from,to+1),refIndex:pin.f-from}
    return solve(frames.slice(from,to+1),w,h,pin,options2).points
  }
  const out=new Array(n),first=anchors[0],last=anchors.at(-1)
  if(first.f>0){
    const start=span(0,first.f,first)
    for(let i=0;i<first.f;i++)out[i]=start[i]
  }
  if(last.f<n-1){
    const end=span(last.f,n-1,last)
    for(let i=last.f+1;i<n;i++)out[i]=end[i-last.f]
  }
  const weight=(p,loss)=>p.ok?Math.max(.08,p.ncc)**2*Math.exp(-Math.min(loss,12)):0
  for(let i=0;i<anchors.length;i++){
    const left=anchors[i],right=anchors[i+1]
    out[left.f]={x:left.x,y:left.y,manual:!!left.manual,ncc:1,ok:true}
    if(!right||right.f-left.f<2)continue
    const a=span(left.f,right.f,left),b=span(left.f,right.f,right)
    const len=right.f-left.f,confidence=new Float64Array(len)
    let loss=0
    for(let j=len-1;j>0;j--){
      loss+=b[j].ok?(1-b[j].ncc)*.1:2
      confidence[j]=weight(b[j],loss)
    }
    loss=0
    for(let j=1;j<len;j++){
      const t=j/len,pa=a[j],pb=b[j]
      loss+=pa.ok?(1-pa.ncc)*.1:2
      const u=weight(pa,loss)*(1-t),v=confidence[j]*t
      const distance=Math.hypot(pa.x-pb.x,pa.y-pb.y)
      const agree=distance<=Math.max(4,(options.win||5)*1.4)
      // During an occlusion, prefer a continuous path between the two
      // reliable ends. Keep interpolated samples flagged for review.
      const ok=(agree||u>v*6||v>u*6)&&Math.max(u,v)>.015
      const mix=ok?v/(u+v):t
      out[left.f+j]={x:pa.x+(pb.x-pa.x)*mix,y:pa.y+(pb.y-pa.y)*mix,
        ok,ncc:ok?(pa.ncc*(1-mix)+pb.ncc*mix):0,review:!agree}
    }
  }
  // Close a missing span between its actual visible endpoints. Predicting
  // from the image background here can otherwise pull a subject off course.
  for(let i=first.f+1;i<last.f;i++){
    if(out[i].ok)continue
    const start=i-1
    while(i<last.f&&!out[i].ok)i++
    for(let j=start+1;j<i;j++)for(const k of ['x','y']){
      out[j][k]=out[start][k]+(out[i][k]-out[start][k])*(j-start)/(i-start)
    }
  }
  return out
}

export function unwrapRelative(raw,ref){
  const tau=Math.PI*2
  for(const step of [1,-1])for(let i=ref+step;i>=0&&i<raw.length;i+=step){
    raw[i].rot+=tau*Math.round((raw[i-step].rot-raw[i].rot)/tau)
  }
}
// Treat explicit repairs as constraints after smoothing, distributing the
// residual by frame time, without moving other manual observations.
export function constrainPins(raw,filtered,trackA,trackB,ref){
  const indices=[]
  for(let i=0;i<raw.length;i++)if(trackA.points[i].manual||trackB?.points[i]?.manual)indices.push(i)
  if(!indices.length)return filtered
  if(!indices.includes(ref))indices.push(ref)
  indices.sort((a,b)=>a-b)
  let j=0
  const props=['tx','ty','s','rot']
  return filtered.map((sample,i)=>{
    while(j<indices.length&&indices[j]<i)j++
    if(indices[j]===i)return {...raw[i]}
    const a=indices[j-1]??0,b=indices[j]??raw.length-1
    const t=(raw[i].f-raw[a].f)/Math.max(1,raw[b].f-raw[a].f)
    const item={...sample}
    for(const k of props)item[k]+=((j>0?raw[a][k]-filtered[a][k]:0)*(1-t)+(j<indices.length?raw[b][k]-filtered[b][k]:0)*t)
    item.s=clamp(item.s,.1,10)
    return item
  })
}

export function inspectTrack(analysis,mode,plan,a,b){
  const data=analysis?.samples||[]
  const scaleX=analysis?.analysisSize?.scaleX||1
  const series=plan?.solved?analysis.structure?.frames:null
  const entries=[],issues=[],repairs=[],spans=[]
  for(let i=0;i<data.length;i++){
    const s=data[i],pose=analysis.poses?.[i],result=series?.[i]
    const pa=a?.points?.[i],pb=b?.points?.[i]
    let issue='',label=''
    if(mode==='point2d'){
      const grades=[pa,pb].flatMap((p,k)=>!p?[]:[['P'+(k+1),p]])
      const lost=grades.filter(([k,q])=>!q.ok).map(([name])=>name)
      const weak=grades.filter(([k,q])=>q.review||q.ncc<.55).map(([name])=>name)
      label=grades.map(([k,q])=>k+' '+(q.manual?'手动':q.ok?'相关度 '+q.ncc.toFixed(2):'未锁定')).join(' · ')
      if(lost.length)issue=lost.join('、')+' 未锁定'
      else if(weak.length)issue=weak.join('、')+' 建议核对'
      if(pa?.manual||pb?.manual)repairs.push(i)
    }else if(result){
      label='重投影 '+(result.rms/scaleX).toFixed(2)+' px · '+result.count+' 个观测点'
      if(result.count<12||result.rms>1.6)issue='三维匹配偏弱'
    }else if(i){
      label='光流残差 '+(s.rms/scaleX).toFixed(2)+' px'
      if(Number.isFinite(pose?.inliers))label+=' · 内点 '+pose.inliers+'/'+pose.features
      if(s.valid===false||pose?.filled){issue='运动由相邻帧补齐';label='缺少有效光流'}
      else if(pose?.inliers<8||pose?.inliers<pose?.features*.38||s.rms>2.5)issue='特征匹配偏弱'
    }else label='起始帧'
    if(s.cut)issue='镜头切换'
    if(issue){
      issues.push(i)
      const prev=spans.at(-1)
      if(prev&&prev.to===i-1&&prev.issue===issue)prev.to=i
      else spans.push({from:i,to:i,issue})
    }
    entries.push({issue,label,f:s.f})
  }
  return {entries,issues,repairs,spans}
}

