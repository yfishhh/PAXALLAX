// Local percussion analysis. All timestamps are in the source clock until
// the clip's actual time map is applied. Tempo is advisory, never used to
// create, delete or move an onset.
export const beatRate=16000
const N=512,H=80,Hz=beatRate/H
const cap=x=>Math.min(1,Math.max(0,x))
const windowed=new Float64Array(N),reverse=new Uint16Array(N)
const cos=new Float64Array(N/2),sin=new Float64Array(N/2)
for(let i=0;i<N;i++){
  windowed[i]=.5-.5*Math.cos(2*Math.PI*i/N)
  for(let k=i,b=1;b<N;b*=2,k>>=1)reverse[i]=2*reverse[i]+(k&1)
  if(i>=N/2)continue
  cos[i]=Math.cos(2*Math.PI*i/N);sin[i]=-Math.sin(2*Math.PI*i/N)
}
function spectrum(pcm,offset,mag,r,im,scale){
  im.fill(0)
  for(let i=0;i<N;i++)r[reverse[i]]=(pcm[offset+i]||0)*windowed[i]*scale
  for(let size=2;size<=N;size*=2){
    const step=N/size,h=size/2
    for(let a=0;a<N;a+=size)for(let j=a,k=0;j<a+h;j++,k+=step){
      const n=j+h,cr=cos[k]*r[n]-sin[k]*im[n],ci=sin[k]*r[n]+cos[k]*im[n]
      r[n]=r[j]-cr;im[n]=im[j]-ci;r[j]+=cr;im[j]+=ci
    }
  }
  for(let k=0;k<mag.length;k++)mag[k]=Math.sqrt(r[k]*r[k]+im[k]*im[k])*(4/N)
}
const bands=new Uint8Array(N/2)
for(let k=0;k<bands.length;k++)bands[k]=k<=4?0:k<=8?1:k<=17?2:k<=32?3:k<=68?4:k<=140?5:6
const maxNear=(a,i,left,right)=>{
  let result=0
  const end=Math.min(a.length-1,i+right)
  for(let j=Math.max(0,i-left);j<=end;j++)result=Math.max(result,a[j])
  return result
}
function avg(a,lo,hi){
  let v=0
  lo=Math.max(lo,0);hi=Math.min(hi,a.length)
  for(let i=lo;i<hi;i++)v+=a[i]
  return v/Math.max(1,hi-lo)
}
const max2=(a,b)=>a>b?a:b
export function scanDrums(pcm,withBands=false){
  const frames=Math.ceil(pcm.length/H),scale=pcm instanceof Int16Array?1/32768:1
  const peaks=new Float32Array(Math.ceil(frames/2)),events=[]
  const energy=withBands?new Float32Array(peaks.length*3):null
  const result=energy?{events,peaks,energy}:{events,peaks}
  if(!frames)return result
  const rms=new Float32Array(frames),flux=new Float32Array(frames),body=new Float32Array(frames),kick=new Float32Array(frames)
  const level=new Float32Array(frames),spread=new Float32Array(frames),bright=new Float32Array(frames)
  const r=new Float64Array(N),im=new Float64Array(N)
  const ring=Array.from({length:4},()=>new Float64Array(N/2))
  const bandsAt=Array.from({length:4},()=>new Float64Array(7))
  const pos=new Float64Array(7),on=new Float64Array(7)
  let ceiling=0
  for(let n=0;n<frames;n++){
    let peak=0,power=0
    for(let j=n*H,e=Math.min(j+H,pcm.length);j<e;j++){
      const v=pcm[j]*scale
      peak=max2(peak,Math.abs(v));power+=v*v
    }
    peaks[n>>1]=max2(peaks[n>>1],peak)
    rms[n]=Math.sqrt(power/H)
    ceiling=max2(ceiling,peak)
  }
  if(ceiling<.0002)return result
  const silence=Math.max(.00007,ceiling*.00045)
  // Positive spectral differences against a 15ms reference. A local max
  // across nearby bins rejects sustained harmonics with small pitch drift.
  for(let n=0;n<frames;n++){
    const m=ring[n&3],last=ring[(n+1)&3],e=bandsAt[n&3],prev=bandsAt[(n+1)&3]
    e.fill(0);pos.fill(0)
    if(maxNear(rms,n,3,3)<silence){m.fill(0);continue}
    spectrum(pcm,n*H-N/2,m,r,im,scale)
    let sq=0
    for(let i=1;i<253;i++){
      const b=bands[i],v=m[i]
      let before=last[i]
      if(i>5)before=max2(before,max2(last[i-1],last[i+1]))
      if(i>52)before=max2(before,max2(last[i-2],last[i+2]))
      const d=Math.max(0,v-before*1.045-silence*.25)
      pos[b]+=d*d;e[b]+=v*v;sq+=v*v
    }
    let total=0,maximum=0
    for(let k=0;k<7;k++){
      e[k]=Math.sqrt(e[k])
      const rise=Math.max(0,e[k]-prev[k])
      on[k]=.67*Math.sqrt(pos[k])+.33*rise
      maximum=max2(maximum,on[k])
      total+=on[k]
    }
    // Reuse this pass for spectrum motion. Peak-pool both hops to
    // preserve short attacks even when a 100 Hz window straddles a beat.
    if(energy){
      const j=3*(n>>1)
      energy[j]=max2(energy[j],Math.sqrt(e[0]**2+e[1]**2))
      energy[j+1]=max2(energy[j+1],Math.sqrt(e[2]**2+e[3]**2+e[4]**2))
      energy[j+2]=max2(energy[j+2],Math.sqrt(e[5]**2+e[6]**2))
    }
    const low=on[0]+.60*on[1],mid=on[2]+.72*on[3],top=on[4]+on[5]+.75*on[6]
    kick[n]=low;body[n]=low+.65*mid
    bright[n]=top
    level[n]=Math.sqrt(sq)
    spread[n]=maximum>0?cap((total/maximum-1)/2.5):0
    flux[n]=low+.66*mid+.62*top+.20*Math.max(0,level[n]-(level[n-3]||0))
  }
  const novelty=new Float32Array(frames)
  let highest=0
  for(let i=0;i<frames;i++){
    const v=(flux[i-1]||0)*.25+flux[i]*.5+(flux[i+1]||0)*.25
    novelty[i]=v;highest=max2(highest,v)
  }
  if(highest<silence*2)return result
  let tail=frames-1
  while(tail>0&&rms[tail]<silence)tail--
  for(let i=0;i<frames;i++){
    const v=novelty[i]
    if(v<Math.max(silence*1.5,highest*.009)||v<maxNear(novelty,i,5,5)||v===novelty[i-1])continue
    const floor=(avg(novelty,i-40,i-5)+avg(novelty,i+6,i+41))*.5
    if(v<=floor*1.48)continue
    // Measure the attack independently of sustained volume. A quiet passage
    // therefore still has a local reference after a loud chorus.
    const local=maxNear(novelty,i,320,320)
    const strength=cap((v-.7*floor)/(.94*local+.06*highest))
    const attack=cap((v/(floor+silence)-1.55)/4.4)
    const before=avg(level,i-15,i-3)
    const now=maxNear(level,i,0,5),after=avg(level,i+11,i+23)
    const impulse=cap((now-before)/(now+silence))
    const decay=cap((now-after)/(now+silence)*1.6)
    const low=maxNear(kick,i,1,4),hi=maxNear(bright,i,1,2)
    const bodyHit=maxNear(body,i,1,3)
    const bass=cap(low/(v+silence))
    const breadth=maxNear(spread,i,1,1)
    const edge=cap(v/(now+.45*before+silence))
    const thump=cap((low-.17*hi)/(v+silence)*1.9)
    const drum=cap(breadth*.85+decay*.62+thump*.52+Math.min(impulse,edge)*.35)
    // Avoid counting a sustained sine, speech vowel or a gradual fade as a
    // drum just because the file happened to start there.
    if(i<4&&avg(rms,i+11,i+23)>.46*maxNear(rms,i,i,5))continue
    if(i>=tail-5&&maxNear(rms,i,3,3)<=1.9*avg(rms,i-20,i-5))continue
    if((i<3||i>tail-4)&&decay<.12&&breadth<.3)continue
    if(attack<.06&&edge<.32||drum<.12||i>tail+2)continue
    const separation=cap((v-floor*1.3)/(now*.16+silence))
    const score=cap((.57*Math.sqrt(strength)+.19*attack+.12*edge+.12*separation)*(.37+.63*drum))
    if(score<.115)continue
    const weight=cap(strength*(.72+.32*thump+.11*cap(bodyHit/(v+silence))+.09*decay))
    // Backtrack the transient to its first short-time energy rise. Use a
    // nearby local minimum for hits over a sustained bass line.
    let hit=i,change=0
    for(let k=Math.max(0,i-3);k<=Math.min(tail,i+2);k++){
      const d=rms[k]-(rms[k-1]||0)
      if(d>change){change=d;hit=k}
    }
    if(change<maxNear(rms,i,1,3)*.09)hit=i-1
    const t=Math.max(0,hit/Hz)
    const impact=Math.max(0,v-.7*floor)*(.72+.28*thump+.1*decay)
    events.push({t,score,weight,bass,kick:bass>=.52&&thump>=.60,accent:weight>=.755&&score>=.53&&bass>=.055,impact})
  }
  // A row of equally loud kicks provides good edit points but no evidence
  // of a stronger downbeat. Compare the uncapped transient against nearby
  // hits, so a compressor or change in overall level can't turn every kick
  // into an accent. Isolated attacks keep their original classification.
  for(let i=0;i<events.length;i++){
    const e=events[i]
    // Preserve distance to the accent boundary for the live sensitivity
    // control. A mixed-down beat can be moderately louder than its neighbours.
    e.emphasis=Math.min((e.weight-.755)/.18,(e.score-.53)/.22,(e.bass-.055)/.04)
    if(e.emphasis< -1)continue
    const near=[]
    for(let dir of [-1,1])for(let j=i+dir;j>=0&&j<events.length;j+=dir){
      const q=events[j],d=Math.abs(e.t-q.t)
      if(d>1.6)break
      if(d>=.07&&q.score>=.48)near.push(q.impact)
    }
    if(near.length>=2){
      near.sort((a,b)=>a-b)
      const typical=near[Math.floor((near.length-1)/2)]
      e.emphasis=Math.min(e.emphasis,(e.impact/Math.max(1e-10,typical)-1.13)/.10,
        (e.impact/Math.max(1e-10,near.at(-1))-.825)/.21)
    }
    e.accent=e.emphasis>=0
  }
  return result
}


