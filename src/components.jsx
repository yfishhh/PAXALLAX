import {DepthIcon} from './depth/icon.jsx'
import {tr,searchLabel} from './locale/i18n.mjs'
import {armShape,cancelShape} from './shape-placement.jsx'
import {openBoard} from './board/open.mjs'
import {toolbarLimit,defaultTools,toolbarKey,loadTools,moveTool} from './toolbar.mjs'
import {Mic,Pipette,Paintbrush,ScissorsLineDashed,Settings2,GripVertical,ChevronUp,ChevronDown,Check,AudioLines,MemoryStick,ArrowDownToLine} from 'lucide-react'
import {commandLabel} from './keymap.mjs'
import React,{useEffect,useRef,useState} from 'react'
import {Type,Shapes,Plus,Video,Lightbulb,Scan,SlidersHorizontal,Layers,Orbit,Box,Boxes,Import,FileMusic,PanelsTopLeft,Sparkles,Disc,Triangle,Sun,SunDim,Spotlight,RectangleHorizontal,Camera,Target,Search,X,Grid2X2,Blend,Focus,FileVideo2,ScanLine,SquareDashed,Film,ScanSearch,Ruler} from 'lucide-react'
import {get,patch,useStudio,addLayer,addNull,modal,requestPrecompose,addLightRig,addShadowPlane,importFiles,selected,toast,pause,applyEffectTo} from './state.mjs'
import {Button} from './ui.jsx'

export function enterModels(){
  const s=get()
  pause()
  if(s.modeling)return
  const l=selected(s),pick=l?.type==='model'?l:s.p.layers.find(t=>t.type==='model')
  patch({modeling:true,modelScene:s.p.layers.filter(t=>t.type==='model').length>1,modelReturn:{selected:s.selected,layerIds:s.layerIds,layerAnchor:s.layerAnchor},focus:false,graph:null,tool:'select',menu:null,layerMenu:null,pathView:false,
    selected:pick?.id||null,layerIds:pick?[pick.id]:[],layerAnchor:pick?.id||null})
}
export function leaveModels(extra={}){
  const s=get(),prior=s.modelReturn
  const restore=s.modeling&&!selected(s)&&prior&&s.p.layers.some(l=>l.id===prior.selected)
  if(s.modeling)pause()
  patch({modeling:false,modelScene:false,modelReturn:null,rigFocus:null,openRig:null,fractureFocus:null,openFracture:null,menu:null,tool:'select',...(s.modeling?{graph:null}:{}),...(restore?{...prior,layerIds:prior.layerIds.filter(id=>s.p.layers.some(l=>l.id===id))}:{}),...extra})
}

