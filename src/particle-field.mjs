import {pathPose} from './path-flow.mjs'
import {clamp,rad} from './math.mjs'
import {beatIndex} from './beat-marks.mjs'
import {particleDefaults,maxParticles} from './particle-spec.mjs'

const wrap=n=>n-Math.floor(n)
const rand=i=>wrap(Math.sin(i*12.9898+77.93)*43758.5453)
const tau=Math.PI*2
const shapes={dot:0,petal:2,mist:3,hoop:4,prism:5,streak:6,chip:7,flake:8,star:9,image:10}
export const measure=[.75,2.2,1.7,2,1,1.35,2.1,1.35,1.5,1.35,1.42]
export const spreadOf=l=>[l.spreadX??l.w,l.spreadY??l.h,l.three?l.spreadZ??0:0].map(x=>clamp(x,0,100000))

// Independent random channels are identical in the viewport, export, reverse
// scrubbing and sub-frame samples. Cache only seeds, never simulation state.
const seedCache=new Map()
function seedTable(seed,count){
  let table=seedCache.get(seed)
  if(!table){
    if(seedCache.size>=8)seedCache.delete(seedCache.keys().next().value)
    table=[];seedCache.set(seed,table)
  }
  for(let i=table.length;i<count;i++){
    const s=seed+i*29
    const az=rand(s)*tau,up=rand(s+3)*2-1,h=Math.sqrt(1-up*up)
    table.push({x:rand(s),y:rand(s+3),z:rand(s+6),v:.45+rand(s+1),flicker:rand(s+8)*30,
      dirX:h*Math.cos(az),dirY:up,dirZ:h*Math.sin(az),a:rand(s+5),b:rand(s+7),c:rand(s+11),spin:rand(s+9)*2-1})
  }
  return table
}

