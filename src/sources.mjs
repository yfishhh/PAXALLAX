import {pathPose} from './path-flow.mjs'
import {letterSurface} from './letters.mjs'
import {drawCanvas} from './draw-canvas.mjs'
import {paintParticles} from './particle-canvas.mjs'
import {spreadOf} from './particles.mjs'
import {clamp,fall,mix,rad} from './math.mjs'
import {drawVector} from './shape-paint.mjs'
import {shapeBounds,shapeKeys} from './shape-style.mjs'
import {segments} from './mask-path.mjs'
const tmp=drawCanvas().getContext('2d')
const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'})
const chars=s=>Array.from(segmenter.segment(s),i=>i.segment)
export function font(l){
  return (l.italic?'italic ':'')+l.weight+' '+Math.max(1,l.size)+'px "'+l.font.replace(/["\\]/g,'')+'", "Microsoft YaHei", sans-serif'
}
export function textLayout(l){
  tmp.font=font(l)
  const raw=l.text.slice(0,3000).split('\n').map(chars)
  const glyphs=[],step=l.leading*l.size
  const sizes=raw.map(row=>row.map(g=>l.vertical?l.size:tmp.measureText(g).width))
  const lens=sizes.map(s=>Math.max(l.size*.15,s.reduce((v,a)=>v+a,0)+l.tracking*(s.length-1)))
  const max=Math.max(...lens),height=Math.max(l.size,(raw.length-1)*step+l.size)
  raw.forEach((line,r)=>{
    const y=(r-(raw.length-1)/2)*step
    let x=l.align==='left'?-max/2:l.align==='right'?max/2-lens[r]:-lens[r]/2
    line.forEach((ch,i)=>{
      const w=sizes[r][i]
      glyphs.push({ch,x:l.vertical?-y:x+w/2,y:l.vertical?x+w/2:y,w})
      x+=w+l.tracking
    })
  })
  return {glyphs,w:l.vertical?height:max,h:l.vertical?max:height}
}
export function dimensions(l){
  if(l.type==='text')return l._pathRun?{w:l._pathRun.w+l.size*2,h:l._pathRun.h+l.size*2}:textLayout(l)
  if(l.type==='null')return {w:100,h:100}
  if(l.type==='shape'&&(l._pathBlend||l.repeater&&l.repeater!=='none'))return shapeBounds(l)
  if(l.type==='particles'){const [w,h]=spreadOf(l);return {w:Math.max(1,w),h:Math.max(1,h)}}
  return {w:l.w,h:l.h}
}
export const frac=x=>x-Math.floor(x)
const rand=i=>frac(Math.sin(i*12.9898+77.93)*43758.5453)
function surface(canvas,w,h,quality){
  const ratio=Math.min(quality,4096/Math.max(1,w),4096/Math.max(1,h))
  let W=Math.max(1,Math.round(w*ratio)),H=Math.max(1,Math.round(h*ratio))
  if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
  const ctx=canvas.getContext('2d')
  ctx.resetTransform();ctx.clearRect(0,0,W,H);ctx.setTransform(W/w,0,0,H/h,W*.5,H*.5)
  return ctx
}
const CIPHER='01/#@%&*+=<>ΞΔΨΣ'
const CONTINUOUS_TEXT=['wave','swing','float','tremor','heartbeat']
function drawText(canvas,l,t,left,q,memo){
  const key=memo&&globalThis.document?.fonts?.status!=='loading'&&
    JSON.stringify([font(l),l.text,l.align,l.vertical,l.tracking,l.leading])
  let layout
  if(key&&memo.layoutKey===key)layout=memo.layout
  else{
    layout=textLayout(l)
    if(key){memo.layout=layout;memo.layoutKey=key}
  }
  const {glyphs}=layout,run=l._pathRun
  const w=run?run.w+2*Math.abs(l.followNormal):layout.w,h=run?run.h+2*Math.abs(l.followNormal):layout.h
  const len=glyphs.length,s=l.size,a=l.anim
  let mx=s*.8+l.stroke,my=s*.95+l.stroke
  if(a==='space'||a==='cinema')mx+=Math.min(1600,w*.55+s*.5)
  if(a==='slide'||a==='spin'||a==='cascade')mx+=s*1.2
  if(a==='whip'||l.out==='whipOut')mx+=s*2.8
  if(a==='spiral'||a==='scatter'){mx+=s*2.2;my+=s*1.9}
  if(a==='splitY'||a==='elasticUp'||l.out==='splitOut')my+=s*1.4
  if(a==='stretchIn')my+=s*1.8
  if(a==='zoom'||a==='stamp'||a==='heartbeat'||l.out==='scale'){mx+=w*.38;my+=h*.38}
  if(l.physics==='glyph'){my+=l.distance+l.velocity**2/(2*l.gravity);mx+=Math.min(2200,Math.abs(l.drift)*t)}
  if(l.out==='down')my+=s*2
  if(l.out==='blurOut'){mx+=s*.5;my+=s*.5}
  const custom=l.letterIds&&letterSurface(l)
  if(custom){mx+=custom.x;my+=custom.y}
  const width=w+2*mx,height=h+2*my,ctx=surface(canvas,width,height,q)
  ctx.font=font(l);ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round'
  ctx.lineWidth=l.stroke;ctx.strokeStyle=l.outline
  const dur=Math.max(.001,l.animDur),progress=clamp(t/dur,0,1),exit=l.outDur>0?1-clamp(left/l.outDur,0,1):0
  const clipped=a==='wipe'||l.reveal<100
  if(clipped){
    ctx.save()
    ctx.beginPath()
    const u=Math.min(a==='wipe'?progress:1,l.reveal/100)
    if(l.vertical)ctx.rect(-width/2,-h/2-s*.12,width,(h+s*.24)*u)
    else ctx.rect(-w/2-s*.12,-height/2,(w+s*.24)*u,height)
    ctx.clip()
  }
  if(!run&&!custom&&memo&&(a==='none'||a==='fade')&&(l.out==='none'||l.out==='fade')&&l.physics!=='glyph'){
    // A whole-title fade has a common paint but each glyph keeps its
    // measured origin. Preserve the original order and alpha compositing
    // (including glyph overlap and strokes), even for 16 shutter poses.
    const alpha=(a==='fade'?progress:1)*(l.out==='fade'?1-exit*exit:1)
    if(alpha>=.002){
      ctx.save()
      ctx.globalAlpha=clamp(alpha,0,1)
      ctx.fillStyle=l.fill
      for(const g of glyphs){
        ctx.save()
        ctx.translate(g.x,g.y)
        if(l.stroke>.01)ctx.strokeText(g.ch,0,0)
        ctx.fillText(g.ch,0,0)
        ctx.restore()
      }
      ctx.restore()
    }
    if(clipped)ctx.restore()
    return {width,height,w,h}
  }
  for(const [i,g] of glyphs.entries()){
    const index=l.reverse?len-i-1:i,order=index/Math.max(1,len-1)
    const local=clamp((progress-order*l.stagger)/Math.max(.01,1-l.stagger),0,1)
    let k=(1-local)**3,x=g.x,y=g.y,alpha=1,sx=1,sy=1,r=0,skewX=0,blur=0,fill=l.fill,ch=g.ch,shutterClip=null
    switch(a){
      case 'fade':alpha=progress;break
      case 'up':y+=s*.7*k;alpha=1-k;break
      case 'elasticUp':{
        const osc=Math.exp(-5.2*local)*Math.cos(local*11)
        y+=s*.85*osc;alpha=clamp(local*4.5,0,1);break
      }
      case 'slide':x+=s*1.2*k;alpha=1-k;break
      case 'whip':{
        x+=s*2.4*k-s*.14*Math.sin(local*Math.PI)
        skewX=-26*k;alpha=clamp(local*3.6,0,1);break
      }
      case 'type':if(index>=Math.floor(progress*len))continue;break
      case 'decode':{
        if(local<=.02)continue
        if(local<.88&&ch.trim())ch=CIPHER[Math.floor(rand(i*17+Math.floor(t*28))*CIPHER.length)]
        alpha=clamp(local*3.8,0,1);break
      }
      case 'space':x*=1+.8*(1-progress)**3;alpha=1-(1-progress)**3;break
      case 'cinema':{
        const e=(1-progress)**3
        x*=1+.92*e;blur=e*.18*s;alpha=1-e;break
      }
      case 'flip':sx=Math.cos((1-local)*Math.PI*.5);y+=s*.3*k;alpha=1-k;break
      case 'domino':r=-82*k;sx=.25+.75*(1-k);y+=s*.28*k;alpha=1-k;break
      case 'wave':y+=s*(.4*k+Math.sin(4*t-i*.8)*.12);alpha=1-k;break
      case 'blur':blur=k*.22*s;alpha=1-k;break
      case 'zoom':sx=sy=1+.68*(1-progress)**4;x*=sx;y*=sy;alpha=1-(1-progress)**4;break
      case 'elasticScale':{
        if(local<=.01)continue
        const osc=Math.exp(-4.8*local)*Math.cos(local*12.5)
        sx=1+.72*osc;sy=1-.52*osc;alpha=clamp(local*5,0,1);break
      }
      case 'spin':r=-125*k;y-=s*.7*k;x-=s*.65*k;alpha=1-k;break
      case 'spiral':{
        const th=(1-local)*3.8+i*.55,radD=s*1.4*(1-local)**1.8
        x+=Math.cos(th)*radD;y+=Math.sin(th)*radD;r=(1-local)*-150;sx=sy=.3+.7*local;alpha=1-k;break
      }
      case 'bounce':y-=s*.64*Math.cos(12*local)*(1-local)**2.7;alpha=1-k;break
      case 'shutter':shutterClip=local;x-=s*.16*k;alpha=clamp(local*4,0,1);break
      case 'splitY':y+=(i%2?1:-1)*s*1.12*k;alpha=1-k;break
      case 'stretchIn':sy=1+2.6*k;sx=1-.42*k;alpha=1-k;break
      case 'cascade':x-=s*.6*k;y-=s*.82*k;alpha=1-k;break
      case 'scatter':{
        x+=(rand(i*31+3)-.5)*s*3.1*k;y+=(rand(i*47+9)-.5)*s*2.3*k;r=(rand(i*19)-.5)*135*k;alpha=1-k;break
      }
      case 'jitter':x+=Math.sin(i+Math.floor(t*24)*15)*s*.35*k;sy=1+Math.cos(i+t*60)*k;alpha=1-k;break
      case 'glitchIn':{
        if(local<.04)continue
        if(local<.95){
          const gt=Math.floor(t*30),rem=1-local
          x+=(rand(i*13+gt)-.5)*s*.9*rem;y+=(rand(i*29+gt)-.5)*s*.35*rem;sx=1+(rand(gt+i)-.5)*.85*rem
        }
        alpha=local<.84&&rand(Math.floor(t*32)+i*7)<.26?.15:1;break
      }
      case 'neonFlicker':{
        if(local<.03)continue
        alpha=local>=.96?1:(rand(Math.floor(t*26)+i*11)<local*1.15?.38+.62*local:.06);break
      }
      case 'karaoke':if(l.lyricTime?.length===len?progress<l.lyricTime[index]:progress*len<=index)fill='#ffffff';break
      case 'float':y+=Math.sin(2.6*t-.32*i)*s*.1;alpha=1-k;break
      case 'swing':r=Math.sin(t*5+i*.7)*10;y+=s*.18*Math.sin(t*5+i*.7);alpha=1-k;break
      case 'tremor':{
        const tick=Math.floor(t*28)
        x+=(rand(tick+i*13)-.5)*s*.075;y+=(rand(tick+i*37)-.5)*s*.075;r=(rand(tick+i*5)-.5)*3.4;alpha=1-k;break
      }
      case 'heartbeat':{
        const pulse=Math.pow(1-((t*2)%1+1)%1,3.5)*.22
        sx=sy=(1-.3*k)*(1+pulse);x*=1+pulse*.32;alpha=1-k;break
      }
      case 'stamp':sx=sy=1+1.3*k;alpha=1-k;break
      case 'scale':sx=sy=1-k;alpha=1-k;break
    }
    if(l.physics==='glyph'){
      const time=t-l.delay*index
      if(time<0)continue
      const hit=fall(time,l.distance,l.gravity,l.velocity,l.bounce)
      y+=hit.y-l.distance;x+=l.drift*time;r+=l.spin*time
      alpha*=clamp(time*18,0,1)
    }
    if(l.out!=='none'&&exit>0){
      if(l.out==='glitchOut'){
        const gt=Math.floor(t*30)
        x+=(rand(gt+i*11)-.5)*s*1.1*exit
        alpha*=rand(gt+i*23)>exit?1:0
      }else if(l.out==='flickerOut'){
        alpha*=rand(Math.floor(t*26)+i*17)>exit*1.08?(1-exit*.45):.03
      }else{
        alpha*=1-exit*exit
        if(l.out==='up')y-=s*.85*exit**2*(1+order)
        if(l.out==='down')y+=s*2*exit**2*(1+order*.4)
        if(l.out==='scale'){sx*=1+.6*exit**2;sy*=1+.6*exit**2;x*=1+.6*exit**2}
        if(l.out==='squeeze'){x*=1-exit**2;sy*=1-exit**2}
        if(l.out==='blurOut')blur+=exit**1.8*s*.26
        if(l.out==='whipOut'){x-=s*2.5*exit**2.3;skewX-=28*exit**2}
        if(l.out==='splitOut')y+=(i%2?1:-1)*s*1.25*exit**2
        if(l.out==='collapse'){const c=1-exit**1.8;x*=c;y*=c;sx*=c;sy*=c}
      }
    }
    if(run){
      const offset=(l.vertical?g.y:g.x)/Math.max(.01,run.length)
      const u=l.pathFollow.fit?i/Math.max(1,len-(run.open?1:0))*l.followSpan:offset*100
      const at=pathPose(run,l.followProgress+u,l.followNormal+(l.vertical?-g.x:g.y))
      x+=at.x-g.x;y+=at.y-g.y
      if(l.pathFollow.turn)r+=at.angle/rad
    }
    const mod=custom?.edits[i]
    if(mod){
      x+=mod.pos[0];y+=mod.pos[1];r+=mod.turn;sx*=mod.zoom;sy*=mod.zoom
      alpha*=mod.alpha;blur+=mod.soft
      if(mod.tint)fill=mod.tint
    }
    if(alpha<.002)continue
    ctx.save();ctx.translate(x,y);ctx.rotate(r*rad)
    if(skewX)ctx.transform(1,0,Math.tan(skewX*rad),1,0,0)
    ctx.scale(sx,sy);ctx.globalAlpha=clamp(alpha,0,1)
    if(shutterClip!=null){
      const cw=Math.max(4,g.w+l.stroke*2+s*.2)
      ctx.beginPath();ctx.rect(-cw*.5,-s*.8,cw*shutterClip,s*1.6);ctx.clip()
    }
    if(blur>.1)ctx.filter='blur('+Math.min(55,blur*canvas.width/width)+'px)'
    ctx.fillStyle=fill
    if(l.stroke>.01)ctx.strokeText(ch,0,0)
    ctx.fillText(ch,0,0)
    ctx.restore()
  }
  if(clipped)ctx.restore()
  return {width,height,w,h}
}
export function pathBounds(path){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity
  for(const a of path)for(let i=0;i<a.length;i+=6){
    if(a[i]<x0)x0=a[i];if(a[i]>x1)x1=a[i];if(a[i+1]<y0)y0=a[i+1];if(a[i+1]>y1)y1=a[i+1]
  }
  return [x0,y0,x1,y1]
}
export function tracePath(ctx,a){
  ctx.moveTo(a[0],a[1])
  for(const [,c1,c2,p] of segments(a))ctx.bezierCurveTo(c1[0],c1[1],c2[0],c2[1],p[0],p[1])
  ctx.closePath()
}
export function drawSource(canvas,l,t,left,quality=1,p,f,sprite,memo){
  if(l.type==='text')return drawText(canvas,l,t,left,quality,memo)
  if(l.type==='shape')return drawVector(canvas,l,quality,surface)
  if(l.type==='particles'){
    const {w,h}=dimensions(l),ctx=surface(canvas,w,h,quality)
    paintParticles(ctx,l,t,p,f,sprite)
    return {width:w,height:h,w,h}
  }
  return {width:l.w,height:l.h,w:l.w,h:l.h}
}
// Path arrays are large, so the cache compares a token instead of their JSON.
const pathTokens=new WeakMap()
let tokenSeq=0
function pathToken(path){
  if(!Array.isArray(path))return ''
  let t=pathTokens.get(path)
  if(!t){t='p'+(tokenSeq++);pathTokens.set(path,t)}
  return t
}
export function sourceSignature(l,t,left,q){
  if(l.type==='image')return l.asset
  if(l.type==='video'||l.type==='particles'||l._pathRun)return null
  const keys=['type','w','h','shape','radius','fill','stroke','outline','hollow','openPath']
  if(l.type==='text'){
    if(l.anim!=='none'&&t<l.animDur||l.out!=='none'&&left<l.outDur||CONTINUOUS_TEXT.includes(l.anim)||l.physics==='glyph')return null
    keys.push('text','font','weight','size','tracking','leading','align','vertical','italic','anim','out','reverse','reveal')
    if(l.letterIds)return JSON.stringify([q,...keys.map(k=>l[k]),letterSurface(l).values])
  }
  if(l.type==='shape')keys.push(...shapeKeys)
  if(l._pathBlend)return JSON.stringify([q,...keys.map(k=>l[k]),pathToken(l.morph.a),pathToken(l.morph.b),l.morphAmount])
  if(l.shape==='path')return JSON.stringify([q,...keys.map(k=>l[k]),pathToken(l.path),...Object.keys(l).filter(k=>k.startsWith('sv')&&k.endsWith('_path')).map(k=>pathToken(l[k]))])
  return JSON.stringify([q,...keys.map(k=>l[k])])
}

