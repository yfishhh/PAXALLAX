import {clamp,round} from './math.mjs'
import {baseValue,evaluateTrack,indexAt,part,sample,trackOf,channelOf,axesFor} from './keyframes.mjs'

// Deterministic hash & smooth C2 quintic 1D gradient/value noise for subframe-accurate wiggle()
function hashStr(s){
  let h=2166136261>>>0
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0}
  return h
}
function rand1(n){
  let x=Math.sin(n*127.1+311.7)*43758.5453123
  return (x-Math.floor(x))*2-1
}
function noise1D(x,seed){
  const i=Math.floor(x),f=x-i
  const u=f*f*f*(f*(f*6-15)+10)
  const a=rand1(i+seed*.0173),b=rand1(i+1+seed*.0173)
  return a+(b-a)*u
}
export function fbm1D(t,freq,amp,octaves=3,mult=.5,seed=1){
  const oct=clamp(Math.round(octaves),1,8)
  let sum=0,a=1,f=Math.max(0,freq),norm=0
  for(let i=0;i<oct;i++){
    sum+=noise1D(t*f+i*19.37,seed+i*97)*a
    norm+=a;a*=mult;f*=2
  }
  return (norm>0?sum/norm:0)*amp
}

// Incoming velocity at keyframe index i (i > 0), resilient to F9 ease-in zero tangent
function incomingVelocity(keys,i,ch,fps){
  const a=keys[i-1],b=keys[i],span=Math.max(1,b.f-a.f)
  const inst=sample(a,b,ch,.96,true,fps)
  const avg=(part(b.v,ch)-part(a.v,ch))*fps/span
  return Math.abs(inst)>Math.abs(avg)*.16?inst:avg*.68
}

function evalElastic(ctx,amp=.06,freq=2.5,decay=5){
  const {keys,f,fps}=ctx,val=ctx.getValue()
  if(!keys||keys.length<2)return val
  const i=indexAt(keys,f)
  if(i<=0)return val
  const dt=(f-keys[i].f)/fps
  if(dt<=0||dt>12)return val
  const factor=amp*Math.sin(freq*dt*Math.PI*2)/Math.exp(Math.min(80,Math.max(.05,decay)*dt))
  if(Array.isArray(val))return val.map((v,ch)=>v+incomingVelocity(keys,i,ch,fps)*factor)
  return val+incomingVelocity(keys,i,0,fps)*factor
}

function calcBounce(vel,dt,elasticity=.65,gravity=2400){
  const e=clamp(elasticity,.05,.95),g=Math.max(20,gravity)
  let v=Math.abs(vel)*e
  if(v<.5||dt<=0)return 0
  const dir=Math.sign(vel)
  let tLeft=dt
  for(let n=0;n<10;n++){
    const dur=2*v/g
    if(dur<1e-4)return 0
    if(tLeft<dur){
      const u=tLeft
      return -dir*(v*u-.5*g*u*u)
    }
    tLeft-=dur
    v*=e
  }
  return 0
}

function evalBounce(ctx,elasticity=.65,gravity=2400){
  const {keys,f,fps}=ctx,val=ctx.getValue()
  if(!keys||keys.length<2)return val
  const i=indexAt(keys,f)
  if(i<=0)return val
  const dt=(f-keys[i].f)/fps
  if(dt<=0)return val
  if(Array.isArray(val))return val.map((v,ch)=>v+calcBounce(incomingVelocity(keys,i,ch,fps),dt,elasticity,gravity))
  return val+calcBounce(incomingVelocity(keys,i,0,fps),dt,elasticity,gravity)
}

function evalLoop(ctx,dirOut,mode='cycle',numKeys=0){
  const {keys,f,fps}=ctx,val=ctx.getValue()
  if(!keys||keys.length<2)return val
  const total=keys.length
  const count=numKeys>0?clamp(Math.round(numKeys)+1,2,total):total
  const aIdx=dirOut?total-count:0,bIdx=dirOut?total-1:count-1
  const a=keys[aIdx],b=keys[bIdx],span=b.f-a.f
  if(span<=0)return val
  if(dirOut&&f<=b.f||!dirOut&&f>=a.f)return val
  const type=String(mode||'cycle').toLowerCase()
  if(type==='continue'){
    if(dirOut){
      const dt=(f-b.f)/fps
      if(Array.isArray(val))return b.v.map((v,ch)=>v+sample(keys[bIdx-1],b,ch,.999,true,fps)*dt)
      return b.v+sample(keys[bIdx-1],b,0,.999,true,fps)*dt
    }
    const dt=(f-a.f)/fps
    if(Array.isArray(val))return a.v.map((v,ch)=>v+sample(a,keys[aIdx+1],ch,.001,true,fps)*dt)
    return a.v+sample(a,keys[aIdx+1],0,.001,true,fps)*dt
  }
  const dist=dirOut?f-b.f:a.f-f
  const cycles=Math.floor(dist/span)+1
  const rem=dist%span
  if(type==='pingpong'){
    const forward=cycles%2===1
    const sampleF=forward?(dirOut?b.f-rem:a.f+rem):(dirOut?a.f+rem:b.f-rem)
    return evaluateTrack(keys,sampleF)
  }
  const sampleF=dirOut?a.f+rem:b.f-rem
  const sampled=evaluateTrack(keys,sampleF)
  if(type==='offset'){
    if(Array.isArray(sampled))return sampled.map((v,ch)=>v+(b.v[ch]-a.v[ch])*(dirOut?cycles:-cycles))
    return sampled+(b.v-a.v)*(dirOut?cycles:-cycles)
  }
  return sampled
}

