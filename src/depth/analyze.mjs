import {clamp} from '../math.mjs'
import {packDepth} from './codec.mjs'

// Keep a near-native aspect ratio and a whole number of 14-pixel patches.
// Very long panoramas are extended at the edge instead of being squeezed.
export function depthSize(width,height,quality){
  const long=({fast:392,normal:616,fine:924})[quality]||616
  const ratio=long/Math.max(1,width,height)
  const side=n=>Math.min(long,Math.max(1,Math.round(n*ratio)))
  const w=side(width),h=side(height)
  const pad=n=>Math.max(56,Math.round(n/14)*14)
  const W=pad(w),H=pad(h)
  return {w:Math.min(W,w<56?w:W),h:Math.min(H,h<56?h:H),W,H}
}

function normalize(raw,rgba){
  // Percentile endpoints ignore isolated invalid/border values. Reserve
  // headroom for low-contrast details and the manual near/far controls.
  const n=raw.length,gray=new Uint8Array(n)
  let low=Infinity,high=-Infinity
  for(let i=0,j=0;i<n;i++,j+=4){
    const v=raw[i]
    if(!Number.isFinite(v))throw Error('深度估计出现无效数值。')
    if(v<low)low=v
    if(v>high)high=v
    gray[i]=(54*rgba[j]+183*rgba[j+1]+19*rgba[j+2]+128)>>>8
  }
  const bins=new Uint32Array(4096),width=Math.max(high-low,1e-7)
  for(let i=0;i<n;i++)bins[Math.floor((raw[i]-low)*4095/width)]++
  function percentile(k){
    let total=0
    for(let i=0;i<4096;i++){
      total+=bins[i]
      if(total>=n*k)return low+width*i/4095
    }
    return high
  }
  const a=percentile(.005),b=percentile(.995)
  const d=Math.max(1e-6,b-a),start=Math.max(low,a-.08*d),end=Math.min(high,b+.08*d)
  return {low:start,high:end,gray,flat:end-start<1e-5}
}

// Fit scale and offset only from pixels that still describe the same scene.
// Local temporal smoothing is gated at both brightness and depth changes.
// A hard cut gets a fresh normalization and a barrier for interpolation.
export function stabilize(raw,rgba,w,h,prior,amount=65){
  if(raw.length!==w*h||rgba.length!==4*w*h)throw Error('深度图采样数据无效。')
  const n=raw.length,{gray,flat,low,high}=normalize(raw,rgba)
  const depth=new Float32Array(n),power=clamp(amount/100,0,1)
  const old=prior?.w===w&&prior.h===h?prior:null
  const span=Math.max(1e-6,high-low)
  let a=0,b=0,aa=0,ab=0,count=0,change=0,violent=0
  for(let i=0;i<n;i++){
    const x=depth[i]=flat?.5:(raw[i]-low)/span
    if(!old)continue
    const delta=Math.abs(gray[i]-old.gray[i])
    change+=delta
    if(delta>44)violent++
    if(delta>12||x<0||x>1||Math.abs(x-old.depth[i])>.28)continue
    count++;a+=x;b+=old.depth[i];aa+=x*x;ab+=x*old.depth[i]
  }
  const cut=!!old&&(change/n>47||violent>n*.46||change/n>25&&count<n*.075)
  let scale=1,bias=0
  if(old&&!cut&&power&&count>n*.075&&!flat){
    const denom=aa-a*a/count
    const fitted=denom>count*.002?(ab-a*b/count)/denom:1
    const slope=clamp(fitted,.77,1.3)
    const shift=clamp((b-a*slope)/count,-.15,.15)
    const confidence=power*Math.min(1,count/(n*.3))
    scale+=(slope-1)*confidence;bias=shift*confidence
  }
  const values=new Uint16Array(n)
  for(let i=0;i<n;i++){
    let d=clamp(depth[i]*scale+bias,0,1)
    if(old&&!cut&&power){
      const delta=Math.abs(d-old.depth[i])
      // Avoid following a moving silhouette across an otherwise flat wall.
      const luma=Math.abs(gray[i]-old.gray[i])
      if(delta<.09&&luma<19){
        const k=(1-delta/.09)*(1-luma/19)*power*.82
        d+=(old.depth[i]-d)*k
      }
    }
    depth[i]=d
    values[i]=Math.round(d*65535)
  }
  return {w,h,gray,depth,values,cut,low,high}
}

export function inferFrame(raw,rgba,shape,prior,amount,bits){
  const {w,h,W,H}=shape
  if(w!==W||h!==H){
    const x=Math.floor((W-w)/2),y=Math.floor((H-h)/2)
    const v=new Float32Array(w*h),pixels=new Uint8Array(4*w*h)
    for(let i=0;i<h;i++){
      const at=(i+y)*W+x
      v.set(raw.subarray(at,at+w),i*w)
      pixels.set(rgba.subarray(at*4,(at+w)*4),i*w*4)
    }
    raw=v;rgba=pixels
  }
  const next=stabilize(raw,rgba,w,h,prior,amount)
  const record=packDepth(next.values,w,h,bits)
  if(next.cut)record.cut=true
  return {record,state:{depth:next.depth,gray:next.gray,w,h}}
}
