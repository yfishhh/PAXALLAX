import {axesFor} from './keyframes.mjs'
import {validateExpression} from './expressions.mjs'
import {clamp} from './math.mjs'

// Recipes store ordinary, editable text. A hand edit to the body always wins.
const amp=(v=28)=>['amp','幅度',v,0,Math.max(v*6,100),.5]
const hz=(v=2)=>['freq','频率',v,.01,Math.max(10,v*4),.01,'Hz']
const seconds=(v=.45)=>['span','时长',v,.01,10,.01,'s']
const every=(v=1)=>['every','间隔',v,.125,8,.125,'拍']
const tail=(v=4)=>['decay','衰减',v,.2,20,.1]
const fps=(v=12)=>['rate','帧率',v,1,120,1,'fps']
const phase=['phase','相位',0,-360,360,1,'°']
const angle=['angle','方向',0,-360,360,1,'°']
const delay=['delay','延迟',5,-120,120,1,'帧']
const offset=(v=80)=>['offset','偏移',v,-2000,2000,1]
const a='radians(angle)',u='(t * freq * 2 * PI + radians(phase))'
const recipes=[
  ['wiggle','抖动','运动','平滑随机运动，支持子帧采样',[hz(3),amp(30),['oct','层数',3,1,8,1]],'wiggle(freq, amp, oct)'],
  ['wave','呼吸','运动','沿正弦波上下浮动',[hz(.8),amp(20),phase],'wave(freq, amp, phase / 360)'],
  ['orbit','椭圆轨道','运动','沿椭圆轨道绕原点运动',[hz(.3),amp(95),['ratio','高宽比',.6,.05,3,.01],phase],'value + [cos('+u+') * amp, sin('+u+') * amp * ratio, 0]','value + cos('+u+') * amp'],
  ['drift','匀速','运动','从图层入点起持续推进',[['speed','速度',90,-1200,1200,1],angle],'value + t * speed * [cos('+a+'), sin('+a+'), 0]','value + t * speed'],
  ['jitter','定向抖动','运动','只在一个方向上抖动',[hz(5),amp(36),angle],'value + wiggle1D(freq, amp) * [cos('+a+'), sin('+a+'), 0]','value + wiggle1D(freq, amp)'],
  ['spring','阻尼摆动','运动','从入点开始逐渐减弱',[hz(2.4),amp(54),tail(3)],'value + [0, sin(t * freq * 2 * PI) * amp * exp(-decay * t), 0]','value + sin(t * freq * 2 * PI) * amp * exp(-decay * t)'],
  ['elastic','弹性回弹','关键帧','按进入关键帧时的速度计算过冲',[['amount','力度',.06,0,.8,.005],hz(2.6),tail(5)],'elastic(amount, freq, decay)'],
  ['bounce','落地弹跳','关键帧','到达关键帧后按重力回弹',[['bounceK','弹性',.65,.05,.95,.01],['gravity','重力',2400,20,9800,10]],'bounce(bounceK, gravity)'],
  ['cycle','循环','关键帧','重复播放最后一段关键帧',[['count','区间数',0,0,30,1]],'loopOut("cycle", count)'],
  ['pingpong','往返','关键帧','在起点和终点之间来回播放',[['count','区间数',0,0,30,1]],'loopOut("pingpong", count)'],
  ['accumulate','累加','关键帧','每轮叠加上一轮的变化',[['count','区间数',0,0,30,1]],'loopOut("offset", count)'],
  ['continue','惯性延伸','关键帧','沿最后一帧的速度继续运动',[],'loopOut("continue")'],
  ['pulse','踩点脉冲','节拍','锁定合成 BPM 的单次冲击',[every(),amp(32),tail(3.5)],'pulse(every, amp, decay)'],
  ['strobe','闪烁','节拍','按节拍在两种状态间切换',[every(.5),amp(25),['part','亮起比例',.45,.01,.99,.01]],'value + [0, fract(beat / every) < part ? -amp : 0, 0]','value - (fract(beat / every) < part ? 0 : amp)'],
  ['pendulum','左右摆','节拍','随节奏左右摆动',[every(2),amp(72),phase],'value + [sin(beat / every * 2 * PI + radians(phase)) * amp, 0, 0]','value + sin(beat / every * 2 * PI + radians(phase)) * amp'],
  ['glitch','断拍震动','节拍','只在节拍开始的短时间内随机偏移',[every(),amp(44),['cut','持续比例',.18,.01,1,.01]],'fract(beat / every) < cut ? wiggle(26, amp) : value'],
  ['step','节拍推进','节拍','每拍阶梯式移动',[every(),offset(35)],'value + [floor(beat / every) * offset, 0, 0]','value + floor(beat / every) * offset'],
  ['pattern','节拍随机','节拍','每拍固定一个随机值，可调整种子',[every(),amp(48),['seed','种子',7,0,1000,1]],'seedRandom(floor(beat / every) + seed, true)\nvalue + [random(-amp, amp), random(-amp, amp), 0]','seedRandom(floor(beat / every) + seed, true)\nvalue + random(-amp, amp)'],
  ['delay','延时','时间','偏移原有动画，不移动关键帧',[delay],'valueAtTime(time - framesToTime(delay))'],
  ['stagger','逐层错开','时间','按图层顺序延后关键帧',[delay],'valueAtTime(time - framesToTime(delay * (index - 1)))'],
  ['smooth','平滑','时间','对原有关键帧做时间窗口平均',[['span','窗口',.2,.01,3,.01,'s'],['samples','采样数',7,1,65,2]],'smooth(span, samples)'],
  ['freeze','定格抽帧','时间','按指定帧率更新原动画',[fps()],'posterizeTime(rate)\nvalue'],
  ['reverse','倒放','时间','反向读取图层内的关键帧',[],'valueAtTime(outPoint - t - frameDuration)'],
  ['quant','阶梯量化','时间','只显示固定间隔的数值',[['stepSize','间距',10,.1,200,.1]],'quantize(value, stepSize)'],
  ['appear','缓入','进出场','在指定时间内从偏移位置到位',[seconds(),offset(120)],'value + [0, easeOut(t, 0, span, offset, 0), 0]','easeOut(t, 0, span, 0, value)'],
  ['leave','缓出','进出场','从出点向前计算退场时间',[seconds(),offset(-120)],'value + [0, easeIn(t, duration - span, duration, 0, offset), 0]','easeIn(t, duration - span, duration, value, 0)'],
  ['both','首尾渐变','进出场','同时处理入场与退场',[seconds(.3),offset(80)],'value + [offset * (ease(t, 0, span, -1, 0) + ease(t, duration - span, duration, 0, 1)), 0, 0]','value * min(ease(t / span, 0, 1), ease((duration - t) / span, 0, 1))'],
  ['fall','自由落体','进出场','从入点起加速坠落',[['gravity','重力',980,-4800,4800,10],['speed','初速',-320,-1800,1800,10]],'value + [0, speed * t + gravity * t * t / 2, 0]','value + speed * t + gravity * t * t / 2'],
  ['scatter','随机入场','进出场','从每层独立的固定随机位置入场',[seconds(.6),amp(320),['seed','种子',13,0,1000,1]],'seedRandom(seed + index, true)\nvalue + easeOut(t, 0, span, 1, 0) * [random(-amp, amp), random(-amp, amp), 0]','seedRandom(seed + index, true)\nvalue + easeOut(t, 0, span, random(-amp, amp), 0)'],
  ['brake','急停','进出场','快速抵达后轻微来回摆动',[seconds(.5),amp(96),hz(2.2)],'value + [cos(t * freq * 2 * PI) * amp * exp(-t * 4 / span), 0, 0]','value + cos(t * freq * 2 * PI) * amp * exp(-t * 4 / span)']
]
export const motionRecipes=recipes.map(([id,name,group,desc,controls,vector,scalar])=>({id,name,group,desc,controls,vector,scalar:scalar??vector}))
export const recipeGroups=[...new Set(motionRecipes.map(a=>a.group))]
function body(r,prop){
  const vec=Boolean(axesFor(prop))
  const text=vec?r.vector:r.scalar
  return {text,params:r.controls.filter(([name])=>new RegExp('\\b'+name+'\\b').test(text))}
}
export function writeRecipe(r,prop,values={}){
  const {text,params}=body(r,prop)
  return ['// '+r.name+' · '+r.id,...params.map(([k,,v])=>k+' = '+(values[k]??v)),text].join('\n')
}
export function readRecipe(code,prop){
  const lines=code.split('\n'),r=motionRecipes.find(a=>lines[0]==='// '+a.name+' · '+a.id)
  if(!r)return null
  const {params}=body(r,prop),values={}
  for(const [i,[key,,,min,max]] of params.entries()){
    const num=Number(lines[i+1]?.slice(key.length+3))
    if(!Number.isFinite(num)||num<min||num>max)return null
    values[key]=num
  }
  return writeRecipe(r,prop,values)===code?{...r,params,values}:null
}