// Vector-aware arithmetic helpers (After Effects style)
function binOp(op,a,b){
  const va=Array.isArray(a),vb=Array.isArray(b)
  if(va&&vb){
    const n=Math.max(a.length,b.length),out=[]
    for(let i=0;i<n;i++)out.push(scalarOp(op,a[i]??0,b[i]??0))
    return out
  }
  if(va)return a.map(x=>scalarOp(op,x,b))
  if(vb)return b.map(y=>scalarOp(op,a,y))
  return scalarOp(op,a,b)
}
function scalarOp(op,a,b){
  switch(op){
    case '+':return Number(a)+Number(b)
    case '-':return Number(a)-Number(b)
    case '*':return Number(a)*Number(b)
    case '/':return Number(b)===0?0:Number(a)/Number(b)
    case '%':return Number(b)===0?0:Number(a)%Number(b)
    case '**':return Math.pow(Number(a),Number(b))
    case '<':return a<b?1:0
    case '<=':return a<=b?1:0
    case '>':return a>b?1:0
    case '>=':return a>=b?1:0
    case '==':case '===':return a==b?1:0
    case '!=':case '!==':return a!=b?1:0
  }
  return 0
}
const truthy=v=>Array.isArray(v)?v.length>0:Boolean(v)

// Tokenizer & Recursive-Descent AST Compiler (CSP-safe, zero eval)
function fault(text,at=0){
  return Object.assign(new Error(text),{at})
}
function tokenize(src){
  const tokens=[],n=src.length
  let i=0,startAt=0
  const push=t=>tokens.push({...t,at:startAt})
  while(i<n){
    startAt=i
    const c=src[i]
    if(c===' '||c==='\t'||c==='\r'){i++;continue}
    if(c==='/'&&src[i+1]==='/'){while(i<n&&src[i]!=='\n')i++;continue}
    if(c==='/'&&src[i+1]==='*'){i+=2;while(i<n&&!(src[i]==='*'&&src[i+1]==='/'))i++;if(i>=n)throw fault('注释缺少 */',startAt);i+=2;continue}
    if(c==='\n'||c===';'){push({t:'sep'});i++;continue}
    if(c==='"'||c==="'"){
      const q=c;i++;let s=''
      while(i<n&&src[i]!==q){if(src[i]==='\\'&&i+1<n)i++;s+=src[i++]}
      if(src[i]!==q)throw fault('字符串缺少闭合引号',startAt)
      i++;push({t:'str',v:s,end:i});continue
    }
    if((c>='0'&&c<='9')||(c==='.'&&src[i+1]>='0'&&src[i+1]<='9')){
      let start=i;i++
      while(i<n&&((src[i]>='0'&&src[i]<='9')||src[i]==='.'))i++
      if(src[i]==='e'||src[i]==='E'){i++;if(src[i]==='+'||src[i]==='-')i++;while(i<n&&src[i]>='0'&&src[i]<='9')i++}
      const num=Number(src.slice(start,i))
      if(!Number.isFinite(num))throw fault('数字格式有误',startAt)
      push({t:'num',v:num});continue
    }
    if((c>='a'&&c<='z')||(c>='A'&&c<='Z')||c==='_'||c==='$'){
      let start=i;i++
      while(i<n&&((src[i]>='a'&&src[i]<='z')||(src[i]>='A'&&src[i]<='Z')||(src[i]>='0'&&src[i]<='9')||src[i]==='_'||src[i]==='$'))i++
      const id=src.slice(start,i)
      if(id==='true'||id==='false')push({t:'num',v:id==='true'?1:0})
      else push({t:'id',v:id})
      continue
    }
    const three=src.slice(i,i+3),two=src.slice(i,i+2)
    if(three==='==='||three==='!=='){push({t:'op',v:three});i+=3;continue}
    if(['**','<=','>=','==','!=','&&','||'].includes(two)){push({t:'op',v:two});i+=2;continue}
    if('+-*/%<>!?:,()[]=.'.includes(c)){push({t:c==='='?'=':'?[]:,().'.includes(c)?c:'op',v:c});i++;continue}
    throw fault('无法识别字符 '+c,startAt)
  }
  push({t:'eof',at:n})
  return tokens
}

