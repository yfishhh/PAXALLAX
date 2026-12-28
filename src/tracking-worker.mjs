import {trackPlanar} from './planar-solve.mjs'
import {refineFeature} from './feature-refine.mjs'
import {trackGrayFrames,trackFeature} from './tracking.mjs'
self.onmessage=({data})=>{
  const {job,frames,w,h,opts}=data
  try{
    if(job==='plane'){
      const result=trackPlanar(frames,w,h,{...opts,onProgress:progress=>self.postMessage({progress})})
      self.postMessage({result})
      return
    }
    if(job==='pair'){
      const result=data.seeds.map(({seed,guides,anchor})=>{
        const result=trackFeature(frames,w,h,seed,{...opts,guides,refIndex:seed.ref||0})
        if(anchor){
          result.anchor=anchor.map(({point,obs},i)=>refineFeature(frames,w,h,point,opts.poses,i===0&&anchor.length===1?result.points:null,obs))
        }
        return result
      })
      self.postMessage({result})
      return
    }
    if(job==='point'){
      self.postMessage({result:trackFeature(frames,w,h,data.seed,opts)})
      return
    }
    const result=trackGrayFrames(frames,w,h,{...opts,onProgress:progress=>self.postMessage({progress})})
    self.postMessage({result,frames},frames.map(a=>a.buffer))
  }catch(e){
    self.postMessage({error:e?.message||'镜头求解失败'})
  }
}
