import {fixedPicture} from './still-format.mjs'

// Back the transferable bitmap by a GPU canvas where available. Preserve
// the full source resolution, orientation and premultiplied transparent
// edges, even on systems that decode the input into a CPU bitmap.
self.onmessage=async({data})=>{
  let source
  try{
    const blob=data.blob||data
    if(!await fixedPicture(blob)){self.postMessage(null);return}
    source=await createImageBitmap(blob,{premultiplyAlpha:'premultiply'})
    if(source.width*source.height>32*1024*1024){self.postMessage(null);return}
    const canvas=new OffscreenCanvas(source.width,source.height)
    const ctx=canvas.getContext('2d')
    ctx.globalCompositeOperation='copy'
    ctx.drawImage(source,0,0)
    const bitmap=canvas.transferToImageBitmap()
    if(data.keep){
      self.postMessage({bitmap,original:source},[bitmap,source])
      source=null
    }else self.postMessage(bitmap,[bitmap])
  }catch{self.postMessage(null)}
  finally{source?.close()}
}
