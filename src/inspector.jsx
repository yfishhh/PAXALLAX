import {VectorMotion,BooleanPanel,FollowPanel} from './vector-studio.jsx'
import {LinkPanel,LinkSources} from './link-panel.jsx'
import {CinePanel} from './cine-panel.jsx'
import {activeCamera,cineNames} from './cine.mjs'
import {CurveTools} from './curve-tools.jsx'
import {beatFx,pulseFrames} from './fx3/beat.mjs'
import {Library as CurveLibrary} from 'lucide-react'
import {EffectWindow} from './effect-window.jsx'
import {RepeatControls} from './repeater-panel.jsx'
import {DepthIcon} from './depth/icon.jsx'
import {depthModes} from './depth/data.mjs'
import {GradeEntry} from './grade-dialog.jsx'
import {Particles} from './particle-panel.jsx'
import {particleNames} from './particle-spec.mjs'
import {ShapePanel} from './vector-panel.jsx'
import {shapeLabels} from './shape-style.mjs'
import {Pivot} from './pivot.jsx'
import {openBoard} from './board/open.mjs'
import {Paintbrush as DrawingTool,ScissorsLineDashed as CutTool} from 'lucide-react'
import {labelColor} from './project.mjs'
import {trimSelection,canTrimAt} from './layer-trim.mjs'
import {commandLabel} from './keymap.mjs'
import React,{useState,useRef,useEffect} from 'react'
import {tr} from './locale/i18n.mjs'
import {Mic,Focus,ChevronUp,ChevronDown,Plus,Minus,Trash2,CaseSensitive,Bold,Italic,AlignLeft,AlignRight,AlignCenter,Axis3d,Eye,EyeOff,PenTool,AlignVerticalSpaceBetween,Lock,Unlink,Link,Box,Video,Move,Scan,AudioLines,RotateCcw,Copy,SlidersHorizontal,ArrowDownToLine,Blend,Diamond,ChevronLeft,ChevronRight,Clock,Scissors,Triangle,GripHorizontal,ScanLine,FileSliders,SquareDashedBottom,MousePointer2,Lightbulb} from 'lucide-react'
import {setEase,formatValue,handles,axesFor,isPath,activeTrack,channelsFor,visibleValue} from './keyframes.mjs'
import {sceneAt} from './project.mjs'
import {FreezeEntry} from './performance.jsx'
import {PuppetPanel} from './puppet.jsx'
import {pinName,canPuppet} from './puppet.mjs'
import {inherited} from './folders.mjs'
import {LettersPanel} from './letters.jsx'
import {letterName} from './letters.mjs'
import {LayerSourceRow} from './source-picker.jsx'
import {ShadowOptions} from './surface-options.jsx'
import {ScaleField,VectorField,Button,Tabs,Icon,Section,Row,Switch,Drop,ColorField,NumberField,Field,KeyButton,CheckBox,drag} from './ui.jsx'
import {ScreenKey} from './screen-key.jsx'
import {FrameButtons} from './media-tools.jsx'
import {bakePin,setTrackMatte,centerSelection,toggleThree,enterComp,get,patch,useStudio,selected,edit,assign,update,param,pause,seek,toggle,addLayer,addLightRig,toast,modal,setTempo,breakGroup,trimSelected,splitLayers,splitSelected,rememberGraphMode,importFiles,importTexture} from './state.mjs'
import {names,types,lightTypes,lightPatterns,blends,matteModes,shotNames,applyShot,shiftLayer,bakeGravity,canParent,setParent,value,spatial,visual,live,sourceTime,setValue,textLayerName} from './project.mjs'
import {CadenceControls} from './cadence-panel.jsx'
import {TimeControls,SlowSpeed,SlowQuality} from './retime-panel.jsx'
import {clipFrames,overrideDuration,slowOf,timed,clockFx} from './retime.mjs'
import {ExpressionPanel} from './expression-panel.jsx'
import {clamp,easePresets,round,timecode} from './math.mjs'
import {fontList,fontNames,outNames,animNames,fxKey,addFx,removeFx,specs} from './catalog.mjs'
import {MaskPanel,maskActive,maskTool} from './mask-editor.jsx'
import {resources} from './media.mjs'
import {PoseControls} from './rig-controls.jsx'
import {poseJoint,rigEdits} from './rig-edit.mjs'
import {boneMatch,boneChannels} from './rig.mjs'
import {modelKinds} from './models.mjs'
import {hasMeshEdits} from './model-spec.mjs'
import {fractureTracks} from './fracture-spec.mjs'
import {FractureEntry} from './fracture-panel.jsx'
import {enterModels} from './components.jsx'

