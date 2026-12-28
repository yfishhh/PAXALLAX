import {sourceSignature} from './sources.mjs'
import {hasGrade} from './grade.mjs'

// A transparent child can have thousands of blank scanlines surrounding
// its titles. Bound the union of *all* shutter poses, not just the middle
// frame. Only accept plain planes and unfiltered mattes: no pass reads a
// neighbouring pixel, a different viewport, or a light/shadow atlas.
const safe=l=>(l.type==='text'||l.type==='shape'||l.type==='null'||l.type==='camera')&&
  !l.fx?.some(e=>e.enabled)&&!l.board&&!l.depthMap?.enabled&&!l.planePin?.enabled&&
  !l.masks?.length&&!l.matteBlur&&!hasGrade(l)
export function canClipExposure(p,opts){
  return opts.noDisplay&&opts.transparent&&!opts.referencePath&&!opts.plate&&!opts.observerScene&&
    p.layers.length<=16&&p.layers.every(safe)
}

export function exposureBounds(poses,cache,w,h){
  let x0=w,x1=0,y0=h,y1=0
  for(const pose of poses){
    const {p}=pose
    if(pose.ortho||pose.aperture||!pose.layers.every(safe))return
    for(const l of pose.order){
      const entry=cache.get(l.id),box=entry?.box
      if(!box||!(entry.sig||entry.geometrySig)||l._pictureFrame!=null)return
      {
        const time=l.motionBlur!==true&&pose.reference?pose.reference.f:pose.f
        const q=Math.min(2,Math.max(.55,w/p.width*(l.type==='text'?1.6:1.05)))
        // A uniform fade changes coverage but never the text layout.
        const left=l.type==='text'&&l.out==='fade'&&l.anim==='none'?l.outDur:(l.end-time)/p.fps
        if((entry.sig||entry.geometrySig)!==sourceSignature(l,(time-l.origin)/p.fps,left,q))return
      }
      const {project}=pose.info(l),a=box.width/2,b=box.height/2
      for(const x of [-a,a])for(const y of [-b,b]){
        const [u,v,d]=project(x,y)
        if(d<1||!Number.isFinite(u+v+d)||Math.abs(u)+Math.abs(v)>1e6)return
        const i=u*w/p.width,j=v*h/p.height
        x0=Math.min(x0,i);x1=Math.max(x1,i)
        y0=Math.min(y0,j);y1=Math.max(y1,j)
      }
    }
  }
  const margin=3+Math.ceil(Math.max(w,h)*.0002)
  x0=Math.max(0,Math.floor(x0)-margin);x1=Math.min(w,Math.ceil(x1)+margin)
  y0=Math.max(0,Math.floor(y0)-margin);y1=Math.min(h,Math.ceil(y1)+margin)
  if(x1>x0&&y1>y0&&(x1-x0)*(y1-y0)<w*h*.85)return [x0,y0,x1-x0,y1-y0]
}
