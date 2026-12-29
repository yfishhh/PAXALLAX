// Character controls use the same local pixel coordinates and existing XY
// detail tracks as free pins. Only bind coordinates live on the skeleton.
// The end-effector and parent controls are evaluated before solving each pose.
import {clamp,rad,round} from './math.mjs'
import {value,key,setValue,SMOOTH} from './keyframes.mjs'
import {removeDetail} from './detail-tracks.mjs'

export const jointNames={
  head:'头部',neck:'颈部',chest:'胸腔',root:'骨盆',
  lShoulder:'左肩',lElbow:'左肘',lHand:'左手腕',rShoulder:'右肩',rElbow:'右肘',rHand:'右手腕',
  lHip:'左髋',lKnee:'左膝',lFoot:'左脚踝',rHip:'右髋',rKnee:'右膝',rFoot:'右脚踝'
}
export const limbs=[
  ['lShoulder','lElbow','lHand'],['rShoulder','rElbow','rHand'],
  ['lHip','lKnee','lFoot'],['rHip','rKnee','rFoot']
]
const torso=['root','chest','neck','head']
const full=[...torso,...limbs.flat()],bust=full.slice(0,10)
export const joints=kind=>kind==='bust'?bust:full
export const armature=rig=>rig.layout==='bust'?limbs.slice(0,2):limbs
export const opposite=r=>/^[lr][A-Z]/.test(r)?(r[0]==='l'?'r':'l')+r.slice(1):r
export const limbFor=r=>limbs.find(a=>a.includes(r))
export const isHinge=r=>/Elbow|Knee/.test(r)
export const isEnd=r=>/Foot|Hand/.test(r)
export const fieldsFor=r=>isHinge(r)?['bend']:['pos','turn']
export const figureFields=['pos','turn','size','sway','speed','phase','bend']
export const figureEdges=rig=>[['root','chest'],['chest','neck'],['neck','head'],
  ...armature(rig).flatMap(([a,b,c])=>[[a.endsWith('Hip')?'root':'chest',a],[a,b],[b,c]])]
