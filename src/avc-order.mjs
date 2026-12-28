// Local decoder configuration only. A progressive AVC recording can present
// frames in decode order yet omit its VUI output-order bound. Some hardware
// paths then retain a whole decoded picture buffer. Signal zero reordering
// only for the unambiguous case below. Never rewrite samples or project data.
// ITU-T H.264, 7.3.2.1.1, Table A-1 and Annex E.
const limits={30:8100,31:18000,32:20480,40:32768,41:32768,42:34816,50:110400,51:184320,52:184320}
function ue(x){
  const value=(x+1).toString(2)
  return '0'.repeat(value.length-1)+value
}

function describe(sps){
  if((sps[0]&159)!==7||sps[1]!==100||sps[2]!==0||!limits[sps[3]])return
  let raw='',zeros=0
  for(let i=1;i<sps.length;i++){
    const b=sps[i]
    if(zeros===2&&b===3){
      if(i+1>=sps.length||sps[i+1]>3)return
      zeros=0
      continue
    }
    raw+=b.toString(2).padStart(8,'0')
    zeros=b?0:zeros+1
  }
  let pos=24
  function take(n=1){
    if(pos+n>raw.length)throw RangeError()
    const start=pos
    pos+=n
    return parseInt(raw.slice(start,pos),2)
  }
  function number(){
    let n=0
    while(!take())if(++n>20)throw RangeError()
    return n?2**n-1+take(n):0
  }
  // High profile 8-bit 4:2:0 with one SPS, frame coding and POC type 2.
  if(number()!==0||number()!==1||number()||number()||take()||take())return
  if(number()>12||number()!==2)return
  const refs=number()
  if(take())return
  const cols=number()+1,rows=number()+1
  const dpb=Math.min(16,Math.floor(limits[sps[3]]/(cols*rows)))
  if(!refs||refs>dpb||!take())return
  take()
  if(take())for(let i=0;i<4;i++)number()
  if(!take())return
  // Preserve colour, timing, aspect, cropping and every other existing bit.
  if(take()&&take(8)===255)take(32)
  if(take())take()
  if(take()){
    take(4)
    if(take())take(24)
  }
  if(take()){number();number()}
  if(take()){take(32);take(32);take()}
  // Never override HRD, picture structure or an encoder-specified limit.
  if(take()||take()||take()||!/^010{0,15}$/.test(raw.slice(pos)))return
  // Signal the inferred limits explicitly, changing only the reorder depth.
  raw=raw.slice(0,pos)+'11'+[2,1,15,15,0,dpb].map(ue).join('')+'1'
  raw=raw.padEnd(Math.ceil(raw.length/8)*8,'0')
  const nal=[sps[0]]
  for(let j=0;j<raw.length;j+=8){
    const b=parseInt(raw.slice(j,j+8),2)
    if(b<=3&&nal.at(-1)===0&&nal.at(-2)===0)nal.push(3)
    nal.push(b)
  }
  return nal
}

export function orderedAvc(config,inOrder){
  if(!inOrder||!/^avc1\.6400/i.test(config.codec)||!config.description)return
  const data=new Uint8Array(config.description)
  if(data[0]!==1||data[4]!==255||data[5]!==225)return
  const n=data[6]*256+data[7],tail=8+n
  if(n<5||n>512||tail+4>data.length||data[tail]!==1||data[1]!==data[9]||data[2]!==data[10]||data[3]!==data[11])return
  const pps=data[tail+1]*256+data[tail+2]
  if(pps<2||tail+3+pps>data.length||(data[tail+3]&31)!==8)return
  let nal
  try{nal=describe(data.subarray(8,tail))}catch{return}
  if(!nal)return
  const result=new Uint8Array(data.length+nal.length-n)
  result.set(data.subarray(0,6))
  result[6]=nal.length>>8;result[7]=nal.length&255
  result.set(nal,8)
  result.set(data.subarray(tail),8+nal.length)
  return result
}
