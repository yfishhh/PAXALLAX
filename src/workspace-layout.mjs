import {tr} from './locale/i18n.mjs'

// The first labels in a new WebView can trigger synchronous font fallback
// and text shaping for every UI size. Resolve a few styles at a time while
// the home screen is idle, using the same UI and numeric faces as the panels.
// No project, media, canvas or additional font file is opened here.
const sizes=[
  ['--ui',400,[11,11.5,12,12.5,13]],['--ui',500,[10.5,11,11.5,12,12.5,13]],
  ['--ui',600,[11,11.5,12,12.5,13]],['--ui',650,[11,12.5]],['--ui',550,[13]],
  ['--digits',400,[10,11,11.5,12,12.5,14]],['--digits',500,[10,11]],['--digits',600,[11,16]],['--digits',650,[16]]
]
const metrics=sizes.flatMap(([family,weight,points])=>points.map(n=>[family,weight,n]))
let resolved=0
export function prepareLabels(){
  if(resolved>=metrics.length||document.hidden||typeof requestIdleCallback!=='function')return
  let task,tick,cancelled=false
  const probe=document.createElement('div')
  probe.inert=true
  probe.setAttribute('aria-hidden','true')
  probe.style.cssText='position:fixed;top:0;left:0;width:360px;height:1px;overflow:hidden;contain:strict;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  function release(){
    cancelled=true
    cancelIdleCallback(task)
    cancelAnimationFrame(tick)
    probe.remove()
  }
  const measure=deadline=>{
    if(cancelled)return
    if(resolved>=metrics.length||document.hidden||document.querySelector('#composition')){release();return}
    if(deadline.timeRemaining()>=2&&!navigator.scheduling?.isInputPending?.()){
      const step=metrics[resolved][0]==='--digits'?1:2
      const until=Math.min(resolved+step,metrics.length)
      const fragment=document.createDocumentFragment()
      for(;resolved<until;resolved++){
        const [family,weight,pixels]=metrics[resolved]
        const span=document.createElement('span')
        span.style.cssText='display:inline-block;white-space:nowrap;font:'+weight+' '+pixels+'px var('+family+')'
        span.textContent=(family==='--ui'?'Aa · ':'01 XY px × %° ')+tr('图层')
        fragment.appendChild(span)
      }
      // The normal next layout resolves these faces. Avoid a forced read.
      probe.replaceChildren(fragment)
    }
    tick=requestAnimationFrame(()=>{if(!cancelled)task=requestIdleCallback(measure)})
  }
  task=requestIdleCallback(measure)
  return release
}

// On first entry only, let the viewport, transport and time ruler paint
// before laying out the two scrolling control groups. Their grid cells
// already have their final dimensions. An interaction always takes priority.
let entered=false
export function enterWorkspace(shell){
  if(entered||!shell||!CSS.supports('content-visibility','hidden'))return
  entered=true
  shell.setAttribute('data-opening','')
  let task
  const fallback=setTimeout(finish,96)
  const tick=requestAnimationFrame(()=>{task=requestAnimationFrame(finish)})
  const signals=['keydown','pointermove','pointerdown','wheel','focusin']
  function finish(){
    clearTimeout(fallback);cancelAnimationFrame(task);cancelAnimationFrame(tick)
    shell.removeAttribute('data-opening')
    for(const type of signals)window.removeEventListener(type,finish,true)
  }
  for(const type of signals)window.addEventListener(type,finish,{capture:true,passive:true})
  return finish
}