const vec=v=>Array.isArray(v)&&v.length===2&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6)
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]]
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const mul=(a,t)=>[a[0]*t,a[1]*t]
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const len=a=>Math.hypot(a[0],a[1])
const dist=(a,b)=>len(sub(a,b))
const rot=([x,y],r)=>[x*Math.cos(r)-y*Math.sin(r),x*Math.sin(r)+y*Math.cos(r)]
const angle=(a,b)=>Math.atan2(cross(a,b),a[0]*b[0]+a[1]*b[1])
const limits=v=>round(clamp(v,-32768,32768),3)
const safePin=(v,d=0)=>Number.isFinite(v)?clamp(v,-1e5,1e5):d
export function figurePins(l){
  const source=l.puppet?.actor?.ids
  if(!source)return {}
  const byId=new Map(l.puppet.pins.map(a=>[a.id,a]))
  return Object.fromEntries(Object.entries(source).map(([r,id])=>[r,byId.get(id)]))
}
export function restPoints(l){
  return Object.fromEntries(Object.entries(figurePins(l)).map(([r,p])=>[r,[p.x,p.y]]))
}
export function validateFigure(l){
  const actor=l.puppet.actor
  if(actor==null)return
  const fail=()=>{throw Error('人物布控数据有误，请恢复上一个工程版本')}
  if(!actor||actor.version!==1||!['full','bust'].includes(actor.layout)||!actor.ids||
    !Array.isArray(actor.poses)||actor.poses.length>32||!Number.isFinite(actor.spread)||actor.spread<35||actor.spread>225||
    typeof actor.plant!=='boolean')fail()
  const roles=joints(actor.layout)
  if(Object.keys(actor.ids).length!==roles.length||new Set(Object.values(actor.ids)).size!==roles.length)fail()
  for(const role of roles){
    const id=actor.ids[role],p=l.puppet.pins.find(a=>a.id===id)
    if(!p||p.kind!=='joint'||!vec([p.x,p.y])||!vec(l[id+'_pos'])||
      (isHinge(role)&&!Number.isFinite(l[id+'_bend'])))fail()
  }
  for(const item of actor.poses){
    if(typeof item?.name!=='string'||item.name.length>60||!validPose(item.pose)||item.pose.layout!==actor.layout)fail()
  }
}
export function figureBounds(l){
  return {x:-l.w/2,y:-l.h/2,w:l.w,h:l.h}
}
// Left and right follow the image, so screen-space symmetry is unambiguous.
export function layoutPoints(kind,{x,y,w,h}){
  const half=kind==='bust',span=Math.min(w,h*(half?1.23:.84)),cx=x+w*.5
  const pts={}
  const at=(r,u,v)=>pts[r]=[round(cx+span*u),round(y+h*v)]
  at('head',0,half?.152:.081);at('neck',0,half?.305:.162)
  at('chest',0,half?.448:.256);at('root',0,half?.872:.516)
  for(const side of ['l','r']){
    const s=side==='l'?-1:1
    at(side+'Shoulder',s*.19,half?.375:.214)
    at(side+'Elbow',s*.34,half?.63:.381)
    at(side+'Hand',s*.435,half?.886:.516)
    if(half)continue
    at(side+'Hip',s*.105,.532);at(side+'Knee',s*.145,.729);at(side+'Foot',s*.167,.947)
  }
  return pts
}
const jointRadius=(r,pts)=>{
  const h=Math.max(4,dist(pts.chest,pts.root))
  const ref=pts.lKnee?Math.max(h,dist(pts.lHip,pts.lKnee)):h*.86
  if(r==='head')return ref*1.12
  if(r==='chest'||r==='root')return ref*.95
  if(r==='neck')return ref*.53
  const [a,b,c]=limbFor(r)
  return Math.max(3,(dist(pts[a],pts[b])+dist(pts[b],pts[c]))*(isEnd(r)?.45:.41))
}
export function installFigure(l,kind,points,token){
  const need=joints(kind)
  if(!['image','video','comp'].includes(l.type)||l.locked||l.puppet?.actor||!['bust','full'].includes(kind))return false
  if((l.puppet?.pins.length||0)+need.length>48||!need.every(r=>vec(points[r])))return false
  const ids=Object.fromEntries(need.map(r=>[r,token()]))
  if(new Set(Object.values(ids)).size!==need.length||Object.values(ids).some(k=>!/^pp[a-z0-9]{4,30}$/.test(k)||l.puppet?.pins.some(p=>p.id===k)))return false
  const rig=l.puppet??={enabled:true,mesh:88,stiff:92,pins:[]}
  rig.actor={version:1,layout:kind,plant:true,spread:100,ids,poses:[]}
  rig.enabled=true
  for(const r of need){
    const [x,y]=points[r],id=ids[r]
    rig.pins.push({id,name:jointNames[r],kind:'joint',x,y,order:0})
    for(const [prop,v] of Object.entries({pos:[0,0],turn:0,size:round(jointRadius(r,points)),sway:0,speed:0,phase:0}))l[id+'_'+prop]=v
    if(isHinge(r))l[id+'_bend']=0
  }
  return true
}
export function removeFigure(l){
  const rig=l.puppet
  if(!rig?.actor)return false
  const ids=new Set(Object.values(rig.actor.ids))
  for(const id of ids)removeDetail(l,id,figureFields)
  if(l.links){
    l.links=l.links.filter(t=>!ids.has(t.prop.split('_')[0]))
    if(!l.links.length)delete l.links
  }
  rig.pins=rig.pins.filter(a=>!ids.has(a.id))
  delete rig.actor
  if(!rig.pins.length)delete l.puppet
  return true
}
export function alignFigure(l,pts,resize=true){
  const pins=figurePins(l)
  if(!Object.keys(pins).length||Object.keys(pins).some(r=>!vec(pts[r])))return false
  for(const [r,pin] of Object.entries(pins)){
    pin.x=round(pts[r][0]);pin.y=round(pts[r][1])
    if(resize)l[pin.id+'_size']=round(clamp(jointRadius(r,pts),2,32768))
  }
  return true
}
export function moveBind(l,base,r,d,symmetric){
  const result={...base},other=opposite(r)
  const move=(name,x,y)=>{
    const [u,v]=base[name]
    result[name]=[clamp(u+x,-l.w/2,l.w/2),clamp(v+y,-l.h/2,l.h/2)]
  }
  if(r==='root'){
    const vals=Object.values(base)
    const dx=clamp(d[0],-l.w/2-Math.min(...vals.map(v=>v[0])),l.w/2-Math.max(...vals.map(v=>v[0])))
    const dy=clamp(d[1],-l.h/2-Math.min(...vals.map(v=>v[1])),l.h/2-Math.max(...vals.map(v=>v[1])))
    for(const a of Object.keys(base))move(a,dx,dy)
  }else{
    move(r,...d)
    if(symmetric&&other!==r)move(other,-d[0],d[1])
  }
  return result
}
// Analytic two-link IK. Clamp both limits, carry the bind bend through
// straight poses and use a deterministic direction at a zero-length target.
export function solveLimb(socket,goal,restA,restB,restC,bend=0,side=1){
  const a=sub(restB,restA),b=sub(restC,restB),reach=sub(restC,restA)
  const first=len(a),second=len(b)
  const source=sub(goal,socket),n=len(source)
  const axis=n>1e-7?mul(source,1/n):len(reach)>1e-7?mul(reach,1/len(reach)):len(a)>1e-7?[a[1]/first*side,-a[0]/first*side]:[0,1]
  const distance=clamp(n,Math.abs(first-second),first+second)
  const length=distance>1e-8?(first*first-second*second+distance*distance)/(2*distance):0
  const dir=(Math.abs(cross(reach,a))>1e-6?Math.sign(cross(reach,a)):side)*(bend>=.5?-1:1)
  const normal=Math.sqrt(Math.max(0,first*first-length*length))*dir
  const mid=add(socket,[axis[0]*length-axis[1]*normal,axis[1]*length+axis[0]*normal])
  const end=add(socket,mul(axis,distance))
  return {mid,end,clamped:dist(end,goal)>.002}
}
export function figureState(l){
  const rig=l.puppet.actor,base=restPoints(l),points={},angles={},origins={},goals={},blocked={}
  const offset=r=>{const v=l[rig.ids[r]+'_pos'];return [safePin(v?.[0]),safePin(v?.[1])]}
  const turn=r=>safePin(l[rig.ids[r]+'_turn'])*rad
  const place=(r,origin,rotation=0)=>{
    origins[r]=origin
    points[r]=add(origin,offset(r))
    angles[r]=rotation+turn(r)
  }
  place('root',base.root)
  const child=(parent,r)=>add(points[parent],rot(sub(base[r],base[parent]),angles[parent]))
  place('chest',child('root','chest'),angles.root)
  angles.chest+=angle(rot(sub(base.chest,base.root),angles.root),sub(points.chest,points.root))
  place('neck',child('chest','neck'),angles.chest)
  place('head',child('neck','head'),angles.neck)
  angles.head+=angle(rot(sub(base.head,base.neck),angles.neck),sub(points.head,points.neck))
  for(const [a,b,c] of armature(rig)){
    const leg=c.endsWith('Foot'),anchor=leg?'root':'chest'
    place(a,child(anchor,a),angles[anchor])
    origins[c]=leg&&rig.plant?base[c]:child(a,c)
    goals[c]=add(origins[c],offset(c))
    const ik=solveLimb(points[a],goals[c],base[a],base[b],base[c],l[rig.ids[b]+'_bend'],a[0]==='l'?1:-1)
    points[b]=ik.mid;points[c]=ik.end;blocked[c]=ik.clamped
    const upper=angle(sub(base[b],base[a]),sub(points[b],points[a]))
    const lower=angle(sub(base[c],base[b]),sub(points[c],points[b]))
    angles[a]=upper
    angles[b]=upper+.5*Math.atan2(Math.sin(lower-upper),Math.cos(lower-upper))
    angles[c]=(leg&&rig.plant?0:lower)+turn(c)
  }
  return {rig,base,points,origins,goals,blocked,angles}
}

