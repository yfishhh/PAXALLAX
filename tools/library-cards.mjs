// Offline asset build. Use the same original chart and settings as the app,
// with no project, user preset, example project or file-system media input.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {launch} from '../tests/browser.mjs'

const target=process.argv[2]||'src/fx3/library.pxt'
const sizes=new Map(),buffer=[],index=Object.create(null)
let offset=0,checked=0
function encode(items){
  // Preserve the RGB channels of transparent pixels in wipes as well.
  // Some WebP encoders discard these even in lossless mode.
  const png=items.some(item=>item.alpha)
  const frames=items.map(item=>Buffer.from(item.bytes,'base64'))
  const run=spawnSync('PAXALLAX3.2/encoder/ffmpeg.exe',[
    '-nostdin','-loglevel','error','-threads','1','-f','rawvideo','-pixel_format','rgba','-video_size',items[0].w+'x'+items[0].h,'-i','pipe:0',
    '-an',...(png?['-pix_fmt','rgba','-c:v','png']:['-pix_fmt','bgra','-c:v','libwebp','-lossless','1']),'-compression_level','4','-f','image2pipe','pipe:1'
  ],{windowsHide:true,input:Buffer.concat(frames),maxBuffer:48*1024*1024})
  if(run.error)throw run.error
  assert.equal(run.status,0,run.stderr.toString())
  const src=run.stdout
  let cursor=0
  const decoded=[]
  for(const {key} of items){
    let size=8
    if(png){
      assert.equal(src.toString('ascii',cursor+1,cursor+4),'PNG',key)
      for(;;){
        const type=src.toString('ascii',cursor+size+4,cursor+size+8)
        size+=src.readUInt32BE(cursor+size)+12
        if(type==='IEND')break
      }
    }else{
      assert.equal(src.toString('ascii',cursor,cursor+4),'RIFF',key)
      assert.equal(src.toString('ascii',cursor+8,cursor+12),'WEBP')
      size+=src.readUInt32LE(cursor+4)
    }
    assert.ok(cursor+size<=src.length&&size>=30)
    const image=src.subarray(cursor,cursor+size)
    assert.ok(!Object.hasOwn(index,key))
    index[key]=png?[offset,size,1]:[offset,size]
    buffer.push(image)
    sizes.set(key[0],(sizes.get(key[0])||0)+size)
    decoded.push({type:png?'image/png':'image/webp',image:image.toString('base64')})
    offset+=size
    cursor+=size
  }
  assert.equal(cursor,src.length)
  const pixelCheck=spawnSync('PAXALLAX3.2/encoder/ffmpeg.exe',[
    '-nostdin','-loglevel','error','-threads','1','-f','image2pipe','-vcodec',png?'png':'webp','-i','pipe:0',
    '-an','-pix_fmt','rgba','-f','rawvideo','pipe:1'
  ],{windowsHide:true,input:src,maxBuffer:48*1024*1024})
  assert.equal(pixelCheck.status,0,pixelCheck.stderr.toString())
  const original=Buffer.concat(frames)
  if(!pixelCheck.stdout.equals(original)){
    const k=original.findIndex((v,j)=>pixelCheck.stdout[j]!==v)
    throw Error(JSON.stringify([items[0].key,original.length,pixelCheck.stdout.length,k,original.subarray(k-k%4,k-k%4+4),pixelCheck.stdout.subarray(k-k%4,k-k%4+4)]))
  }
  return decoded
}
const {page,url,errors,close}=await launch()
try{
  await page.goto(url+'/tests/render.html')
  const counts=await page.evaluate(async()=>{
    const {effects}=await import('/src/fx3/browse.mjs')
    const {renderProof}=await import('/src/fx3/proof.mjs')
    const {renderPreset}=await import('/src/fx3/preset-proof.mjs')
    const {impacts,transitions}=await import('/src/catalog.mjs')
    window.groups={
      f:effects.map(({id})=>['f'+id,()=>renderProof(id)]),
      i:impacts.map((_,id)=>['i'+id,()=>renderPreset('单帧',id)]),
      t:transitions.map((_,id)=>['t'+id,()=>renderPreset('转场',id)])
    }
    window.copy=document.createElement('canvas')
    window.copy.width=224;window.copy.height=126
    const g=window.copy.getContext('2d',{willReadFrequently:true})
    window.readPixels=cv=>{
      if(window.copy.width!==cv.width)window.copy.width=cv.width
      if(window.copy.height!==cv.height)window.copy.height=cv.height
      g.clearRect(0,0,224,126)
      g.drawImage(cv,0,0)
      return g.getImageData(0,0,cv.width,cv.height).data
    }
    return Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]))
  })
  console.log(counts)
  for(const [kind,n] of Object.entries(counts).reverse())for(let start=0;start<n;start+=24){
    const items=await page.evaluate(({kind,start})=>{
      window.raw=[]
      return window.groups[kind].slice(start,start+24).map(([key,draw])=>{
        const cv=draw(),data=window.readPixels(cv)
        window.raw.push(data)
        if(!data.some((v,i)=>i%4===3&&v>0))throw Error('Empty tile '+key)
        let bytes=''
        for(let i=0;i<data.length;i+=8192)bytes+=String.fromCharCode(...data.subarray(i,i+8192))
        return {key,bytes:btoa(bytes),w:cv.width,h:cv.height,alpha:data.some((v,i)=>i%4===3&&v!==255)}
      })
    },{kind,start})
    const decoded=encode(items)
    const validation=await page.evaluate(async data=>{
      for(let i=0;i<data.length;i++){
        const {image,type,key,w,h}=data[i]
        const blob=new Blob([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],{type})
        const frame=await createImageBitmap(blob)
        if(frame.width!==w||frame.height!==h)return [key,'size',frame.width,frame.height,w,h]
        const pixels=window.readPixels(frame)
        frame.close()
        // The browser premultiplies on draw. For translucent edges compare
        // displayed intensities in premultiplied space after 8-bit rounding.
        const src=window.raw[i],bad=pixels.findIndex((v,j)=>{
          if(v===src[j])return false
          const a=src[j-j%4+3]
          return j%4===3||a===255||Math.abs(Math.round(v*a/255)-Math.round(src[j]*a/255))>1
        })
        if(bad!==-1)return [key,'pixel',bad,src[bad],pixels[bad],src[bad-bad%4+3],pixels[bad-bad%4+3]]
      }
      return null
    },items.map(({key,w,h},i)=>({...decoded[i],key,w,h})))
    assert.equal(validation,null,JSON.stringify(validation))
    checked+=items.length
    if(checked%120<items.length)console.log('Checked',checked,offset)
  }
  assert.deepEqual(errors,[])
  assert.ok(checked>=700)
  const header=Buffer.from(JSON.stringify(index)),prefix=Buffer.alloc(8)
  prefix.write('PXT1')
  prefix.writeUInt32LE(header.length,4)
  const result=Buffer.concat([prefix,header,...buffer])
  fs.writeFileSync(target,result)
  console.log('Exact lossless RGBA round-trip',checked,'cards',result.length,'bytes',sizes)
}finally{await close()}

