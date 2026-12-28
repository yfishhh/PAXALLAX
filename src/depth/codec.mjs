// A frame stores integer samples without JPEG ringing or asynchronous DOM
// image loading. 32 adjacent prediction errors share a bit width. The
// median predictor stays within the horizontal/vertical neighbour range.
export const MAX_SAMPLES=8388608
export function binary64(bytes){
  let result=''
  for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(result)
}
function unbase64(text){
  const raw=atob(text),result=new Uint8Array(raw.length)
  for(let j=0;j<raw.length;j++)result[j]=raw.charCodeAt(j)
  return result
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1
  return n
})
export function crc32(bytes){
  let crc=0xffffffff
  for(let j=0;j<bytes.length;j++)crc=(crc>>>8)^crcTable[(crc^bytes[j])&255]
  return (crc^0xffffffff)>>>0
}
function predictor(a,i,w){
  if(!i)return 0
  if(i<w)return a[i-1]
  if(i%w===0)return a[i-w]
  const left=a[i-1],up=a[i-w],corner=a[i-w-1]
  return Math.min(Math.max(left,up),Math.max(Math.min(left,up),left+up-corner))
}
function checkSize(w,h){
  if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<1||Math.max(w,h)>8192||w*h>MAX_SAMPLES)
    throw Error('深度图尺寸超出范围。')
}
export function packDepth(values,w,h,bits=16){
  checkSize(w,h)
  const n=w*h
  if(!(values instanceof Uint16Array)||values.length!==n||![12,16].includes(bits))throw Error('深度图采样数据无效。')
  const bytes=new Uint8Array(2*n+Math.ceil(n/32)+4),group=new Uint16Array(32)
  let data=values
  if(bits===12){
    data=new Uint16Array(n)
    for(let i=0;i<n;i++)data[i]=Math.round(values[i]*4095/65535)
  }
  let pos=0
  for(let base=0;base<n;base+=32){
    const end=Math.min(base+32,n)
    let range=0
    for(let i=base;i<end;i++){
      const delta=((data[i]-predictor(data,i,w))<<(32-bits))>>(32-bits)
      const code=(delta<<1)^(delta>>31)
      group[i-base]=code;range|=code
    }
    const size=32-Math.clz32(range)
    bytes[pos++]=size
    if(!size)continue
    let buf=0,left=0
    for(let i=0;i<end-base;i++){
      buf|=group[i]<<left;left+=size
      while(left>=8){bytes[pos++]=buf;buf>>>=8;left-=8}
    }
    if(left)bytes[pos++]=buf
  }
  new DataView(bytes.buffer).setUint32(pos,crc32(bytes.subarray(0,pos)))
  return {w,h,bits,bytes:binary64(bytes.subarray(0,pos+4))}
}
const invalid=()=>{throw Error('深度图数据有缺失或损坏，请重新分析这一帧。')}
export function decodeDepth(record,validateOnly=false){
  const {w,h,bits,bytes}=record
  checkSize(w,h)
  const n=w*h
  if(![12,16].includes(bits)||typeof bytes!=='string'||bytes.length>Math.ceil((2*n+Math.ceil(n/32)+4)/3)*4)invalid()
  const b=unbase64(bytes),len=b.length-4
  if(len<=0||new DataView(b.buffer).getUint32(len)!==crc32(b.subarray(0,len)))invalid()
  const data=validateOnly?null:new Uint16Array(n),mask=(1<<bits)-1
  let pos=0
  for(let base=0;base<n;base+=32){
    if(pos>=len)invalid()
    const size=b[pos++],end=Math.min(base+32,n),amount=Math.ceil((end-base)*size/8)
    if(size>bits||pos+amount>len)invalid()
    if(validateOnly){pos+=amount;continue}
    const low=(1<<size)-1
    let buf=0,left=0
    for(let i=base;i<end;i++){
      while(left<size){buf|=b[pos++]<<left;left+=8}
      const code=buf&low
      buf>>>=size;left-=size
      data[i]=(predictor(data,i,w)+((code>>>1)^-(code&1)))&mask
    }
  }
  if(pos!==len)invalid()
  if(!validateOnly&&bits===12)for(let i=0;i<n;i++)data[i]=(data[i]<<4)|(data[i]>>8)
  return data
}