// In addition to the actual control points the GPU gets short, oriented
// samples down the limbs. These never turn into visible pins or tracks.
// Keep the existing 48-anchor packet and shader for both graphics backends.
export function figureSkin(l,state=figureState(l)){
  const {rig,base,points,angles}=state
  const pins=figurePins(l),byId=new Map(),extra=[]
  const spread=clamp(rig.spread/100,.35,2.25)
  const point=([x,y],goal,theta,size,weight)=>({x,y,dx:clamp(goal[0]-x,-32768,32768),
    dy:clamp(goal[1]-y,-32768,32768),cos:Math.cos(theta),sin:Math.sin(theta),
    size:clamp(size*spread,2,32768),weight,hold:false})
  const radius=r=>l[rig.ids[r]+'_size']
  for(const [role,pin] of Object.entries(pins)){
    byId.set(pin.id,point(base[role],points[role],angles[role],radius(role),role==='head'?3.1:1.85))
  }
  const between=(a,b,t)=>{
    const d=sub(base[b],base[a]),v=sub(points[b],points[a])
    if(len(d)<2)return
    const r=(radius(a)*(1-t)+radius(b)*t)*.72
    extra.push(point(add(base[a],mul(d,t)),add(points[a],mul(v,t)),angle(d,v),r,1.5))
  }
  for(const [a,b,c] of armature(rig)){between(a,b,.5);between(b,c,.5)}
  between('root','chest',.5)
  // Additional samples keep the face together when the neck bends.
  const headSize=Math.min(radius('head')*.29,dist(base.head,base.neck)*.72)
  if(headSize>=1)for(const v of [[-1,0],[1,0],[0,-1],[0,.65]]){
    const d=mul(v,headSize)
    extra.push(point(add(base.head,d),add(points.head,rot(d,angles.head)),angles.head,radius('head')*.67,1.65))
  }
  // Keep pixels beyond the wrist and ankle moving with the hand or shoe.
  // These local frames avoid stretching a glove back towards its rest point.
  for(const [,b,c] of armature(rig)){
    const foot=c.endsWith('Foot'),side=c[0]==='l'?-1:1
    const arm=sub(base[c],base[b])
    const ext=foot?[.18*side*len(arm),.16*len(arm)]:mul(arm,.35)
    if(len(ext)<1)continue
    const theta=angles[c],v=mul([-ext[1],ext[0]],.43)
    for(const d of foot?[ext]:[add(ext,v),sub(ext,v)]){
      extra.push(point(add(base[c],d),add(points[c],rot(d,theta)),theta,radius(c)*.82,2.7))
    }
  }
  for(const [a,b,c] of armature(rig)){
    between(a,b,.72);between(b,c,.28)
    if(c.endsWith('Hand')){between(a,b,.25);between(b,c,.75)}
  }
  return {byId,extra:extra.slice(0,Math.max(0,48-l.puppet.pins.length))}
}
export function liveFigure(l,f){
  const {actor}=l.puppet
  const out={...l}
  for(const r of joints(actor.layout))for(const field of fieldsFor(r)){
    const prop=actor.ids[r]+'_'+field
    out[prop]=value(l,prop,f)
  }
  return out
}
// Elbows and knees rotate the whole chain about its socket. The solver
// still stores a single target XY channel, avoiding duplicate control keys.
export function dragControls(l,state,r,d,symmetric=false){
  const {points,origins,rig,base}=state,changes={}
  function write(name,delta){
    const chain=limbFor(name)
    let target=add(points[name],delta),k=name
    if(isHinge(name)){
      const [a,b,c]=chain
      const theta=angle(sub(points[b],points[a]),sub(target,points[a]))
      target=add(points[a],rot(sub(points[c],points[a]),theta))
      k=c
    }
    if(isEnd(k)){
      const [a,b,c]=chain
      target=solveLimb(points[a],target,base[a],base[b],base[c],l[rig.ids[b]+'_bend'],a[0]==='l'?1:-1).end
    }
    changes[rig.ids[k]+'_pos']=sub(target,origins[k]).map(limits)
  }
  write(r,d)
  if(symmetric&&opposite(r)!==r)write(opposite(r),[-d[0],d[1]])
  return changes
}
export function applyControls(l,values,f,mode='auto'){
  if(!l.puppet?.actor||l.locked||!Number.isInteger(f)||f<l.start||f>=l.end)return false
  for(const [prop,v] of Object.entries(values)){
    const stepped=prop.endsWith('_bend')
    if(mode==='auto'&&!l.k[prop]?.length&&f>l.start)key(l,prop,l.start,l[prop],stepped?'hold':undefined)
    if(stepped&&(mode!=='base'||l.k[prop]?.length))key(l,prop,f,v,'hold')
    else setValue(l,prop,f,v,mode!=='base')
  }
  return true
}
export function poseValues(l,f){
  const rig=l.puppet.actor,out={}
  for(const r of joints(rig.layout))for(const k of fieldsFor(r)){
    const name=rig.ids[r]+'_'+k
    out[name]=value(l,name,f)
  }
  return out
}
function boneSpan(r,pts){
  const chain=limbFor(r)
  if(chain){
    const [a,b,c]=chain
    return Math.max(1,dist(pts[a],pts[b])+dist(pts[b],pts[c]))
  }
  return Math.max(1,dist(pts.head,pts.root))
}
export function copyPose(l,f){
  const rig=l.puppet.actor,pts=restPoints(l),data={}
  for(const r of joints(rig.layout)){
    const get=k=>value(l,rig.ids[r]+'_'+k,f)
    data[r]=isHinge(r)?{bend:+(get('bend')>=.5)}:{pos:mul(get('pos'),1/boneSpan(r,pts)),turn:get('turn')}
  }
  return {layout:rig.layout,data}
}
function validPose(pose){
  return pose&&['full','bust'].includes(pose.layout)&&pose.data&&Object.keys(pose.data).length===joints(pose.layout).length&&
    joints(pose.layout).every(r=>{
      const m=pose.data[r]
      return m&&(isHinge(r)?[0,1].includes(m.bend):vec(m.pos)&&Number.isFinite(m.turn))
    })
}
export function mapPose(l,pose=null,mirror=false){
  if(pose&&!validPose(pose))throw Error('无法读取人物姿势')
  const rig=l.puppet.actor,pts=restPoints(l),out={}
  for(const r of joints(rig.layout)){
    const v=pose?.data[mirror?opposite(r):r],id=rig.ids[r]
    if(!v&&pose)continue
    if(isHinge(r))out[id+'_bend']=v?.bend||0
    else{
      const [x,y]=v?mul(v.pos,boneSpan(r,pts)):[0,0]
      out[id+'_pos']=[limits(mirror?-x:x),limits(y)]
      out[id+'_turn']=clamp((v?.turn||0)*(mirror?-1:1),-3600,3600)
    }
  }
  return out
}
export function storePose(l,name,pose){
  const a=l.puppet?.actor,n=name?.trim().slice(0,60)
  if(!a||a.poses.length>=32||!n||!validPose(pose)||pose.layout!==a.layout)return false
  a.poses.push({name:n,pose:structuredClone(pose)})
  return true
}
export function keyedParts(l,f){
  const rig=l.puppet.actor
  return joints(rig.layout).filter(r=>fieldsFor(r).some(k=>l.k[rig.ids[r]+'_'+k]?.some(a=>a.f===f)))
}
export function poseKeyTimes(l){
  const rig=l.puppet.actor,keys=new Set()
  for(const r of joints(rig.layout))for(const k of fieldsFor(r))for(const key of l.k[rig.ids[r]+'_'+k]||[]){
    if(key.f>=l.start&&key.f<l.end)keys.add(key.f)
  }
  return [...keys].sort((a,b)=>a-b)
}
export const actions={wave:'招手',nod:'点头',breath:'呼吸起伏',sway:'重心摆动',step:'原地踏步'}
export function motionPlan(l,f,frames,action,amount=65,side='r'){
  if(!Object.hasOwn(actions,action)||!Number.isInteger(f)||f<l.start||!Number.isInteger(frames)||frames<4||f+frames>=l.end)throw Error('图层剩余时间不足，请缩短动作或前移播放头')
  const rig=l.puppet.actor,base=restPoints(l),start=poseValues(l,f)
  if(action==='step'&&rig.layout!=='full')throw Error('踏步需要全身布控')
  const a=clamp(amount/100,.01,1.5),h=Math.max(1,dist(base.root,base.head))
  const steps=Math.min(frames,action==='wave'?12:action==='step'?8:4)
  const first=action==='wave'?figureState(liveFigure(l,f)):null
  const rows=[],props=new Set()
  for(let i=0;i<=steps;i++){
    const u=i/steps,q=u*Math.PI*2,s=Math.sin(q),pulse=(1-Math.cos(q))/2
    const v={}
    function push(r,k,d){
      const name=rig.ids[r]+'_'+k,o=start[name]
      props.add(name)
      v[name]=i===0||i===steps?o:Array.isArray(o)?add(o,mul(d,a)).map(limits):round(o+d*a,3)
    }
    const shift=(r,x,y)=>push(r,'pos',[x,y]),tilt=(r,d)=>push(r,'turn',d)
    if(action==='wave'){
      for(const arm of side==='both'?['l','r']:[side==='l'?'l':'r']){
        const sign=arm==='l'?-1:1,r=arm+'Hand',span=boneSpan(r,base)
        const [shoulder,elbow]=limbFor(r),origin=first.points[shoulder],initial=sub(first.points[r],origin)
        const amplitude=clamp(Math.sqrt(a/.55),.1,1.24)
        const rise=Math.min(1,Math.min(u,1-u)*3)*amplitude
        const sweep=Math.sin((u-.25)*Math.PI*6)
        const palm=[span*sign*(.69+.14*sweep),span*(-.14+.04*Math.cos(q*3))]
        let reach=add(initial,mul(sub(palm,initial),rise))
        // Bend toward the floor, so the palm can rise above the elbow. If
        // switching sides, pass through full extension in both directions.
        // At full extension both IK solutions coincide, preventing a pop.
        const bend=rig.ids[elbow]+'_bend',targetSide=cross(sub(base[r],base[shoulder]),sub(base[elbow],base[shoulder]))*sign
        const targetBend=+(targetSide<=1e-6),flip=targetBend!==+(start[bend]>=.5)&&a>=.28
        if(flip&&(i===1||i===steps-1)){
          const d=len(reach)
          reach=mul(d>1e-6?reach:[sign,0],(span+.01)/(d>1e-6?d:1))
        }
        const k=rig.ids[r]+'_pos'
        props.add(k)
        v[k]=i===0||i===steps?start[k]:sub(add(origin,reach),first.origins[r]).map(limits)
        tilt(r,sign*rise*(12+26*sweep))
        if(flip){
          props.add(bend)
          v[bend]=i>=1&&i<steps-1?targetBend:start[bend]
        }
      }
    }else if(action==='nod'){
      shift('head',0,h*pulse*.034);tilt('head',pulse*7)
    }else if(action==='breath'){
      shift('chest',0,-h*pulse*.047)
      shift('lShoulder',-h*pulse*.009,-h*pulse*.014)
      shift('rShoulder',h*pulse*.009,-h*pulse*.014)
    }else if(action==='sway'){
      shift('root',h*.09*s,0);tilt('chest',-s*5);tilt('head',s*3)
    }else{
      shift('root',h*.031*s,h*.051*s*s);tilt('chest',s*3)
      for(const side of ['l','r']){
        const sign=side==='l'?1:-1,lift=Math.max(0,sign*s)
        shift(side+'Foot',h*.059*sign*lift,-h*.151*lift)
        tilt(side+'Foot',sign*lift*10)
        shift(side+'Hand',h*.097*s,-h*.039*s*s)
      }
    }
    rows.push({f:f+Math.round(frames*u),values:v})
  }
  const conflicts=[...props].filter(k=>l.k[k]?.some(q=>q.f>f&&q.f<=f+frames))
  return {rows,props:[...props],conflicts}
}
export function applyMotion(l,plan){
  if(l.locked||!l.puppet?.actor)return false
  const {rows,props}=plan,from=rows[0].f,to=rows.at(-1).f
  if(from<l.start||to>=l.end||props.some(k=>!Object.hasOwn(l,k)))return false
  for(const k of props){
    if(!l.k[k]?.length&&from>l.start)key(l,k,l.start,l[k],k.endsWith('_bend')?'hold':undefined)
    if(l.k[k])l.k[k]=l.k[k].filter(t=>t.f<=from||t.f>=to)
    const discrete=k.endsWith('_bend')
    const needed=discrete?rows.filter((row,i)=>!i||row.f===to||row.values[k]!==rows[i-1].values[k]):rows
    const frames=needed.map(row=>key(l,k,row.f,row.values[k],row.f===to?undefined:discrete?'hold':SMOOTH))
    if(discrete)continue
    // Monotone cubic tangents pass through intermediate positions without
    // braking at every key or overshooting the wrist and ankle targets.
    const channels=Array.isArray(frames[0].v)?2:1
    for(let axis=0;axis<channels;axis++){
      const v=frames.map(row=>channels===1?row.v:row.v[axis])
      const rates=frames.slice(1).map((row,i)=>(v[i+1]-v[i])/(row.f-frames[i].f))
      const slope=i=>{
        if(i===0||i===rates.length)return 0
        const a=rates[i-1],b=rates[i]
        return a*b>0?2*a*b/(a+b):0
      }
      for(let i=0;i<rates.length;i++){
        const z=frames[i],arm=(frames[i+1].f-z.f)/3
        z.h??={};z.h[axis]=[1/3,arm*slope(i),2/3,-arm*slope(i+1)]
        z.mode='ease'
      }
    }
  }
  return true
}