// Rewrite only literal layer IDs. Keep comments, names, computed arguments
// and incomplete expressions intact when copying an animation rig.
export function remapLayerLinks(code,ids){
  if(typeof code!=='string'||!code.includes('link')&&!code.includes('layer'))return code
  let tokens
  try{tokens=tokenize(code)}catch{return code}
  let start=0,out=''
  for(let i=2;i<tokens.length-1;i++){
    const arg=tokens[i],fn=tokens[i-2]
    if(arg.t!=='str'||!ids.has(arg.v)||tokens[i-1].t!=='('||fn.t!=='id'||
      (fn.v!=='link'&&fn.v!=='layer')||![',',')'].includes(tokens[i+1].t))continue
    out+=code.slice(start,arg.at)+JSON.stringify(ids.get(arg.v))
    start=arg.end
  }
  return start?out+code.slice(start):code
}

function parseProgram(src){
  const tok=tokenize(src)
  let pos=0
  const peek=(k=0)=>tok[pos+k]||{t:'eof'}
  const eat=t=>{if(peek().t===t)return tok[pos++];throw Error('语法错误，缺少 '+t)}
  function stmts(){
    const list=[]
    while(peek().t!=='eof'){
      while(peek().t==='sep')pos++
      if(peek().t==='eof')break
      if(peek().t==='id'&&['var','let','const'].includes(peek().v)&&peek(1).t==='id'&&peek(2).t==='=')pos++
      if(peek().t==='id'&&peek(1).t==='='){
        const name=tok[pos++].v;pos++
        list.push({k:'let',name,e:expr()})
      }else list.push(expr())
      if(peek().t==='sep')pos++
      else if(peek().t!=='eof')throw Error('表达式语法有误，附近: '+(peek().v||peek().t))
    }
    return list
  }
  function expr(){
    let a=orExpr()
    if(peek().t==='?'){pos++;const b=expr();eat(':');const c=expr();return {k:'tern',a,b,c}}
    return a
  }
  function orExpr(){
    let a=andExpr()
    while(peek().t==='op'&&peek().v==='||'){pos++;a={k:'or',a,b:andExpr()}}
    return a
  }
  function andExpr(){
    let a=cmpExpr()
    while(peek().t==='op'&&peek().v==='&&'){pos++;a={k:'and',a,b:cmpExpr()}}
    return a
  }
  function cmpExpr(){
    let a=addExpr()
    while(peek().t==='op'&&['<','<=','>','>=','==','!=','===','!=='].includes(peek().v)){
      const op=tok[pos++].v;a={k:'bin',op,a,b:addExpr()}
    }
    return a
  }
  function addExpr(){
    let a=mulExpr()
    while(peek().t==='op'&&(peek().v==='+'||peek().v==='-')){
      const op=tok[pos++].v;a={k:'bin',op,a,b:mulExpr()}
    }
    return a
  }
  function mulExpr(){
    let a=powExpr()
    while(peek().t==='op'&&['*','/','%'].includes(peek().v)){
      const op=tok[pos++].v;a={k:'bin',op,a,b:powExpr()}
    }
    return a
  }
  function powExpr(){
    let a=unary()
    if(peek().t==='op'&&peek().v==='**'){pos++;a={k:'bin',op:'**',a,b:powExpr()}}
    return a
  }
  function unary(){
    if(peek().t==='op'&&(peek().v==='-'||peek().v==='+'||peek().v==='!')){
      const op=tok[pos++].v;return {k:'un',op,a:unary()}
    }
    return postfix()
  }
  function postfix(){
    let a=primary()
    while(true){
      if(peek().t==='['){pos++;const idx=expr();eat(']');a={k:'idx',a,idx};continue}
      if(peek().t==='.'){
        pos++;const at=peek().at,prop=eat('id').v
        if(peek().t==='('){
          pos++;const args=[]
          if(peek().t!==')'){args.push(expr());while(peek().t===','){pos++;args.push(expr())}}
          eat(')');a={k:'mcall',a,prop,args,at}
        }else a={k:'prop',a,prop,at}
        continue
      }
      if(peek().t==='('&&a.k==='var'){
        pos++;const args=[]
        if(peek().t!==')'){args.push(expr());while(peek().t===','){pos++;args.push(expr())}}
        eat(')');a={k:'call',name:a.name,args,at:a.at};continue
      }
      break
    }
    return a
  }
  function primary(){
    const t=peek()
    if(t.t==='num'){pos++;return {k:'lit',v:t.v}}
    if(t.t==='str'){pos++;return {k:'lit',v:t.v}}
    if(t.t==='id'){pos++;return {k:'var',name:t.v,at:t.at}}
    if(t.t==='('){pos++;const a=expr();eat(')');return a}
    if(t.t==='['){
      pos++;const items=[]
      if(peek().t!==']'){items.push(expr());while(peek().t===','){pos++;if(peek().t===']')break;items.push(expr())}}
      eat(']');if(items.length>32)throw fault('向量最多 32 个分量',t.at);return {k:'arr',items,at:t.at}
    }
    throw Error('表达式不完整')
  }
  try{
    const body=stmts()
    if(!body.length)throw Error('请输入表达式')
    return body
  }catch(e){if(e.at==null)e.at=peek().at;throw e}
}

