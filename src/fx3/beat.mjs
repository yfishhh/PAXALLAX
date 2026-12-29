import {strength,center,turn,phase} from './common.mjs'
import {beatIndex} from '../beat-marks.mjs'

// A scene revision owns its marker arrays. Lookup remains logarithmic for
// long songs and each sub-frame uses exactly the same clock as the layer.
const marks=new WeakMap()
export const beatFx=type=>type?.startsWith('pxBeat')===true
export function pulseFrames(p,source){
  source=Math.round(source)
  const owner=source===1?p.markers:source===2?p.beatTracks:null
  if(!owner?.length)return null
  if(!marks.has(owner)){
    const times=source===1?[...new Set(owner)]:Array.from(beatIndex(p)).filter(([,kind])=>kind==='accent').map(([time])=>time)
    marks.set(owner,times.sort((a,b)=>a-b))
  }
  return marks.get(owner)
}
export function beatPhase(p,frame,multiplier,offset,source){
  const times=pulseFrames(p,source),period=p.fps*60/(p.bpm||120)
  let n=(frame-(p.beatOffset||0))/period
  if(times?.length){
    if(frame<times[0]-1e-6)return -1
    let i=0,j=times.length
    while(i<j){const k=(i+j)>>>1;if(times[k]<=frame+1e-6)i=k+1;else j=k}
    const f=times[i-1]
    if(i===times.length&&frame-f>=period-1e-6)return -1
    n=i-1+Math.max(0,frame-f)/(i<times.length?times[i]-f:period)
  }
  const x=n*multiplier+offset/360
  return Math.max(0,x-Math.floor(x+1e-7))
}
export const beat={
  prefix:'beat',section:'节拍驱动',category:'震动',tag:'音乐 节奏 PV 卡点 重拍 打点 冲击 BPM pulse beat rhythm',animated:true,latest:true,
  params:[strength,['节拍倍率',1,.125,8,'×'],phase,['衰减时间',76,2,100,'%'],['冲击范围',52,1,240,'%'],turn,...center,['节奏来源',0,0,2]],
  colors:['#8850ff','#ffeedc'],
  hint:'跟随工程 BPM、时间轴打点或自动重拍。没有对应标记时使用 BPM。倍率 2 表示每拍触发两次。',
  common:`
    if(p3.y<0.||p.x==0.){outColor=src;return;}
    float f=p3.y,hit=(1.-smoothstep(0.,p.w*.01,f))*p.x*.01;
    if(hit<=.00001){outColor=src;return;}
    float scaleFx=p2.x*.01;
    vec2 pivot=p2.zw*.01,v=(uv-pivot)*aspect,dir=vecAngle(radians(p2.y));
    float x=dot(v,dir),y=dot(v,cw(dir)),r=length(v);
    vec3 tint=mix(colorB,colorA,smoothstep(.0,.68,f));
    vec4 response=src;
  `,target:'response',resolve:'outColor=mix(src,response,hit);',
  rows:`
Kick|低频推镜|float kick=scaleFx*(.24*cos(8.*f)-.07*sin(14.*f));vec2 off=v*(1./(1.+kick)-1.)/aspect;atMirror(uv+off,1.)
Wave|鼓点波环|float ring=pulse(r-f*scaleFx*1.9,.14*scaleFx+.02);vec4 q=atMirror(uv-.086*ring*scaleFx*normal2(v)/aspect,1.);vec4(mix(q.rgb,q.a*tint,.45*ring),q.a)
Split|节拍分光|vec2 d=dir*scaleFx*.064*(1.+.38*sin(y*17.-f*TAU))/aspect;vec4 a1=atMirror(uv+d,1.),b1=atMirror(uv-d,1.);float k=max(a,max(a1.a,b1.a));vec4(a1.r,src.g,b1.b,k)
Slash|斜切错拍|float line=floor(y/(.02+scaleFx*.088));float d=sign(mod(line,2.)-.5)*(.36+.64*noise(vec2(line,13.)))*scaleFx;atMirror(uv+d*.19*dir/aspect,1.)
Shutter|重拍快门|float cut=1.-smoothstep(.02,.023,abs(y)-max(.0,.49-scaleFx*.52));vec4(mix(tint*.19,c,cut)*a,a)
Flash|双色鼓闪|float Y=luma(c);vec3 ink=mix(colorA,colorB,smoothstep(.13,.91,Y));vec4((1.-(1.-c)*(1.-ink*min(1.,scaleFx*1.65)))*a,a)
Bounce|弹性拍扁|float k=max(.35,1.+scaleFx*.58*cos(9.*f));atMirror(pivot+(dir*x*k+cw(dir)*y/k)/aspect,1.)
Burst|拍点放射|float ang=az(v)-radians(p2.y);float str=noise(vec2(floor(ang*44.),0.));float streak=smoothstep(.47,.9,str)*smoothstep(.07,.64,r*(1.+scaleFx));vec4(mix(c,tint,.84*streak)*a,a)
`
}
