import {tr} from './locale/i18n.mjs'
import React,{useState,useEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {Plus,Trash2,X,Camera,Bookmark} from 'lucide-react'
import {Button} from './ui.jsx'
import {arrangements,plansOf,snapshotPlan,openPlan,observerLens} from './view-plans.mjs'
import {get,addLayer,edit,patch,pause,toast} from './state.mjs'
function PlanSymbol({plan,small}){
  const {layout,active=0}=plan
  const [a,b]=plan.split||[.5,.5]
  const x=layout==='2h'||layout==='4'?Math.round(54*a):54
  const y=layout==='2v'||layout==='4'?Math.round(34*b):34
  const cells=[[0,0,x,y]]
  if(x<54)cells.push([x,0,54-x,y])
  if(y<34)cells.push([0,y,x,34-y])
  if(x<54&&y<34)cells.push([x,y,54-x,34-y])
  return <svg className="vpSymbol" viewBox="0 0 54 34" width={small?29:51} height={small?19:32} aria-hidden="true">
    {cells.map(([x,y,w,h],i)=><g key={i}>
      <rect x={x+1.3} y={y+1.3} width={Math.max(2,w-2.6)} height={Math.max(2,h-2.6)} rx="1.9" fill={i===active?'currentColor':'none'} stroke="currentColor" opacity={i===active?1:.58} strokeWidth="1.5"/>
      {plan.views[i]==='camera'&&<circle cx={x+w*.5} cy={y+h*.5} r={Math.min(w,h)*.16} fill={i===active?'var(--panel)':'currentColor'}/>}
    </g>)}
  </svg>
}
export function ViewPlans({s}){
  const [where,set]=useState(null),[name,rename]=useState('')
  const el=useRef(null),toggle=useRef(null)
  const plans=plansOf(s.p),camera=observerLens(s)
  useEffect(()=>{
    if(!where)return
    function hide(e){if(!el.current?.contains(e.target)&&!toggle.current?.contains(e.target))set(null)}
    function key(e){
      if(e.key==='Escape'){e.stopPropagation();e.preventDefault();set(null);toggle.current.querySelector('button')?.focus()}
    }
    const resize=()=>set(null)
    window.addEventListener('pointerdown',hide,true);window.addEventListener('keydown',key,true);window.addEventListener('resize',resize)
    return()=>{window.removeEventListener('pointerdown',hide,true);window.removeEventListener('keydown',key,true);window.removeEventListener('resize',resize)}
  },[where])
  function apply(plan){
    pause();patch(openPlan(get(),plan));set(null)
  }
  function save(){
    if(plans.length>=24)return
    const data=snapshotPlan(s,name)
    edit(p=>{p.viewPlans=[...plans,data]})
    rename('');toast('已记住「'+data.name+'」，保存工程后可再次调用')
  }
  return <div ref={toggle} className="vpAnchor">
    <Button tip="视口方案" icon={Bookmark} active={!!where} size={15} aria-expanded={!!where} onClick={e=>{
      const r=e.currentTarget.getBoundingClientRect()
      set(where?null:{top:r.bottom+7,left:Math.min(innerWidth-322,Math.max(8,r.left-144))})
    }}/>
    {where&&createPortal(<section ref={el} className="vpMenu" style={where} aria-label="视口方案管理">
      <header><strong>视口方案</strong><span>{plans.length} / 24</span><Button size={14} tip="收起视口方案" icon={X} onClick={()=>set(null)}/></header>
      <div className="vpModes">{arrangements.map(plan=><button key={plan.name} onClick={()=>apply(plan)}>
        <PlanSymbol plan={plan}/>{plan.name}
      </button>)}</div>
      <div className="vpSave">
        <input value={name} aria-label="视口方案名称" placeholder="当前分屏和视角" maxLength="32" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)save()}} onChange={e=>rename(e.target.value)}/>
        <Button icon={Plus} size={13} disabled={plans.length>=24} kind="soft" onClick={save}>记住</Button>
      </div>
      {!!plans.length&&<div className="vpSaved scroll">
        {plans.map((v,i)=><div key={i}><button onClick={()=>apply(v)}><PlanSymbol small plan={v}/><span translate="no">{v.name}</span></button>
          <Button tip={'删除方案「'+v.name+'」'} icon={Trash2} size={13} onClick={()=>edit(p=>{p.viewPlans=plans.filter((_,j)=>i!==j)})}/>
        </div>)}
      </div>}
      <footer>
        <Button kind="soft" icon={Camera} disabled={!camera} onClick={()=>{
          if(!camera)return
          addLayer('camera',{...camera,name:tr('取景 ')+(s.p.layers.filter(l=>l.type==='camera').length+1)})
          patch({view:'camera',zoom:1,pan:[0,0]});set(null)
        }}>从视角新建摄像机</Button>
        <p>{camera?'沿用当前视角的方向和焦距，从播放头启用新镜头。':'选中自定义透视视图后，可把当前取景转为新镜头。'}</p>
      </footer>
    </section>,document.body)}
  </div>
}