const astCache=new Map()
export function compileExpression(src){
  const code=String(src||'')
  if(!code.trim())return null
  if(code.length>4000)throw Error('表达式最多 4000 个字符')
  if(astCache.size>600)astCache.clear()
  if(astCache.has(code)){
    const cached=astCache.get(code)
    if(cached.err)throw cached.err
    return cached.ast
  }
  try{
    const ast=parseProgram(code)
    astCache.set(code,{ast})
    return ast
  }catch(err){
    astCache.set(code,{err})
    throw err
  }
}

function interpMap(t,tMin,tMax,v1,v2,mode){
  if(Math.abs(tMax-tMin)<1e-9)return v1
  let u=clamp((t-tMin)/(tMax-tMin),0,1)
  if(mode==='ease')u=u*u*(3-2*u)
  else if(mode==='in')u=u*u
  else if(mode==='out')u=1-(1-u)*(1-u)
  return binOp('+',v1,binOp('*',binOp('-',v2,v1),u))
}

function runNode(node,ctx,locals){
  if(--ctx.shared.remaining<0)throw fault('关联计算过于复杂，请减少重复调用',node.at)
  switch(node.k){
    case 'lit':return node.v
    case 'arr':{
      const value=node.items.map(x=>runNode(x,ctx,locals))
      if(!value.length||value.some(n=>typeof n!=='number'))throw fault('向量需要一个或多个数字分量',node.at)
      return value
    }
    case 'let':{const v=runNode(node.e,ctx,locals);locals.set(node.name,v);return v}
    case 'var':{
      if(locals.has(node.name))return locals.get(node.name)
      switch(node.name){
        case 'value':return ctx.getValue()
        case 'time':return ctx.f/ctx.fps
        case 't':case 'layerTime':return (ctx.f-ctx.layer.start)/ctx.fps
        case 'frame':return ctx.f
        case 'fps':return ctx.fps
        case 'inPoint':return ctx.layer.start/ctx.fps
        case 'outPoint':return ctx.layer.end/ctx.fps
        case 'duration':return (ctx.layer.end-ctx.layer.start)/ctx.fps
        case 'bpm':return ctx.bpm
        case 'beat':return (ctx.f-ctx.beatOffset)*ctx.bpm/(60*ctx.fps)
        case 'index':return ctx.index
        case 'width':return ctx.width
        case 'height':return ctx.height
        case 'numKeys':return ctx.keys?.length||0
        case 'PI':return Math.PI
        case 'E':return Math.E
        case 'Math':return MATH
        case 'thisComp':return COMP
        case 'thisLayer':return {tag:LAYER,index:ctx.index-1}
        case 'velocity':return velocity(ctx,ctx.f)
        case 'frameDuration':return 1/ctx.fps
      }
      throw fault('未知变量 '+node.name+suggest(node.name,variables),node.at)
    }
    case 'un':{
      const v=runNode(node.a,ctx,locals)
      if(node.op==='-')return Array.isArray(v)?v.map(x=>-Number(x)):-Number(v)
      if(node.op==='+')return Array.isArray(v)?v.map(Number):Number(v)
      return truthy(v)?0:1
    }
    case 'bin':return binOp(node.op,runNode(node.a,ctx,locals),runNode(node.b,ctx,locals))
    case 'and':{const a=runNode(node.a,ctx,locals);return truthy(a)?runNode(node.b,ctx,locals):0}
    case 'or':{const a=runNode(node.a,ctx,locals);return truthy(a)?a:runNode(node.b,ctx,locals)}
    case 'tern':return truthy(runNode(node.a,ctx,locals))?runNode(node.b,ctx,locals):runNode(node.c,ctx,locals)
    case 'idx':{
      const a=runNode(node.a,ctx,locals),i=Math.round(Number(runNode(node.idx,ctx,locals)))
      return Array.isArray(a)?(a[i]??0):i===0?Number(a):0
    }
    case 'prop':{
      const a=runNode(node.a,ctx,locals)
      if(a===MATH){
        if(node.prop==='PI')return Math.PI
        if(node.prop==='E')return Math.E
      }
      if(a===COMP){
        if(node.prop==='width')return ctx.width
        if(node.prop==='height')return ctx.height
        if(node.prop==='frameDuration')return 1/ctx.fps
        if(node.prop==='duration')return ctx.project?.frames/ctx.fps
        if(node.prop==='numLayers')return ctx.project?.layers?.length||0
      }
      if(a?.tag===LAYER){
        if(node.prop==='transform')return a
        return readLink(a.index,node.prop,ctx.f,ctx,node.at)
      }
      if(a?.tag===KEY&&['time','value','index'].includes(node.prop))return a[node.prop]
      if(Array.isArray(a)){
        if(node.prop==='length')return a.length
        if(node.prop==='x')return a[0]??0
        if(node.prop==='y')return a[1]??0
        if(node.prop==='z')return a[2]??0
      }
      throw fault('没有可读取的属性 '+node.prop,node.at)
    }
    case 'mcall':{
      const a=runNode(node.a,ctx,locals)
      if(a===MATH||a===COMP&&node.prop==='layer')return callBuiltin(node.prop,node.args.map(x=>runNode(x,ctx,locals)),ctx,node.at)
      throw fault('不支持的方法 '+node.prop,node.at)
    }
    case 'call':return callBuiltin(node.name,node.args.map(x=>runNode(x,ctx,locals)),ctx,node.at)
  }
}

