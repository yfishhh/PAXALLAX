import {releaseUI} from './large-project.mjs'

// Each media type has a separate cost. Keep at most one mesh parser, two
// decoders and a small number of outstanding file opens. Preserve document
// order even when a broken link responds much later than the next item.
export async function restoreAssets(assets,restore,active,progress){
  const lanes=[[],[],[]],cursor=[0,0,0],busy=[0,0,0],max=[5,2,1],failed=[]
  for(let i=0;i<assets.length;i++){
    const type=assets[i].type
    lanes[type==='image'?0:type==='model'?2:1].push(i)
  }
  let done=0,last=performance.now(),handoff=null,paintBy=last+5
  function take(){
    let first=Infinity,lane=-1
    for(let n=0;n<lanes.length;n++){
      const i=lanes[n][cursor[n]]
      if(busy[n]<max[n]&&i<first){first=i;lane=n}
    }
    if(lane<0)return null
    cursor[lane]++;busy[lane]++
    return [first,lane]
  }
  async function run(){
    while(active()){
      // Built-in art is drawn synchronously. Share a yield between all
      // lanes so a long list cannot fill the entire turn with microtasks.
      if(handoff||assets[lanes[0][cursor[0]]]?.basis&&performance.now()>=paintBy){
        await (handoff??=releaseUI().then(()=>{handoff=null;paintBy=performance.now()+5}))
        if(!active())return
      }
      const step=take()
      if(!step)return
      const [i,lane]=step,a=assets[i]
      try{await restore(a)}
      catch(e){failed[i]={name:a.name,id:a.id,reason:e?.message||String(e)}}
      finally{busy[lane]--}
      if(!active())return
      done++
      const now=performance.now()
      if(done<assets.length&&now-last>160){last=now;progress(done)}
    }
  }
  await Promise.all(Array.from({length:Math.min(5,assets.length)},run))
  return failed.filter(Boolean)
}
