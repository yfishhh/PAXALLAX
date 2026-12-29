import React,{useState,useMemo} from 'react'
import {Plus,Trash2,SlidersHorizontal,Unlink,ArrowRight,ArrowLeftRight,Settings2,Eye,EyeOff} from 'lucide-react'
import {Button,Section,Field,Switch,Drop,Row,NumberField,CheckBox} from './ui.jsx'
import {param,update,edit,select,get,pause,toast,patch,breakGroup} from './state.mjs'
import {value,layer,id,live,linkedPropertiesAt} from './project.mjs'
import {axesFor} from './keyframes.mjs'
import {tr} from './locale/i18n.mjs'
import {clamp,round} from './math.mjs'
import {linkable,linkCurves,linkModes,addLink,removeControl} from './links.mjs'

function addChannel(l){
  const prop='ctl_'+id()
  ;(l.controls??=[]).push({prop,name:tr('滑块')+' '+(l.controls.length+1),enabled:true})
  l[prop]=0
  return prop
}
export function createControl(){
  const s=get(),p=s.p
  const layers=p.layers.filter(l=>s.layerIds.includes(l.id)&&l.type!=='audio'&&!l.locked)
  if(!layers.length)return toast('请先选择可编辑的画面图层')
  if(p.layers.length>=10000)return toast('图层数量已达上限')
  pause()
  const t=layer(p,'null',Math.min(...layers.map(a=>a.start)),{
    name:tr('联动控制器')+' '+(p.layers.filter(l=>l.controls?.length).length+1),
    end:Math.max(...layers.map(a=>a.end))})
  addChannel(t)
  edit(p=>{p.layers.splice(p.layers.findIndex(a=>a.id===layers[0].id),0,t)},'',{
    selected:t.id,keySel:null,inspect:'属性',tool:'select',layerMenu:null,controlTargets:{id:t.id,ids:layers.map(a=>a.id)}})
}