export function makeLink({id,source,axis='',dest='',delay=0,gain=1,add=0}){
  const x='link('+JSON.stringify(id)+', '+JSON.stringify(source)+', delay)'+(axis?'.'+axis:'')+' * gain + bias'
  const expression=dest?'['+['x','y','z'].map(k=>k===dest?x:'value.'+k).join(', ')+']':x
  return ['// 图层关联','delay = '+delay,'gain = '+gain,'bias = '+add,expression].join('\n')
}
export function readConnector(code){
  if(!code.startsWith('// 图层关联\n'))return
  const m=/link\(("(?:[^"\\]|\\.)+"), ("(?:[^"\\]|\\.)+"), delay\)(?:\.([xyz]))?/.exec(code)
  if(!m)return
  try{
    const [,,a,b]=code.split('\n'),last=code.split('\n').at(-1)
    const item={id:JSON.parse(m[1]),source:JSON.parse(m[2]),axis:m[3]||'',dest:last[0]==='['?['x','y','z'].find(k=>!last.includes('value.'+k)):'',delay:Number(code.split('\n')[1].slice(8)),gain:Number(a.slice(7)),add:Number(b.slice(7))}
    if([item.gain,item.delay,item.add].every(Number.isFinite)&&makeLink(item)===code)return item
  }catch{}
}
export function sparkData(l,prop,p,maxSamples=96){
  const start=Math.max(l.start,0),end=Math.max(start,Math.min(p.frames,l.end)-1)
  const frames=Math.min(maxSamples,end-start+1),lines=[]
  for(let i=0;i<frames;i++){
    const f=Math.round(start+i*(end-start)/Math.max(1,frames-1))
    const q=validateExpression(l.expr[prop],prop,l,f,p)
    if(!q.ok)return {start,end,error:q,frame:f}
    const v=Array.isArray(q.value)?q.value:[q.value]
    v.forEach((n,k)=>(lines[k]??=[]).push(n))
  }
  const paths=lines.map((values,k)=>{
    const lo=Math.min(...values),hi=Math.max(...values),d=hi-lo
    return {lo,hi,k,points:values.map((v,i)=>[300*i/Math.max(1,frames-1),d>1e-7?45-40*clamp((v-lo)/d,0,1):25].join(',')).join(' ')}
  })
  return {start,end,paths}
}

