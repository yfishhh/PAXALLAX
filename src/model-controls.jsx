import React,{useState,useRef} from 'react'
import {Import,Replace,Plus,Minus,RefreshCw,RotateCcw,ArrowUpFromDot,Move3d,Scan,Box,CircleDashed,Cuboid,X,ChevronRight,Trash2,Paintbrush,Brush,PaintBucket,Eraser,Pipette,Undo2,ImagePlus,Droplets,LockKeyhole} from 'lucide-react'
import {Button,Section,Row,Drop,NumberField,Field,ColorField,CheckBox,Switch,drag} from './ui.jsx'
import {get,assign,update,param,toast,importTexture,importFiles} from './state.mjs'
import {clamp,round} from './math.mjs'
import {resources} from './media.mjs'
import {ShadowOptions} from './surface-options.jsx'
import {modelKinds} from './models.mjs'
import {roleNames,textureRoles} from './model-spec.mjs'
import {vaseProfile} from './model-primitives.mjs'
import {vertex} from './mesh-pick.mjs'
import {editLimit} from './model-geometry.mjs'
import {paintLimit} from './mesh-paint.mjs'
import {toolList} from './studio-view.jsx'

export function Stepper({label,n,onChange,min=0,max=100,step=1,unit='',reset,precision=2}){
  return <Row title={label} className="miniSlider"><input type="range" min={min} max={max} step={step} value={clamp(n??0,min,max)} onChange={e=>onChange(+e.target.value)} aria-label={label+'滑块'}/>
    <NumberField tip={label} {...{n,onChange,min,max,step,unit,reset,precision}}/></Row>
}
function Profile({l}){
  const pts=l.profile||vaseProfile
  const [active,choose]=useState(0)
  const idx=Math.min(pts.length-1,active)
  const ref=useRef()
  const set=(next,group='')=>assign({profile:next},group)
  function move(i,e){
    const r=ref.current.getBoundingClientRect()
    choose(i)
    drag(e,(dx,dy)=>{
      const next=structuredClone(pts)
      next[i][1]=round(clamp(pts[i][1]+dx*255/(r.width*205),.02,1.13),4)
      if(i>0&&i<pts.length-1)next[i][0]=round(clamp(pts[i][0]+dy*160/(r.height*138),pts[i-1][0]+.01,pts[i+1][0]-.01),4)
      set(next,'lathe-profile')
    },null,'move')
  }
  function add(){
    const i=Math.min(idx,pts.length-2),a=pts[i],b=pts[i+1]
    if(pts.length>=48||b[0]-a[0]<.023)return toast('两个轮廓点距离太近，请选择其他位置')
    const next=structuredClone(pts)
    next.splice(i+1,0,[(a[0]+b[0])/2,(a[1]+b[1])/2]);set(next);choose(i+1)
  }
  return <div className="profile">
    <svg ref={ref} viewBox="0 0 255 160" preserveAspectRatio="none" aria-label="旋转体轮廓">
      {Array.from({length:9},(_,i)=><path d={'M'+(12+i*28)+' 0v160'+(i<6?' M0 '+(11+i*27.6)+'h255':'')} key={i} stroke="#29292c"/>)}
      <path d={'M12 11 '+pts.map(([t,r])=>'L'+(12+r*205)+' '+(11+t*138)).join(' ')+' L12 149 Z'} stroke="#aaa" fill="#fff1"/>
      {pts.map(([t,r],i)=><circle key={i} cx={12+r*205} cy={11+t*138} r={i===idx?5:3.8} fill={i===idx?'#fff':'#171718'} stroke="white" strokeWidth="1.4" onPointerDown={e=>move(i,e)}/>)}
    </svg>
    <div className="flex">
      <Button icon={Plus} size={14} onClick={add}>插入点</Button>
      <Button icon={Minus} size={14} disabled={idx===0||idx===pts.length-1} onClick={()=>{set(pts.filter((_,i)=>i!==idx));choose(idx-1)}}>移除点</Button>
      <span className="spacer"/><Button icon={RotateCcw} tip="重置轮廓" onClick={()=>set(structuredClone(vaseProfile))}/>
    </div>
  </div>
}
export function Geometry({l,data,chosen,choose,tool,pickTool,extrude,op,setOp,movePoint}){
  const [delta,change]=useState([0,0,0])
  const kind=l.modelKind,mesh=kind==='mesh'
  const part=chosen&&data?.model.parts[chosen.part]
  const unique=!!l.edits?.length||Object.values(l.paint||{}).some(x=>x.length)
  const group=kind==='lathe'||kind==='helix'
  const label=kind==='star'?'角数':kind==='diamond'?'切面数':kind==='helix'?'曲线精度':'径向细分'
  const rings=['capsule','helix','sphere','torus','lathe'].includes(kind)
  const clear=()=>{assign({edits:[],paint:{}});choose(null)}
  const [confirm,setConfirm]=useState(false)
  const maxSteps=Math.max(0,Math.min(3,Math.floor(Math.log(editLimit/Math.max(1,...(data?.model.parts||[]).map(x=>x.indices.length/3)))/Math.log(4))+(l.subdiv||0)))
  return <>
    {(tool==='face'||tool==='point')&&<Section name={tool==='point'?'顶点位移':'面编辑'} icon={Move3d}>
      {part?<>{tool==='point'?<>
        <p className="meshHint">顶点 {chosen.vertex+1}　·　{vertex(part,chosen.vertex,data.scale).map(x=>round(x,1)).join(' / ')}</p>
        <div className="triple">{['X','Y','Z'].map((k,i)=><NumberField key={k} label={k} tip={k+' 位移'} n={delta[i]} onChange={v=>change(prev=>prev.map((x,j)=>j===i?v:x))} min={-10000} max={10000}/>)}</div>
        <Button icon={Move3d} kind="solid" disabled={!delta.some(d=>d!==0)} onClick={()=>{movePoint(chosen,delta);change([0,0,0])}}>移动顶点</Button>
      </>:<>
        <p className="meshHint">已选 {chosen.faces?.length||1} 个三角面　·　部件 {chosen.part+1}</p>
        <Stepper label="挤出距离" n={op.amount} onChange={amount=>setOp({...op,amount})} min={-520} max={520} unit="px" reset={60}/>
        <Stepper label="内插" n={op.inset} onChange={inset=>setOp({...op,inset})} min={-60} max={95} unit="%" reset={0}/>
        <Button icon={ArrowUpFromDot} kind="solid" disabled={!op.amount&&!op.inset} onClick={extrude}>挤出选中面</Button>
      </>}</>:<p className="meshHint">{tool==='point'?'在模型顶点附近按住拖动，或选中后输入 XYZ 位移。':'单击模型选中平面，按住 Ctrl 可单选三角面。拖动时按住 Alt 可旋转视角。'}</p>}
    </Section>}
    <Section name="基础形体">
      {mesh&&<Button kind="soft" icon={Replace} onClick={()=>importFiles(null,l.asset,{modelsOnly:true})}>替换模型文件</Button>}
      <Field l={l} prop="w" label="宽度" min={1} max={10000} unit="px"/>
      <Field l={l} prop="h" label="高度" min={1} max={10000} unit="px"/>
      {kind!=='plane'&&<Field l={l} prop="d" label={kind==='torus'?'管径':'深度'} min={1} max={10000} unit="px"/>}
      <fieldset disabled={unique} className="meshTopology">
        {kind==='cube'&&<>
          <Field l={l} prop="bevel" label="圆角" min={0} max={49} unit="%" step={.25} animated={false}/>
          {l.bevel>0&&<Field l={l} prop="bevelSteps" label="倒角细分" min={1} max={12} precision={0} animated={false}/>}
        </>}
        {!['cube','plane','pyramid','mesh'].includes(kind)&&<Field l={l} prop="modelSeg" label={label} min={3} max={['star','diamond'].includes(kind)?32:128} precision={0} animated={false}/>}
        {rings&&<Field l={l} prop="modelRings" label={group?'轮廓细分':'纵向细分'} min={4} max={64} precision={0} animated={false}/>}
        {group&&<Row title="封口"><Switch checked={l.caps} onChange={caps=>assign({caps})} label="封闭两端"/></Row>}
        {maxSteps>0&&<Field l={l} prop="subdiv" label="网格细分" min={0} max={maxSteps} precision={0} animated={false}/>}
      </fieldset>
      {kind==='star'&&<Field l={l} prop="inner" min={5} max={98} unit="%"/>}
      {kind==='helix'&&<>
        <Field l={l} prop="turns" min={.25} max={12} step={.05}/>
        <Field l={l} prop="pipe" min={1} max={40} step={.1} unit="%"/>
      </>}
      {unique&&<p className="meshHint">已编辑网格或绘制，细分参数已锁定以保留对应的面。</p>}
    </Section>
    {kind==='lathe'&&<Section name="旋转轮廓"><Profile l={l}/></Section>}
    <Section name="变形器" right={<Button icon={RotateCcw} tip="重置变形" onClick={()=>{for(const k of ['twist','taper','bend'])param(k,0,'resetMesh')}}/>}>
      <Field l={l} prop="twist" min={-2160} max={2160} unit="°" reset={0}/>
      <Field l={l} prop="bend" min={-360} max={360} unit="°" reset={0}/>
      <Field l={l} prop="taper" min={-190} max={190} unit="%" reset={0}/>
      {['plane','cube','cylinder','pyramid','cone'].includes(kind)&&l.subdiv<2&&<p className="meshHint">增加网格细分可以让弯曲和扭转更平滑。</p>}
    </Section>
    <Section name="网格操作">
      <div className="two">{toolList.slice(2,4).map(([k,t,I])=><Button key={k} kind="soft" icon={I} active={tool===k} onClick={()=>pickTool(k)}>{t}</Button>)}</div>
      {l.edits?.length>0&&<div className="operationList">{l.edits.map((e,i)=><div key={i}><span>{i+1}　{e.kind==='vertex'?'移动顶点':'面挤出'}</span><small>{e.kind==='vertex'?e.delta.join(' / '):e.amount+' px　'+e.inset+'%'}</small></div>)}</div>}
      {unique&&<Button kind="soft" icon={RefreshCw} onClick={()=>{if(!confirm)setConfirm(true);else{clear();setConfirm(false)}}}>{confirm?'再次点击清除编辑与绘制':'清除网格编辑和绘制'}</Button>}
    </Section>
  </>
}