function destinations(l,targets,propName){
  const entries=[]
  for(const k of new Set(targets(l).flatMap(a=>axesFor(a)||[a]))){
    if(!linkable(l,k))continue
    const fx=l.fx?.find(f=>k.startsWith(f.id+'_'))
    const code=fx?'effect/'+fx.type+'/'+l.fx.filter(f=>f.type===fx.type).indexOf(fx)+'/'+k.slice(fx.id.length+1):k
    entries.push([code,k,propName(l,k)])
  }
  return entries
}
function Binding({t,b,i,propName}){
  function set(data,kind=''){
    if(t.locked)return
    pause()
    edit(p=>{
      const l=p.layers.find(a=>a.id===t.id)
      if(!l||l.locked||!l.links?.[i])return false
      if(!data){
        l.links.splice(i,1)
        if(!l.links.length)delete l.links
      }else Object.assign(l.links[i],data)
    },kind?'route'+t.id+i+kind:'')
  }
  const title=propName(t,b.prop),valid=linkable(t,b.prop)
  return <details className="p32Binding" data-binding={b.prop}>
    <summary><span className="p32Ellipsis" translate="no" title={t.name}>{t.name}</span>
      <span className="p32Ellipsis" title={title}>{valid?title:'属性已移除'}</span>
      <small>{b.disabled?'暂停':b.a+' → '+b.b}</small>
    </summary>
    <fieldset disabled={t.locked} className="p32Parts">
      <div className="p32Bar">
        <Drop tip="联动方式" options={linkModes} value={b.mode} onChange={mode=>set({mode})}/>
        <Drop tip="联动曲线" options={linkCurves} value={b.curve} onChange={curve=>set({curve})}/>
        <Button icon={b.disabled?EyeOff:Eye} tip="暂停或恢复绑定" size={14} onClick={()=>set({disabled:!b.disabled})}/>
        <Button icon={Unlink} tip="解除绑定" size={14} onClick={()=>set(null)}/>
      </div>
      <Row title="输出范围">
        <NumberField tip="输出起点" n={b.a} step={.5} onChange={a=>set({a},'a')}/>
        <Button icon={ArrowLeftRight} size={14} tip="交换输出起止值" onClick={()=>set({a:b.b,b:b.a})}/>
        <NumberField tip="输出终点" n={b.b} step={.5} onChange={v=>set({b:v},'b')}/>
      </Row>
      <Row title="滑块区间">
        <NumberField tip="响应起点" min={0} max={b.end-.1} n={b.start} unit="%" onChange={start=>set({start},'start')}/>
        <NumberField tip="响应终点" min={b.start+.1} max={100} n={b.end} unit="%" onChange={end=>set({end},'end')}/>
      </Row>
    </fieldset>
    <Button icon={ArrowRight} size={14} onClick={()=>select(t.id,{inspect:'属性'})}>{t.locked?'跳到锁定图层':'定位图层'}</Button>
  </details>
}
function AddLinks({s,l,c,targets,propName,initial}){
  const [ids,pick]=useState(()=>s.controlTargets?.id===l.id?s.controlTargets.ids:[])
  const [search,setSearch]=useState(''),[dest,choose]=useState('scale'),[stagger,setStagger]=useState(0)
  const candidates=s.p.layers.filter(a=>a.id!==l.id&&a.type!=='audio'&&!a.locked)
  const checked=new Set(ids),rows=candidates.filter(a=>checked.has(a.id))
  const byCode=useMemo(()=>{
    const result=new Map()
    for(const t of rows)for(const [code,prop,title] of destinations(t,targets,propName)){
      if(!result.has(code))result.set(code,{title,list:new Map()})
      result.get(code).list.set(t.id,prop)
    }
    return result
  },[s.p.layers,ids,l.id])
  const field=byCode.has(dest)?dest:byCode.keys().next().value
  const shown=candidates.filter(a=>!search||a.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  const [limit,more]=useState(80)
  function bind(){
    const m=byCode.get(field)?.list
    if(!m)return
    let count=0
    pause()
    edit(p=>{
      const items=p.layers.filter(t=>m.has(t.id))
      items.forEach((t,i)=>{
        const shift=items.length>1?stagger:0,start=round(i/Math.max(items.length-1,1)*shift,2)
        if(addLink(t,l.id,c.prop,m.get(t.id),start,Math.min(100,start+100-shift)))count++
      })
      return count>0
    })
    toast(count?tr('已绑定属性')+' · '+count:tr('已存在相同的绑定'))
  }
  const [expanded,toggle]=useState(initial)
  return <details className="p32Add" open={expanded} onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>添加绑定{!!rows.length&&<span> · {rows.length} 层</span>}</summary>
    <div className="p32Parts">
      <div className="p32Bar"><input type="search" aria-label="搜索联动图层" placeholder="搜索图层" value={search} onChange={e=>{setSearch(e.target.value);more(80)}}/>
        <Button onClick={()=>pick(shown.map(a=>a.id))}>全选</Button><Button onClick={()=>pick([])}>清空</Button></div>
      {!shown.length?<p className="hint">没有匹配的可编辑图层</p>:<div className="p32Targets">
        {shown.slice(0,limit).map(a=><CheckBox key={a.id} checked={checked.has(a.id)} onChange={v=>pick(v?[...ids,a.id]:ids.filter(x=>x!==a.id))}>
          <span translate="no" title={a.name}>{a.name}</span>
        </CheckBox>)}
        {shown.length>limit&&<Button onClick={()=>more(n=>n+80)}>显示更多</Button>}
      </div>}
      {!!rows.length&&<Row title="联动属性"><Drop tip="联动属性" value={field||''} onChange={choose} options={Array.from(byCode,([code,opt])=>[code,tr(opt.title)+(opt.list.size===rows.length?'':' · '+opt.list.size+'/'+rows.length)])}/></Row>}
      {rows.length>1&&<Row title="依次响应"><NumberField tip="依图层顺序错开响应" n={stagger} min={0} max={95} unit="%" onChange={setStagger}/></Row>}
      <Button icon={Plus} kind="soft" onClick={bind} disabled={!field}>绑定所选属性</Button>
    </div>
  </details>
}
export function LinkPanel({l,s,targets,propName}){
  const [focus,set]=useState(s.controlFocus?.id===l.id?s.controlFocus.prop:''),[remove,ask]=useState(false)
  const channels=l.controls||[],c=channels.find(a=>a.prop===focus)||channels[0]
  const routes=c?s.p.layers.flatMap(t=>(t.links||[]).flatMap((b,i)=>b.source===l.id&&b.control===c.prop?[{t,b,i}]:[])):[]
  const [count,show]=useState(35)
  function add(){
    if(channels.length>=64)return toast('一个空对象最多放 64 个滑块')
    pause();let id
    update(t=>{id=addChannel(t)})
    set(id);ask(false)
  }
  function revise(data,key=''){
    update(t=>{Object.assign(t.controls.find(x=>x.prop===c.prop),data)},key)
  }
  return <div className="p32"><Section name="联动控制器" icon={SlidersHorizontal} right={<Button icon={Plus} size={14} tip="新建滑块" onClick={add}/>}>
    {!routes.length&&<p className="hint">父级带动图层一起移动。滑块可同时改变镜头、文字和特效参数，不会改变父级。</p>}
    {!c?<Button kind="soft" onClick={add}>添加联动滑块</Button>:<>
      {channels.length>1&&<Drop tip="选择控制滑块" options={channels.map(a=>[a.prop,a.name,true])} value={c.prop} onChange={v=>{set(v);ask(false)}}/>}
      <div className="p32Bar">
        <input aria-label="滑块名称" maxLength={72} value={c.name} onBlur={e=>{if(!e.target.value.trim())revise({name:tr('滑块')});breakGroup()}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.target.blur()}} onChange={e=>revise({name:e.target.value},'ctlName')}/>
        <Switch label="启用滑块" checked={c.enabled!==false} onChange={enabled=>revise({enabled})}/>
        <Button tip="删除滑块" icon={Trash2} size={14} onClick={()=>ask(!remove)}/>
      </div>
      {remove&&<div className="p32Bar"><Button kind="soft" onClick={()=>{edit((p,t)=>removeControl(p,t,c.prop));ask(false);set('')}}>删除滑块和绑定</Button><Button onClick={()=>ask(false)}>取消</Button></div>}
      <Field l={l} prop={c.prop} label="控制值" min={0} max={100} step={.25} unit="%"/>
      <input className="p32Slider" type="range" min={0} max={100} step=".1" aria-label="联动滑块" value={clamp(value(l,c.prop,s.frame),0,100)} onPointerDown={()=>{pause();breakGroup()}}
        onChange={e=>{pause();param(c.prop,+e.target.value,'ctl'+c.prop)}} onPointerUp={breakGroup}/>
      {!live(l,s.frame)&&<p className="hint">控制层不在可见范围，绑定暂时停用。</p>}
      <AddLinks key={c.prop} {...{s,l,c,targets,propName}} initial={!routes.length}/>
      {!!routes.length&&<div className="p32Routes"><div className="p32LinkSummary" title="点击绑定调整输出值、方向与响应区间"><span>联动图层 · {new Set(routes.map(r=>r.t.id)).size}</span><span>属性绑定 · {routes.length}</span></div>
        {routes.slice(0,count).map(r=><Binding key={r.t.id+':'+r.b.prop} {...r} propName={propName}/>)}
        {routes.length>count&&<Button onClick={()=>show(count+50)}>显示更多</Button>}</div>}
    </>}
  </Section></div>
}
export function LinkSources({l,s,propName}){
  if(!l.links?.length)return null
  return <div className="p32"><Section initial={false} name="受控属性" icon={SlidersHorizontal}>
    <LinkedValues {...{s,l,propName}}/>
  </Section></div>
}
const linkUnits={focal:'mm',focus:'px',focusOffset:'px',tracking:'px',followNormal:'px',size:'px',followProgress:'%',pDensity:'%',opacity:'%',travel:'%',handheld:'%',scale:'%',scaleX:'%',scaleY:'%',morphAmount:'%',railEase:'ms',shakeHz:'Hz',rx:'°',ry:'°',rz:'°'}
function LinkedValues({s,l,propName}){
  const byId=useMemo(()=>new Map(s.p.layers.map(t=>[t.id,t])),[s.p.layers])
  const current=useMemo(()=>linkedPropertiesAt(s.p,l,s.frame),[s.p,l,s.frame])
  return <>
    <p className="hint">下方显示联动后的值。属性栏保留原值和关键帧。</p>
    {l.links.map((r,i)=>{
      const t=byId.get(r.source),slider=t?.controls?.find(c=>c.prop===r.control)
      if(!slider)return null
      const label=linkable(l,r.prop)?propName(l,r.prop):'属性已移除'
      const paused=r.disabled||slider.enabled===false||!live(t,s.frame)
      const number=linkable(l,r.prop)&&Number.isFinite(current[r.prop])?round(current[r.prop]):'—'
      return <Button key={i} className="p32LinkSource" tip="定位联动控制器" onClick={()=>select(t.id,{inspect:'属性',controlFocus:{id:t.id,prop:r.control}})}>
        <span className="p32Ellipsis" title={label}>{label}</span>
        <b><span data-linked-value={r.prop}>{number}</span>{number!=='—'&&linkUnits[r.prop]&&<small> {linkUnits[r.prop]}</small>}</b>
        <span className="p32Ellipsis" translate="no" title={t.name+' · '+slider.name}>{t.name} · {slider.name}</span>
        <small>{paused?'暂停':null}</small><ArrowRight size={13}/>
      </Button>
    })}
  </>
}
