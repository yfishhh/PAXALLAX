import {simulate} from './newton.mjs'
import {sampleKinematics,localTracks} from './newton-bake.mjs'
let job
self.onmessage=({data})=>{
  try{
    if(data.bake){
      if(!job)throw Error('请等待预览计算完成')
      const {p,opts,bodies,records}=job
      postMessage({tracks:localTracks(p,opts,bodies,records)})
      return
    }
    const {p,opts,bodies}=data
    if(bodies.length*opts.frames>1250000)throw Error('物体与帧数过多，请缩短区间或调整图层范围')
    sampleKinematics(p,opts,bodies)
    const records=simulate(bodies,{...opts,groundY:opts.ground?opts.groundY:null,width:p.width,height:p.height,fps:p.fps},progress=>postMessage({progress}))
    job={p,opts,bodies,records}
    const frames=new Float32Array(records.length*opts.frames*3)
    for(let i=0;i<records.length;i++)records[i].frames.forEach(({x,y,a},n)=>{
      const k=(i*opts.frames+n)*3;frames[k]=x;frames[k+1]=y;frames[k+2]=a
    })
    postMessage({frames,breaks:records.flatMap(r=>r.breaks||[])},[frames.buffer])
  }catch(e){postMessage({error:e.message||String(e)})}
}

