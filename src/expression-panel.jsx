import React,{useMemo,useState,useRef} from 'react'
import {Maximize2,Minimize2,AudioWaveform,Code2,Link2,Bookmark,Trash2,ChevronDown,RotateCcw,TriangleAlert,Diamond} from 'lucide-react'
import {Section,Button,NumberField,Drop,Row,Switch,drag} from './ui.jsx'
import {axesFor,formatValue,visibleValue,channelsFor} from './keyframes.mjs'
import {validateExpression,bakeExpression,functions,variables} from './expressions.mjs'
import {motionRecipes,recipeGroups,writeRecipe,readRecipe,makeLink,readConnector,sparkData} from './expression-tools.mjs'
import {get,patch,breakGroup,setExpression,seek,update,toggle,toast} from './state.mjs'
import {round,clamp} from './math.mjs'

const tabs=[['预设',AudioWaveform],['关联',Link2],['代码',Code2]]
const memorize='px3.motionRecipes'
const load=()=>{try{return JSON.parse(localStorage.getItem(memorize)||'[]').filter(q=>q?.name&&typeof q.code==='string'&&q.code.length<=4000)}catch{return []}}
function Param({row,value,onChange}){
  const [id,name,reset,min,max,step,unit]=row
  return <div className="expParam">
    <span>{name}</span>
    <input type="range" min={min} max={max} step={step} aria-label={name+'滑块'} value={value} onChange={e=>onChange(+e.target.value,id)} onPointerDown={breakGroup} onPointerUp={breakGroup} onBlur={breakGroup}/>
    <NumberField tip={'表达式'+name} precision={4} n={value} {...{min,max,step,unit,reset}} onChange={n=>onChange(n,id)}/>
  </div>
}
const axisList=['x','y','z'].map(a=>[a,a.toUpperCase()])
function Connector({s,l,prop,targetsFor,propName,link,write}){
  const [spec,specify]=useState(link||{})
  const layers=s.p.layers.filter(a=>a.id!==l.id&&targetsFor(a).length>0)
  if(!layers.length)return <p className="hint">添加另一层后，可以关联它的位置、旋转、透明度或特效参数。</p>
  const settings=(draft)=>{
    const target=layers.find(a=>a.id===draft.id)||layers[0]
    const options=targetsFor(target)
    const source=options.includes(draft.source)?draft.source:options.includes(prop)?prop:options[0]
    const v=!!axesFor(source),out=!!axesFor(prop)
    const axis=v?(draft.axis==='z'&&channelsFor(target,source).length===2?'x':draft.axis||(out?'':'x')):''
    const dest=out&&(!v||axis)?(draft.dest==='z'&&channelsFor(l,prop).length===2?'x':draft.dest||'x'):''
    return {target,options,v,out,config:{...{delay:0,gain:1,add:0},...draft,source,id:target.id,axis,dest}}
  }
  const {target,options,v,out,config}=settings(link||spec)
  const connected=link&&config.id===link.id&&config.source===link.source
  const edit=(changes,group='')=>{
    const value=settings({...config,...changes}).config
    specify(value)
    if(connected)write(makeLink(value),group)
  }
  return <div className="expConnector">
    <Row title="跟随图层"><Drop tip="表达式来源图层" value={config.id} options={layers.map(a=>[a.id,(s.p.layers.indexOf(a)+1)+'  '+a.name])} onChange={id=>edit({id,source:'',axis:'',dest:''})}/></Row>
    <Row title="来源属性"><Drop tip="表达式来源属性" value={config.source} options={options.map(k=>[k,propName(target,k)])} onChange={source=>edit({source,axis:'',dest:''})}/></Row>
    {(v||out)&&<Row title="分量">
      {v&&<Drop tip="来源分量" options={[...(out?[['','全部轴']]:[]),...axisList.slice(0,channelsFor(target,config.source).length)]} value={config.axis} onChange={axis=>edit({axis})}/>}
      {out&&config.dest&&<Drop tip="写入分量" options={axisList.slice(0,channelsFor(l,prop).length).map(([k,v])=>[k,'写入 '+v])} value={config.dest} onChange={dest=>edit({dest})}/>}
    </Row>}
    {[['delay','延迟',0,-120,120,1,'帧'],['gain','倍率',1,-5,5,.01,'×'],['add','偏移',0,-2000,2000,1]].map(row=><Param key={row[0]} row={row} value={config[row[0]]} onChange={(n,k)=>edit({[k]:n},'connector'+k)}/>)}
    {connected?<small>已关联 · 调节参数会实时更新，延迟可设为负数</small>:<Button icon={Link2} kind="soft" onClick={()=>write(makeLink(config))}>建立关联</Button>}
  </div>
}

