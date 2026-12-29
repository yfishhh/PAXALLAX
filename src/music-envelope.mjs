import {clamp} from './math.mjs'

export const songParts={intro:'前奏',verse:'主歌',chorus:'副歌',peak:'高潮',break:'间奏',outro:'尾奏',part:'片段'}
export const driveTargets={none:'关闭',shake:'震动',scale:'缩放',jump:'上跳',turn:'旋转',depth:'推拉',opacity:'不透明度',particles:'粒子大小',density:'粒子数量',light:'灯光强度'}
export const driveBand=['低频','中频','高频']
export const driveUnit={none:'',shake:'px',jump:'px',turn:'°',scale:'%',opacity:'%',depth:'px',particles:'%',density:'%',light:'%'}
export const driveAmounts={none:0,shake:10,scale:12,jump:32,turn:5,opacity:-35,depth:60,particles:140,density:100,light:90}
// One 24-bit sample = one four-character group. We read just the two
// adjacent samples directly from the project even in isolated renderers.
// No PCM, platform audio output or in-memory analysis cache is required.
const digits='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const reverse=new Uint8Array(128)
for(let i=0;i<digits.length;i++)reverse[digits.charCodeAt(i)]=i
function pack(a,b,c){
  return digits[a>>2]+digits[(a&3)<<4|b>>4]+digits[(b&15)<<2|c>>6]+digits[c&63]
}
function sample(bytes,i,b){
  const j=i*4+b
  if(i<0||i>=bytes.length/4)return 0
  return ((reverse[bytes.charCodeAt(j)]<<(2+b*2)|reverse[bytes.charCodeAt(j+1)]>>(4-2*b))&255)/255
}
export function level(sheet,t,b){
  if(!sheet||t<0||t>=sheet.span)return 0
  const x=t*sheet.hz,nearest=Math.round(x),a=Math.abs(x-nearest)<1e-8?nearest:x,i=Math.floor(a),w=a-i
  return (1-w)*sample(sheet.bytes,i,b)+w*sample(sheet.bytes,Math.min(i+1,sheet.bytes.length/4-1),b)
}
const percentile=(items,t)=>items.slice().sort((a,b)=>a-b)[Math.floor((items.length-1)*t)]||0
// Use loudness, spectral distribution and non-adjacent repeated sections.
// The names are suggestions for editing markers, not a transcript. For a
// short clip or a steady bed there is no evidence to invent a chorus.
export function songSections(energy,hz,span,pulse){
  if(span<8)return [{kind:'part',at:0}]
  const bpm=clamp(pulse?.bpm||120,50,220)
  const block=Math.max(4*60/bpm*(span<36?1:2),span/960)
  const windows=[]
  for(let i=0;i*block<span-.02;i++){
    const a=Math.floor(i*block*hz),end=Math.min(Math.floor((i+1)*block*hz),energy.length/3)
    const feature=new Float64Array(12)
    let total=0
    for(let n=a;n<end;n++){
      const base=Math.floor(4*(n-a)/(end-a))*3
      for(let b=0;b<3;b++){
        const v=energy[n*3+b]
        feature[base+b]+=v
        total+=v*v
      }
    }
    const power=Math.sqrt(total/Math.max(1,end-a)),length=Math.hypot(...feature)||1
    for(let i=0;i<feature.length;i++)feature[i]/=length
    windows.push({at:i*block,power,feature,repeat:0})
  }
  const powers=windows.map(w=>w.power),peak=Math.max(...powers),mid=percentile(powers,.5)
  if(peak<.001||peak-percentile(powers,.15)<peak*.075)return [{kind:'part',at:0}]
  for(let i=0;i<windows.length;i++)for(let j=i+3;j<windows.length;j++){
    const a=windows[i],b=windows[j]
    if(Math.min(a.power,b.power)<.53*Math.max(a.power,b.power))continue
    let dot=0
    for(let k=0;k<12;k++)dot+=a.feature[k]*b.feature[k]
    const score=clamp((dot-.85)/.15,0,1)*Math.min(a.power,b.power)/Math.max(.0001,a.power,b.power)
    a.repeat=Math.max(score,a.repeat);b.repeat=Math.max(score,b.repeat)
  }
  let best=-1
  for(const [i,w] of windows.entries()){
    const prev=windows[i-1]||w,next=windows[i+1]||w
    w.loud=.7*w.power+.15*(prev.power+next.power)
    if(best<0||w.loud>windows[best].loud)best=i
  }
  const result=[]
  for(const [i,w] of windows.entries()){
    let kind='verse'
    if(w.loud<Math.max(mid*.65,peak*.28)){
      kind=i===0||result.at(-1)?.kind==='intro'?'intro':i===windows.length-1?'outro':'break'
    }else if(w.loud>=Math.max(peak*.6,mid*1.03)&&w.repeat>.42||w.loud>peak*.83&&w.loud>mid*1.08)kind='chorus'
    if(i===best&&w.loud>mid*1.04&&span-w.at>block*.43)kind='peak'
    if(!i||kind!==result.at(-1)?.kind&&span-w.at>=block*.38)result.push({kind,at:w.at})
  }
  return result
}
export function musicEnvelope(data,plan,track,uid){
  const {energy,hz,pulse}=data
  if(!energy?.length)throw Error('未找到可分析的声音。')
  const peaks=[0,0,0],hist=Array.from({length:3},()=>new Uint32Array(512)),counts=[0,0,0]
  for(let i=0;i<energy.length;i++){
    const b=i%3,v=energy[i]
    if(v<.0005)continue
    peaks[b]=Math.max(peaks[b],v)
    hist[b][Math.min(511,Math.floor(v*256))]++;counts[b]++
  }
  const peak=Math.max(...peaks)
  if(peak<.0005)throw Error('这条音轨没有可用的声音，请换一条音轨。')
  const ref=hist.map((h,i)=>{
    let n=counts[i]*.04,j=511
    while(j>0&&n>h[j])n-=h[j--]
    return Math.max(.0005,peak*.075,peaks[i]*.28,(j+.5)/256)
  })
  const parts=songSections(energy,hz,plan.seconds,pulse)
  const encode=(i,b)=>Math.round(255*Math.pow(clamp((Math.max(energy[i+b]||0,energy[i+b+3]||0)/ref[b]-.012)/.988,0,1),.76))
  const chunks=[]
  for(let i=0;i<energy.length;i+=6)chunks.push(pack(encode(i,0),encode(i,1),encode(i,2)))
  const source=track.route[0].l
  return {id:uid,track:track.id,name:track.name,asset:track.asset.id,anchor:source.id,origin:source.origin/plan.fps,
    start:plan.start,span:plan.seconds,hz:hz/2,bytes:chunks.join(''),parts}
}
const lookup=new WeakMap()
export function sheetStart(p,sheet){
  let map=lookup.get(p.layers)
  if(!map){map=new Map(p.layers.map(l=>[l.id,l]));lookup.set(p.layers,map)}
  const source=map.get(sheet.anchor)
  return sheet.start+(source?source.origin/p.fps-sheet.origin:0)
}
export function driveLayer(l,p,f){
  const d=l.musicDrive,sheet=p.rhythms?.[d.id]
  if(!sheet||d.enabled===false)return l
  const t=f/p.fps-sheetStart(p,sheet)-d.offset/1000
  if(t<0||t>=sheet.span)return l
  const a={...l}
  for(const [b,{target,amount}] of d.bands.entries()){
    if(target==='none'||amount===0)continue
    let v=level(sheet,t,b)
    // Stateless decay keeps the same pose on seeks, reversals and exports.
    if(d.decay)for(let i=1;i<=8;i++)v=Math.max(v,level(sheet,t-i*d.decay/8000,b)*(1-i/9))
    const power=amount*clamp((v-d.gate/100)/(1-d.gate/100),0,1)
    if(!power)continue
    if(target==='shake'){
      const w=t*(49+b*23)
      a.x+=power*(.69*Math.sin(w)+.31*Math.sin(1.71*w))
      a.y+=power*(.69*Math.cos(.83*w)+.31*Math.sin(1.19*w))
    }else if(target==='scale')a.scale=Math.max(.01,a.scale*(1+power/100))
    else if(target==='depth')a.z+=power
    else if(target==='turn')a.rz+=power
    else if(target==='jump')a.y-=power
    else if(target==='opacity')a.opacity=clamp(a.opacity+power,0,100)
    else if(target==='particles'&&a.type==='particles')a.particleSize=clamp(a.particleSize*(1+power/100),.1,2000)
    else if(target==='density'&&a.type==='particles')a.count=clamp(Math.round(a.count*(1+power/100)),1,30000)
    else if(target==='light'&&a.type==='light')a.intensity=clamp(a.intensity+power,0,10000)
  }
  return a
}
export function verifyRhythms(p){
  const invalid=()=>{throw Error('音乐联动数据无效，请检查工程副本。')}
  if(p.rhythms!=null){
    if(typeof p.rhythms!=='object'||Array.isArray(p.rhythms))invalid()
    for(const [id,s] of Object.entries(p.rhythms)){
      if(!s||!(/^[a-z0-9]{4,32}$/).test(id)||s.id!==id||![s.name,s.asset,s.track,s.anchor,s.bytes].every(a=>typeof a==='string')||
          ![s.start,s.span,s.hz,s.origin].every(Number.isFinite)||s.span<=0||s.hz<=0||s.hz>100||
          !s.bytes.length||s.bytes.length>1200000||s.bytes.length%4||!/^[A-Za-z0-9+/]+$/.test(s.bytes)||
          !Array.isArray(s.parts)||s.parts.length>2048||s.parts.some(q=>!Number.isFinite(q.at)||q.at<0||q.at>=s.span||!Object.hasOwn(songParts,q.kind)))invalid()
    }
  }
  for(const l of p.layers){
    const d=l.musicDrive
    if(!d)continue
    if(!p.rhythms||!Object.hasOwn(p.rhythms,d.id)||!Array.isArray(d.bands)||d.bands.length!==3||
      d.bands.some(b=>!Object.hasOwn(driveTargets,b.target)||!Number.isFinite(b.amount)||Math.abs(b.amount)>2000)||
      ![d.offset,d.decay,d.gate].every(Number.isFinite)||d.gate<0||d.gate>=100||d.decay<0||d.decay>5000)invalid()
  }
}
export function pruneSheets(p){
  if(!p.rhythms)return
  const used=new Set(p.layers.map(l=>l.musicDrive?.id))
  for(const id of Object.keys(p.rhythms))if(!used.has(id))delete p.rhythms[id]
  if(!Object.keys(p.rhythms).length)delete p.rhythms
}
export function applyDrive(p,ids,sheet,d){
  const idSet=new Set(ids)
  const layers=p.layers.filter(l=>idSet.has(l.id)&&!['audio','adjust'].includes(l.type))
  if(!layers.length)return {error:'请先选择要响应音乐的图层。'}
  if(layers.some(l=>l.locked))return {error:'有联动图层被锁定，请先解锁。'}
  if(d){
    if(!d.bands.some(b=>b.target!=='none'&&b.amount!==0))return {error:'请至少为一个频段选择动作并设置幅度。'}
    if(!sheet)return {error:'请先分析音轨。'}
    p.rhythms??={}
    p.rhythms[sheet.id]=sheet
  }
  for(const l of layers){
    if(d)l.musicDrive={...structuredClone(d),id:sheet.id}
    else delete l.musicDrive
  }
  pruneSheets(p)
  return {count:layers.length}
}
