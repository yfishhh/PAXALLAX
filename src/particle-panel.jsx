import {tr} from './locale/i18n.mjs'
import React,{useState,useEffect,useRef} from 'react'
import {Axis3d,ChevronRight,ImagePlus,Dices} from 'lucide-react'
import {VectorField,Section,Button,Drop,Field,Row,ColorField,Switch} from './ui.jsx'
import {get,patch,pause,update,assign,seek,importTexture,toast} from './state.mjs'
import {resources} from './media.mjs'
import {applyParticlePreset,particlePresets,particleRecipe,particleShapes,emitters,emissions,particleTints,maxParticles} from './particle-spec.mjs'
import {paintParticles} from './particle-canvas.mjs'
import {projectParticles} from './particles.mjs'
import {beatIndex} from './beat-marks.mjs'
import {translate} from './math.mjs'

const tabs=['氛围','空间','爆发']
function preview(canvas,id,t){
  const p={width:1920,height:1080,fps:30,markers:[0],beatTracks:[{beats:[0],accents:[0]}]}
  const data=particleRecipe(p,id)
  const l={seed:19,k:{},w:p.width,h:p.height,spreadZ:1536,origin:0,start:0,three:true,...data}
  l.count=Math.min(530,l.count)
  l.particleSize=Math.max(7,l.particleSize*1.85)
  const dots=projectParticles({p,f:t*p.fps,aperture:0,focus:1880,info:()=>({mat:translate(0,0,1880),zoom:1880})},l)
  const ctx=canvas.getContext('2d')
  ctx.setTransform(canvas.width/p.width,0,0,canvas.height/p.height,0,0)
  ctx.clearRect(0,0,p.width,p.height)
  ctx.globalCompositeOperation='lighter'
  paintParticles(ctx,l,t,p,t*p.fps,null,dots.map(q=>({...q,x:q.cx,y:q.cy,r:q.radius,dx:-q.tailX,dy:-q.tailY})))
}
const Sample=React.memo(function Sample({id}){
  const ref=useRef(null)
  useEffect(()=>{
    const el=ref.current,parent=el.parentElement
    let next=0,frame
    function show(ms){
      if(ms>=next){
        const phase=(ms/1000)%({flash:1.42,impact:1.12,pulse:.72,confetti:2.3}[id]||60)
        preview(el,id,phase)
        next=ms+50
      }
      frame=requestAnimationFrame(show)
    }
    function start(){
      if(frame||matchMedia('(prefers-reduced-motion:reduce)').matches)return
      frame=requestAnimationFrame(show)
    }
    function stop(){
      cancelAnimationFrame(frame);frame=null
      preview(el,id,id==='pulse'?.36:.48)
    }
    stop();parent.addEventListener('pointerenter',start);parent.addEventListener('pointerleave',stop)
    parent.addEventListener('focus',start);parent.addEventListener('blur',stop)
    return ()=>{
      parent.removeEventListener('pointerenter',start);parent.removeEventListener('pointerleave',stop)
      parent.removeEventListener('focus',start);parent.removeEventListener('blur',stop)
      cancelAnimationFrame(frame)
    }
  },[id])
  return <canvas ref={ref} width="168" height="94" aria-hidden="true"/>
})
function ParticleGallery({l,p}){
  const [page,setPage]=useState(0)
  const active=particlePresets.findIndex(([id])=>l.particlePreset===id)
  return <div className="pGallery">
    <div className="ptKinds" role="group" aria-label="粒子预设分类">{tabs.map((name,i)=><button key={i} onClick={()=>setPage(i)} aria-pressed={i===page}>{name}</button>)}</div>
    <div className="ptTiles">{particlePresets.slice(page*6,page*6+6).map(([id,label],index)=>
      <button key={id} className={active===page*6+index?'ptPick':''} aria-label={'应用粒子预设「'+tr(label)+'」'} title={'应用「'+tr(label)+'」，保留分布、变换与已动画的属性'} onClick={()=>{
        pause()
        update((target,project)=>{applyParticlePreset(target,project,id);target.particlePreset=id})
        toast('已应用「'+tr(label)+'」'+(Object.keys(l.k).length?' · 保留已设关键帧的参数':''))
      }}>
        <Sample id={id}/><span>{label}</span>
      </button>)}</div>
  </div>
}

function TriggerCue({p,l,f}){
  const accent=l.emissionMode==='accents',marks=accent||l.emissionMode==='markers'
  const index=accent&&beatIndex(p)
  const frames=marks?p.markers.filter(v=>v>=l.start&&v<l.end&&(!accent||index?.get(v)==='accent')):[l.origin]
  if(!frames.length)return <p className="hint ptNotice">{accent?'图层范围内还没有重拍。请先在「自动踩点」里生成重拍标记。':'图层范围内还没有标记。用时间轴添加标记，或使用「自动踩点」。'}</p>
  const trigger=frames.find(v=>v>f)??frames[0]
  return <div className="ptCue"><span>{marks?frames.length+' 个触发点':'从图层起点发射'}</span>
    <Button tip="定位到粒子爆发画面" size={12} onClick={()=>{pause();seek(Math.max(l.start,Math.min(l.end-1,trigger+Math.round(Math.min(.25,l.pLife*.28)*p.fps))))}}>{marks?'下个爆点':'查看爆发'}<ChevronRight size={13}/></Button>
  </div>
}