const quick=[
  ['原值','value'],['秒','time'],['节拍','beat'],['第一个键','key(1).value'],['邻近键','nearestKey(time).time'],['延迟','valueAtTime(time - framesToTime(5))'],['速度','velocityAtTime(time)'],['平滑','smooth(0.2, 7)'],['映射','linear(t, 0, 1, 0, 100)'],['缓动','ease(t, 0, 1, 0, 100)'],['随机','random(0, 100)'],['限制','clamp(value, 0, 100)']
]
function Editor({code,write,box,save}){
  const [head,setHead]=useState(0),[focus,focused]=useState(false)
  const prefix=code.slice(0,head).match(/[a-zA-Z_$][a-zA-Z0-9_$]*$/)?.[0]||''
  const suggest=focus&&prefix?[...functions,...variables].filter(k=>k.toLowerCase().startsWith(prefix.toLowerCase())&&k!==prefix).slice(0,4):[]
  function insert(text,replace=false,inside=false){
    const el=box.current,start=el.selectionStart-(replace?prefix.length:0),end=el.selectionEnd
    const next=code.slice(0,start)+text+code.slice(end)
    if(next.length>4000)return toast('表达式最多 4000 个字符')
    write(next,'exprEdit')
    requestAnimationFrame(()=>{el.focus();const n=start+text.length-(inside?1:0);el.setSelectionRange(n,n);setHead(n)})
  }
  const complete=k=>insert(k+(functions.includes(k)?'()':''),true,functions.includes(k))
  return <>
    <textarea ref={box} className="exprCode" autoCapitalize="off" autoCorrect="off" aria-label="属性表达式" placeholder={'amp = 20\nwiggle(3, amp)'} rows={5} maxLength={4000} spellCheck={false} value={code} onChange={e=>{setHead(e.target.selectionStart);write(e.target.value,'exprEdit')}} onSelect={e=>setHead(e.target.selectionStart)} onFocus={()=>focused(true)} onBlur={()=>{focused(false);breakGroup()}} onKeyDown={e=>{
      if(e.key==='Tab'&&!e.shiftKey&&suggest.length){e.preventDefault();complete(suggest[0])}
    }}/>
    {suggest.length>0&&<div className="expSuggest">{suggest.map(k=><button key={k} onMouseDown={e=>e.preventDefault()} onClick={()=>complete(k)}>{k}{functions.includes(k)?'()':''}</button>)}</div>}
    <div className="expTools">
      <details><summary>插入函数 <ChevronDown size={12}/></summary><div>{quick.map(([k,text])=><button type="button" key={k} title={text} onClick={()=>insert(text)}>{k}</button>)}</div></details>
      <Button icon={Bookmark} size={13} kind="soft" disabled={!code.trim()} onClick={save}>存为预设</Button>
    </div>
    <small>输入函数名后按 Tab 补全。最后一行是输出值，时间单位为秒。</small>
  </>
}

