// Only a live preview can opt in. A full document, including inactive
// tracks, remains available to the inspector, expressions and parenting.
export function presentationLayers(raw,frame,at,live,calculate,include=null){
  const byId=new Map(),ready=new Array(raw.length),candidates=[]
  const resolve=i=>ready[i]??=calculate(raw[i],i)
  for(let i=0;i<raw.length;i++){
    const layer=raw[i]
    byId.set(layer.id,i)
    if(include&&!include(layer))continue
    // Activation is normally fixed on the original clock. Shutter samples
    // can straddle a light cut. Imported projects may animate a limit.
    if(live(layer,frame)||at!==frame&&live(layer,at)||
        layer.k.start||layer.k.end||layer.k.hidden||
        layer.expr?.start||layer.expr?.end||layer.expr?.hidden){
      candidates.push(resolve(i))
    }
  }
  function lookup(id){
    const i=byId.get(id)
    if(i!==undefined)return resolve(i)
  }
  let all,full
  function layers(){
    if(!all){
      for(let i=0;i<raw.length;i++)resolve(i)
      all=ready
    }
    return all
  }
  return {candidates,lookup,layers,map:()=>full??=new Map(layers().map(l=>[l.id,l]))}
}

export const sceneItem=(scene,id)=>scene.lookup?scene.lookup(id):scene.map.get(id)
