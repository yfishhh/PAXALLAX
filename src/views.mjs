import {clamp,chain,rotate,translate,pos} from './math.mjs'

export const isCustom=mode=>/^custom[123]$/.test(mode)
export const inspectionModes=['custom1','custom2','custom3','top','front','left','right','back','bottom']
export const viewCount=layout=>layout==='4'?4:layout==='1'?1:2
export const viewNames={custom1:'自定义视图 1',custom2:'自定义视图 2',custom3:'自定义视图 3',top:'空间俯视',front:'空间正视',left:'空间左视',right:'空间右视',back:'空间后视',bottom:'空间仰视'}
export const orientations={front:[0,0],back:[180,0],right:[90,0],left:[-90,0],top:[0,90],bottom:[0,-90]}
const presets={custom1:[-32,24],custom2:[38,12],custom3:[-46,55],...orientations}
export function defaultObserver(mode='custom1'){
  const [yaw,pitch]=presets[mode]||presets.custom1
  return {yaw,pitch,dist:isCustom(mode)?1.65:1.35,panX:0,panY:0,panZ:0,lens:35,ortho:!isCustom(mode),wire:mode==='top'}
}
const defaults=Object.fromEntries(inspectionModes.map(mode=>[mode,defaultObserver(mode)]))
export const observerFor=(s,mode)=>mode==='custom1'?s.customCam||defaults.custom1:s.observers?.[mode]||defaults[mode]
export function viewDefaults(){
  return {view:'camera',viewLayout:'1',views:['camera','custom1','front','right'],activeSlot:0,
    customCam:defaultObserver(),observers:{},viewMem:{},splitRatios:{},maxPane:false,zoom:1,pan:[0,0]}
}
// Maximize inside the current grid. Keep the underlying canvases in their
// original DOM slots so a toggle cannot lose WebGL contexts or camera state.
export function nextLayout(s,next){
  const layout=['1','2h','2v','4'].includes(next)?next:'1'
  const memory={...s.viewMem,[s.viewLayout]:{views:s.views.slice(),active:s.activeSlot}}
  const count=viewCount(layout)
  let views=s.views.slice(),activeSlot=0
  if(count===1)views[0]=s.view||'camera'
  else if(memory[layout]){
    const saved=memory[layout]
    views=saved.views.slice()
    activeSlot=clamp(saved.active,0,count-1)
  }else if(count===4){
    views=['top','camera','front','right'];activeSlot=1
  }else if(s.viewLayout==='1'){
    views=[s.view||'camera',s.view==='camera'?'custom1':'camera',...views.slice(2)]
  }else activeSlot=Math.min(s.activeSlot,1)
  return {viewLayout:layout,views,activeSlot,view:views[activeSlot],viewMem:memory,maxPane:false}
}
export function gridMetrics(s,box){
  const mode=s.viewLayout,many=mode!=='1',horizontal=many&&mode!=='2v',vertical=many&&mode!=='2h'
  const [w,h]=box.map(x=>Math.max(1,x))
  const raw=s.splitRatios?.[mode]||[.5,.5]
  const xmin=Math.min(.5,Math.max(.14,160/w)),ymin=Math.min(.5,Math.max(.14,115/h))
  const x=clamp(raw[0],xmin,1-xmin),y=clamp(raw[1],ymin,1-ymin)
  const cols=horizontal?[Math.round((w-2)*x),Math.round(w-2)-Math.round((w-2)*x)]:[w]
  const rows=vertical?[Math.round((h-2)*y),Math.round(h-2)-Math.round((h-2)*y)]:[h]
  const style={gridTemplateColumns:cols.map(k=>Math.max(1,k)+'px').join(' '),gridTemplateRows:rows.map(k=>Math.max(1,k)+'px').join(' ')}
  const pane=i=>s.maxPane&&many&&s.activeSlot===i?[w,h]:[cols[i<0?0:i%cols.length],rows[i<0?0:Math.floor(i/cols.length)]]
  return {style,cols,rows,x,y,xmin,ymin,pane}
}
export function observerProjection(p,c,box){
  const w=Math.max(1,Math.round(box[0])),h=Math.max(1,Math.round(box[1]))
  const span=Math.max(p.width,p.height)
  const k=Math.max(.002,Math.min(w,h)/Math.min(p.width,p.height))
  const frame={width:w/k,height:h/k}
  const d=span*clamp(c.dist,.025,64),D=c.ortho?Math.max(d,span*12):d
  const f=span*clamp(c.lens||35,8,180)/36
  const at=[p.width/2+(c.panX||0),p.height/2+(c.panY||0),c.panZ||0]
  // Analytic yaw/pitch basis avoids a pole singularity on exact top/bottom snaps.
  const eye=chain(translate(...at),rotate(-clamp(c.pitch,-90,90),-c.yaw,0),translate(0,0,-D))
  return {w,h,scale:k,eye,focal:f*D/d,ortho:c.ortho?D:0,frame,at,units:d/(f*k)}
}
export function shiftObserver(c,projection,dx,dy){
  const {units,eye}=projection
  const d=pos(eye,-dx*units,-dy*units,0,0)
  return {...c,panX:(c.panX||0)+d[0],panY:(c.panY||0)+d[1],panZ:(c.panZ||0)+d[2]}
}
export function zoomObserver(c,projection,dx,dy,wheel){
  const dist=clamp(c.dist*Math.exp(clamp(wheel,-250,250)*.00145),.025,64)
  const delta=dist/c.dist-1
  return {...shiftObserver(c,projection,dx*delta,dy*delta),dist}
}
export function frameSelection(cc,scene,l,bounds){
  const {p}=scene,span=Math.max(p.width,p.height)
  const world=scene.world(l.id)
  const point=pos(world)
  let [x,y,z]=point
  let dist=cc.dist
  if(!['camera','light','null'].includes(l.type)){
    const [w,h,d]=l.type==='particles'?[l.spreadX,l.spreadY,l.spreadZ]:[l.w,l.h,l.type==='model'?l.d:0]
    const box=bounds||{min:[-w/2,-h/2,-d/2],max:[w/2,h/2,d/2]}
    const mid=box.min.map((a,i)=>(a+box.max[i])/2),radii=box.min.map((a,i)=>(box.max[i]-a)/2)
    ;[x,y,z]=pos(world,mid[0]-(l.ax||0),mid[1]-(l.ay||0),mid[2])
    const size=2*Math.hypot(...radii.map((r,i)=>r*Math.hypot(world[4*i],world[4*i+1],world[4*i+2])))
    const desired=size/Math.max(1,Math.min(p.width,p.height))*(cc.lens||35)/36/.74
    if(Number.isFinite(desired)&&desired>0)dist=clamp(desired+(cc.ortho?0:size/(2*span)),.03,64)
  }
  return {...cc,panX:x-p.width/2,panY:y-p.height/2,panZ:z,dist}
}