function Trace({data,frame}){
  const {start,end,paths}=data
  const [axis,set]=useState(-1)
  const x=300*clamp((frame-start)/Math.max(1,end-start),0,1)
  return <div className="expTrace">
    <svg viewBox="0 0 300 50" preserveAspectRatio="none" tabIndex={0} role="slider" aria-label="表达式曲线定位" aria-valuemin={start} aria-valuemax={end} aria-valuenow={clamp(frame,start,end)}
      onKeyDown={e=>{if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();e.stopPropagation();seek(clamp(frame+(e.key==='ArrowRight'?1:-1),start,end))}}}
      onPointerDown={e=>{
        const b=e.currentTarget.getBoundingClientRect()
        const scrub=mx=>seek(Math.round(start+clamp((mx-b.left)/b.width,0,1)*(end-start)))
        scrub(e.clientX);drag(e,(_,y,ev)=>scrub(ev.clientX))
      }}>
      <path d="M0 25 H300 M75 0 V50 M150 0 V50 M225 0 V50" className="expGrid"/>
      {paths.map(({k,points})=><polyline className={'expPath expAxis'+(paths.length===1?3:k)} key={k} vectorEffect="non-scaling-stroke" opacity={axis<0||axis===k?1:.08} points={points}/>)}
      <line x1={x} x2={x} y1="0" y2="50" stroke="var(--text)" opacity=".75"/>
    </svg>
    <div><span>{start} f</span>{paths.length>1&&paths.map(({k,lo,hi})=><button key={k} className={'expAxis'+k} aria-pressed={axis===k} title={round(lo,2)+' ～ '+round(hi,2)+' · 单击独显'} onClick={()=>set(k===axis?-1:k)}>{'XYZ'[k]}</button>)}<span>{end} f</span></div>
  </div>
}

