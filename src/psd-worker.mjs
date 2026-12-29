import {readPsd,initializeCanvas} from 'ag-psd'
import {psdLayers,checkPsd} from './psd-layers.mjs'

initializeCanvas((w,h)=>new OffscreenCanvas(w,h),(w,h)=>new ImageData(w,h))
self.onmessage=async({data:{buffer,merged,inline}})=>{
  try{
    checkPsd(buffer)
    const doc=readPsd(buffer,{skipThumbnail:true,skipLinkedFilesData:true,skipCompositeImageData:!merged,
      skipLayerImageData:merged,useImageData:true,imageResourcesWhitelist:[],totalMemoryLimit:768*1024*1024})
    const result=await psdLayers(doc,async(data,w,h,n)=>{
      if(n===1||n%5===0)self.postMessage({progress:n})
      const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d')
      ctx.putImageData(new ImageData(data,w,h),0,0)
      const blob=await c.convertToBlob({type:'image/png'})
      c.width=c.height=1
      return inline?new FileReaderSync().readAsDataURL(blob):blob
    },merged)
    self.postMessage({result})
  }catch(err){self.postMessage({error:err.message||String(err)})}
}