function LayerDrop({l,prop,label,options,action,style}){
  return <Drop data-property={prop} tip={label} value={l[prop]} options={options} style={style} onChange={v=>action?action(v):assign({[prop]:v,...(prop==='target'||prop==='lightTarget'?{targetPivot:null}:{})})}/>
}
function Color({l,prop,label}){
  return <ColorField color={l[prop]} tip={label} onChange={v=>assign({[prop]:v},prop)}/>
}
function Plain({l,prop,label,min=0,max=100,step=1,unit}){
  return <Field {...{l,prop,label,min,max,step,unit}} animated={false}/>
}
const FontPicker=React.memo(function FontPicker({font,list}){
  const fonts=[...new Set([font,...fontList,...list])].map(v=>[v,fontNames[v]||v])
  return <Drop value={font} tip="字体" options={fonts} style={{fontFamily:'"'+font+'","Microsoft YaHei"'}} onChange={v=>assign({font:v})}/>
})
function TextProps({l,s}){
  return <Section name="文字" right={<Button icon={Mic} title="从文字图层入点录音，显示这句提词" size={13} onClick={()=>modal('voice',{target:l.id})}>为本句配音</Button>}>
    <textarea className="copy" aria-label="文字内容" rows="2" value={l.text} onChange={e=>{
      const text=e.target.value
      assign({text,name:textLayerName(text)},'copy')
    }} onBlur={breakGroup}/>
    <div className="flex">
      <FontPicker font={l.font} list={s.fonts}/>
      <Button icon={Bold} tip="加粗" size={15} active={l.weight>=600} onClick={()=>assign({weight:l.weight>=600?400:700})}/>
      <Button icon={Italic} tip="斜体" size={15} active={l.italic} onClick={()=>assign({italic:!l.italic})}/>
      <Button icon={AlignVerticalSpaceBetween} tip="竖排" size={15} active={l.vertical} onClick={()=>assign({vertical:!l.vertical})}/>
    </div>
    <Row title="填充"><Color l={l} prop="fill" label="文字填色"/>
      <div className="flex tight">{[['left',AlignLeft],['center',AlignCenter],['right',AlignRight]].map(([v,I],i)=><Button key={v} size={14} tip={['左对齐','居中','右对齐'][i]} icon={I} active={l.align===v} onClick={()=>assign({align:v})}/>)}</div>
    </Row>
    <Field l={l} prop="size" min={1} max={1500} unit="px"/>
    <Field l={l} prop="tracking" min={-500} max={1000} step={.5} unit="px"/>
    <div className="row"><span>行距</span><div><NumberField n={l.leading} min={.5} max={5} step={.01} unit="×" onChange={v=>assign({leading:v},'leading')}/></div></div>
    <Row title="描边"><Color l={l} prop="outline" label="描边颜色"/><NumberField n={value(l,'stroke',s.frame)} min={0} max={120} step={.2} unit="px" tip="描边宽度" onChange={v=>param('stroke',v,'stroke')}/><KeyButton l={l} prop="stroke"/></Row>
    <Row title="拆分"><div className="two">
      <Button kind="soft" tip="把每个字变成独立的形状图层" onClick={()=>splitSelected(false)}>逐字拆分</Button>
      <Button kind="soft" tip="把每个字的每个连通部件变成独立的形状图层" onClick={()=>splitSelected(true)}>部件拆分</Button>
    </div></Row>
    <p className="hint">拆分后的形状图层保留整体动画，每个字或部件都能单独做动画。原文字图层会隐藏，撤销即可恢复。</p>
  </Section>
}
function Transform({l,s}){
  const isCam=l.type==='camera',isLight=l.type==='light'
  return <Section name="变换" right={<div className="flex tight">
    {!isCam&&!isLight&&l.type!=='model'&&<Button icon={Box} tip="切换 2D / 3D 图层" size={13} active={l.three} onClick={()=>toggleThree(l.id)}>{l.three?'3D':'2D'}</Button>}
    <Button icon={RotateCcw} size={13} tip="将当前帧变换恢复为默认值" onClick={()=>update((l,p)=>{
      if(isLight){
        for(const [k,v] of Object.entries({x:p.width/2,y:p.height/2,z:-Math.round(Math.min(p.width,p.height)*.3),rx:0,ry:0,rz:0}))setValue(l,k,s.frame,v,s.auto)
        return
      }
      l.scaleLink=true
      for(const [k,v] of Object.entries({x:p.width/2,y:p.height/2,z:isCam?-p.width*35/36:0,scale:100,scaleX:100,scaleY:100,stretch:100,rx:0,ry:0,rz:0,ax:0,ay:0}))if(activeTrack(l,k))setValue(l,k,s.frame,v,s.auto)
    })}/></div>}>
    <VectorField l={l}/>
    {l.surfaceTrack&&<>
      <Field l={l} prop="pinWeight" min={0} max={100} unit="%" reset={100}/>
      <div className="pinReport">
        <span>{l.surfaceTrack.mode==='feature'?'单点跟踪':'局部贴附'} · 有效观测 {Math.round(l.surfaceTrack.coverage*100)}%</span>
        <Button kind="soft" size={13} icon={Diamond} tip="将贴附和位置动画逐帧转换为 XYZ 位置关键帧，可撤销" onClick={bakePin}>转位置帧</Button>
      </div>
    </>}
    {!isCam&&!isLight&&<Pivot l={l} s={s}/>}
    {!isCam&&!isLight&&<ScaleField l={l}/>}
    {(l.three||isLight)&&<><Field l={l} prop="rx" unit="°" step={.25} reset={0}/><Field l={l} prop="ry" unit="°" step={.25} reset={0}/></>}
    <Field l={l} prop="rz" label={l.three?names.rz:'旋转'} unit="°" step={.25} reset={0}/>
    {visual(l)&&<Field l={l} prop="opacity" unit="%" min={0} max={100} reset={100}/>}
    {!isCam&&!isLight&&<details><summary>锚点与拉伸</summary>
      <Field l={l} prop="ax" unit="px"/><Field l={l} prop="ay" unit="px"/><Field l={l} prop="stretch" unit="%" min={.1} max={5000} reset={100}/>
    </details>}
  </Section>
}
const Relation=React.memo(function Relation({l,s}){
  const choices=React.useMemo(()=>{
    const children=new Map()
    for(const a of s.p.layers){if(!children.has(a.parent))children.set(a.parent,[]);children.get(a.parent).push(a.id)}
    const seen=new Set([l.id])
    for(const key of seen)for(const v of children.get(key)||[])seen.add(v)
    return s.p.layers.map((a,i)=>[a,i]).filter(([a])=>spatial(a)&&!seen.has(a.id)).map(([a,i])=>[a.id,(i+1)+' · '+a.name])
  },[s.p,l.id])
  const matteChoices=React.useMemo(()=>{
    const idx=s.p.layers.findIndex(a=>a.id===l.id)
    return s.p.layers.map((a,i)=>[a,i]).filter(([a])=>a.id!==l.id&&visual(a)).map(([a,i])=>[a.id,(i+1)+' · '+a.name+(i===idx-1?' (上一层)':'')])
  },[s.p,l.id])
  return <div className="relation">
    <LayerSourceRow l={l} s={s}/>
    {(visual(l)||l.type==='adjust')&&<Row title="混合模式"><LayerDrop l={l} prop="blend" label="混合模式" options={blends}/></Row>}
    {spatial(l)&&<Row title="父级"><LayerDrop l={l} prop="parent" options={[['','无'],...choices]} label="父级图层" action={v=>update((l,p)=>setParent(p,l,v,get().frame))}/></Row>}
    {(visual(l)||l.type==='adjust')&&<>
      <Row title="遮罩"><Drop tip="轨道遮罩" value={l.matteSource||''} options={[['','无'],...matteChoices]} onChange={v=>setTrackMatte(v)}/></Row>
      {!!l.matteSource&&<Row title="遮罩方式"><Drop tip="轨道遮罩方式" value={l.matteMode||'alpha'} options={matteModes} onChange={v=>setTrackMatte(undefined,v)}/></Row>}
    </>}
    {l.type==='adjust'&&<Field l={l} prop="opacity" min={0} max={100} unit="%"/>}
  </div>
},(a,b)=>a.l===b.l&&a.s.p===b.s.p&&a.s.loading===b.s.loading&&a.s.working===b.s.working&&a.s.uiLanguage===b.s.uiLanguage&&a.l.type!=='adjust')
function Camera({l,s}){
  const options=s.p.layers.flatMap((a,i)=>a.id!==l.id&&spatial(a)&&a.type!=='camera'?[[a.id,(i+1)+' · '+a.name]]:[])
  const focus=round(s.p.width*value(l,'focal',s.frame)/36)
  return <Section name="透视摄像机" right={<Button icon={Axis3d} size={14} tip="查看空间布局" onClick={()=>patch({view:s.view==='top'?'camera':'top'})}>{s.view==='top'?'返回镜头':'俯视'}</Button>}>
    <Row title="摄像机类型"><LayerDrop l={l} prop="nodeMode" label="摄像机类型" options={{one:'单节点',two:'双节点'}}/></Row>
    {l.nodeMode==='two'&&<>
      <Row title="注视目标"><LayerDrop l={l} prop="target" label="注视目标" options={[['','目标点坐标'],...options]}/></Row>
      {!l.target&&<VectorField l={l} prop="poi"/>}
    </>}
    {l.plateSync&&<CheckBox checked={l.plateSync.enabled} onChange={enabled=>update(item=>{item.plateSync.enabled=enabled})}>与原视频画面同步</CheckBox>}
    <Field l={l} prop="focal" min={5} max={300} step={.2} unit="mm"/>
    <div className="lensButtons">{[18,24,35,50,85].map(x=><button key={x} onClick={()=>param('focal',x)} className={value(l,'focal',s.frame)===x?'picked':''}>{x}</button>)}</div>
    <Row title="景深"><Switch label="启用景深" checked={l.dof} onChange={dof=>assign({dof})}/></Row>
    {l.dof&&<div className="cameraDetail">
      <Row title="自动跟焦"><Drop value={l.focusTarget||''} tip="自动跟焦" options={[['','按焦点设置'],...options.map(([id,n])=>[id,n,true])]} onChange={focusTarget=>assign({focusTarget})}/></Row>
      {(l.focusTarget||l.focusLock&&l.nodeMode==='two')&&<Field l={l} prop="focusOffset" step={1} unit="px"/>}
      {!l.focusTarget&&l.nodeMode==='two'&&<Row title="焦点跟随目标"><Switch label="焦点跟随目标" checked={l.focusLock} onChange={focusLock=>assign({focusLock})}/></Row>}
      {l.focusTarget||l.focusLock&&l.nodeMode==='two'?<p className="hint">对焦距离　{round(sceneAt({...s.p,cameraCuts:[],layers:[l,...s.p.layers.filter(a=>a.id!==l.id)]},s.frame).focus,1)} px</p>:<Field l={l} prop="focus" min={1} max={100000} step={5} unit="px"/>}
      <Button disabled={!!l.focusTarget} icon={Focus} size={14} kind="soft" active={s.tool==='focusPick'} tip="从画面取焦" onClick={()=>{
        if(activeCamera(s.p,s.frame)?.id!==l.id){toast('请先切换到这台摄像机');return}
        pause();patch({view:'camera',tool:s.tool==='focusPick'?'select':'focusPick'})
      }}>{s.tool==='focusPick'?'取消取焦':'从画面取焦'}</Button>
      <Field l={l} prop="aperture" min={0} max={500} step={.5} unit="px"/>
      <Field l={l} prop="blurLevel" min={0} max={500} step={1} unit="%"/>
    </div>}
    <p className="hint">水平视角 {round(2*Math.atan(s.p.width/2/focus)*180/Math.PI,1)}° · 默认从负 Z 看向正 Z。未指定机位时，最上方可见镜头生效。{l.dof?'俯视图中可拖动蓝色焦平面手动对焦。':''}</p>
  </Section>
}
function Light({l,s}){
  const type=l.lightType||'point',isAmbient=type==='ambient',isSpot=type==='spot',isDim=isSpot||type==='parallel'||type==='area'
  const targets=React.useMemo(()=>s.p.layers.map((a,i)=>[a,i]).filter(([a])=>a.id!==l.id&&spatial(a)).map(([a,i])=>[a.id,(i+1)+' · '+a.name]),[s.p,l.id])
  return <Section name="灯光" icon={Lightbulb}>
    <Row title="启用"><Switch label="启用灯光" checked={l.lightOn!==false} onChange={lightOn=>assign({lightOn},'lightOn')}/></Row>
    <Row title="光源类型"><Drop tip="灯光类型" value={type} options={lightTypes} onChange={v=>assign({lightType:v},'lightType')}/></Row>
    <Row title="灯光颜色"><Color l={l} prop="lightColor" label="灯光颜色"/></Row>
    <Row title="色温控制"><Switch label="启用色温" checked={!!l.useTemperature} onChange={useTemperature=>assign({useTemperature})}/></Row>
    {l.useTemperature&&<Field l={l} prop="temperature" min={1000} max={12000} step={50} unit="K" reset={6500}/>}
    {s.p.layers.filter(t=>t.type==='light'&&t.lightOn&&!t.hidden&&live(t,s.frame)).length>8&&<p className="dangerText">最多同时渲染 8 盏灯。请关闭闲置灯光，或把需要的灯移到上方。</p>}
    <Field l={l} prop="intensity" min={0} max={1000} step={1} unit="%" reset={100}/>
    {!isAmbient&&<>
      {type!=='parallel'&&<>
        <Field l={l} prop="lightRadius" min={1} max={100000} step={5} unit="px" reset={Math.max(120,Math.round(Math.min(s.p.width,s.p.height)*.85))}/>
        <Field l={l} prop="lightFalloff" min={.1} max={8} step={.05} reset={2}/>
      </>}
      {type==='area'&&<>
        <Field l={l} prop="areaWidth" min={1} max={20000} unit="px"/>
        <Field l={l} prop="areaHeight" min={1} max={20000} unit="px"/>
      </>}
      {isDim&&<Row title="瞄准目标"><LayerDrop l={l} prop="lightTarget" label="灯光瞄准目标" options={[['','沿灯光自身 Z 轴'],...targets]}/></Row>}
      {isSpot&&<>
        <Field l={l} prop="coneAngle" min={1} max={179} step={.5} unit="°" reset={60}/>
        <Field l={l} prop="coneFeather" min={0} max={100} step={1} unit="%" reset={50}/>
      </>}
      {isDim&&<>
        <Row title="投影图案"><Drop tip="灯光投影图案" value={l.lightPattern||'none'} options={lightPatterns} onChange={v=>assign({lightPattern:v})}/></Row>
        {l.lightPattern==='image'&&<>
          <Row title="图片"><Drop tip="灯光投影图片" options={[[ '', '选择素材库图片'],...s.p.assets.filter(a=>a.type==='image').map(a=>[a.id,a.name,true])]} value={l.goboAsset||''} onChange={goboAsset=>assign({goboAsset})}/></Row>
          <Button kind="soft" tip="选择本地图片作为灯光投影" onClick={()=>importTexture(l.id,'goboAsset')}>导入投影图片…</Button>
          {l.goboAsset&&!resources.get(l.goboAsset)?.el&&<div className="dangerText">投影图片未链接，暂用纯色灯光。</div>}
        </>}
        {l.lightPattern&&l.lightPattern!=='none'&&<>
          <Field l={l} prop="patternAngle" min={-10800} max={10800} unit="°" reset={0}/>
          <Field l={l} prop="patternScale" min={5} max={800} unit="%" reset={100}/>
          <Field l={l} prop="patternMix" min={0} max={100} unit="%" reset={100}/>
          <Field l={l} prop="patternSoftness" min={0} max={100} unit="%" reset={7}/>
          <Field l={l} prop="patternX" min={-300} max={300} unit="%" reset={0}/>
          <Field l={l} prop="patternY" min={-300} max={300} unit="%" reset={0}/>
        </>}
      </>}
      {type!=='parallel'&&<Field l={l} prop="scattering" min={0} max={300} step={1} unit="%" reset={0}/>}
      <Row title="投射阴影"><Switch label="投射阴影" checked={!!l.shadows} onChange={shadows=>assign({shadows})}/></Row>
      {l.shadows&&<>
        <Field l={l} prop="shadowDensity" min={0} max={100} unit="%" reset={78}/>
        <Field l={l} prop="shadowSoftness" min={0} max={20} step={.1} reset={2.4}/>
        <Field l={l} prop="shadowBias" min={0} max={100} step={.05} unit="px" reset={.45}/>
      </>}
      <Field l={l} prop="highlight" min={0} max={1000} step={1} unit="%" reset={50}/>
      <Field l={l} prop="shininess" min={1} max={256} step={1} reset={24}/>
      <Field l={l} prop="ambientFill" min={0} max={200} step={1} unit="%" reset={0}/>
    </>}
    <div className="shots">
      <Button kind="soft" tip="一键建立主光 + 补光 + 轮廓光三点布光" onClick={()=>addLightRig('threePoint')}>三点布光组</Button>
      <Button kind="soft" tip="一键建立赤橙/冰青冷暖双光" onClick={()=>addLightRig('cyber')}>冷暖双光组</Button>
      <Button kind="soft" tip="一键建立舞台顶聚光束" onClick={()=>addLightRig('stage')}>舞台聚光组</Button>
      {isDim&&<Button kind="soft" tip="重置方向并正对画面中心" onClick={()=>assign({x:s.p.width/2,y:s.p.height/2,rx:0,ry:0,rz:0,lightTarget:''})}>正对画心</Button>}
    </div>
    <p className="hint">灯光只照亮 3D 图层，呈现真实距离衰减、聚光锥池与高光质感。聚光灯在 3D 视口中可直接拖动光束瞄准点与外锥角手柄。</p>
  </Section>
}
export function Surface({l}){
  return <Section name="材质与光影" icon={Lightbulb}>
    <ShadowOptions l={l}/>
    {!l.shadowOnly&&<>
    {Object.entries({receiveLight:'接受灯光',castShadow:'投射阴影',receiveShadow:'接收阴影'}).map(([k,name])=><Row key={k} title={name}><Switch label={name} checked={l[k]!==false} onChange={v=>assign({[k]:v})}/></Row>)}
    {['roughness','metallic','specular','clearcoat','reflection','rim','emission'].map(k=><Field key={k} l={l} prop={k} min={0} max={['emission','reflection','specular'].includes(k)?400:100} unit="%"/>)}
    <Row title="发光颜色"><Color l={l} prop="emissionColor" label="发光颜色"/></Row>
    </>}
  </Section>
}
function Timing({l,s}){
  const p=s.p,span=l.end-l.start
  const {rows,cap,mixed}=React.useMemo(()=>trimSelection(p,s.layerIds,l),[p,s.layerIds,l])
  const multi=s.layerIds.length>1&&rows.length>0
  const reference=l.locked&&rows.length?rows[0].l:l
  const duration=reference.end-reference.start
  const can=edge=>rows.some(row=>canTrimAt(row,edge,s.frame))
  return <fieldset disabled={!rows.length}><Section name="图层时间" icon={Clock} initial={multi||l.type==='adjust'||l.type==='audio'||l.type==='video'} right={<Button size={12} tip="定位到图层首帧" onClick={()=>seek(l.start)}>{timecode(l.start,p.fps)}</Button>}>
    <Row title="开始帧"><NumberField tip="图层开始帧" disabled={l.locked} n={l.start} min={0} max={Math.max(0,p.frames-span)} precision={0} unit="帧" onChange={v=>update(l=>shiftLayer(l,v-l.start),'timelineOffset')}/></Row>
    {multi&&<p className="hint trimInfo" title="输入帧数可统一时长，保留各自入点。">
      <span>{tr('批量裁剪')} × {rows.length}</span>
      <span>{tr('最长')} {cap} {tr('帧')}</span>
    </p>}
    <Row title="持续帧数"><NumberField tip="持续帧数" mixed={mixed} n={mixed?Math.min(duration,cap):duration} min={1} max={Math.max(1,cap)} disabled={!cap} precision={0} unit="帧" onChange={v=>trimSelected('duration',v)}/><small>{mixed?tr('不等长'):round(duration/p.fps,3)+' '+tr('秒')}</small></Row>
    <div className="two">
      <Button kind="soft" disabled={!can('start')} tip="将当前帧设为入点 (Alt + [)" onClick={()=>trimSelected('start')}>设为入点</Button>
      <Button kind="soft" disabled={!can('end')} tip="将当前帧设为出点 (Alt + ])" onClick={()=>trimSelected('end')}>设为出点</Button>
    </div>
    {multi&&<Button icon={Scissors} className="splitSelection" tip="分割所选图层 (Ctrl+Shift+D)"
      title="切开跨过播放头的未锁定图层，选中后半段" kind="soft" onClick={()=>splitLayers()}>
      分割所选图层{commandLabel('split')&&<kbd>{commandLabel('split')}</kbd>}
    </Button>}
  </Section></fieldset>
}
function Model({l,s}){
  const isMesh=l.modelKind==='mesh',protectedMesh=hasMeshEdits(l)||rigEdits(l)
  const r=isMesh?resources.get(l.asset):null
  const asset=s.p.assets.find(a=>a.id===l.asset)
  const modelAssets=s.p.assets.filter(a=>a.type==='model')
  const images=s.p.assets.filter(a=>a.type==='image')
  const kinds=Object.entries(modelKinds).filter(([k])=>k!=='mesh')
  if(isMesh||modelAssets.length)kinds.push(['mesh','导入模型'])
  const autoTex=isMesh&&(r?.model?.parts?.some(p=>p.material?.texture)||asset?.hasTexture)
  const texOptions=[['','纯色'],['auto',autoTex?'模型自带贴图':'模型自带（无）'],...images.map(a=>[a.id,a.name,true])]
  if(l.textureAsset&&!texOptions.some(o=>o[0]===l.textureAsset))texOptions.push([l.textureAsset,'当前贴图'])
  function changeKind(v){
    if(v==='mesh'){
      const a=modelAssets.find(x=>x.id===l.asset)||modelAssets[0]
      if(!a){toast('请先导入 FBX / GLB / GLTF / OBJ 模型');return}
      update(t=>{
        t.modelKind='mesh';t.asset=a.id
        t.w=a.width||t.w;t.h=a.height||t.h;t.d=a.depth||t.d
        if(t.fill==='#cbd2dc')t.fill='#ffffff'
        if(a.hasTexture&&!t.textureAsset)t.textureAsset='auto'
      })
      return
    }
    update(t=>{
      t.modelKind=v;t.asset=''
      if(t.textureAsset==='auto')t.textureAsset=''
    })
  }
  function changeAsset(id){
    const a=modelAssets.find(x=>x.id===id)
    if(!a)return
    update(t=>{
      t.asset=a.id;t.w=a.width||t.w;t.h=a.height||t.h;t.d=a.depth||t.d
      if(!t.textureAsset&&a.hasTexture)t.textureAsset='auto'
    })
  }
  return <>
    <FractureEntry l={l}/>
    {r?.model?.rig?.bones.length>0&&<Section name="骨骼动画" icon={Axis3d}><PoseControls {...{s,l}} rig={r.model.rig} index={poseJoint(s,l,r.model.rig)} compact/></Section>}
    <Section name={isMesh?'模型素材':'基础模型'} icon={Box} right={<Button size={13} kind="soft" icon={Box} tip="打开建模工作区" onClick={enterModels}>编辑模型</Button>}>
      {protectedMesh&&<p className="hint">为保留网格、上色或骨骼记录，已锁定模型类型。</p>}
      <Row title="模型类型"><Drop disabled={protectedMesh} tip="模型类型" value={l.modelKind} options={kinds} onChange={changeKind}/></Row>
      {isMesh?<>
        {modelAssets.length>0&&<Row title="模型文件"><Drop disabled={protectedMesh} tip="模型素材" value={l.asset} options={modelAssets.map(a=>[a.id,a.name,true])} onChange={changeAsset}/></Row>}
        <div className="two">
          <Button kind="soft" tip="用新的模型文件替换当前模型" onClick={()=>importFiles(null,asset?l.asset:undefined,{modelsOnly:true})}>替换模型…</Button>
          <Button kind="soft" tip="从本地导入新的 FBX / GLB / GLTF / OBJ 模型" onClick={()=>importFiles(null,undefined,{modelsOnly:true})}>导入模型…</Button>
        </div>
        <p className="hint">{!asset||!r?'模型资源未加载或缺失，请替换文件。':(asset.format||'3D').toUpperCase()+' · '+(asset.triCount||0)+' 个三角面 · '+(asset.vertexCount||0)+' 个顶点'}</p>
      </>:<>
        <Field l={l} prop="w" min={1} max={10000} unit="px"/>
        <Field l={l} prop="h" min={1} max={10000} unit="px"/>
        {l.modelKind!=='plane'&&<Field l={l} prop="d" label={l.modelKind==='torus'?'管径':'深度'} min={1} max={10000} unit="px"/>}
        <fieldset disabled={protectedMesh} className="meshTopology">
        {['sphere','cylinder','cone','torus'].includes(l.modelKind)&&<Field l={l} prop="modelSeg" label={l.modelKind==='torus'?'环向细分':'径向细分'} min={3} max={128} precision={0} step={1} animated={false}/>}
        {['sphere','torus'].includes(l.modelKind)&&<Field l={l} prop="modelRings" label={l.modelKind==='torus'?'管向细分':'纬向细分'} min={l.modelKind==='torus'?4:2} max={64} precision={0} step={1} animated={false}/>}
        </fieldset>
      </>}
    </Section>
    <Section name="外观与贴图">
      <Row title="底色"><Color l={l} prop="fill" label="模型底色"/></Row>
      <Row title="贴图"><Drop tip="模型贴图" value={l.textureAsset||''} options={texOptions} onChange={v=>assign({textureAsset:v})}/></Row>
      <div className="two">
        <Button kind="soft" tip="导入本地图片并作为当前模型贴图" onClick={()=>importTexture(l.id)}>导入贴图…</Button>
        {!!l.textureAsset&&<Button kind="soft" tip="移除当前贴图，恢复纯色" onClick={()=>assign({textureAsset:''})}>移除贴图</Button>}
      </div>
      {!!l.textureAsset&&<>
        <Field l={l} prop="texRepeatU" min={.05} max={64} step={.05} precision={3}/>
        <Field l={l} prop="texRepeatV" min={.05} max={64} step={.05} precision={3}/>
        <Field l={l} prop="texOffsetU" min={-10} max={10} step={.01} precision={3}/>
        <Field l={l} prop="texOffsetV" min={-10} max={10} step={.01} precision={3}/>
        <Field l={l} prop="texRotate" min={-360} max={360} step={1} unit="°"/>
      </>}
      <p className="hint">贴图按模型 UV 映射并叠加底色；导入 FBX / GLB / GLTF 时可在「贴图」中选择模型自带贴图。</p>
    </Section>
  </>
}
function Audio({l,s}){
  const a=s.p.assets.find(a=>a.id===l.asset)
  return <Section name={a?.hasAudio?'播放与音频':'播放'}>
    {!l.remapOn&&!slowOf(l)?.enabled&&<Row title="速度"><NumberField tip="基础播放速度" n={l.speed} min={.25} max={4} step={.01} unit="×" onChange={v=>update((l,p)=>{
      const from=sourceTime(p,{...l,reversed:false},l.start)
      l.speed=v;l.source=from;l.origin=l.start
      l.end=Math.max(l.start+1,l.start+clipFrames(a.duration-from,p.fps,v))
      p.frames=Math.max(p.frames,l.end)
    },'speed')}/></Row>}
    {a?.hasAudio&&<>
      <Row title="静音"><Switch label="静音图层" checked={l.muted} onChange={v=>assign({muted:v})}/></Row>
      <Plain l={l} prop="volume" label="音量" unit="%"/>
      <Plain l={l} prop="fadeIn" label="淡入" unit="s" step={.05} max={60}/>
      <Plain l={l} prop="fadeOut" label="淡出" unit="s" step={.05} max={60}/>
      <Button kind="soft" icon={AudioLines} size={15} className="detectBeats" command="autoBeat" title="从当前图层识别鼓点和重拍" onClick={()=>modal('autoBeat',{source:l.id})}>自动踩点</Button>
      <div className="two"><Button kind="soft" icon={AudioLines} size={14} onClick={()=>setTempo(l)}>分析 BPM</Button>
      <Button kind="soft" icon={Mic} size={14} onClick={()=>modal('speech',{source:l.id,tab:l.type==='audio'?'song':'speech'})}>识别字幕</Button></div>
    </>}
  </Section>
}
function Shots({l,s}){
  const [duration,setDuration]=useState(1.5),[strength,setStrength]=useState(100),[rev,setRev]=useState(false)
  function apply(id){
    if(!live(l,s.frame)||s.frame>=l.end-1){toast('请将播放头放在图层末帧之前');return}
    update((l,p)=>applyShot(p,l,s.frame,id,duration,strength,rev),'',{expanded:{...s.expanded,[l.id]:true},keySel:null})
    toast('已生成「'+tr(shotNames[id])+'」关键帧，按空格预览')
  }
  return <Section name="运镜预设" icon={Video}>
    <Row title="持续"><NumberField n={duration} tip="运镜时间" min={.08} max={90} unit="s" step={.05} onChange={setDuration}/><Button kind="soft" tip="设置为一拍" onClick={()=>setDuration(round(60/s.p.bpm,3))}>一拍</Button></Row>
    <Row title="强度"><NumberField n={strength} tip="运镜强度" min={1} max={500} unit="%" onChange={setStrength}/><CheckBox checked={rev} onChange={setRev}>反向</CheckBox></Row>
    <div className="shots">{Object.entries(shotNames).map(([id,name])=><Button key={id} kind="soft" onClick={()=>apply(id)}>{name}</Button>)}</div>
    <p className="hint">从当前帧开始，为相关属性写入关键帧，覆盖这一段的同属性动画。{l.type==='null'?'绑定摄像机后，环绕以空对象为中心。':'使用环绕时，镜头默认朝 +Z 方向。'}</p>
  </Section>
}
export function exprTargetsFor(l){
  const list=[]
  if(spatial(l)){
    list.push('position')
    if(l.type!=='camera'&&l.type!=='light')list.push('scale','scaleX','scaleY')
    if(l.three)list.push('rx','ry')
    list.push('rz')
    if(visual(l))list.push('opacity')
    if(l.type!=='camera'&&l.type!=='light')list.push('ax','ay','stretch')
  }else if(l.type==='adjust')list.push('opacity')
  if(l.type==='light'){
    list.push('intensity')
    if(l.useTemperature)list.push('temperature')
    if(l.lightType!=='ambient'){
      if(l.lightType!=='parallel')list.push('lightRadius','lightFalloff','scattering')
      if(l.lightType==='spot')list.push('coneAngle','coneFeather')
      if(l.lightType==='area')list.push('areaWidth','areaHeight')
      if(l.lightPattern&&l.lightPattern!=='none'&&l.lightType!=='point')list.push('patternAngle','patternScale','patternMix','patternSoftness','patternX','patternY')
      if(l.shadows)list.push('shadowDensity','shadowSoftness','shadowBias')
      list.push('highlight','shininess','ambientFill')
    }
  }
  if(l.three&&visual(l)&&l.type!=='particles')list.push(...(l.shadowOnly?['shadowMix']:['roughness','metallic','specular','clearcoat','reflection','rim','emission']))
  if(l.type==='text')list.push('size','tracking','stroke','reveal')
  if(l.type==='shape')list.push(...(l.shape==='path'?[]:['w','h','radius']),'stroke',...Object.keys(shapeLabels))
  if(l.type==='camera')list.push(...(l.nodeMode==='two'&&!l.target?['poi']:[]),'focal',...(l.dof?['focus','aperture','blurLevel']:[]))
  if(l.type==='particles')list.push('spread','particleSize','count',...Object.keys(particleNames))
  if(l.type==='model')list.push('w','h','d','twist','bend','taper','normalStrength',...(l.modelKind==='star'?['inner']:l.modelKind==='helix'?['turns','pipe']:[]),'texRepeatU','texRepeatV','texOffsetU','texOffsetV','texRotate')
  for(const fx of l.fx||[]){
    const params=specs[fx.type]?.[2]||[]
    params.forEach((_,i)=>list.push(fxKey(fx,i)))
  }
  if(l.grade)list.push('gradeMix')
  if(l.surfaceTrack)list.push('pinWeight')
  if(l.remapOn)list.push('timeRemap')
  if(l.type==='model'){
    if(l.breakOn)list.push(...fractureTracks)
    const rig=resources.get(l.asset)?.model?.rig,index=poseJoint(get(),l,rig)
    if(index>=0)list.push('rigWeight',...Object.keys(boneChannels).map(k=>'j'+index+k))
  }
  if(l.type==='camera')list.push(...Object.keys(cineNames))
  if(l.controls)list.push(...l.controls.map(c=>c.prop))
  if(l.pathFollow)list.push('followProgress','followNormal','followSpan')
  if(l.morph)list.push('morphAmount')
  for(const mask of l.masks||[])for(const k of ['opacity','x','y','feather','expand','mx','my','angle'])list.push(mask.id+'_'+k)
  if(l.matteSource)list.push('matteMix','matteBlack','matteWhite','matteBlur')
  for(const k of [...Object.keys(l.k),...Object.keys(l.expr||{})])if(!list.includes(k)&&!isPath(k))list.push(k)
  return [...new Set(list)].filter(k=>activeTrack(l,k)&&(axesFor(k)||Number.isFinite(l[k])))
}