const LAYER=Symbol(),KEY=Symbol(),COMP=Symbol(),MATH=Symbol()
export const variables='value time t layerTime frame fps inPoint outPoint duration bpm beat index width height numKeys PI E Math thisComp thisLayer velocity frameDuration'.split(' ')
export const functions=('sin cos tan asin acos atan atan2 abs sqrt pow exp log floor ceil round sign fract mod min max clamp radians degreesToRadians degrees radiansToDegrees length linear ease easeIn easeOut noise seedRandom random posterizeTime quantize valueAtTime wiggle wiggle1D wiggle2D elastic bounce loopOut loopIn wave pulse layer link key nearestKey framesToTime timeToFrames velocityAtTime speedAtTime smooth dot normalize cross lookAt distance').split(' ')
function suggest(word,options){
  if(word.length<3||word.length>26)return ''
  let best=3,match=''
  for(const option of options){
    if(Math.abs(option.length-word.length)>=best)continue
    let prev=Array.from({length:option.length+1},(_,i)=>i)
    for(let j=0;j<word.length;j++){
      const cost=[j+1]
      for(let i=0;i<option.length;i++)cost.push(Math.min(prev[i+1]+1,cost[i]+1,prev[i]+(word[j].toLowerCase()===option[i].toLowerCase()?0:1)))
      prev=cost
    }
    if(prev.at(-1)<best){best=prev.at(-1);match=option}
  }
  return match?'，试试 '+match:''
}
const lookupLayer=(id,ctx,at)=>{
  const rows=ctx.project?.layers||[]
  let i=typeof id==='number'?id-1:rows.findIndex(l=>l.id===id)
  if(i<0&&typeof id==='string'){
    i=rows.findIndex(l=>l.name===id)
    if(i>=0&&rows.some((l,n)=>l.name===id&&i!==n))throw fault('存在同名图层，请在关联中点选图层',at)
  }
  if(!Number.isInteger(i)||!rows[i])throw fault('找不到图层 '+String(id)+'，请重新关联',at)
  return i
}
function readLink(i,name,f,ctx,at){
  const l=ctx.project?.layers?.[i]
  if(!l||typeof name!=='string'||!Number.isFinite(f))throw fault('需要有效的图层、属性和时间',at)
  if(name==='index')return i+1
  if(name==='inPoint')return l.start/ctx.fps
  if(name==='outPoint')return l.end/ctx.fps
  if(name==='rotation'||name==='zRotation')name='rz'
  if(name==='xRotation')name='rx'
  if(name==='yRotation')name='ry'
  if(name==='anchorPoint')return ['ax','ay'].map(k=>readLink(i,k,f,ctx,at))
  if(!/^[\w$]{1,128}$/.test(name)||['__proto__','prototype','constructor'].includes(name))throw fault('属性名无效',at)
  const prop=trackOf(name),base=baseValue(l,prop)
  if(!(Object.hasOwn(l,prop)&&Number.isFinite(base))&&!(axesFor(prop)&&Array.isArray(base)&&base.every(Number.isFinite)))throw fault('无法读取 '+l.name+' 的 '+name,at)
  const keys=l.k?.[prop]
  let v=keys?.length?evaluateTrack(keys,f):base
  if(l.expr?.[prop]&&!l.exprDisabled?.[prop]){
    const id=l.id+':'+prop
    if(ctx.shared.path.has(id))throw fault('循环关联，请检查 '+l.name+' 的 '+prop,at)
    if(ctx.shared.path.size>=24)throw fault('图层关联最多 24 级',at)
    const memo=id+'@'+f
    if(ctx.shared.cache.has(memo))v=ctx.shared.cache.get(memo)
    else{
      try{v=runExpression(l.expr[prop],prop,v,keys,l,f,ctx.project,i+1,ctx.shared)}
      catch(e){throw fault('关联到 '+l.name+' 时出错，'+e.message,at)}
      ctx.shared.cache.set(memo,v)
    }
  }
  return prop===name?v:v[channelOf(name)]
}
const sampleValue=(ctx,frame)=>ctx.keys?.length?evaluateTrack(ctx.keys,frame):ctx.base
function velocity(ctx,frame){
  // Use one-sided differences at the endpoints, centred differences in between.
  const keys=ctx.keys
  if(!keys?.length||frame<keys[0].f||frame>keys.at(-1).f||!Number.isFinite(frame))return binOp('*',ctx.base,0)
  const a=Math.max(frame-.01,keys[0].f),b=Math.min(frame+.01,keys.at(-1).f)
  return b===a?binOp('*',ctx.base,0):binOp('*',binOp('-',sampleValue(ctx,b),sampleValue(ctx,a)),ctx.fps/(b-a))
}

