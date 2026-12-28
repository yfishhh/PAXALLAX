// Read MP4 structural metadata on desktop import. Only ftyp, moov and the
// 8/16-byte top-level box headers are allowed. A multi-GB mdat is skipped by
// its declared size; there are no reads at or beyond the first media byte
// of that box. Absolute sample offsets in stco/co64 still address the file.
export async function movieDirectory(read){
  let offset=0,brand
  const exact=async(start,length)=>{
    const data=await read(start,length)
    if(data.byteLength!==length)throw Error('short MP4 metadata')
    return data
  }
  for(let count=0;count<32;count++){
    const header=new DataView(await exact(offset,8))
    const kind=header.getUint32(4)
    let length=header.getUint32(0),min=8
    if(length===1){
      length=Number(new DataView(await exact(offset+8,8)).getBigUint64(0))
      min=16
    }
    if(!Number.isSafeInteger(offset+length)||length<min)throw Error('invalid MP4 metadata size')
    if(kind===0x66747970){ // ftyp
      if(brand||length>4096||length<min+8)throw Error('invalid MP4 brand')
      brand=new Uint8Array(await exact(offset,length))
    }else if(kind===0x6d6f6f76){ // moov
      if(!brand||length>8*1024*1024)throw Error('unsupported MP4 directory')
      const data=new Uint8Array(brand.length+length)
      data.set(brand)
      for(let i=0;i<length;i+=2097152){
        const part=await exact(offset+i,Math.min(2097152,length-i))
        data.set(new Uint8Array(part),brand.length+i)
      }
      return data.buffer
    }
    offset+=length
  }
  throw Error('unsupported MP4 layout')
}
