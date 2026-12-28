// Grayscale PNG with network-order 16 bit samples, no display gamma or
// sRGB chunk. Keep the numeric data intact on a depth export/import cycle.
import {crc32,MAX_SAMPLES} from './codec.mjs'
const signature=new Uint8Array([137,80,78,71,13,10,26,10])
const pngInvalid=()=>{throw Error('灰度图数据不完整，请换一张 PNG 重试。')}
function block(type,data){
  const b=new Uint8Array(data.length+12),d=new DataView(b.buffer)
  d.setUint32(0,data.length)
  for(let j=0;j<4;j++)b[j+4]=type.charCodeAt(j)
  b.set(data,8)
  d.setUint32(data.length+8,crc32(b.subarray(4,data.length+8)))
  return b
}
function paeth(a,b,c){
  const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c)
  return x<=y&&x<=z?a:y<=z?b:c
}
function dimensions(w,h){
  if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<1||Math.max(w,h)>8192||w*h>MAX_SAMPLES)
    throw Error('单张深度图最多 838 万像素，请缩小后重试。')
}
export async function depthPNG(data,w,h){
  dimensions(w,h)
  if(!(data instanceof Uint16Array)||data.length!==w*h)pngInvalid()
  const header=new Uint8Array(13),d=new DataView(header.buffer)
  d.setUint32(0,w);d.setUint32(4,h);header[8]=16
  const raw=new Uint8Array(2*w*h+h)
  for(let y=0,k=0;y<h;y++){
    raw[k++]=1 // Sub filters each byte separately, including the LSB.
    let prev=0
    for(let x=0;x<w;x++){
      const v=data[y*w+x]
      raw[k++]=(v>>>8)-(prev>>>8);raw[k++]=v-prev;prev=v
    }
  }
  const compressed=await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()
  return new Blob([signature,block('IHDR',header),block('IDAT',new Uint8Array(compressed)),block('IEND',new Uint8Array())],{type:'image/png'})
}
export async function readDepthPNG(file){
  if(file.size>48*1024*1024)throw Error('深度图文件过大，请使用较小的 PNG。')
  const head=new Uint8Array(await file.slice(0,33).arrayBuffer())
  if(head.length<33||!signature.every((x,i)=>x===head[i]))return null
  const w=new DataView(head.buffer).getUint32(16),h=new DataView(head.buffer).getUint32(20)
  dimensions(w,h)
  const bits=head[24],type=head[25]
  if(bits!==16||type!==0&&type!==4)return null
  if(head[28])throw Error('请将 16 位灰度图另存为非交错 PNG。')
  const buf=new Uint8Array(await file.arrayBuffer()),dv=new DataView(buf.buffer)
  const chunks=[]
  let done=false
  for(let off=8;off+12<=buf.length;){
    const size=dv.getUint32(off),p=off+8,end=p+size
    if(end+4>buf.length||dv.getUint32(end)!==crc32(buf.subarray(off+4,end)))pngInvalid()
    const tag=String.fromCharCode(...buf.subarray(off+4,p))
    if(tag==='IDAT')chunks.push(buf.subarray(p,end))
    if(tag==='IEND'){done=true;break}
    if(chunks.length>65536)pngInvalid()
    off=end+4
  }
  if(!done||!chunks.length)pngInvalid()
  const reader=new Blob(chunks).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const px=type===4?4:2,stride=w*px+1
  const raw=new Uint8Array(stride*h)
  let offset=0
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      if(value.length>raw.length-offset)pngInvalid()
      raw.set(value,offset);offset+=value.length
    }
  }finally{await reader.cancel().catch(()=>{})}
  if(offset!==raw.length)pngInvalid()
  const data=new Uint16Array(w*h)
  for(let y=0,k=0;y<h;y++){
    const mode=raw[k++]
    if(mode>4)pngInvalid()
    for(let i=0;i<stride-1;i++,k++){
      const a=i>=px?raw[k-px]:0,b=y?raw[k-stride]:0,c=y&&i>=px?raw[k-stride-px]:0
      raw[k]+=mode===0?0:mode===1?a:mode===2?b:mode===3?(a+b)>>>1:paeth(a,b,c)
      if(i%px===1)data[y*w+Math.floor(i/px)]=(raw[k-1]<<8)|raw[k]
    }
  }
  return {data,w,h}
}
export async function importDepth(file){
  const gray=await readDepthPNG(file)
  if(gray)return gray
  let bitmap
  try{bitmap=await createImageBitmap(file,{colorSpaceConversion:'none'})}
  catch{throw Error('灰度图数据不完整，请换一张 PNG 重试。')}
  const {width:w,height:h}=bitmap
  try{
    dimensions(w,h)
    const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(bitmap,0,0)
    const rgba=ctx.getImageData(0,0,w,h).data,values=new Uint16Array(w*h)
    for(let i=0,j=0;i<values.length;i++,j+=4)values[i]=Math.round((.2126*rgba[j]+.7152*rgba[j+1]+.0722*rgba[j+2])*257)
    return {data:values,w,h}
  }finally{bitmap.close()}
}