function callBuiltin(name,args,ctx,at){
  switch(name){
    case 'layer':return {tag:LAYER,index:lookupLayer(args[0],ctx,at)}
    case 'link':return readLink(lookupLayer(args[0],ctx,at),args[1]??ctx.prop,ctx.f-Number(args[2]??0),ctx,at)
    case 'key':case 'nearestKey':{
      const keys=ctx.keys
      if(!keys?.length)throw fault('该属性还没有关键帧',at)
      const frame=Number(args[0]??ctx.f/ctx.fps)*ctx.fps
      let i=name==='key'?Number(args[0])-1:Math.max(0,indexAt(keys,frame))
      if(name==='nearestKey'&&keys[i+1]&&keys[i+1].f-frame<frame-keys[i].f)i++
      if(!Number.isInteger(i)||!keys[i])throw fault('关键帧编号应在 1 到 '+keys.length+' 之间',at)
      return {tag:KEY,time:keys[i].f/ctx.fps,index:i+1,value:keys[i].v}
    }
    case 'framesToTime':return Number(args[0]??ctx.f)/Number(args[1]??ctx.fps)
    case 'timeToFrames':return Math.floor(Number(args[0]??ctx.f/ctx.fps)*Number(args[1]??ctx.fps)+1e-7)
    case 'velocityAtTime':return velocity(ctx,Number(args[0]??ctx.f/ctx.fps)*ctx.fps)
    case 'speedAtTime':return Math.hypot(...[velocity(ctx,Number(args[0]??ctx.f/ctx.fps)*ctx.fps)].flat())
    case 'smooth':{
      const range=Number(args[0]??.2)*ctx.fps,n=clamp(Math.round(Number(args[1]??5)),1,65),center=Number(args[2]??ctx.f/ctx.fps)*ctx.fps
      if(!Number.isFinite(range+n+center))throw fault('平滑采样参数无效',at)
      if(n===1)return sampleValue(ctx,center)
      let sum=0
      for(let i=0;i<n;i++)sum=binOp('+',sum,sampleValue(ctx,center+range*(i/(n-1)-.5)))
      return binOp('/',sum,n)
    }
    case 'dot':case 'cross':case 'lookAt':case 'normalize':{
      const [a,b]=args
      if(!Array.isArray(a)||name!=='normalize'&&!Array.isArray(b))throw fault(name+' 需要向量参数',at)
      if(name==='normalize')return binOp('/',a,Math.hypot(...a)||1)
      if(name==='dot')return a.reduce((sum,x,i)=>sum+x*(b[i]??0),0)
      if(name==='lookAt'){
        const [x=0,y=0,z=0]=binOp('-',b,a)
        return [-Math.atan2(y,Math.hypot(x,z))*180/Math.PI,Math.atan2(x,z)*180/Math.PI,0]
      }
      return [0,1,2].map(i=>(a[(i+1)%3]||0)*(b[(i+2)%3]||0)-(a[(i+2)%3]||0)*(b[(i+1)%3]||0))
    }

    case 'sin':return Math.sin(Number(args[0]||0))
    case 'cos':return Math.cos(Number(args[0]||0))
    case 'tan':return Math.tan(Number(args[0]||0))
    case 'asin':return Math.asin(clamp(Number(args[0]||0),-1,1))
    case 'acos':return Math.acos(clamp(Number(args[0]||0),-1,1))
    case 'atan':return Math.atan(Number(args[0]||0))
    case 'atan2':return Math.atan2(Number(args[0]||0),Number(args[1]??1))
    case 'abs':return Array.isArray(args[0])?args[0].map(Math.abs):Math.abs(Number(args[0]||0))
    case 'sqrt':return Math.sqrt(Math.max(0,Number(args[0]||0)))
    case 'pow':return Math.pow(Number(args[0]||0),Number(args[1]??1))
    case 'exp':return Math.exp(clamp(Number(args[0]||0),-80,80))
    case 'log':return Math.log(Math.max(1e-9,Number(args[0]||1)))
    case 'floor':return Array.isArray(args[0])?args[0].map(Math.floor):Math.floor(Number(args[0]||0))
    case 'ceil':return Array.isArray(args[0])?args[0].map(Math.ceil):Math.ceil(Number(args[0]||0))
    case 'round':return Array.isArray(args[0])?args[0].map(Math.round):Math.round(Number(args[0]||0))
    case 'sign':return Math.sign(Number(args[0]||0))
    case 'fract':{const x=Number(args[0]||0);return x-Math.floor(x)}
    case 'mod':{const a=Number(args[0]||0),b=Number(args[1]||1);return b===0?0:((a%b)+b)%b}
    case 'min':return Math.min(...args.map(Number))
    case 'max':return Math.max(...args.map(Number))
    case 'clamp':return clamp(Number(args[0]||0),Number(args[1]??0),Number(args[2]??1))
    case 'radians':case 'degreesToRadians':return Number(args[0]||0)*Math.PI/180
    case 'degrees':case 'radiansToDegrees':return Number(args[0]||0)*180/Math.PI
    case 'distance':case 'length':return Array.isArray(args[0])&&args.length===1?Math.hypot(...args[0]):Array.isArray(args[0])&&Array.isArray(args[1])?Math.hypot(...args[0].map((v,i)=>v-(args[1][i]||0))):Math.abs(Number(args[0]||0)-Number(args[1]||0))
    case 'linear':return args.length===3?interpMap(Number(args[0]),0,1,args[1],args[2],'linear'):interpMap(Number(args[0]),Number(args[1]),Number(args[2]),args[3],args[4],'linear')
    case 'ease':return args.length===3?interpMap(Number(args[0]),0,1,args[1],args[2],'ease'):interpMap(Number(args[0]),Number(args[1]),Number(args[2]),args[3],args[4],'ease')
    case 'easeIn':return args.length===3?interpMap(Number(args[0]),0,1,args[1],args[2],'in'):interpMap(Number(args[0]),Number(args[1]),Number(args[2]),args[3],args[4],'in')
    case 'easeOut':return args.length===3?interpMap(Number(args[0]),0,1,args[1],args[2],'out'):interpMap(Number(args[0]),Number(args[1]),Number(args[2]),args[3],args[4],'out')
    case 'noise':return noise1D(Number(args[0]||0),ctx.seed+Number(args[1]||0)*53)
    case 'seedRandom':{
      ctx.customSeed=Number(args[0]||0)*977+(args[1]?0:Math.floor(ctx.f)*131)
      ctx.timelessRandom=Boolean(args[1])
      return 0
    }
    case 'random':{
      const stepSeed=ctx.customSeed!=null?ctx.customSeed++:(ctx.seed+Math.floor(ctx.f)*313+(ctx.randCount++*71))
      const u=(rand1(stepSeed)+1)*.5
      if(args.length===0)return u
      if(args.length===1)return Array.isArray(args[0])?args[0].map((m,i)=>((rand1(stepSeed+i*59)+1)*.5)*m):u*Number(args[0])
      if(Array.isArray(args[0])&&Array.isArray(args[1]))return args[0].map((lo,i)=>lo+((rand1(stepSeed+i*59)+1)*.5)*((args[1][i]??lo)-lo))
      return Number(args[0])+u*(Number(args[1])-Number(args[0]))
    }
    case 'posterizeTime':{
      const rate=clamp(Number(args[0]||12),.25,240)
      ctx.f=Math.floor((ctx.f/ctx.fps)*rate)*ctx.fps/rate
      ctx.cachedVal=undefined
      return ctx.f/ctx.fps
    }
    case 'quantize':{
      const v=args[0],step=Math.max(1e-6,Math.abs(Number(args[1]||1)))
      return Array.isArray(v)?v.map(x=>Math.round(x/step)*step):Math.round(Number(v)/step)*step
    }
    case 'valueAtTime':{
      const sec=Number(args[0]??ctx.f/ctx.fps)
      return ctx.keys?.length?evaluateTrack(ctx.keys,sec*ctx.fps):ctx.base
    }
    case 'wiggle':{
      const freq=Number(args[0]??2),amp=Number(args[1]??30),oct=Number(args[2]??3),mult=Number(args[3]??.5)
      const t=args[4]!=null?Number(args[4]):ctx.f/ctx.fps
      const val=ctx.getValue()
      if(Array.isArray(val)){
        const keepZ=ctx.prop==='position'&&!ctx.layer.three
        return val.map((v,i)=>keepZ&&i===2?v:v+fbm1D(t,freq,amp,oct,mult,ctx.seed+i*157))
      }
      return val+fbm1D(t,freq,amp,oct,mult,ctx.seed)
    }
    case 'wiggle1D':{
      const freq=Number(args[0]??2),amp=Number(args[1]??30),axis=Number(args[2]??0),t=args[3]!=null?Number(args[3]):ctx.f/ctx.fps
      return fbm1D(t,freq,amp,3,.5,ctx.seed+axis*157)
    }
    case 'wiggle2D':{
      const freq=Number(args[0]??2),amp=Number(args[1]??30),t=args[2]!=null?Number(args[2]):ctx.f/ctx.fps
      const val=ctx.getValue()
      if(Array.isArray(val))return [val[0]+fbm1D(t,freq,amp,3,.5,ctx.seed),val[1]+fbm1D(t,freq,amp,3,.5,ctx.seed+157),val[2]??0]
      return val+fbm1D(t,freq,amp,3,.5,ctx.seed)
    }
    case 'elastic':return evalElastic(ctx,Number(args[0]??.06),Number(args[1]??2.5),Number(args[2]??5))
    case 'bounce':return evalBounce(ctx,Number(args[0]??.65),Number(args[1]??2400))
    case 'loopOut':return evalLoop(ctx,true,args[0],Number(args[1]||0))
    case 'loopIn':return evalLoop(ctx,false,args[0],Number(args[1]||0))
    case 'wave':{
      const freq=Number(args[0]??1),amp=Number(args[1]??25),phase=Number(args[2]??0)
      const d=Math.sin((ctx.f/ctx.fps*freq+phase)*Math.PI*2)*amp
      const val=ctx.getValue()
      if(Array.isArray(val))return [val[0],val[1]+d,val[2]??0]
      return val+d
    }
    case 'pulse':{
      const every=Math.max(.0625,Number(args[0]??1)),amp=Number(args[1]??20),decay=Math.max(.2,Number(args[2]??3.5))
      const beat=(ctx.f-ctx.beatOffset)*ctx.bpm/(60*ctx.fps)
      const u=((beat/every)%1+1)%1
      const d=Math.pow(1-u,decay)*amp
      const val=ctx.getValue()
      if(Array.isArray(val))return ctx.prop==='position'?[val[0],val[1]-d,val[2]??0]:val.map(v=>v+d)
      return val+d
    }
  }
  throw fault('未知函数 '+name+'()'+suggest(name,functions),at)
}

