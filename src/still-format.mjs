// Only replace ordinary, fixed pictures. APNG declares acTL before
// the first compressed image. Walk bounded chunk headers in the worker,
// ignoring arbitrary text or embedded EXIF thumbnails in the payload.
export async function fixedPicture(blob){
  const data=new DataView(await blob.slice(0,Math.min(65536,blob.size)).arrayBuffer())
  if(data.byteLength<8)return false
  if(data.getUint16(0)===0x424d||data.getUint16(0)===0xffd8)return true
  if(data.getUint32(0)!==0x89504e47||data.getUint32(4)!==0x0d0a1a0a)return false
  for(let i=8;i+8<=data.byteLength;){
    const n=data.getUint32(i),tag=data.getUint32(i+4)
    if(n>blob.size-i-12||tag===0x6163544c||tag===0x49454e44)return false
    if(tag===0x49444154)return true
    i+=12+n
  }
  return false
}