function Expressions({l,s,deck}){
  const targets=exprTargetsFor(l)
  const active=targets.find(k=>l.expr?.[k])
  const prop=targets.includes(s.exprProp)?s.exprProp:active||targets[0]
  return prop?<ExpressionPanel key={l.id+prop} targetsFor={exprTargetsFor} {...{s,l,targets,prop,propName,deck}}/>:null
}

function Motion({l,s,deck}){
  const isText=l.type==='text'
  const sources=s.p.layers.filter(a=>a.type==='comp'||s.p.assets.find(x=>x.id===a.asset)?.hasAudio).map(a=>[a.id,a.name,true])
  if(l.type==='audio'&&l.remapOn)return <Expressions l={l} s={s} deck={deck}/>
  if(!spatial(l)&&l.type!=='adjust')return <div className="emptyHint">在属性里调整播放速度和音量。</div>
  if(l.type==='adjust')return <Expressions l={l} s={s} deck={deck}/>
  if(l.type==='light')return <><FollowPanel l={l} s={s}/><Expressions l={l} s={s} deck={deck}/></>
  return <>
    <FollowPanel key={l.id} l={l} s={s}/>
    <Expressions l={l} s={s} deck={deck}/>
    {['null','camera'].includes(l.type)&&<Shots l={l} s={s}/>}
    {isText&&<Section name="文字动画" right={<Button icon={CaseSensitive} tip="打开预设库" size={15} onClick={()=>patch({tab:'文字'})}>预设库</Button>}>
      <Row title="入场"><LayerDrop l={l} prop="anim" label="入场方式" options={animNames} action={anim=>assign({anim,physics:anim==='drop'?'glyph':l.physics==='glyph'?'off':l.physics})}/></Row>
      {l.anim!=='none'&&l.anim!=='drop'&&<>
        <Plain l={l} prop="animDur" label="持续时间" min={.02} max={90} step={.02} unit="s"/>
        <Plain l={l} prop="stagger" label="逐字错位" min={0} max={.95} step={.01}/>
      </>}
      <Row title="反序"><Switch label="从末字开始" checked={l.reverse} onChange={v=>assign({reverse:v})}/></Row>
      <Row title="出场"><LayerDrop l={l} prop="out" label="出场方式" options={outNames}/></Row>
      {l.out!=='none'&&<Plain l={l} prop="outDur" label="出场时间" max={20} unit="s" step={.01}/>}
      <Field l={l} prop="reveal" unit="%" min={0} max={100}/>
    </Section>}
    {l.type!=='camera'&&<Section name="重力掉落" icon={ArrowDownToLine}>
      <Row title="模拟方式"><LayerDrop l={l} prop="physics" label="重力模拟" options={[['off','关闭'],['layer','整层掉落'],...(isText?[['glyph','逐字掉落']]:[])]} action={v=>assign({physics:v,anim:l.anim==='drop'&&v!=='glyph'?'none':l.anim})}/></Row>
      <Button kind="soft" tip="用刚体碰撞模拟多个图层的真实掉落，并烘焙成关键帧" onClick={()=>modal('newton')}>力场与碰撞…</Button>
      {l.physics!=='off'&&<>
        <Plain l={l} prop="gravity" label="重力加速度" min={10} max={25000} step={10} unit="px/s²"/>
        <Plain l={l} prop="distance" label="掉落高度" min={0} max={8000} step={2} unit="px"/>
        <Plain l={l} prop="velocity" label="初速度" min={-3500} max={4000} step={5} unit="px/s"/>
        <Plain l={l} prop="bounce" label="反弹系数" min={0} max={.98} step={.01}/>
        {l.physics==='glyph'&&<Plain l={l} prop="delay" label="逐字延时" min={0} max={2} step={.005} unit="s"/>}
        <Plain l={l} prop="drift" label="水平速度" min={-1800} max={1800} unit="px/s"/>
        <Plain l={l} prop="spin" label="旋转速度" min={-1080} max={1080} unit="°/s"/>
        <p className="hint">位置 Y 是落地高度。初速度为负时先向上抛，反弹系数越大，回弹越高。</p>
        <Button kind="soft" onClick={()=>seek(l.start)}>回到起点</Button>
        {l.physics==='layer'&&<Button kind="soft" tip="把当前图层的物理模拟烘焙成可编辑的逐帧动画" onClick={()=>{
          if(Math.min(l.end,s.p.frames)-l.start>3600){toast('请先将图层裁到 3600 帧以内，再转为逐帧动画');return}
          update((l,p)=>bakeGravity(p,l),'',{expanded:{...s.expanded,[l.id]:true},inspect:'属性',keySel:null})
          toast('重力已转为关键帧，可撤销回到参数模式')
        }}>转为关键帧</Button>}
      </>}
    </Section>}
    <Section name="音频驱动" icon={AudioLines}>
      <Button kind="soft" icon={AudioLines} active={!!l.musicDrive} onClick={()=>modal('music',{page:'drive'})}>音乐联动</Button>
      <Row title="响应"><LayerDrop l={l} prop="reactive" label="音频响应" options={l.type==='camera'?{none:'关闭',jump:'上下位移',dolly:'推拉',roll:'旋转'}:{none:'关闭',scale:'缩放',jump:'上跳',roll:'旋转',dolly:'Z 位移'}}/></Row>
      {l.reactive!=='none'&&<>
        <Row title="音频源"><LayerDrop l={l} prop="reactSource" label="音频源" options={[['','首个可听图层'],...sources]}/></Row>
        <Plain l={l} prop="strength" label="响应幅度" min={-500} max={500} step={.5}/>
      </>}
    </Section>
  </>
}