export function runExpression(code,prop,base,keys,layer,f,p,index=1,shared=null){
  const ast=compileExpression(code)
  if(!ast)return base
  const ctx={
    prop,base,keys,layer,f,project:p,shared:shared||{path:new Set(),cache:new Map(),remaining:4096},
    fps:p?.fps||30,bpm:p?.bpm||120,beatOffset:p?.beatOffset||0,
    width:p?.width||1920,height:p?.height||1080,index,
    seed:(hashStr(layer.id+':'+prop)%10000)+1,randCount:0,
    cachedVal:undefined,
    getValue(){
      if(this.cachedVal!==undefined)return this.cachedVal
      return this.cachedVal=this.keys?.length?evaluateTrack(this.keys,this.f):this.base
    }
  }
  const locals=new Map(),id=layer.id+':'+prop
  ctx.shared.path.add(id)
  try{
    let result=base
    for(const node of ast)result=runNode(node,ctx,locals)
    if(!(Array.isArray(result)?result.every(Number.isFinite):Number.isFinite(result)))throw fault('结果必须是有限数字或数字向量',ast.at(-1)?.at)
    if(Array.isArray(base)){
      const out=base.map((orig,i)=>Array.isArray(result)?(result[i]??orig):result)
      return prop==='spread'?out.map(x=>clamp(x,0,100000)):out
    }
    return Array.isArray(result)?result[0]:result
  }finally{ctx.shared.path.delete(id)}
}