export function ExpressionPanel({s,l,targetsFor,targets,prop,propName,deck}){
  const code=l.expr?.[prop]||'',disabled=!!l.exprDisabled?.[prop]
  const recipe=readRecipe(code,prop),link=readConnector(code)
  const [tab,view]=useState(link?'关联':recipe||!code?'预设':'代码')
  const [group,choose]=useState(recipe?.group||'运动'),[saved,remember]=useState(load)
  const [saving,save]=useState(false),[label,name]=useState('')
  const box=useRef(null)
  const active=Object.keys(l.expr||{}).filter(k=>l.expr[k])
  const current=validateExpression(code,prop,l,s.frame,s.p)
  const trace=useMemo(()=>code?sparkData(l,prop,s.p):null,[l,prop,s.p,code])
  const error=current.ok?trace?.error:current
  const needs=/(?:elastic|bounce|loopOut|loopIn)\s*\(/.test(code)&&(l.k[prop]?.length||0)<2
  const write=(text,group='')=>{
    setExpression(prop,text,group)
    if(!get().expanded[l.id])patch({expanded:{...get().expanded,[l.id]:true}})
  }
  function store(list){
    try{localStorage.setItem(memorize,JSON.stringify(list));remember(list);return true}
    catch{toast('无法保存个人预设，请检查可用空间');return false}
  }
  function stash(){
    const n=label.trim()
    if(!n||!code||error)return
    if(saved.some(a=>a.name===n))return toast('预设名称已经存在')
    if(store([{name:n,code,vector:!!axesFor(prop)},...saved])){name('');save(false);view('预设');choose('我的');toast('已存入个人表达式预设')}
  }
  function bake(){
    try{
      if(update((target,p)=>bakeExpression(p,target,prop),'',{expanded:{...s.expanded,[l.id]:true},keySel:null,keySelection:[]}))toast('已将表达式转换为逐帧关键帧')
      else toast('当前属性无法烘焙，请检查图层区间和锁定状态')
    }catch(e){toast(e.message)}
  }
  return <Section name="表达式" right={<div className="flex tight">{deck&&<Button icon={deck.expanded?Minimize2:Maximize2} size={13} tip={deck.expanded?'还原工作面板分栏':'展开表达式面板'} onClick={deck.toggle}/>}{code&&<Switch label="启用表达式" checked={!disabled} disabled={l.locked} onChange={on=>update(t=>{t.exprDisabled??={};if(on)delete t.exprDisabled[prop];else t.exprDisabled[prop]=true})}/>}</div>}>
    <div className="expPanel">
      <Row title="目标属性"><Drop tip="表达式属性" value={prop} options={targets.map(k=>[k,(l.expr?.[k]?'ƒ  ':'')+propName(l,k)])} onChange={exprProp=>patch({exprProp})}/></Row>
      {active.length>1&&<div className="exprPills">{active.map(k=><button key={k} className={'exprPill'+(k===prop?' on':'')} onClick={()=>patch({exprProp:k})}>{l.exprDisabled?.[k]?'○':'ƒ'} {propName(l,k)}</button>)}</div>}
      <div className="expNav">{tabs.map(([label,I])=><button key={label} aria-pressed={label===tab} onClick={()=>{view(label);save(false)}}><I size={13}/>{label}</button>)}</div>
      {tab==='预设'&&<>
        <div className="expCategories">{[...recipeGroups,...(saved.length?['我的']:[])].map(k=><button key={k} aria-pressed={group===k} onClick={()=>choose(k)}>{k}</button>)}</div>
        {group==='我的'?saved.map((a,i)=><div className="expSaved" key={i}><Button kind="soft" disabled={a.vector!==!!axesFor(prop)} title={a.vector?'适用于 XYZ 属性':'适用于单值属性'} onClick={()=>write(a.code)}>{literal(a.name)}</Button><Button icon={Trash2} tip={'删除个人预设 '+a.name} onClick={()=>{if(store(saved.filter(b=>a!==b))&&saved.length===1)choose('运动')}}/></div>):
        <div className="expChoices">{motionRecipes.filter(a=>a.group===group).map(a=><button key={a.id} title={a.desc} aria-pressed={a.id===recipe?.id} onClick={()=>write(writeRecipe(a,prop))}>{a.name}</button>)}</div>}
        {recipe&&<div className="expSetup">
          <div><strong>{recipe.name}</strong><span>{recipe.desc}</span><Button icon={RotateCcw} size={13} tip="重置预设参数" onClick={()=>write(writeRecipe(recipe,prop))}/></div>
          {recipe.params.map(row=><Param row={row} key={row[0]} value={recipe.values[row[0]]} onChange={(n,k)=>write(writeRecipe(recipe,prop,{...recipe.values,[k]:n}),'exp'+prop+k)}/>)}
        </div>}
      </>}
      {tab==='关联'&&<Connector {...{s,l,prop,targetsFor,propName,write,link}}/>}
      {tab==='代码'&&<Editor {...{box,code,write}} save={()=>save(!saving)}/>}
      {saving&&<div className="expSaved"><input autoFocus value={label} onChange={e=>name(e.target.value)} maxLength={36} placeholder="预设名称" aria-label="表达式预设名称" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)stash()}}/><Button kind="soft" onClick={stash} disabled={!label.trim()||!!error}>保存</Button></div>}
      {needs&&<div className="exprKeyTip"><span>至少两个关键帧才会产生变化</span><Button size={12} icon={Diamond} kind="soft" disabled={!!l.k[prop]?.some(k=>k.f===s.frame)} onClick={()=>toggle(prop)}>打帧</Button></div>}
      {code&&<>
        {error?<button className="expError" onClick={()=>{
          if(current.ok)seek(trace.frame)
          view('代码');requestAnimationFrame(()=>{box.current?.focus();box.current?.setSelectionRange(error.at,Math.min(code.length,error.at+1))})
        }}><TriangleAlert size={14}/><span>{current.ok?'第 '+trace.frame+' 帧 · ':''}第 {error.line} 行 第 {error.column} 列 · {error.error}</span></button>:<>
          <div className="expNow"><span>{disabled?'已停用 · 试算':'当前值'}</span><b>{formatValue(visibleValue(l,prop,current.value))}</b></div>
          {trace?.paths&&<Trace data={trace} frame={s.frame}/>}
        </>}
        <div className="two"><Button kind="soft" disabled={!!error||disabled||l.locked} title="将图层有效区间内的表达式写入关键帧，并移除代码" onClick={bake}>烘焙关键帧</Button>
          <Button kind="soft" disabled={l.locked} onClick={()=>{write('');save(false)}}>清除表达式</Button>
        </div>
      </>}
      {!code&&tab==='预设'&&<small>点选预设就能调参数。Alt + 单击属性菱形可直接编辑表达式。</small>}
    </div>
  </Section>
}