// Greedy suppression is deliberately ordered by confidence. Turning up
// sensitivity adds candidates without making stronger hits move away.
export function selectDrums(events,plan,options={}){
  const {sense=50,spacing=100,offset=0,mode='all'}=options
  const threshold=.945-.80*cap(sense/100)
  const accent=e=>e.emphasis==null?!!e.accent:e.emphasis>=1-2*cap(sense/100)
  const step=Math.max(.04,spacing*.001)
  const priority=e=>mode==='accent'&&e.emphasis!=null?Math.min(e.score,.545+.4*e.emphasis):e.score
  const scored=events.filter(e=>e.score>=threshold&&(mode==='accent'?accent(e):mode==='kick'?e.kick:true))
    .sort((a,b)=>priority(b)-priority(a)||b.score-a.score||b.weight-a.weight||a.t-b.t)
  const slots=new Map(),marked=new Map()
  for(const e of scored){
    const u=e.t*plan.fps
    if(u<plan.first-1e-6||u>=plan.last)continue
    const f=Math.min(plan.last-1,Math.round(u+1e-7))+offset
    if(f<plan.first||f>=plan.last||marked.has(f))continue
    const k=Math.floor(e.t/step)
    let conflict=false
    for(let i=k-1;i<=k+1;i++){
      const t=slots.get(i)
      if(t!=null&&Math.abs(e.t-t)<step-1e-7){conflict=true;break}
    }
    if(conflict)continue
    slots.set(k,e.t)
    marked.set(f,{...e,accent:accent(e),f})
  }
  return Array.from(marked.values()).sort((a,b)=>a.f-b.f)
}

