import React,{useLayoutEffect,useRef,useState} from 'react'
import {specs} from './catalog.mjs'

// Rows have different numbers of fields and custom editors. Exact measured
// heights replace initial estimates when a row scrolls into view. A row in
// active use stays mounted, even during large jumps with the scrollbar.
function estimate(fx){
  const [,,parameters,colors,hint]=specs[fx.type]
  const fields=parameters.length+(colors?.length||0)
  return 48+fields*33+(hint?54:0)
}
export function EffectWindow({items,row}){
  const box=useRef(null),sizes=useRef(new Map()),closed=useRef(new Set())
  const [view,update]=useState({start:0,end:6,revision:0})
  const size=i=>sizes.current.get(items[i].id)??(closed.current.has(items[i].id)?48:estimate(items[i]))
  useLayoutEffect(()=>{
    const wrapper=box.current,scroller=wrapper.closest('.inspectorScroll')
    let scheduled=0
    function measure(){
      if(!scroller.clientHeight)return
      let changed=false
      for(const child of wrapper.children){
        const id=child.dataset.effectRow
        if(!id)continue
        const height=child.getBoundingClientRect().height
        if(height>0&&sizes.current.get(id)!==height){
          sizes.current.set(id,height)
          changed=true
        }
      }
      const offset=scroller.getBoundingClientRect().top-wrapper.getBoundingClientRect().top
      const lo=offset-255,hi=offset+scroller.clientHeight+320
      let start=0,end=0,y=0
      while(start<items.length&&y+size(start)<lo)y+=size(start++)
      end=start
      while(end<items.length&&y<hi)y+=size(end++)
      // Keep a neighbour for keyboard traversal when the list is offscreen.
      start=Math.max(0,start-1)
      end=Math.min(items.length,end+1)
      update(old=>old.start===start&&old.end===end&&!changed?old:{start,end,revision:old.revision+1})
    }
    function refresh(){
      if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;measure()})
    }
    const resize=new ResizeObserver(refresh)
    resize.observe(wrapper);resize.observe(scroller)
    scroller.addEventListener('scroll',measure,{passive:true})
    wrapper.addEventListener('focusout',refresh)
    measure()
    return ()=>{
      if(scheduled)cancelAnimationFrame(scheduled)
      scroller.removeEventListener('scroll',measure)
      wrapper.removeEventListener('focusout',refresh)
      resize.disconnect()
    }
  },[items])
  const elements=[]
  const focus=document.activeElement?.closest('[data-effect-row]')?.dataset.effectRow
  const pinned=focus?items.findIndex(x=>x.id===focus):-1
  let space=0
  const padding=key=>{
    if(!space)return
    elements.push(<div key={'gap:'+key} aria-hidden="true" style={{height:space,overflowAnchor:'none'}}/>)
    space=0
  }
  for(let i=0;i<items.length;i++){
    if((i<view.start||i>=view.end)&&i!==pinned){space+=size(i);continue}
    const fx=items[i]
    padding(i)
    const onToggle=open=>{
      if(open)closed.current.delete(fx.id)
      else closed.current.add(fx.id)
      sizes.current.delete(fx.id)
    }
    elements.push(<div key={fx.id} data-effect-row={fx.id} role="listitem" aria-posinset={i+1} aria-setsize={items.length}>
      {row(fx,i,{initial:!closed.current.has(fx.id),onToggle})}
    </div>)
  }
  padding(items.length)
  return <div ref={box} role="list" className="effectWindow">{elements}</div>
}