function catalog({width,height}){
  const add=(kind,options)=>()=>addLayer(kind,options)
  const track=mode=>()=>{
    const layer=selected()
    modal('track',{mode,layerId:layer?.type==='video'?layer.id:null})
  }
  return [
    ['图形与文字',Type,[
      ['空白画板',Paintbrush,()=>openBoard('draw',true),'画笔 手绘 绘画 铅笔 paint','blank','新画板'],
      ['文字图层',Type,add('text'),'text 标题 字幕','text','文字'],
      ['新建矩形',RectangleHorizontal,()=>armShape(),'rect 方块 形状','shape','形状'],
      ['新建椭圆',Disc,()=>armShape('ellipse'),'circle 圆形','ellipse','椭圆'],
      ['纯色背景',PanelsTopLeft,add('shape',{name:tr('纯色'),w:width,h:height,fill:'#242424',three:false}),'solid','solid','纯色'],
      ['导入歌词',FileMusic,()=>modal('lyrics'),'lrc srt 字幕','lyrics','歌词']
    ]],
    ['合成与效果',Blend,[
      ['素材绘画',Paintbrush,()=>openBoard(),'画板 画笔 上色 手绘','paint','画板'],
      ['一键去幕',Pipette,()=>{const l=selected();if(!['video','image'].includes(l?.type))return toast('请先选中视频或图片');if(l.fx.some(f=>f.type==='screenKey'))patch({inspect:'效果'});else applyEffectTo(l.id,'screenKey')},'绿幕 红幕 蓝幕 黑幕 白幕 抠像 抠图 chroma key','screenKey','去幕'],
      ['智能抠图',ScissorsLineDashed,()=>openBoard('cut'),'选区 去背景 遮罩 roto matte','cut','抠图'],
      ['调整图层',SlidersHorizontal,add('adjust'),'adjust 特效','adjust','调整层'],
      ['空对象',Scan,addNull,'null 父级 控制','null','空对象'],
      ['粒子图层',Sparkles,add('particles'),'particles 发射器 3d','particles','粒子'],
      ['预合成…',Layers,requestPrecompose,'comp 嵌套','precomp','预合成'],
      ['导入素材',Import,()=>importFiles(),'video image audio 视频 图片 音乐','import','导入']
    ]],
    ['摄像机与跟踪',Video,[
      ['新建摄像机',Video,()=>modal('camera'),'camera 单节点 双节点','camera','摄像机'],
      ['摄像机 + 运镜空对象',Orbit,()=>modal('camera',{rig:true}),'rig 镜头','rig','运镜组'],
      ['平面跟踪',Scan,()=>modal('track',{mode:'planar',layerId:selected()?.type==='video'?selected().id:null}),'平面 贴合 角点 planar tracking','planar','跟踪'],
      ['3D 跟踪摄像机',ScanSearch,track('camera'),'solve track 相机反求','cameraSolve','解算'],
      ['2D 运动跟踪',Focus,track('point2d'),'track 单点 双点','motion2d','跟踪点'],
      ['变形稳定器',ScanLine,track('stabilize'),'stabilize 防抖','stabilize','稳定器']
    ]],
    ['灯光',Lightbulb,[
      ['点光源',Lightbulb,add('light',{lightType:'point'}),'point','light','灯光'],
      ['聚光灯',Target,add('light',{lightType:'spot'}),'spot','spot','聚光灯'],
      ['面光源',RectangleHorizontal,add('light',{lightType:'area'}),'area 柔光箱','area','面光源'],
      ['平行光',Sun,add('light',{lightType:'parallel'}),'sun directional','parallel','平行光'],
      ['环境光',SunDim,add('light',{lightType:'ambient'}),'ambient','ambient','环境光'],
      ['接影平面',Layers,addShadowPlane,'contact shadow 地面 阴影 透明','receiver','接影'],
      ['三点布光',Blend,()=>addLightRig(),'studio 棚拍','studio','三点光'],
      ['舞台顶光',Focus,()=>addLightRig('stage'),'stage','stageLight','顶光'],
      ['双色轮廓',Disc,()=>addLightRig('cyber'),'rim','rim','轮廓光']
    ]],
    ['模型',Boxes,[
      ['建模工作区',Boxes,enterModels,'材质 贴图 上色 绘制 3d mesh','model','建模'],
      ['导入 3D 模型…',Import,()=>{enterModels();importFiles(null,null,{modelsOnly:true})},'obj gltf glb fbx 骨骼 动作','importModel','导模型'],
      ['新建立方体',Box,add('model',{modelKind:'cube',name:tr('立方体')}),'cube','cube','立方体'],
      ['新建球体',Disc,add('model',{modelKind:'sphere',name:tr('球体')}),'sphere','sphere','球体']
    ]],
    ['常用工具',SlidersHorizontal,[
      ['深度图',DepthIcon,()=>modal('depth'),'景深 深度 雾化 视差 depth map focus','depth','深度图'],
      ['调色面板',Blend,()=>modal('grade'),'颜色 looks grade 调色','grade','调色'],
      ['音乐自动踩点',AudioLines,()=>modal('autoBeat'),'打点 节拍 beat','autoBeat','踩点'],
      ['录制配音',Mic,()=>modal('voice'),'语音输入 录音 旁白 麦克风 voice dubbing','voice','配音'],
      ['智能字幕',FileMusic,()=>modal('speech'),'歌曲 对白 声音 captions','captions','字幕'],
      ['力场与碰撞',ArrowDownToLine,()=>modal('newton'),'重力 动力学 物理','physics','力场'],
      ['预览缓存',MemoryStick,()=>modal('cache'),'内存 预渲染 cache','cache','缓存']
    ]]
  ]
}
const nullHelp='单选图层时创建同起止帧的父级空对象，按住 Alt 单击可独立创建'
function runCommand(id,action,event){
  if(get().modeling&&!['model','cube','sphere','importModel','grade','depth','cache','planar','motion2d','cameraSolve','stabilize'].includes(id))
    leaveModels({view:'camera',focus:false})
  if(id==='null'&&event?.altKey)return addLayer('null')
  action()
}
function ComponentPalette({s}){
  const input=useRef(null),root=useRef(null),[group,setGroup]=useState('全部'),[query,setQuery]=useState('')
  const sections=catalog(s.p),q=query.trim().toLowerCase()
  const data=sections.filter(([key])=>q||group==='全部'||key===group).map(([key,I,items])=>[key,I,items.filter(([name,,,tags])=>searchLabel(name+' '+tags+' '+key,q))]).filter(x=>x[2].length)
  const dismiss=()=>patch({menu:null})
  useEffect(()=>{
    const d=root.current,prior=document.activeElement
    d.showModal()
    input.current?.focus()
    return ()=>{d.close();prior?.focus?.({preventScroll:true})}
  },[])
  function key(e){
    e.stopPropagation()
    const els=[...root.current.querySelectorAll('[role=menuitem]')]
    const i=els.indexOf(document.activeElement)
    if(e.key==='Escape'){e.preventDefault();dismiss();return}
    if(e.key==='Enter'&&document.activeElement===input.current){e.preventDefault();els[0]?.click()}
    if(!els.length||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return
    if(document.activeElement===input.current&&['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    const step=i<0?1:e.key==='ArrowUp'?-2:e.key==='ArrowDown'?2:e.key==='ArrowLeft'?-1:1
    els[(i+step+els.length)%els.length]?.focus()
  }
  return <dialog ref={root} className="componentPalette" aria-label="添加组件" onKeyDown={key} onCancel={e=>{e.preventDefault();dismiss()}} onPointerDown={e=>{if(e.target===root.current)dismiss()}}>
    <div className="paletteTitle"><Plus size={17}/><b>添加组件</b>{commandLabel('add')&&<kbd>{commandLabel('add',true)}</kbd>}<div className="spacer"/><Button icon={Settings2} tip="自定义组件栏" size={15} onClick={()=>patch({menu:'toolbar'})}>自定义组件栏</Button><Button tip="关闭组件库" icon={X} onClick={dismiss}/></div>
    <div className="paletteBody">
      <nav aria-label="组件类别">{[['全部',Grid2X2],...sections].map(([name,I])=><button key={name} type="button" aria-pressed={!q&&group===name} onClick={()=>{setQuery('');setGroup(name);root.current.querySelector('.paletteList').scrollTop=0}}><I size={15}/>{name}</button>)}</nav>
      <div className="paletteContent">
        <label><Search size={15}/><input ref={input} placeholder="搜索组件，如摄像机、柔光箱" aria-label="搜索组件" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <div className="paletteList" role="menu" aria-label="组件列表">
          {data.map(([name,I,list])=><section key={name} role="group" aria-label={name}><h3>{name}</h3>
            {list.map(([label,Icon,doIt,,id])=><button key={label} role="menuitem" type="button" title={id==='null'?nullHelp:undefined} onClick={e=>{dismiss();runCommand(id,doIt,e)}}><Icon size={16}/>{label}</button>)}
          </section>)}
          {!data.length&&<div className="paletteEmpty" role="status">没有匹配的组件<Button kind="soft" onClick={()=>{setQuery('');setGroup('全部');input.current?.focus()}}>清空搜索</Button></div>}
        </div>
      </div>
    </div>
  </dialog>
}
const toolTips={
  text:'新建文字图层',paint:'打开画板，绘画或抠图',shape:'新建形状图层',camera:'新建 3D 摄像机',
  light:'新建 3D 灯光',model:'进入建模工作区',null:'新建空对象',adjust:'新建调整图层'
}
function ToolbarEditor({items,commands,groups,save}){
  const root=useRef(null),search=useRef(null),dragId=useRef(''),[over,setOver]=useState('')
  const [draft,setDraft]=useState(items),[query,setQuery]=useState(''),[result,say]=useState('')
  const close=()=>patch({menu:null})
  const full=draft.length>=toolbarLimit
  useEffect(()=>{
    const el=root.current,prior=document.activeElement
    el.showModal()
    search.current?.focus()
    return ()=>{el.close();prior?.focus?.({preventScroll:true})}
  },[])
  function focusSlot(i){
    requestAnimationFrame(()=>{
      const el=root.current?.querySelectorAll('.toolSlot')[i]
      ;(el||search.current)?.focus()
    })
  }
  function toggle(id,fromSlot=false){
    const index=draft.indexOf(id),name=commands.get(id)[0]
    if(index!==-1){
      setDraft(draft.filter(k=>k!==id))
      say('已移除'+name)
      if(fromSlot)focusSlot(Math.min(index,draft.length-2))
    }else if(!full){
      setDraft([...draft,id])
      say('已添加'+name)
    }else say('已满，请先移除一个组件')
  }
  function move(id,i){
    const next=moveTool(draft,id,i)
    if(next===draft)return
    setDraft(next)
    focusSlot(i)
    say(commands.get(id)[0]+'已移到第 '+(i+1)+' 位')
  }
  function end(){dragId.current='';setOver('')}
  const q=query.trim().toLowerCase()
  const options=groups.map(([title,,list])=>[title,list.filter(([name,,,tags,,label])=>searchLabel(name+' '+label+' '+tags+' '+title,q))]).filter(([,list])=>list.length)
  return <dialog className="componentPalette toolbarEditor" ref={root} aria-label="自定义组件栏"
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close()}}}
    onCancel={e=>{e.preventDefault();close()}} onContextMenu={e=>e.preventDefault()}>
    <div className="paletteTitle"><Settings2 size={17}/><b>自定义组件栏</b><div className="spacer"/><Button tip="关闭自定义组件栏" icon={X} onClick={close}/></div>
    <div className="toolbarBody">
      <section aria-label="已选组件" className="toolbarSelected">
        <div className="toolbarCount"><b>栏中顺序</b><span>{draft.length} / {toolbarLimit}</span></div>
        <div className="toolOrder" aria-label="拖动排列，或用 Alt 加上下方向键移动">
          {draft.map((id,i)=>{
            const [name,Icon,,,,label]=commands.get(id)
            return <div key={id} tabIndex={0} className={'toolSlot'+(over===id?' dropHere':'')} draggable title={name+' · 拖动或按 Alt + ↑ / ↓ 移动'}
              role="group" aria-label={'第 '+(i+1)+' 位，'+name} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Delete"
              onKeyDown={e=>{
                if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();move(id,i+(e.key==='ArrowUp'?-1:1))}
                if(e.key==='Delete'){e.preventDefault();toggle(id,true)}
              }}
              onDragStart={e=>{dragId.current=id;e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move'}}
              onDragOver={e=>{if(!dragId.current)return;e.preventDefault();e.dataTransfer.dropEffect='move';setOver(id)}}
              onDrop={e=>{e.preventDefault();e.stopPropagation();move(dragId.current,i);end()}} onDragEnd={end}>
              <GripVertical size={14}/><Icon size={16}/><span>{label}</span>
              <Button icon={ChevronUp} tip={'前移'+label} disabled={!i} onClick={()=>move(id,i-1)}/>
              <Button icon={ChevronDown} tip={'后移'+label} disabled={i===draft.length-1} onClick={()=>move(id,i+1)}/>
              <Button icon={X} tip={'移除'+label} onClick={()=>toggle(id,true)}/>
            </div>
          })}
          {!draft.length&&<p className="toolbarEmpty">还没有快捷项，顶部仍会保留「组件」入口。</p>}
        </div>
        <small>拖动排序，或按 Alt + ↑ / ↓ 移动。</small>
      </section>
      <section className="paletteContent" aria-label="可选组件">
        <label><Search size={15}/><input ref={search} type="search" aria-label="查找组件" placeholder="查找组件" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <div className="toolbarStatus" aria-live="polite">{full?'已达 8 个上限，先移除再添加。':'可再添加 '+(toolbarLimit-draft.length)+' 个。'} <span className="toolbarSR">{result}</span></div>
        <div className="paletteList">{options.map(([name,list])=><section key={name} aria-label={name}>
          <h3>{name}</h3>
          {list.map(([label,Icon,,,id])=>{
            const on=draft.includes(id),Mark=on?Check:Plus
            return <button type="button" key={id} aria-pressed={on} aria-label={label} disabled={!on&&full} onClick={()=>toggle(id)}><Icon size={15}/><span>{label}</span><Mark size={14}/></button>
          })}
        </section>)}
        {!options.length&&<div className="paletteEmpty">未找到组件<Button kind="soft" onClick={()=>{setQuery('');search.current.focus()}}>清空搜索</Button></div>}
        </div>
      </section>
    </div>
    <footer><Button onClick={()=>{setDraft([...defaultTools]);say('已恢复默认顺序');setQuery('')}}>恢复默认</Button><span className="spacer"/><Button onClick={close}>取消</Button><Button kind="solid" onClick={()=>{save(draft);close()}}>保存布局</Button></footer>
  </dialog>
}

export function LayerTools(){
  const s=useStudio('shell')
  const groups=React.useMemo(()=>catalog(s.p),[s.p.width,s.p.height])
  const commands=React.useMemo(()=>new Map(groups.flatMap(([,I,list])=>list.map(item=>[item[4],item]))),[groups])
  const [items,saveItems]=useState(()=>loadTools(commands))
  const customize=e=>{
    if(e.target.closest('dialog'))return
    e.preventDefault();e.stopPropagation();pause();patch({menu:'toolbar'})
  }
  const save=next=>{
    saveItems(next)
    try{localStorage.setItem(toolbarKey,JSON.stringify(next))}
    catch{toast('本机存储不可用，组件栏布局仅在这次会话中生效')}
  }
  return React.useMemo(()=><div className="createTools" role="group" aria-label="新建图层" onContextMenu={customize}
      onKeyDown={e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')customize(e)}}>
    <Button className="openComponents" icon={Plus} command="add" tip="更多图层" title="添加组件 · 右键自定义组件栏" aria-haspopup="dialog" aria-expanded={s.menu==='layer'||s.menu==='toolbar'} onClick={()=>patch({menu:'layer'})}>{compactLabel('组件')}</Button>
    {items.map((id,i)=>{
      const [name,Icon,run,,,label]=commands.get(id)
      const shape=id==='shape',active=shape&&s.tool==='placeShape'
      return <React.Fragment key={id}>
        {i%3===0&&<div className="railRule" aria-hidden="true"/>}
        <Button icon={shape?Shapes:Icon} data-tool={id} command={toolTips[id]||['autoBeat','import','captions','cache'].includes(id)?id:undefined}
          tip={toolTips[id]||name} active={active} title={shape?'形状 · 单击画布放置或拖动绘制':id==='null'?nullHelp:undefined}
          onClick={active?()=>cancelShape():e=>runCommand(id,run,e)}>{compactLabel(label)}</Button>
      </React.Fragment>
    })}
    {s.menu==='layer'&&<ComponentPalette s={s}/>}
    {s.menu==='toolbar'&&<ToolbarEditor {...{items,commands,groups,save}}/>}
  </div>,[groups,commands,items,s.tool,s.menu,s.menu==='layer'&&s,s.modal,s.modeling])
}