export function validateExpression(code,prop,layer,f,p){
  const text=String(code||'')
  if(!text.trim())return {ok:true,value:null}
  try{
    const base=baseValue(layer,prop)
    const idx=Math.max(1,(p.layers?.findIndex(a=>a.id===layer.id)??0)+1)
    const val=runExpression(text,prop,base,layer.k?.[prop],layer,f,p,idx)
    return {ok:true,value:val}
  }catch(e){
    const at=clamp(e.at??0,0,text.length),prefix=text.slice(0,at)
    return {ok:false,error:e.message||'表达式错误',at,line:prefix.split('\n').length,column:at-prefix.lastIndexOf('\n')}
  }
}

export function bakeExpression(p,l,prop,start=Math.max(0,l.start),end=Math.min(l.end,p.frames)){
  const code=l.expr?.[prop]
  if(!code||l.locked||l.exprDisabled?.[prop]||end<=start)return false
  if(end-start>36000)throw Error('烘焙区间超过 36000 帧，请先缩短图层时长')
  const idx=Math.max(1,p.layers.findIndex(a=>a.id===l.id)+1)
  const samples=[]
  for(let f=start;f<end;f++){
    try{
      const v=runExpression(code,prop,baseValue(l,prop),l.k[prop],l,f,p,idx)
      samples.push({f,v:Array.isArray(v)?v.map(n=>round(n,5)):round(v,5),e:[0,0,1,1]})
    }catch(e){throw Error('第 '+f+' 帧，'+e.message)}
  }
  const outside=(l.k[prop]||[]).filter(k=>k.f<start||k.f>=end)
  l.k[prop]=outside.concat(samples).sort((a,b)=>a.f-b.f)
  delete l.expr[prop]
  if(l.exprDisabled)delete l.exprDisabled[prop]
  return true
}

