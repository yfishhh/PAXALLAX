// Keep encoded frame strings out of structuredClone. A long sequence can
// contain hundreds of megabytes, while an undo snapshot might change only
// a transform. The editable dictionaries and controls remain independent.
function isolate(layer){
  const {strokes}=layer.depthMap
  return {...layer,depthMap:{...layer.depthMap,frames:{},
    strokes:strokes.map(line=>line.region?{...line,region:null}:line)}}
}
function attach(layer,source){
  const out=layer.depthMap.frames
  source.depthMap.strokes.forEach((line,i)=>{
    if(line.region)layer.depthMap.strokes[i].region={...line.region,mask:{...line.region.mask}}
  })
  for(const [key,value] of Object.entries(source.depthMap.frames))out[key]={...value}
  return layer
}
export function layerDraft(l){
  return l.depthMap?attach(structuredClone(isolate(l)),l):structuredClone(l)
}
export function docDraft(source){
  const maps=[]
  function without(c,key){
    if(!c.layers.some(l=>l.depthMap))return c
    return {...c,layers:c.layers.map((l,i)=>{
      if(!l.depthMap)return l
      maps.push([key,i,l])
      return isolate(l)
    })}
  }
  const root=without(source,null)
  const entries=Object.entries(source.comps||{}).map(([k,c])=>[k,without(c,k)])
  if(!maps.length)return structuredClone(source)
  const result=structuredClone(source.comps?{...root,comps:Object.fromEntries(entries)}:root)
  for(const [key,i,from] of maps)attach((key===null?result:result.comps[key]).layers[i],from)
  return result
}

// Count the exact UTF-8 length without creating another copy of every
// base64 payload. The caller uses this for an early, non-destructive warning.
export function projectBytes(project){
  let encoded=0
  const json=JSON.stringify(project,(k,value)=>{
    if(k==='bytes'&&typeof value==='string'&&value.length>4096&&/^[a-zA-Z0-9+/=]+$/.test(value)){
      encoded+=value.length;return ''
    }
    return value
  })
  return encoded+new Blob([json]).size
}
