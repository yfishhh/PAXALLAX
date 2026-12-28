import {flowActive,retimed} from './retime.mjs'

// If several instances of the same precomposition need precisely the same
// media sample, seek and decode it once. Downstream transforms, audio and
// layer effects are still evaluated independently. Never share adjacent
// frames, motion fields or asynchronous source-time histories.
export function sharedInputs(tracks){
  if(tracks.length<2)return
  let byAsset,aliases
  for(const l of tracks){
    if(!l.id.includes('/')||l.type!=='video'||l.pathRetime||l._stepped||retimed(l)||flowActive(l)||
      !Number.isFinite(l.sampleSeconds))continue
    const index=byAsset??=new Map()
    let times=index.get(l.asset)
    if(!times)index.set(l.asset,times=new Map())
    if(times.has(l.sampleSeconds))(aliases??=new Map()).set(l.id,times.get(l.sampleSeconds))
    else times.set(l.sampleSeconds,l.id)
  }
  return aliases
}

// Two instances of a plain precomp sometimes play the same movie twice.
// Equal instantaneous times are insufficient (two remaps can cross).
// Require matching source and edit bounds, rate and current timestamp.
// Pick at most one group, since the low-latency audio sink is exclusive.
export function repeatedSound(tracks,eligible){
  if(tracks.length<2)return
  let files
  for(const l of tracks){
    if(l.type!=='video'||!l.id.includes('/')||!l.sampleActive||l.speed!==1||l.muted||
      l._stepped||l._detached||retimed(l)||!Number.isFinite(l.sampleSeconds)||!eligible(l))continue
    const groups=files??=new Map()
    let group=groups.get(l.asset)
    if(!group)groups.set(l.asset,group=[])
    group.push(l)
  }
  if(!files)return
  for(const group of files.values()){
    const [first]=group
    if(group.length>1&&group.every(l=>l.sampleSeconds===first.sampleSeconds&&
      l.origin===first.origin&&l.start===first.start&&l.end===first.end&&
      l.playIn===first.playIn&&l.playOut===first.playOut&&l.source===first.source))return group
  }
}
