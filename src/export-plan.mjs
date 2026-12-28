import {holdCuts} from './ahead-plan.mjs'

// Holds are identified from source data, never from the preview cache. Do not
// suppress a sub-frame sample around a cut or an animated raster format.
export function stillIntervals(p,options){
  if(options.smooth||p.layers.some(l=>l.type!=='audio'&&(
    l.motionBlur||l.masks?.length||l.matteSource||l.mask&&l.mask!=='none'||
    l.grade?.enabled||l.roto||l.paint||l.type==='image'&&!/\.(?:bmp|jpe?g)$/i.test(p.assets?.find(a=>a.id===l.asset)?.name||'')
  )))return null
  return holdCuts(p)
}

// This path consumes original encoded packets. Complex source clocks keep
// the same element-based accuracy path as still exports.
export function linearTrack(p){
  if(p.layers.some(l=>l.type==='comp'||l.fx?.some(f=>f.enabled!==false&&f.type==='stepTime')))return null
  const tracks=p.layers.filter(l=>l.type==='video')
  if(tracks.length!==1)return null
  const l=tracks[0]
  if(l.hidden||l.reversed||l.remapOn||l.pathRetime||l.sampleSeconds!=null||!(l.speed>0)||l.planePin?.enabled||l.surfaceTrack)return null
  const a=p.assets?.find(a=>a.id===l.asset)
  return a&&/\.mp4$/i.test(a.name)?l:null
}

export function validLinearTable(t,a){
  if(!t?.config||!a||!t.pts||!t.order||!Number.isFinite(t.duration)||t.duration<=0||!Number.isFinite(a.duration)||a.duration<=0)return false
  const c=t.config,colour=c.colorSpace
  if(!/^avc[13]\.(42|4d|58|64)/i.test(c.codec)||c.codedWidth!==a.width||c.codedHeight!==a.height||
    !colour||!['bt709','smpte170m','bt470bg'].includes(colour.matrix)||
    !['bt709','smpte170m','iec61966-2-1',null].includes(colour.transfer))return false
  if(t.pts[t.order[0]]!==0||t.order.length<2)return false
  // decode-worker already validates every timestamp in presentation order.
  return Math.abs(t.pts[t.order.at(-1)]+t.duration-a.duration*1e6)<Math.max(3000,t.duration)
}
