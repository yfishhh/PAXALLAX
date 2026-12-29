import {get,selected,pause,update,edit,patch,toast,addLayer,anchorBox} from './state.mjs'
import {amplitudeFor} from './media.mjs'
import {sceneAt,value,live,layer,setValue,visual,id} from './project.mjs'
import {clamp,round,localFromScreen} from './math.mjs'
import {mapContour,contourBox,transformPath,presetNames} from './contour.mjs'
import {shapePaths,bakedCopies} from './shape-style.mjs'
import {maskTransform,maskData,frameMask,fitPreset,canMask,newMask,shortPath} from './mask-path.mjs'
import {editMatte} from './track-matte.mjs'
export const maskSelect=(id,tool='maskEdit')=>({tool,inspect:'蒙版',view:'camera',keySel:null,maskVertex:null,maskId:id})
export function centered(kind,previous=null,space='frame',size=0){
  const s=get(),l=selected()
  if(!canMask(l)||l.locked)return toast('请先选择未锁定的画面图层或调整图层')
  if(s.frame<l.start||s.frame>=l.end)return toast('请先把播放头移到当前图层的时间范围内')
  pause()
  if(l.type==='adjust'||l.type==='model')space='frame'
  const box=space==='frame'?{w:s.p.width,h:s.p.height}:anchorBox(sceneAt(s.p,s.frame).map.get(l.id))
  const side=size>0?size:Math.max(1,Math.round(Math.min(box.w,box.h)*.62))
  const extra=maskSelect(null,'maskBox')
  let preserved=false
  const done=update(target=>{
    const result=fitPreset(target,target.masks.find(m=>m.id===previous),kind,side,space)
    extra.maskId=result.id;preserved=result.preserved
  },'',extra)
  if(done&&preserved)toast('已停用并保留带动画的旧蒙版，羽化和混合已沿用。')
  return done
}
export function alignMask(m,frame=true){
  const {p,frame:f,auto}=get(),l=selected()
  const scene=sceneAt(p,f,amplitudeFor(p,f)),ev=scene.map.get(l.id)
  const t=maskTransform(ev,m),canvas=frameMask(l,m)
  let x=0,y=0
  if(!canvas&&frame){
    const info=scene.info(ev)
    ;[x,y]=localFromScreen(info.mat,p,info.zoom,p.width*.5,p.height*.5)
    if(info.project(x,y)[2]<1||!(Math.abs(x)+Math.abs(y)<1e6))return toast('此平面与镜头方向平行，请改用固定画面蒙版')
  }else if(canvas&&!frame&&l.type!=='adjust'){
    const q=scene.info(ev).project(0,0)
    x=q[0]-p.width/2;y=q[1]-p.height/2
  }
  pause()
  update(l=>{
    setValue(l,m.id+'_x',f,round(x-t.b.x,5),auto)
    setValue(l,m.id+'_y',f,round(y-t.b.y,5),auto)
  })
}
export function switchSpace(m,space){
  const {p,frame:f}=get(),l=selected(),scene=sceneAt(p,f,amplitudeFor(p,f)),ev=scene.map.get(l.id)
  const info=scene.info(ev)
  const prop=m.id+'_path',t=maskTransform(ev,m)
  const convert=space==='frame'?(x,y)=>{
    const q=info.project(x,y)
    return [q[0]-p.width/2,q[1]-p.height/2]
  }:(x,y)=>localFromScreen(info.mat,p,info.zoom,x+p.width/2,y+p.height/2)
  const path=shortPath(mapContour(t.path,(u,v)=>convert(...t.forward(u,v))))
  if(path.some(n=>!Number.isFinite(n)||Math.abs(n)>1e6))return toast('无法换算坐标，请调整图层角度后重试')
  const animated=['path','mx','my','x','y','angle'].some(k=>l.k[m.id+'_'+k]?.length||l.expr?.[m.id+'_'+k])
  pause()
  update(l=>{
    const target=l.masks.find(a=>a.id===m.id)
    target.space=space
    if(!animated){
      l[prop]=path
      for(const k of ['mx','my','x','y','angle'])l[m.id+'_'+k]=k==='mx'||k==='my'?100:0
    }
  })
  if(animated)toast('已切换坐标系，现有动画保留原数值。')
}
function pathLayer(p,path,name,start,end){
  const b=contourBox(path)
  return layer(p,'shape',start,{shape:'path',path:[shortPath(transformPath(path,{x:-b.x,y:-b.y}))],w:Math.max(1,b.w),h:Math.max(1,b.h),
    name,fill:'#ffffff',x:p.width/2+b.x,y:p.height/2+b.y,end})
}
export function fromMask(m,link=false){
  const {p,frame}=get(),l=selected(),scene=sceneAt(p,frame,amplitudeFor(p,frame)),ev=scene.map.get(l.id)
  const path=maskData(ev,m,scene)[2]
  if(!path.every(Number.isFinite))return toast('轮廓在镜头后方，请先调整图层位置。')
  const made=pathLayer(p,path,m.name+' · 轮廓',l.start,l.end)
  const extra=link?maskSelect(m.id,'select'):{selected:made.id,tool:'select',inspect:'属性',keySel:null,showHandles:true}
  edit((p,t)=>{
    p.layers.splice(p.layers.indexOf(t),0,made)
    if(link){
      t.masks.find(v=>v.id===m.id).enabled=false
      // The original path remains editable and can be re-enabled later.
      t.matteBlur=value(t,m.id+'_feather',frame)*.5
      made.opacity=value(t,m.id+'_opacity',frame)
      editMatte(p,t,made.id,m.invert?'alphaInvert':'alpha')
    }
  },'',extra)
  toast(link?'已把当前轮廓转成独立遮罩，原蒙版已停用。':'已按当前轮廓新建形状图层。')
}
export function enterVector(index=0){
  const l=selected(),s=get()
  if(l?.morph&&l.morph.enabled!==false)return toast('请先关闭变形或固定当前帧为路径')
  if(!l||l.type!=='shape'||l.locked)return
  const extra={tool:'maskNodes',maskId:'sv'+index,inspect:'属性',maskVertex:null,keySel:null,view:'camera'}
  const moving=!!l.repeater&&l.repeater!=='none'
  pause()
  if(l.shape==='path'&&l['sv'+index+'_path']&&!moving)return patch(extra)
  const ev=sceneAt(s.p,s.frame).map.get(l.id)
  let paths
  try{paths=bakedCopies(ev)}catch(e){return toast(e.message)}
  if(l.shape!=='path'||moving){
    const changed=update(t=>{
      const ring=t.shape==='ring'
      t.shape='path';t.path=paths;t.repeater='none'
      if(ring)t.winding='evenodd'
      for(const k of Object.keys(t))if(/^sv\d+_path$/.test(k)){delete t[k];delete t.k[k]}
      t.sv0_path=structuredClone(paths[0])
    },'',{...extra,maskId:'sv0'})
    if(changed)toast('已将当前帧轮廓转为路径，按 Ctrl+Z 可恢复参数。')
  }else update(t=>{t['sv'+index+'_path']=structuredClone(t.path[index])},'',extra)
}
export function startVector(){
  const l=selected()
  if(!canMask(l)||l.locked)return toast('请选中未锁定的画面图层')
  pause();patch({view:'camera',tool:'maskDrawShape',maskVertex:null,maskId:null,keySel:null})
}
export function closeVector(path,open=false){
  const {p,frame}=get(),made=pathLayer(p,path,'钢笔形状',frame,p.frames)
  if(open)Object.assign(made,{openPath:true,stroke:5,outline:'#ffffff',hollow:true})
  made.sv0_path=structuredClone(made.path[0])
  return edit(p=>p.layers.unshift(made),'',{selected:made.id,tool:'maskNodes',maskId:'sv0',maskVertex:null,keySel:null,inspect:'属性',showHandles:true})
}
export function addShapeMask(){
  const s=get(),l=selected()
  let paths
  try{paths=bakedCopies(sceneAt(s.p,s.frame).map.get(l.id))}catch(e){return toast(e.message)}
  const extra=maskSelect(null)
  if(paths.length>80)return toast('轮廓过多，请先减少重复数量')
  update(t=>{
    for(const [i,a] of paths.entries()){
      extra.maskId=newMask(t,a,i%2&&l.shape==='ring'?'subtract':'add')
    }
  },'',extra)
}