const finishes=[
  ['瓷白','#ede9e4',26,0,65,53,0],['拉丝银','#d3d5db',31,96,86,12,0],['黑曜','#202126',16,62,82,64,0],
  ['铜','#db885c',23,92,88,24,0],['哑光灰','#89898c',83,3,40,0,0],['自发光','#e1ebff',33,4,62,18,110]
]
const palette=['#fafafa','#adadb2','#656567','#1d1d20','#191927','#ff5d4e','#f78b47','#f6ca64','#6378ee','#b68be6','#e983b8','#834f35']
function Swatches({color,tint}){
  return <div className="swatchRow">{palette.map(c=><button key={c} style={{background:c}} aria-label={'选用 '+c} title={c} aria-pressed={color===c} onClick={()=>tint(c)}/>)}</div>
}
export function Scope({data,scope,changePart,l}){
  if(!data?.model.parts?.length||l.modelKind!=='mesh'&&data.model.parts.length<=1)return null
  return <div className="materialScope">
    <Drop tip="应用材质的范围" value={scope} onChange={v=>changePart(v==='all'?'all':+v)} options={[['all','全部部件'],...data.model.parts.map((part,i)=>[i,(i+1)+'　'+(part.material.name||'部件 '+(i+1)),!!part.material.name])]}/>
  </div>
}
export function SurfaceTools({l,obj,scope,changePart,data,setTab,modify}){
  const m={...obj,...(scope==='all'?{}:l.materials?.[scope]||{})}
  const tint=fill=>modify({fill},'meshColor')
  const prop=(k,label,max=100)=><Stepper key={k} label={label} n={m[k]} max={max} unit="%" onChange={v=>modify({[k]:v},'surf-'+k)}/>
  return <>
    <Scope {...{scope,changePart,l,data}}/>
    <Section name="材质预设">
      <div className="materialChips">{finishes.map(([name,fill,roughness,metallic,specular,clearcoat,emission])=>
        <button key={name} title={'应用'+name} onClick={()=>modify({fill,roughness,metallic,specular,clearcoat,emission,reflection:metallic>70?115:45,emissionColor:fill})}>
          <i style={{'--chip':fill,'--shine':Math.max(3,roughness*.33)+'%','--metal':metallic*.01}}/>{name}
        </button>)}</div>
    </Section>
    <Section name="表面">
      <Row title="基础色"><ColorField color={m.fill} onChange={tint} tip="材质基础色"/></Row>
      <Swatches color={m.fill} tint={fill=>modify({fill})}/>
      {prop('metallic','金属度')}{prop('roughness','粗糙度')}{prop('specular','镜面反射',200)}{prop('clearcoat','清漆')}{prop('reflection','环境反射',250)}
      <Button kind="soft" icon={ImagePlus} onClick={()=>setTab('贴图')}>管理贴图</Button>
    </Section>
    <Section name="发光与轮廓">
      <Row title="发光颜色"><ColorField color={m.emissionColor} onChange={emissionColor=>modify({emissionColor},'emissionColor')} tip="材质自发光颜色"/></Row>
      {prop('emission','自发光',300)}{prop('rim','轮廓光',200)}
    </Section>
    <Section name="合成灯光">
      <ShadowOptions l={l} studio/>
      {!l.shadowOnly&&[['castShadow','投射阴影'],['receiveShadow','接收阴影'],['receiveLight','接收光照']].map(([k,t])=><Row key={k} title={t}><Switch checked={l[k]!==false} label={t} onChange={v=>assign({[k]:v})}/></Row>)}
    </Section>
    {scope!=='all'&&<Button kind="soft" icon={RotateCcw} onClick={()=>update(t=>{delete t.materials[scope]})}>恢复整层材质</Button>}
  </>
}


