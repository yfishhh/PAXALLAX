import {particlesAt} from './particle-field.mjs'
import {mix,clamp} from './math.mjs'

const tau=2*Math.PI
const channels=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
function color(a,b,t){
  return 'rgb('+a.map((v,i)=>Math.round(mix(v,b[i],t))).join(',')+')'
}

// Flat layers retain the same timing, velocity, colour and spawn schedule.
// Used for legacy planes and compact previews without additional GL contexts.
export function paintParticles(ctx,l,t,p,f,sprite,dots=particlesAt(l,t,p,f)){
  const a=channels(l.fill),b=channels(l.particleEnd||l.fill)
  const glow=clamp(l.pGlow||0,0,100)*.01
  const sw=sprite?.naturalWidth||sprite?.width||0,sh=sprite?.naturalHeight||sprite?.height||0
  for(const q of dots){
    const {x,y,r,shape,alpha,angle,dx,dy}=q
    if(r<=0||alpha<=0)continue
    const tone=q.mix?color(a,b,q.mix):l.fill
    ctx.save();ctx.translate(x,y)
    if(glow){
      const halo=ctx.createRadialGradient(0,0,0,0,0,r*(1+glow*2.7))
      halo.addColorStop(0,tone);halo.addColorStop(1,'transparent')
      ctx.fillStyle=halo;ctx.globalAlpha=alpha*.65*glow;ctx.fillRect(-4*r,-4*r,8*r,8*r)
    }
    if(dx||dy){
      const g=ctx.createLinearGradient(0,0,-dx,-dy)
      g.addColorStop(0,tone);g.addColorStop(1,'transparent')
      ctx.globalAlpha=alpha;ctx.strokeStyle=g;ctx.lineWidth=(shape===6?.86:1.48)*r
      ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-dx,-dy);ctx.stroke()
    }
    ctx.rotate(shape===6&&(dx||dy)?Math.atan2(dy,dx):angle)
    ctx.fillStyle=tone;ctx.globalAlpha=alpha
    ctx.beginPath()
    if(shape===1){
      ctx.moveTo(0,-r*2.2)
      for(let j=0;j<4;j++){ctx.quadraticCurveTo(0,0,r*2.2,0);ctx.rotate(Math.PI/2)}
    }else if(shape===2)ctx.ellipse(0,0,r*1.7,r*.74,0,0,tau)
    else if(shape===3){
      const g=ctx.createRadialGradient(0,0,0,0,0,r*2)
      g.addColorStop(0,tone);g.addColorStop(1,'transparent')
      ctx.fillStyle=g;ctx.arc(0,0,r*2,0,tau)
    }else if(shape===4){
      ctx.arc(0,0,r*.9,0,tau);ctx.arc(0,0,r*.62,tau,0,true)
    }else if(shape===5){
      ctx.moveTo(0,-1.32*r);ctx.lineTo(.73*r,0);ctx.lineTo(0,1.32*r);ctx.lineTo(-.73*r,0)
    }else if(shape===6)ctx.ellipse(0,0,r*2.1,r*.43,0,0,tau)
    else if(shape===7)ctx.rect(-1.1*r,-.55*r,r*2.2,r*1.1)
    else if(shape===8){
      ctx.lineWidth=r*.21;ctx.strokeStyle=tone
      for(let j=0;j<6;j++){
        ctx.moveTo(0,0);ctx.lineTo(r*1.4,0)
        ctx.moveTo(r,-.36*r);ctx.lineTo(.64*r,0);ctx.lineTo(r,.36*r);ctx.rotate(tau/6)
      }
      ctx.stroke()
    }else if(shape===9){
      for(let i=0;i<10;i++){
        const len=r*(i%2?.5:1.32)
        ctx.lineTo(len*Math.sin(tau*i/10),-len*Math.cos(tau*i/10))
      }
    }else if(shape===10&&sw&&sh){
      const k=r/Math.max(sw,sh)
      ctx.drawImage(sprite,-sw*k,-sh*k,sw*k*2,sh*k*2)
    }else ctx.arc(0,0,r*.75,0,tau)
    if(shape!==8)ctx.fill()
    ctx.restore()
  }
}
