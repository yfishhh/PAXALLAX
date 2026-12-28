import React from 'react'
import {tr} from './locale/i18n.mjs'
import {get,patch,edit,pause,select,toast,setTrackMatte} from './state.mjs'
import {setParent,canParent,spatial,visual} from './project.mjs'
import {drag} from './ui.jsx'

function bind(id,parent){
  const s=get(),l=s.p.layers.find(a=>a.id===id)
  if(!l||l.locked||l.parent===parent)return
  if(!canParent(s.p,l,parent)){toast('无法绑定到自身、子级或非空间图层');return}
  edit(p=>setParent(p,p.layers.find(l=>l.id===id),parent,s.frame),'',{selected:id,keySel:null})
}
export function startPick(e,l,matte=false){
  if(e.button!==0||l.locked)return
  e.stopPropagation();e.preventDefault()
  pause()
  if(e.altKey){if(matte)setTrackMatte('');else bind(l.id,'');return}
  const anchor=e.currentTarget,scroll=anchor.closest('.tlScroll')||document.querySelector('.tlScroll')
  if(!scroll)return
  const range=scroll.getBoundingClientRect()
  const root=document.createElementNS('http://www.w3.org/2000/svg','svg')
  root.setAttribute('class','pickWire')
  const line=document.createElementNS(root.namespaceURI,'path'),circle=document.createElementNS(root.namespaceURI,'circle')
  line.setAttribute('fill','none');circle.setAttribute('r','4.2')
  root.append(line,circle)
  let hover,requested='',moved=false,raf,mouse
  function draw(){
    if(!mouse)return
    const {clientX:x,clientY:y}=mouse
    const spill=matte&&(x>range.right||x<range.left||y<range.top||y>range.bottom)?0:y<range.top+40?-1:y>range.bottom-8?1:0
    if(spill){scroll.scrollTop+=spill*9;raf=requestAnimationFrame(draw)}
    const box=anchor.getBoundingClientRect(),ax=box.left+box.width/2,ay=box.top+box.height/2
    const arc=Math.min(150,Math.hypot(x-ax,y-ay)*.55)
    line.setAttribute('d',`M ${ax} ${ay} C ${ax-arc} ${ay} ${x+arc} ${y} ${x} ${y}`)
    circle.setAttribute('cx',x);circle.setAttribute('cy',y)
    const target=document.elementFromPoint(x,y)?.closest('[data-parent-target]')
    if(target!==hover){
      hover?.classList.remove('parentTarget','invalidTarget')
      hover=target;requested=target?.dataset.parentTarget||''
      const allowed=requested&&(matte?l.id!==requested&&get().p.layers.some(a=>a.id===requested&&visual(a)):canParent(get().p,l,requested))
      target?.classList.add(allowed?'parentTarget':'invalidTarget')
      root.classList.toggle('bad',!!target&&!allowed)
    }
  }
  drag(e,(dx,dy,ev)=>{
    if(!moved&&Math.hypot(dx,dy)<3)return
    if(!moved){document.body.appendChild(root);moved=true;anchor.classList.add('pulling')}
    mouse=ev;cancelAnimationFrame(raf);draw()
  },ev=>{
    cancelAnimationFrame(raf);mouse=null
    hover?.classList.remove('parentTarget','invalidTarget');anchor.classList.remove('pulling')
    root.remove()
    if(ev.type!=='pointerup')return
    if(matte){
      if(moved&&requested)setTrackMatte(requested,undefined,ev.shiftKey)
      else if(!moved)document.querySelector('select[data-matte-source]')?.focus()
      return
    }
    if(moved&&requested)bind(l.id,requested)
    else if(!moved&&l.parent)select(l.parent)
    else if(!moved){select(l.id,{inspect:'属性'});document.querySelector('select[data-property="parent"]')?.focus()}
  },'crosshair')
}
export function PickWhip({l,p}){
  if(!spatial(l))return <i className="whipSpacer"/>
  const index=l.parent?p.layers.findIndex(a=>a.id===l.parent):-1
  const title=(index>=0?tr('父级')+' '+(index+1)+' '+p.layers[index].name+tr('，单击定位，Alt 单击解除。 '):'')+tr('拖动螺旋到目标图层设置父级')
  return <button className={'pickWhip '+(index>=0?'linked':'')} translate="no" aria-label={tr('设置父级')+' '+l.name} title={title}
    disabled={l.locked} onPointerDown={e=>startPick(e,l)} onClick={e=>{e.stopPropagation();if(!e.detail){select(l.id,{inspect:'属性'});requestAnimationFrame(()=>document.querySelector('select[data-property="parent"]')?.focus())}}}
    onContextMenu={e=>{e.preventDefault();e.stopPropagation();if(l.parent)bind(l.id,'')}}>
    <svg viewBox="0 0 18 18" width="16" height="16" fill="none">
      <path d="M9.4 9.2c0-1.7-2.5-1.7-2.5.4 0 2.9 4.8 3.3 5.2-.3.5-5.3-7.8-6.2-8.5-.4-.8 7.7 10.7 8.6 11.6.5.6-5.8-5.3-8.7-10-6.8L2 4" stroke="currentColor" style={{strokeWidth:1.48,strokeLinecap:'round'}}/>
    </svg>{index>=0&&<small>{index+1}</small>}
  </button>
}