export function Textures({s,l,obj,scope,changePart,data,modify}){
  const images=s.p.assets.filter(a=>a.type==='image')
  const m={...obj,...(scope==='all'?{}:l.materials?.[scope]||{})}
  const prop=(key,label,min,max,step,unit='')=><Stepper key={key} n={m[key]} {...{label,min,max,step,unit}} onChange={v=>modify({[key]:v},'uv-'+key)}/>
  return <>
    <Scope {...{scope,changePart,l,data}}/>
    <Section name="纹理通道">
      {textureRoles.map(k=>{
        const label=roleNames[k],part=scope==='all'?null:+scope
        const altKey=({textureAsset:'texture',normalAsset:'normalImage',metallicAsset:'ormImage',roughnessAsset:'ormImage',occlusionAsset:'aoImage',emissiveAsset:'emissiveImage'})[k]
        const builtIn=(scope==='all'?data?.model.parts.find(p=>p.material[altKey]):data?.model.parts[scope])?.material?.[altKey]
        const val=m[k]||(builtIn&&k!=='textureAsset'?'auto':'')
        const choices=[['',builtIn&&k!=='textureAsset'?'自动':'无'],...(builtIn?[['auto','模型内嵌'],['off','关闭内嵌']]:[]),...images.map(a=>[a.id,a.name,true])]
        const img=val==='auto'?builtIn:resources.get(val)?.el
        const apply=asset=>modify({[k]:asset,...(asset&&asset!=='off'&&k==='textureAsset'?{fill:'#ffffff'}:{})})
        return <div key={k} className="textureRow" onDragOver={e=>{e.preventDefault();e.stopPropagation()}} onDrop={e=>{e.preventDefault();e.stopPropagation();if(e.dataTransfer.files.length)importTexture(l.id,k,part,e.dataTransfer.files)}}>
          <button className="slotThumb" title={'导入'+label+'贴图'} aria-label={'导入'+label+'贴图'} onClick={()=>importTexture(l.id,k,part)}>
            {img?.src?<img alt="" src={img.src}/>:<Plus size={17}/>}
          </button>
          <div><span>{label}</span><Drop tip={label+'贴图来源'} value={val} options={choices} onChange={apply}/></div>
          <Button icon={X} size={14} tip={'清除'+label+'贴图'} disabled={!val||val==='off'} onClick={()=>apply(builtIn?'off':'')}/>
        </div>
      })}
      <p className="meshHint">点击左侧方框导入，或把图片拖到对应通道。环境贴图使用经纬全景图。</p>
    </Section>
    <Section name="UV 映射" right={<Button icon={RotateCcw} tip="重置 UV" onClick={()=>modify({texRepeatU:1,texRepeatV:1,texOffsetU:0,texOffsetV:0,texRotate:0})}/>}>
      <Row title="投影"><Drop tip="纹理投影" value={l.uvMode} options={{source:'原始 UV',front:'正面',top:'顶部',side:'侧面',cylinder:'圆柱'}} onChange={uvMode=>assign({uvMode})}/></Row>
      {prop('texRepeatU','U 重复',.05,16,.05)}{prop('texRepeatV','V 重复',.05,16,.05)}
      {prop('texOffsetU','U 偏移',-2,2,.01)}{prop('texOffsetV','V 偏移',-2,2,.01)}
      {prop('texRotate','纹理旋转',-180,180,1,'°')}{prop('normalStrength','法线强度',0,300,1,'%')}
    </Section>
  </>
}
export function PaintTools({l,data,tool,pickTool,brush,setBrush,scope,changePart}){
  const strokes=Object.entries(l.paint||{}).filter(([k])=>scope==='all'||k===String(scope)).reduce((n,[,x])=>n+x.length,0)
  const tint=color=>setBrush(v=>({...v,color}))
  const [confirm,setConfirm]=useState(false)
  return <>
    <Section name="表面绘制">
      <div className="paintTools">{toolList.slice(4).map(([k,t,I])=><Button key={k} kind="soft" icon={I} active={tool===k} onClick={()=>pickTool(k)}>{t}</Button>)}</div>
      <Row title="笔刷颜色"><ColorField tip="笔刷颜色" color={brush.color} onChange={tint}/></Row>
      <Swatches color={brush.color} tint={tint}/>
      <div className="brushPreview"><i style={{width:Math.max(5,brush.size*1.42)+'px',height:Math.max(5,brush.size*1.42)+'px',opacity:brush.opacity/100,background:'radial-gradient(closest-side,'+brush.color+' '+brush.hardness+'%,transparent)'}}/></div>
      <Stepper label="笔径" min={.5} max={60} step={.5} n={brush.size} unit="%" onChange={size=>setBrush({...brush,size})}/>
      <Stepper label="不透明度" min={1} n={brush.opacity} unit="%" onChange={opacity=>setBrush({...brush,opacity})}/>
      <Stepper label="硬度" n={brush.hardness} unit="%" onChange={hardness=>setBrush({...brush,hardness})}/>
      <p className="meshHint">直接在模型上绘制。按住 Alt 拖动环绕，按 [ 或 ] 调整笔径。每一笔都能撤销。</p>
      {data?.model.parts.some(p=>p.indices.length/3>paintLimit)&&<p className="meshWarning">超过 65,536 面的部件请用贴图上色。</p>}
    </Section>
    <Section name="笔画管理">
      <Scope {...{scope,changePart,l,data}}/>
      <p className="meshHint">{scope==='all'?'当前模型':'部件 '+(+scope+1)}　·　{strokes} 笔</p>
      <Button icon={Trash2} kind="soft" disabled={!strokes} onClick={()=>{
        if(!confirm){setConfirm(true);return}
        update(t=>{if(scope==='all')t.paint={};else delete t.paint[scope]});setConfirm(false)
      }}>{confirm?'再次点击清除笔画':'清除绘制'}</Button>
    </Section>
  </>
}
