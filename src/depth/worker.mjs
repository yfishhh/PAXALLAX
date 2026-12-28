import {inferFrame} from './analyze.mjs'
import {selectDepthRegion} from './fill.mjs'
import {packDepth} from './codec.mjs'
import {importDepth,depthPNG} from './png.mjs'

let last=null
self.onmessage=async({data:q})=>{
  try{
    if(q.type==='fill'){
      const result=selectDepthRegion(q.rgba,q.w,q.h,q.u,q.v,q.tolerance,q.feather)
      self.postMessage({id:q.id,result})
    }else if(q.type==='file'){
      const {data,w,h}=await importDepth(q.file)
      self.postMessage({id:q.id,result:packDepth(data,w,h)})
    }else if(q.type==='png'){
      self.postMessage({id:q.id,result:await depthPNG(q.data,q.w,q.h)})
    }else{
      const {record,state}=inferFrame(q.raw,q.rgba,q.shape,q.continue?last:null,q.amount,q.bits)
      last=state
      self.postMessage({id:q.id,result:record})
    }
  }catch(err){self.postMessage({id:q.id,error:err.message})}
}
