import {SequenceReader,sequentialEligible} from './preview-decode.mjs'
import {linearTrack,validLinearTable} from './export-plan.mjs'
import {sourceTime} from './retime.mjs'
import {playingAt} from './comps.mjs'
import {resources,sourceOf,seekExact} from './media.mjs'
import {clamp} from './math.mjs'

// Own every decoded surface for the lifetime of this export. Nothing from
// a workspace viewer, cached render or reference version can reach the encoder.
export class ExportSource{
  constructor(p,enable,step){
    this.step=step
    const l=enable&&linearTrack(p)
    const r=l&&resources.get(l.asset)
    if(r?.url&&sequentialEligible(r,l,p)){
      this.reader=new SequenceReader(r)
      this.track=l
    }
  }
  source(l){
    return this.reader&&l.id===this.track.id?this.picture:sourceOf(l)
  }
  close(){
    this.reader?.close()
    this.reader=null;this.picture=null
  }
  async prepare(p,f,continuous,signal,predict=true){
    if(this.reader){
      const l=this.track,a=this.reader.resource.asset
      this.picture=null
      if(!playingAt(l,f))return
      try{
        const seconds=clamp(sourceTime(p,l,f),0,Math.max(0,a.duration-.001))
        const view=await this.reader.prepare(l,seconds,signal,p,f,predict?this.step:0)
        signal.throwIfAborted()
        const table=this.reader.table
        if(!this.checked&&!validLinearTable(table,a))throw Error('Unsupported source clock or colour')
        const frame=view._frame,space=table.config.colorSpace
        if(!frame||frame.displayWidth!==a.width||frame.displayHeight!==a.height||
          frame.colorSpace.matrix!==space.matrix||frame.colorSpace.fullRange!==space.fullRange)
          throw Error('Inconsistent video surface')
        this.checked=true
        this.picture=view
        return
      }catch(e){
        this.close()
        if(signal.aborted)throw e
        // From this frame onward, use the established accurate seek route.
      }
    }
    return seekExact(p,f,continuous,signal)
  }
}
