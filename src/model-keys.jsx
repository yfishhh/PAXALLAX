import {useLayoutEffect,useRef} from 'react'

// The app's single keyboard listener handles composition, IME and modal guards.
// Mounted model tools register only their local actions, with no per-frame
// window listener churn and no stale callbacks after a mode change.
const handlers=new Set()
export function useModelKeys(actions){
  const ref=useRef(actions)
  useLayoutEffect(()=>{ref.current=actions})
  useLayoutEffect(()=>{handlers.add(ref);return ()=>handlers.delete(ref)},[])
}
export function runModelKey(id,repeat){
  for(const ref of handlers){
    if(!Object.hasOwn(ref.current,id))continue
    if(!repeat||['smaller','larger','bonePrev','boneNext','previousObject','nextObject'].includes(id))ref.current[id]()
    return true
  }
  return false
}