// Parameterless clock changes cannot affect an ordinary, unkeyed
// control. Time-specific controls and expressions keep their live state.
const EffectGroups=React.memo(function EffectGroups({l,p,s}){
  function row(fx,index,options){
      const [name,,params,colors,hint]=specs[fx.type]
      const change=fn=>update((l,p)=>fx.type==='flowSlow'?overrideDuration(p,l,()=>fn(l.fx[index],l)):fn(l.fx[index],l))
      const move=i=>{if(i>=0&&i<l.fx.length)change((fx,l)=>{l.fx.splice(index,1);l.fx.splice(i,0,fx)})}
      return <Section key={fx.id} {...options} name={name} right={<div className="flex tight">
        <Button icon={fx.enabled?Eye:EyeOff} size={14} tip={fx.enabled?'旁路效果':'启用效果'} onClick={()=>change(f=>{f.enabled=!f.enabled})}/>
        <Button icon={ChevronUp} size={14} tip="效果上移" disabled={!index||clockFx(fx.type)||clockFx(l.fx[index-1].type)} onClick={()=>move(index-1)}/>
        <Button icon={ChevronDown} size={14} tip="效果下移" disabled={index===l.fx.length-1||clockFx(fx.type)||clockFx(l.fx[index+1].type)} onClick={()=>move(index+1)}/>
        <Button icon={Trash2} size={13} tip="移除效果" onClick={()=>change((f,l)=>removeFx(l,f))}/>
      </div>}>
        {fx.type==='flowSlow'&&<><SlowSpeed l={l} p={s.p}/>{fx.enabled&&<SlowQuality l={l} fx={fx} frame={s.frame} p={s.p}/>}</>}
        {fx.type==='screenKey'&&<ScreenKey {...{l,fx,s}}/>}
        {fx.type==='tile'&&l.type!=='adjust'&&l.type!=='model'&&l.type!=='particles'&&
          (l.fx.slice(0,index).some(q=>q.enabled&&!clockFx(q.type))?
            <p className="hint">将动态拼贴移到效果栈首位，可设置每格自转或整组旋转。</p>:
            <Row title="拼贴旋转"><Drop tip="拼贴旋转" value={fx.rotateGroup?'group':'cell'} options={{cell:'每格自转',group:'整组旋转'}} onChange={mode=>change(item=>{item.rotateGroup=mode==='group'})}/></Row>)}
        {beatFx(fx.type)&&<BeatSource l={l} p={p} frame={s?.frame} prop={fxKey(fx,8)}/>}
        {fx.type==='repeater'?<RepeatControls {...{l,fx,s,index}}/>:fx.type==='stepTime'?<CadenceControls {...{l,fx,change}} p={s.p} frame={s.frame}/>:params.map(([label,v,min,max,unit],i)=>beatFx(fx.type)&&i===8?null:<Field key={i} l={l} prop={fxKey(fx,i)} {...{label,min,max,unit}} reset={v} step={label==='精细度'?1:label==='节拍倍率'?.125:max>100?1:max<=1?.02:max<=10?.05:.5} precision={label==='精细度'?0:undefined}/>)}
        {hint&&<p className="hint">{hint}</p>}
        {fx.type!=='screenKey'&&colors?.map((c,i)=><Row title={colors.length>1?['暗部','亮部'][i]:'颜色'} key={i}><ColorField color={fx.colors[i]} tip="效果颜色" onChange={v=>update(l=>l.fx[index].colors[i]=v,'fx.color')}/></Row>)}
      </Section>
  }
  if(l.fx.length<=10)return l.fx.map((fx,i)=>row(fx,i))
  return <EffectWindow items={l.fx} row={row}/>
})
function EffectControls({l,s}){
  const dynamic=React.useMemo(()=>l.fx.some(f=>['repeater','screenKey','flowSlow','stepTime','stabilizer'].includes(f.type)||
    specs[f.type]?.[2].some((_,i)=>{const k=fxKey(f,i);return l.k[k]?.length||l.expr?.[k]})),[l])
  return <EffectGroups l={l} p={s.p} s={dynamic?s:null} language={s.uiLanguage}/>
}
function Fx({l,s}){
  if(l.type==='light')return <div className="emptyHint">灯光图层的参数在「属性」里调整，自身不参与画面特效。</div>
  if(!visual(l)&&l.type!=='adjust')return <div className="emptyHint">要给整个镜头添加特效，可以在画面上方新建调整图层。<Button icon={Plus} kind="solid" onClick={()=>addLayer('adjust')}>调整图层</Button></div>
  return <>
    <div className="fxIntro"><Button icon={Plus} kind="soft" onClick={()=>patch({tab:'特效',libMode:'fx'})}>从特效库添加</Button>
      {!l.grade&&<GradeEntry l={l}/>}
      {l.type==='adjust'&&<p className="hint">依次处理此图层下方的画面。可叠加多个效果，拖动两端限定生效时间。</p>}</div>
    {l.grade&&<GradeEntry l={l}/>}
    <EffectControls {...{l,s}}/>
    {(visual(l)||l.type==='adjust')&&<div className="fxIntro"><Button icon={PenTool} kind="soft" onClick={()=>maskTool()}>绘制蒙版</Button></div>}
    {visual(l)&&l.mask!=='none'&&<Section name="参数蒙版" icon={SquareDashedBottom}>
      <Row title="形状"><LayerDrop l={l} prop="mask" label="蒙版形状" options={{none:'关闭',rect:'矩形',ellipse:'椭圆'}}/></Row>
      {l.mask!=='none'&&<>
        <Field l={l} prop="maskX" unit="px"/><Field l={l} prop="maskY" unit="px"/>
        <Field l={l} prop="maskW" unit="%" min={0} max={600}/><Field l={l} prop="maskH" unit="%" min={0} max={600}/>
        <Field l={l} prop="feather" min={0} max={1500} unit="px"/>
        <Row title="反转"><Switch label="反转蒙版" checked={l.maskInvert} onChange={v=>assign({maskInvert:v})}/></Row>
      </>}
    </Section>}
  </>
}
export function propName(l,prop){
  if(!l.three&&prop==='rz')return '旋转'
  if(names[prop])return names[prop]
  if(prop?.startsWith('ctl_'))return l.controls?.find(c=>c.prop===prop)?.name||'联动控制'
  if(prop.startsWith('pp')&&l.puppet)return pinName(l,prop).split(' · ').map(part=>tr(part)).join(' · ')
  if(prop.startsWith('gc')&&l.letterIds)return letterName(l,prop)||prop
  const match=boneMatch(prop)
  if(match)return (resources.get(l.asset)?.model?.rig?.nodes[+match[1]]?.name||'骨骼 '+(+match[1]+1))+' · '+boneChannels[match[2]]
  const [id,index]=prop.split('_'),fx=l.fx.find(f=>f.id===id),spec=specs[fx?.type]
  const mask=l.masks?.find(m=>m.id===id)
  if(/^sv\d+_path$/.test(prop))return '轮廓 '+(+prop.slice(2,-5)+1)+' · 路径'
  if(mask)return mask.name+' · '+({mx:'水平缩放',my:'垂直缩放',angle:'旋转',path:'路径',opacity:'不透明度',feather:'羽化',expand:'扩展',x:'偏移 X',y:'偏移 Y'}[index]||index)
  return spec?spec[0]+' · '+spec[2][index]?.[0]:prop
}
export function segment(s,l){
  const animated=Object.keys(l.k).filter(k=>activeTrack(l,k)&&l.k[k].length>=2)
  const sel=s.keySel,prop=sel?.id===l.id&&animated.includes(sel.prop)?sel.prop:animated.includes(s.graphProp)?s.graphProp:animated[0]
  if(!prop)return {}
  const keys=l.k[prop]
  const start=sel?.prop===prop?sel.f:s.frame
  let i=keys.findLastIndex(k=>k.f<=start)
  i=clamp(i,0,keys.length-2)
  return {animated,prop,keys,i,a:keys[i],b:keys[i+1]}
}
function Curve({l,s}){
  const {animated,prop,keys,i,a,b}=segment(s,l)
  if(!prop)return <div className="emptyHint"><PenTool size={22}/>至少需要同一属性的两个关键帧。<span>在属性旁点击菱形，移动播放头，再修改数值。</span><Button kind="soft" onClick={()=>patch({inspect:'属性'})}>编辑属性</Button><Button icon={CurveLibrary} tip="打开曲线预设" command="curvePanel" onClick={()=>patch({curvePanel:true})}>曲线预设</Button></div>
  const axis=axesFor(prop)?clamp(s.graphAxis,0,channelsFor(l,prop).length-1):0,ctrl=handles(a,b,axis)
  const delta=Array.isArray(a.v)?b.v[axis]-a.v[axis]:b.v-a.v
  const hold=ctrl==='hold',e=hold?[1,0,1,0]:a.h&&delta?[ctrl[0],ctrl[1]/delta,ctrl[2],1+ctrl[3]/delta]:a.e==='hold'?[.42,0,.58,1]:a.e
  function setCurve(v,group){update(l=>{setEase(l.k[prop][i],v)},group)}
  const x=t=>16+218*t,y=t=>168-116*t
  const d='M16 168 '+(hold?'H234 V52':'C'+x(e[0])+' '+y(e[1])+','+x(e[2])+' '+y(e[3])+',234 52')
  function move(ev,j){
    const r=ev.currentTarget.ownerSVGElement.getBoundingClientRect()
    drag(ev,(dx,dy)=>{
      let c=e.slice()
      c[j]=round(clamp(c[j]+dx*250/r.width/218,0,1),3)
      c[j+1]=round(clamp(c[j+1]-dy*220/r.height/116,-.4,1.4),3)
      setCurve(c,'curve')
    },null,'grabbing')
  }
  const goto=(prop,f)=>{patch({keySel:{id:l.id,prop,f}});seek(f)}
  return <div className="curveEditor">
    {!isPath(prop)&&<CurveTools segment={[{id:l.id,prop,f:a.f},{id:l.id,prop,f:b.f}]}/>}
    <Drop tip="关键帧属性" options={animated.map(k=>[k,propName(l,k)])} value={prop} onChange={k=>goto(k,l.k[k][0].f)}/>
    {!isPath(prop)&&<div className="two"><Button kind="soft" active={s.graph==='value'} onClick={()=>{rememberGraphMode('value');patch({graph:'value',graphProp:prop,graphAxis:0})}}>值曲线</Button><Button kind="soft" active={s.graph==='speed'} onClick={()=>{rememberGraphMode('speed');patch({graph:'speed',graphProp:prop,graphAxis:axesFor(prop)?-1:0})}}>速度曲线</Button></div>}
    <div className="segments"><Button icon={ChevronLeft} disabled={i===0} tip="上一段" onClick={()=>goto(prop,keys[i-1].f)}/><span>{timecode(a.f,s.p.fps)} → {timecode(b.f,s.p.fps)}</span><Button icon={ChevronRight} disabled={i===keys.length-2} tip="下一段" onClick={()=>goto(prop,keys[i+1].f)}/></div>
    <svg className="curve" viewBox="0 0 250 220">
      {Array.from({length:5},(_,i)=><path key={i} style={{stroke:'var(--n8)'}} d={'M16 '+y(i/4)+'H234 M'+x(i/4)+' 52V168'}/>)}
      <path d="M16 168L234 52" style={{stroke:'var(--n12)'}} strokeDasharray="3 4"/>
      <path d={d} style={{stroke:'var(--n23)'}} strokeWidth="2.2" fill="none"/>
      {!hold&&[0,2].map(j=><g key={j}>
        <line x1={j?234:16} y1={j?52:168} x2={x(e[j])} y2={y(e[j+1])} style={{stroke:'var(--c-accent)'}} strokeWidth="1.4"/>
        <circle cx={x(e[j])} cy={y(e[j+1])} r="4.8" style={{fill:'var(--c-accent)',stroke:'var(--n1)'}} strokeWidth="1.2"/>
        <circle cx={x(e[j])} cy={y(e[j+1])} r="12" fill="transparent" style={{cursor:'grab'}} onPointerDown={ev=>move(ev,j)}/>
      </g>)}
      <text x="14" y="199" style={{fill:'var(--n20)'}} fontSize="11">{formatValue(visibleValue(l,prop,a.v))}</text><text x="234" y="30" textAnchor="end" style={{fill:'var(--n20)'}} fontSize="11">{formatValue(visibleValue(l,prop,b.v))}</text>
    </svg>
    <div className="curves">{Object.entries(easePresets).map(([name,v])=><Button key={name} kind="soft" active={!a.h&&JSON.stringify(a.e)===JSON.stringify(v)} onClick={()=>setCurve(v)}>{name}</Button>)}</div>
    <p className="hint">此处为整段的时间进度。调整预设或橙色手柄将统一这一段的各轴缓动。需要单独调轴时请打开时间轴曲线。</p>
  </div>
}
export const Inspector=React.memo(function Inspector({deck}){
  const s=useStudio('inspector'),l=selected(s),{inspect,p}=s
  return <aside className="panel inspector" aria-label={l?"图层属性":"合成信息"}>
    {l?<><div className="layerName">
      <label title="图层标签色" className="labelColor" style={{color:labelColor(l)}}><Icon type={l.type} size={17}/><input type="color" aria-label="图层标签色" value={labelColor(l)} onChange={e=>assign({color:e.target.value},'tag')}/></label>
      <input title={l.type==='text'?'文字图层名称跟随文字内容':'图层名称'} data-layer-name="" aria-label="图层名称" value={l.name} disabled={l.locked||l.type==='text'} readOnly={l.type==='text'} onChange={e=>{if(l.type!=='text')assign({name:e.target.value},'name')}} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.keyCode!==229&&e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}} onBlur={breakGroup}/>
      <small title={types[l.type]}>{l.name!==types[l.type]?types[l.type]:null}</small>
      {l.locked&&!inherited(l,'locked')&&<Button icon={Lock} tip="解锁" onClick={()=>edit((p,l)=>{l.locked=false})}/>}
    </div>
    <Tabs items={['属性','动效','效果','蒙版','曲线']} current={inspect} onChange={inspect=>{patch({inspect});if(inspect!=='蒙版'&&maskActive(s))patch({tool:'select'})}}/>
    <div className="scroll inspectorScroll" key={l.id+inspect+(s.layerIds.length>1?'group':'')}>
      {inspect==='属性'&&s.layerIds.length>1&&<><BooleanPanel s={s}/><FollowPanel key={l.id+'m'} l={l} s={s} multi/><Timing l={l} s={s}/></>}
      {inherited(l,'hidden')?<p className="hint">请先显示图层所在的文件夹。</p>:!live(l,s.frame)&&<button className="offtime" onClick={()=>{if(l.hidden)edit((p,l)=>{l.hidden=false});seek(l.start)}}>{l.hidden?'显示图层':'跳到图层入点'}<ChevronRight size={13}/></button>}
      <fieldset disabled={l.locked}>
        {inspect==='属性'&&<>
          {!(s.tool==='puppet'&&s.figure)&&<Relation l={l} s={s}/>}
          {canPuppet(l)&&<PuppetPanel l={l} s={s}/>}
          {l.planePin&&<Section name={l.planePin.mode==='stabilize'?'平面稳定':'平面贴合'} right={<Switch label="启用平面跟踪" checked={l.planePin.enabled!==false} onChange={enabled=>assign({planePin:{...l.planePin,enabled}})}/>}>
            <div className="flex fitRow">
              <Button kind="soft" onClick={()=>update(layer=>{delete layer.planePin})}>移除贴合</Button>
            </div>
            <p className="hint">{l.planePin.take.rows.length} 帧 · {l.planePin.take.pins.length} 个校正帧{l.three?' · 3D 状态下暂停':''}{!p.layers.some(a=>a.id===l.planePin.source)?' · 原视频层不在当前合成，仍可播放':''}</p>
          </Section>}
          {(['image','video'].includes(l.type)||l.board?.blank)&&<div className="bdEntry">
            <Button kind="soft" size={14} icon={DrawingTool} onClick={()=>openBoard()}>{l.board?'编辑画板':'素材绘画'}</Button>
            {!l.board?.blank&&<Button kind="soft" size={14} icon={CutTool} onClick={()=>openBoard('cut')}>智能抠图</Button>}
            {l.board&&<Switch label="启用画板" checked={l.board.enabled} onChange={enabled=>assign({board:{...l.board,enabled}})}/>}
          </div>}
          {['image','video'].includes(l.type)&&<div className="bdEntry depthEntry">
            <Button kind="soft" icon={DepthIcon} size={15} tip={l.depthMap?'编辑深度图':'深度图'} onClick={()=>modal('depth',{id:l.id})}>{l.depthMap?<>{'深度图'} · {depthModes[l.depthMap.mode]}</>:'深度图'}</Button>
            {l.depthMap&&<Switch label="启用深度图" checked={l.depthMap.enabled} onChange={enabled=>assign({depthMap:{...l.depthMap,enabled}})}/>}
          </div>}
          {timed(l)&&<TimeControls {...{s,l}}/>}
          {l.type==='comp'&&<Section name="预合成">
            <div className="v31Bar compActions"><Button kind="soft" icon={ChevronRight} size={14} onClick={()=>enterComp(l.id)}>进入预合成</Button><FreezeEntry l={l}/></div>
            <p className="hint">{literal(p.comps[l.compId].title)} · {l.w} × {l.h} · {p.comps[l.compId].fps} fps</p>
            <Row title="静音"><Switch label="静音预合成" checked={l.muted} onChange={v=>assign({muted:v})}/></Row>
            <Plain l={l} prop="volume" label="音量" unit="%"/>
          </Section>}
          {l.type==='null'&&<LinkPanel key={l.id} l={l} s={s} targets={exprTargetsFor} propName={propName}/>}
          {l.links?.length>0&&<LinkSources l={l} s={s} propName={propName}/>}
          {l.type==='text'&&<><LettersPanel key={l.id} l={l} s={s}/><TextProps l={l} s={s}/></>}
          {l.type==='camera'&&<><CinePanel key={l.id} l={l} s={s}/><Camera l={l} s={s}/></>}
          {l.type==='shape'&&!l.board?.blank&&<><VectorMotion key={l.id} l={l} s={s}/><ShapePanel l={l} s={s}/></>}
          {l.type==='light'&&<Light l={l} s={s}/>}
          {l.type==='model'&&<Model l={l} s={s}/>}
          {l.type==='particles'&&<Particles l={l}/>}
          {l.type==='null'&&<div className="parentHint"><span>直接子级 · {p.layers.filter(a=>a.parent===l.id).length}</span>
            {p.layers.filter(a=>a.parent===l.id).map(a=><Button key={a.id} icon={Link} size={12} onClick={()=>patch({selected:a.id,keySel:null})}>{literal(a.name)}</Button>)}</div>}
          {['audio','video'].includes(l.type)&&<Audio l={l} s={s}/>}
          {spatial(l)&&<Transform l={l} s={s}/>}
          {l.three&&visual(l)&&l.type!=='particles'&&<Surface l={l}/>}
          {l.type==='adjust'&&<div className="fxIntro"><Button icon={SlidersHorizontal} kind="soft" onClick={()=>patch({tab:'特效',inspect:'效果'})}>编辑效果 ({l.fx.length})</Button></div>}
          {['image','video','comp'].includes(l.type)&&<Section name="画面适配"><FrameButtons l={l} inspector/></Section>}
        </>}
        {inspect==='动效'&&<Motion l={l} s={s} deck={deck}/>}
        {inspect==='效果'&&<Fx l={l} s={s}/>}
        {inspect==='蒙版'&&<MaskPanel l={l} s={s}/>}
        {inspect==='曲线'&&<Curve l={l} s={s}/>}
      </fieldset>
      {inspect==='属性'&&s.layerIds.length<=1&&<Timing l={l} s={s}/>}
    </div></>:<div className="projectInfo">
      <div className="projectCard"><span><FileSliders size={18}/></span><strong translate="no">{p.title}</strong></div>
      <dl>
        <div><dt>合成尺寸</dt><dd>{p.width} × {p.height}</dd></div>
        <div><dt>帧率</dt><dd>{p.fps} fps</dd></div>
        <div><dt>时长</dt><dd>{timecode(p.frames,p.fps)}</dd></div>
        <div><dt>背景</dt><dd><i style={{background:p.bg}}/>{p.bg.toUpperCase()}</dd></div>
      </dl>
      <Button kind="soft" onClick={()=>modal('comp')}>合成设置</Button>
      <p className="hint">选择图层即可编辑属性。</p>
    </div>}
  </aside>
},(a,b)=>a.deck.expanded===b.deck.expanded&&a.uiLanguage===b.uiLanguage)


function BeatSource({l,p,frame,prop}){
  const source=Math.min(2,Math.max(0,Math.round(value(l,prop,frame??0)||0)))
  const empty=source!==0&&!pulseFrames(p,source)?.length
  return <>
    <Row title="节奏来源"><Drop tip="节奏来源" value={source} options={[[0,'工程 BPM'],[1,'时间轴打点'],[2,'自动重拍']]} onChange={v=>param(prop,+v)}/><KeyButton l={l} prop={prop} label="节奏来源"/></Row>
    {!!empty&&<p className="hint">未找到对应标记，当前使用工程 BPM。</p>}
  </>
}
