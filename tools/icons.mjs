import fs from 'node:fs'
import {Resvg} from '@resvg/resvg-js'

export function buildIcons(out){
  for(const name of ['mark','favicon'])fs.copyFileSync('assets/'+name+'.svg',out+'/'+name+'.svg')
  const path=fs.readFileSync('assets/mark.svg','utf8').match(/<path[^>]*\/>/)[0]
  if(!fs.readFileSync('assets/favicon.svg','utf8').includes(path))throw Error('Icon silhouettes differ')
  const png=(size,body)=>new Resvg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="'+size+'" height="'+size+'" fill="#fff">'+body+'</svg>').render().asPng()
  fs.writeFileSync(out+'/icon.png',png(128,path))
  const sizes=[16,20,24,32,40,48,64,96,128,256]
  const head=Buffer.alloc(6+sizes.length*16)
  head.writeUInt16LE(1,2)
  head.writeUInt16LE(sizes.length,4)
  let offset=head.length
  const images=sizes.map((size,i)=>{
    const inset=size<32?2:3
    const img=png(size,'<rect width="32" height="32" rx="7" fill="#0b0b0b"/><g transform="translate('+inset+' '+inset+') scale('+(1-inset/16)+')">'+path+'</g>')
    const j=6+16*i
    head[j]=head[j+1]=size%256
    head.writeUInt16LE(1,j+4);head.writeUInt16LE(32,j+6)
    head.writeUInt32LE(img.length,j+8);head.writeUInt32LE(offset,j+12)
    offset+=img.length
    return img
  })
  fs.writeFileSync('build/icon.ico',Buffer.concat([head,...images]))
}
