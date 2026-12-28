// Column-major transforms. Composition pixels form a left/top origin, +Z recedes.
export const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
export const mix=(a,b,t)=>a+(b-a)*t
export const round=(x,p=2)=>Math.round(x*10**p)/10**p
export const rad=Math.PI/180
export const sub=(a,b)=>a.map((x,i)=>x-b[i])
export const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
export const unit=a=>a.map(n=>n/(Math.hypot(...a)||1))
export const ident=()=>[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
export function mul(a,b){
  const out=[]
  for(let i=0;i<16;i++){
    const c=i&12,r=i&3
    out.push(a[r]*b[c]+a[4+r]*b[c+1]+a[8+r]*b[c+2]+a[12+r]*b[c+3])
  }
  return out
}
export const chain=(a,...rest)=>rest.reduce(mul,a)
export function pos(m,x=0,y=0,z=0,w=1){
  return [0,1,2].map(i=>m[i]*x+m[4+i]*y+m[8+i]*z+m[12+i]*w)
}
export function translate(x,y,z){const m=ident();m[12]=x;m[13]=y;m[14]=z;return m}
export function scale(x,y=x,z=x){const m=ident();m[0]=x;m[5]=y;m[10]=z;return m}
export function rotate(x,y,z){
  let a=Math.cos(x*rad),b=Math.sin(x*rad),c=Math.cos(y*rad),d=Math.sin(y*rad),e=Math.cos(z*rad),f=Math.sin(z*rad)
  return [e*c,f*c,-d,0,e*d*b-f*a,f*d*b+e*a,c*b,0,e*d*a+f*b,f*d*a-e*b,c*a,0,0,0,0,1]
}
export function inverse(m){
  const [x,y,z]=[m.slice(0,3),m.slice(4,7),m.slice(8,11)]
  const a=cross(y,z),b=cross(z,x),c=cross(x,y),det=dot(x,a)
  if(Math.abs(det)<1e-10) return ident()
  const r=[a[0],b[0],c[0],0,a[1],b[1],c[1],0,a[2],b[2],c[2],0,0,0,0,det].map(n=>n/det)
  r.splice(12,3,...pos(r,-m[12],-m[13],-m[14]))
  return r
}
export function lookAt(eye,target){
  const at=sub(target,eye),z=Math.hypot(...at)<.001?[0,0,1]:unit(at)
  const x=unit(cross(Math.abs(z[1])>.9999?[0,0,-1]:[0,1,0],z))
  const y=cross(z,x)
  return [...x,0,...y,0,...z,0,...eye,1]
}
export const easePresets={
  '线性':[0,0,1,1], '缓入缓出':[.42,0,.58,1], '缓出':[.17,.9,.3,1], '缓入':[.64,0,.83,.11],
  '过冲':[.25,1.55,.5,1], '急停':[.08,.92,.14,1], '保持':'hold'
}
const cubic=(a,b,t)=>3*t*(1-t)*((1-t)*a+t*b)+t*t*t
export function ease(curve,t){
  if(t<=0 || t>=1) return clamp(t,0,1)
  if(curve==='hold')return 0
  if(!Array.isArray(curve)||curve[0]===curve[1]&&curve[2]===curve[3])return t
  let lo=0,hi=1
  for(let i=0;i<18;i++){
    let q=(lo+hi)*.5
    if(cubic(curve[0],curve[2],q)<t) lo=q;else hi=q
  }
  return cubic(curve[1],curve[3],(lo+hi)*.5)
}
// Analytic free flight with a succession of damped, perfectly timed impacts.
// Distance is measured down from the initial position to the resting plane.
export function fall(seconds,distance,gravity,velocity,restitution){
  const g=Math.max(1,gravity),d=Math.max(0,distance),r=clamp(restitution,0,.98)
  let t=Math.max(0,seconds),v=velocity
  let hit=Math.sqrt(v*v+2*g*d),first=(hit-v)/g
  if(t<=first)return {y:v*t+g*t*t/2,v:v+g*t,impact:0}
  t-=first
  let speed=hit*r
  for(let i=1;i<=1024 && speed*speed>g*.12;i++){
    const period=2*speed/g
    if(t<period) return {y:d-speed*t+g*t*t/2,v:g*t-speed,impact:i}
    t-=period;speed*=r
  }
  return {y:d,v:0,impact:-1}
}
export function timecode(frame,fps){
  frame=Math.max(0,Math.round(frame))
  const s=Math.floor(frame/fps)
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60,frame%fps].map(n=>String(n).padStart(2,'0')).join(':')
}
export function parseTime(s,fps){
  let a=s.trim().replace(/：/g,':').split(':').map(Number)
  if(a.length===1)return Math.round(a[0]*fps)
  const f=a.length===4?a.pop():0
  return Math.round(a.reduce((a,b)=>a*60+b,0)*fps+f)
}
export function parseLyrics(raw){
  let s=raw.replace(/^\uFEFF/,'').replace(/\r/g,'').trim()
  const lines=[],shift=Number(s.match(/\[offset:\s*([-+]?\d+)\]/i)?.[1]||0)/1000
  const tc=t=>t.replace(',','.').split(':').reduce((x,v)=>60*x+Number(v),0)
  if(s.includes('-->')){
    for(let block of s.split(/\n\s*\n/)){
      const m=block.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/)
      if(m&&tc(m[2])>tc(m[1])) lines.push({time:tc(m[1]),end:tc(m[2]),text:m[3].replace(/<[^>]+>/g,'').trim()})
    }
  }else{
    for(const line of s.split('\n')){
      const text=line.replace(/\[[^\]]+\]|<\d+:\d+[^>]*>/g,'').trim()
      for(let m of line.matchAll(/\[(\d{1,3}:\d{1,2}(?:[.:]\d+)?)\]/g)){
        const t=tc(m[1].replace(/^(\d+:\d+):/,'$1.'))+shift
        lines.push({time:Math.max(0,t),text})
      }
    }
  }
  if(lines.length===0) return s.split('\n').map(text=>({text:text.trim()})).filter(x=>x.text)
  lines.sort((a,b)=>a.time-b.time)
  for(let i=0;i<lines.length;i++)if(lines[i].end==null)lines[i].end=lines.slice(i+1).find(l=>l.time>lines[i].time)?.time??lines[i].time+3
  return lines.filter(l=>l.text)
}


export function localFromScreen(m,p,focal,x,y,z=0,ortho=0){
  const u=(x-p.width/2)/focal,v=(y-p.height/2)/focal
  if(ortho){
    const det=m[0]*m[5]-m[4]*m[1]
    if(Math.abs(det)<1e-9)return [Infinity,Infinity]
    const X=u*ortho-m[12]-z*m[8],Y=v*ortho-m[13]-z*m[9]
    return [(X*m[5]-Y*m[4])/det,(Y*m[0]-X*m[1])/det]
  }
  const a=m[0]-u*m[2],b=m[4]-u*m[6],c=m[1]-v*m[2],d=m[5]-v*m[6]
  const e=u*(m[14]+z*m[10])-m[12]-z*m[8],h=v*(m[14]+z*m[10])-m[13]-z*m[9]
  const det=a*d-b*c
  if(Math.abs(det)<.000001)return [0,0]
  return [(d*e-b*h)/det,(a*h-c*e)/det]
}
