// Find the nearest visible slow shot on the playback clock. playIn/playOut
// map nested layer ranges to composition frames. sampleActive wins for warped
// time. Never scan a timeline frame by frame or prime outside the work area.
export function nextSlowShot(tracks,f,start,end,loop,limit){
  let best=null
  for(const l of tracks){
    if(l.type!=='video'||l.hidden||!l.fx?.some(fx=>fx.type==='flowSlow'&&fx.enabled))continue
    const low=Math.max(start,Math.ceil(l.playIn??l.start)),high=Math.min(end,Math.ceil(l.playOut??l.end))
    if(!(low<high))continue
    const active=l.sampleActive??(low<=f&&f<high)
    if(active)return {lead:0,track:l}
    const lead=low>f?low-f:loop&&low<f?end-f+low-start:Infinity
    if(lead<limit&&lead<(best?.lead??Infinity))best={lead,track:l}
  }
  return best
}

// The idle setting stays unchanged. During smooth, ordered playback, a
// measured slow-motion deficit may require a larger active queue. Keep
// filling it while the clock runs, or the extra lead would immediately
// drain back to the idle limit. The short 1 s mode remains a hard cap.
export function playbackAhead(cache,fps,playing,target){
  if(!playing||!cache.continuous||!cache.smooth||cache.ahead<3||!target)return cache.ahead
  return Math.max(cache.ahead,Math.min(8,(target-1)/fps))
}

// Warm only the analysis engine when a cut is farther away. It needs
// the padded dimensions, never source pixels or a displaced playhead.
export function motionWarmup(cache,fps,playing){
  const frames=slowLookahead(cache,fps)
  if(!playing||!cache.smooth||!frames)return frames
  const ahead=cache.ahead<0?6:cache.ahead
  return Math.max(frames,Math.ceil(fps*Math.max(6,ahead+3)))
}
// Respect the user's ready-frame budget when parking the playhead.
// An unlimited work area should not stall intro footage for a distant cut.
export function slowLookahead(cache,fps){
  return cache.continuous&&cache.ahead?
    Math.max(0,Math.min(cache.capacity()-1,Math.ceil(fps*(cache.ahead<0?2.5:Math.min(2.5,cache.ahead))))):0
}