// Vote for inter-onset periods (including missed beats), refine a pulse from
// nearby pairs, then find its phase. Never make a tempo claim on a sparse
// fragment or extrapolate markers into a rest.
export function drumTempo(hits){
  if(hits.length<4||hits.at(-1).t-hits[0].t<1.25)return null
  const hist=new Float64Array(881),end=Math.min(1800,hits.length)
  for(let i=0;i<end;i++){
    const a=hits[i]
    for(let k=i+1;k<end&&k<=i+24;k++){
      const b=hits[k],dt=b.t-a.t
      if(dt>3.95)break
      if(dt<.265)continue
      const weight=(.28+.72*Math.sqrt(a.weight*b.weight))*Math.sqrt(a.score*b.score)
      for(let n=1;n<=6;n++){
        const bpm=60*n/dt
        if(bpm<60||bpm>215)continue
        // Directly observed intervals get a small advantage over inferred
        // subdivisions. A broad tempo prior alone can halve a fast PV.
        const vote=weight*(n===1&&k===i+1?1.30:1)/Math.sqrt(n)
        const center=Math.round(4*bpm),radius=Math.ceil(center*.034/Math.sqrt(n))
        for(let j=-radius;j<=radius;j++){
          const val=Math.max(0,1-(j/radius)**2)
          hist[center+j]+=val*val*vote
        }
      }
    }
  }
  let best=0,k=0
  for(let i=240;i<=860;i++){
    const v=hist[i]*(1-.125*Math.min(1,Math.abs(Math.log2(i/470))))
    if(v>best){best=v;k=i}
  }
  if(best<1.2)return null
  const d=240/k
  let num=0,den=0,support=0
  for(let i=0;i<end;i++){
    const a=hits[i]
    for(let j=i+1;j<end&&j<=i+36;j++){
      const b=hits[j],dt=b.t-a.t
      if(dt>8)break
      const n=Math.round(dt/d)
      if(n>0&&Math.abs(dt-n*d)<.037+d*.04){
        const w=Math.sqrt(a.weight*b.weight)
        num+=w*n*dt;den+=w*n*n;support++
      }
    }
  }
  if(!den||support<Math.min(6,end-1))return null
  const bpm=Math.round(6000*den/num)/100,period=60/bpm
  let score=0,offset=0
  for(let i=0;i<Math.min(end,110);i++){
    const a=hits[i].t
    let sum=0
    for(let j=0;j<end&&hits[j].t-hits[0].t<=50;j++){
      const delta=(hits[j].t-a)/period
      const diff=Math.abs(delta-Math.round(delta))
      sum+=Math.max(0,1-diff*6)*(.1+hits[j].weight)
    }
    if(sum>score){score=sum;offset=a}
  }
  while(offset-period>=hits[0].t-.055)offset-=period
  return {bpm,offset:Math.max(0,offset)}
}
