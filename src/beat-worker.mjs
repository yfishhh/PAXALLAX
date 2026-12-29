import {scanDrums} from './beat-analysis.mjs'

self.onmessage=({data})=>{
  try{
    const {events,peaks,energy}=scanDrums(data.samples,true)
    self.postMessage({events,peaks,energy},[peaks.buffer,energy.buffer])
  }catch(e){self.postMessage({error:e.message||'声音分析中断，请缩短工作区后再试'})}
}

