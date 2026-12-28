import {scanDrums} from './beat-analysis.mjs'

self.onmessage=({data})=>{
  try{
    const {events,peaks}=scanDrums(data.samples)
    self.postMessage({events,peaks},[peaks.buffer])
  }catch(e){self.postMessage({error:e.message||'声音分析中断，请缩短工作区后再试'})}
}