export function triggerTimes(l,p,f,window){
  if(!p||!p.markers?.length)return []
  const only=l.emissionMode==='accents',beats=only&&beatIndex(p)
  if(only&&!beats)return []
  const marks=p.markers,out=[]
  // Markers are stored in frame order. Auditioning one moment in a long
  // composition never scans the entire music track.
  let lo=0,hi=marks.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(marks[mid]<=f)lo=mid+1
    else hi=mid
  }
  for(let j=lo-1;j>=0&&out.length<8;j--){
    const mark=marks[j]
    if(mark<l.start||f-mark>window*p.fps)break
    if(!only||beats.get(mark)==='accent')out.push((f-mark)/p.fps)
  }
  return out
}
export function particlesAt(layer,t,p,f){
  const l={...particleDefaults,...layer}
  const [w,h,d]=spreadOf(l),out=[]
  const [baseX,baseY,baseZ]=l.k?.spread?.[0]?.v||[w,h,d]
  const speedX=l.wind/Math.max(1,baseX||l.w),speedY=-l.flow/Math.max(1,baseY||l.h)
  const speedZ=(l.flowZ||0)/Math.max(1,baseZ||l.w)
  const field=l.emissionMode==='field',stream=l.emissionMode==='stream'
  const life=clamp(l.pLife,.05,120),variance=clamp(l.pLifeVar,0,95)*.01
  const times=field||stream||l.emissionMode==='burst'?[t]:triggerTimes(l,p,f??(l.origin+t*(p?.fps||1)),life*(1+variance))
  if(!times.length)return out
  const count=clamp(Math.round(l.count),1,Math.floor(maxParticles/times.length)),seeds=seedTable(l.seed,count)
  const scale=clamp(l.pRadius,0,500)*.01,width=clamp(l.pWidth,0,100)*.01
  const jitter=clamp(l.pSizeVar,0,100)*.01,size=clamp(l.particleSize,0,2000)
  const twinkle=clamp(l.pTwinkle,0,100)*.01,density=clamp(l.pDensity,0,100)*.01
  const drift=clamp(l.pNoise,0,3000),freq=tau*clamp(l.pFreq,0,20)
  const omega=clamp(l.pOrbit,-3600,3600)*rad,spin=clamp(l.pSpin,-3600,3600)*rad
  const drag=field?0:clamp(l.pDrag,0,100)*.05,grav=field?0:clamp(l.pGravity,-20000,20000)
  const launch=field?0:clamp(l.pLaunch,-20000,20000)
  const ends=clamp(l.pEndSize,0,1000)*.01-1,tint=clamp(l.pTint,0,100)*.01
  const fadeIn=clamp(l.pFadeIn,0,100)*.01,fadeOut=clamp(l.pFadeOut,0,100)*.01
  const trails=clamp(l.pTrail,0,1000)*.001
  const sphere=l.emitter==='sphere'||l.emitter==='shell',ring=l.emitter==='ring',point=l.emitter==='point',cone=l.emitter==='cone'
  const tube=l.emitter==='tunnel',spiral=l.emitter==='spiral'
  const shaped=sphere||ring||point||cone||tube||spiral
  const loop=field&&!shaped&&!l._pathRun
  for(let group=0;group<times.length;group++)for(let i=0;i<count;i++){
    const s=seeds[i],v=s.v,duration=life*(1+variance*(2*s.c-1))
    let age=times[group]
    if(stream){
      const elapsed=age/duration
      if(!l.pWarm&&elapsed<s.a)continue
      age=wrap(elapsed-s.a)*duration
    }
    if(!field&&(age<0||age>=duration))continue
    const u=field?s.a:age/duration
    let x,y,z,dx=0,dy=0,dz=0
    if(l._pathRun){
      const at=pathPose(l._pathRun,l.followProgress+(l.pathFollow.fit?i/Math.max(1,count-(l._pathRun.open?1:0)):s.x)*l.followSpan,l.followNormal)
      x=at.x;y=at.y;z=l.pathFollow.depth?d*(s.z-.5):0
    }else if(loop){
      // Keep the precise wrap and speed convention of existing scenes.
      x=w*(wrap(s.x+v*(l.wind*t/Math.max(1,baseX||l.w)))-.5)
      y=h*(wrap(s.y+v*(-l.flow*t/Math.max(1,baseY||l.h)))-.5)
      z=d*(wrap(s.z+v*((l.flowZ||0)*t/Math.max(1,baseZ||l.w)))-.5)
      dx=w*v*speedX;dy=h*v*speedY;dz=d*v*speedZ
    }else if(sphere){
      const r=l.emitter==='sphere'?Math.cbrt(s.z):1
      x=s.dirX*w*r*.5;y=s.dirY*h*r*.5;z=s.dirZ*d*r*.5
    }else if(point){x=y=z=0}
    else if(spiral){
      const a=tau*(l.pTurns*s.y+(i%2)*.5+width*.3*(s.z-.5)),r=1-s.x*width
      x=w*.5*r*Math.cos(a);z=d*.5*r*Math.sin(a);y=h*(s.y-.5)
    }else if(cone){
      const a=tau*s.x,r=Math.sqrt(s.z)*s.y
      x=w*.5*r*Math.cos(a);z=d*.5*r*Math.sin(a);y=h*(.5-s.y)
    }else if(tube||ring){
      const a=tau*s.x,r=1-s.y*width
      x=w*.5*r*Math.cos(a);y=h*.5*r*Math.sin(a)
      z=d*(s.z-.5)*(ring?width:1)
      if(tube&&field){z=d*(wrap(s.z+v*speedZ*age)-.5);dz=d*v*speedZ}
    }else{x=w*(s.x-.5);y=h*(s.y-.5);z=d*(s.z-.5)}
    x*=scale;y*=scale;z*=scale;dx*=scale;dy*=scale;dz*=scale
    if(!loop){
      let vx=v*l.wind,vy=-v*l.flow,vz=tube&&field?0:v*(l.flowZ||0)
      if(launch){
        const b=launch*(.55+s.b*.86)
        if(point){
          vx+=b*s.dirX;vy+=b*s.dirY;vz+=b*s.dirZ
        }else{
          const a=b/(Math.hypot(x,y,z)||1)
          vx+=a*x;vy+=a*y;vz+=a*z
        }
      }
      // Closed-form linear drag with constant acceleration. No frame-order
      // dependency, even when playing a nested composition backwards.
      const decay=drag?Math.exp(-drag*age):1,travel=drag?(1-decay)/drag:age
      x+=vx*travel;y+=vy*travel+grav*(drag?(age-travel)/drag:age*age*.5);z+=vz*travel
      dx+=vx*decay;dy+=vy*decay+grav*travel;dz+=vz*decay
    }
    if(omega){
      const a=omega*age,co=Math.cos(a),si=Math.sin(a)
      const aroundY=l.three&&(sphere||spiral||cone)
      const alt=aroundY?z:y,dalt=aroundY?dz:dy
      const b=x*si+alt*co,db=dx*si+dalt*co
      x=x*co-alt*si;dx=dx*co-dalt*si-b*omega
      if(aroundY){z=b;dz=db+x*omega}else{y=b;dy=db+x*omega}
    }
    if(drift){
      const k=freq*(.7+s.b*.6),a=k*age+s.flicker,b=k*.81*age+s.x*tau,c=k*.63*age+s.c*tau
      x+=drift*(Math.sin(a)-(field?0:Math.sin(s.flicker)))
      y+=drift*.65*(Math.cos(b)-(field?0:Math.cos(s.x*tau)))
      z+=drift*(Math.sin(c)-(field?0:Math.sin(s.c*tau)))
      dx+=drift*k*Math.cos(a);dy-=drift*k*.5265*Math.sin(b);dz+=drift*k*.63*Math.cos(c)
    }
    if(!l.three){z=0;dz=0}
    const flick=.1+.85*(.5+.5*Math.sin(v*age*3+s.flicker))**2
    const envelope=field?1:Math.min(1,fadeIn?u/fadeIn:1,fadeOut?(1-u)/fadeOut:1)
    const alpha=(twinkle===1?flick:1-twinkle*(1-flick))*envelope*density
    const shape=l.particle==='spark'?(v>1.01?1:0):shapes[l.particle]??0
    const angle=(shape===2?age*v+i*3:0)+(spin?spin*age*s.spin+s.x*tau:0)
    const mix=l.particleTint==='depth'?clamp(.5+z/Math.max(d*scale,1),0,1):l.particleTint==='age'?u:l.particleTint==='random'?s.b:0
    const r=size*(jitter===1?v:1+(v-1)*jitter)*(field?1:1+ends*u)
    const span=field||stream&&l.pWarm?trails:Math.min(trails,age)
    out.push({i:i+group*count,x,y,z,alpha,shape,angle,r,mix:mix*tint,dx:dx*span,dy:dy*span,dz:dz*span})
  }
  return out
}
