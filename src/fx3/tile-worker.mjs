import {renderProof} from './proof.mjs'
import {renderPreset} from './preset-proof.mjs'

// The caller sends a synthetic chart request or an explicitly captured
// still. There is no project decoder, preview clock or future video input.
self.onmessage=async({data:{seq,type,id,preset,source,time}})=>{
  try{
    if(type){
      const output=renderPreset(type,id,preset)
      const blob=await output.convertToBlob({type:'image/webp',quality:.88})
      self.postMessage({seq,url:new FileReaderSync().readAsDataURL(blob)})
    }else{
      const output=renderProof(id,source,time)
      const bitmap=output.transferToImageBitmap()
      self.postMessage({seq,bitmap},[bitmap])
    }
  }catch(e){self.postMessage({seq,error:e?.message||String(e)})}
  finally{source?.close()}
}