export function Particles({l}){
  const s=get(),p=s.p,field=l.emissionMode==='field',stream=l.emissionMode==='stream'
  const plain=(prop,label,min=0,max=100,step=1,unit='%',precision=2)=><Field {...{l,prop,label,min,max,step,unit,precision}} animated={false}/>
  const fieldRow=(prop,min=0,max=100,unit='%',step=1)=><Field {...{l,prop,min,max,step,unit}}/>
  const options=(title,label,prop,data)=><Row title={title}><Drop value={l[prop]} tip={label} options={data} onChange={v=>assign({[prop]:v})}/></Row>
  const ink=(title,label,prop)=><Row title={title}><ColorField tip={label} color={l[prop]} onChange={v=>assign({[prop]:v},prop)}/></Row>
  return <>
    <Section name={l.three?'空间粒子':'平面粒子'} right={l.three&&<Button tip="查看粒子分布" size={14} icon={Axis3d} active={s.view==='top'} onClick={()=>patch({view:s.view==='top'?'camera':'top'})}>{s.view==='top'?'返回镜头':'俯视分布'}</Button>}>
      <ParticleGallery key={l.id} l={l} p={p}/>
      {options('发射方式','粒子发射方式','emissionMode',emissions)}
      {!stream&&!field&&<TriggerCue p={p} l={l} f={s.frame}/>}
      {options('发射器','粒子发射器','emitter',emitters)}
      <VectorField l={l} prop="spread"/>
      {l.emitter==='point'?<p className="hint">粒子从中心一点生成。切换到连续或爆发模式，用向外速度控制扩散。</p>:<>
        {fieldRow('pRadius',0,500)}
        {['ring','tunnel','spiral'].includes(l.emitter)&&plain('pWidth','分布厚度')}
        {l.emitter==='spiral'&&plain('pTurns','螺旋圈数',.1,36,.1,'圈')}
      </>}
      {plain('count','数量',1,maxParticles,1,'',0)}
      <div className="ptSeed">{plain('seed','随机种子',1,10000,1,'',0)}<Button tip="换一个随机种子" size={14} icon={Dices} onClick={()=>assign({seed:1+(l.seed+Math.floor(Math.random()*9999))%10000})}/></div>
      {!field&&<>
        {stream&&<Row title="起点预热"><Switch label="起点已有粒子" checked={l.pWarm} onChange={pWarm=>assign({pWarm})}/></Row>}
        {plain('pLife','生命周期',.05,120,.05,'秒')}
        {plain('pLifeVar','寿命随机',0,95)}
        {plain('pFadeIn','淡入占比')}{plain('pFadeOut','淡出占比')}
      </>}
    </Section>
    <Section name="粒子外观">
      {options('样式','粒子样式','particle',particleShapes)}
      {l.particle==='image'&&<>
        <Row title="贴图"><Drop tip="粒子贴图" value={l.particleAsset} options={[['','选择项目图片…'],...p.assets.filter(a=>a.type==='image').map(a=>[a.id,a.name,true])]} onChange={v=>assign({particleAsset:v,fill:'#ffffff',particleTint:'solid'})}/></Row>
        <Button kind="soft" icon={ImagePlus} size={14} tip="导入粒子贴图" onClick={()=>importTexture(l.id,'particleAsset')}>从本地导入图片…</Button>
        {!resources.get(l.particleAsset)?.el&&<p className="hint">当前暂用光点。建议选择带透明通道的图片。</p>}
      </>}
      {fieldRow('particleSize',.1,500,'px',.1)}
      {plain('pSizeVar','大小随机')}
      {!field&&fieldRow('pEndSize',0,1000)}
      {options('着色','粒子着色方式','particleTint',particleTints)}
      {ink(l.particleTint==='solid'?'颜色':'起始色','粒子颜色','fill')}
      {l.particleTint!=='solid'&&<>{ink('结束色','粒子结束色','particleEnd')}{fieldRow('pTint')}</>}
      {fieldRow('pDensity')}{fieldRow('pTwinkle')}{fieldRow('pGlow')}{fieldRow('pTrail',0,1000,'ms')}
    </Section>
    <Section name="粒子运动">
      {!field&&fieldRow('pLaunch',-4000,4000,'px/s')}
      {fieldRow('wind',-6000,6000,'px/s')}{fieldRow('flow',-6000,6000,'px/s')}
      {l.three&&fieldRow('flowZ',-9000,9000,'px/s')}
      {!field&&<>{fieldRow('pGravity',-12000,12000,'px/s²')}{fieldRow('pDrag')}</>}
      {fieldRow('pOrbit',-1080,1080,'°/s')}{fieldRow('pSpin',-1080,1080,'°/s')}
      {fieldRow('pNoise',0,3000,'px')}{fieldRow('pFreq',0,20,'Hz',.02)}
      <p className="hint">{field?'长方体内的粒子沿边界循环。使用连续发射或爆发可加入重力、阻力与寿命变化。':'重力正值向下，向外速度为负时向中心聚拢。'}</p>
    </Section>
  </>
}
