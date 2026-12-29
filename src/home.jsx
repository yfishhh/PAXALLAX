import {QueueIndicator} from './queue-panel.jsx'
import {prepareLabels} from './workspace-layout.mjs'
import {prepareSurface} from './display-surface.mjs'
import {commandLabel} from './keymap.mjs'
import React from 'react'
import {Plus,FolderOpen,RotateCcw,Keyboard,Palette,FileVideo,X,History,FolderInput,ArrowUpRight} from 'lucide-react'
import {Button,TemplateIcon} from './ui.jsx'
import {modal,openFile,recentFile,recover} from './state.mjs'

const RULER_MARKS=[0,30,60,90]

function ParallaxDiagram(){
  return <svg className="homeDiagram optics" viewBox="0 0 720 530" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="homeSilver" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" style={{stopColor:'var(--oo-silver-1)'}}/>
        <stop offset="58%" style={{stopColor:'var(--oo-silver-2)'}}/>
        <stop offset="100%" style={{stopColor:'var(--oo-silver-3)'}}/>
      </linearGradient>
    </defs>
    <g className="homeRings" transform="rotate(-21 360 265)">
      <circle cx="360" cy="265" r="224" className="homeAccentRing"/>
      {Array.from({length:87},(_,i)=>{
        const a=i/86,cx=184+a*352,r=160+46*Math.cos(a*Math.PI*2),ang=43*Math.sin(a*Math.PI)-18
        return <ellipse key={i} cx={cx.toFixed(2)} cy="265" rx={(r*(.48+.24*a)).toFixed(2)} ry={(r).toFixed(2)}
          transform={'rotate('+ang.toFixed(2)+' '+cx.toFixed(2)+' 265)'}
          stroke="url(#homeSilver)" strokeWidth={i===0||i===43?1.8:1}
          opacity={(.69+.2*Math.cos(a*Math.PI)**2).toFixed(3)}/>
      })}
      <g transform="translate(360 265)">
        <circle r="10" className="homeFocusHalo"/>
        <circle r="5" className="homeFocusDot"/>
      </g>
    </g>
  </svg>
}

function CalibrationRuler(){
  return <div className="homeRuler" aria-hidden="true">
    {RULER_MARKS.map((n,i)=><div className="homeRulerGroup" key={n}>
      <span className="homeRulerMark"><b>{n}</b><i/></span>
      {i<RULER_MARKS.length-1&&<span className="homeRulerTicks"><i/><i/><i/></span>}
    </div>)}
  </div>
}

const HomeArt=React.memo(ParallaxDiagram)

function usePlateMotion(){
  const ref=React.useRef(null)
  React.useEffect(()=>{
    const cover=ref.current,diagram=cover.querySelector('.homeDiagram')
    const reduce=matchMedia('(prefers-reduced-motion: reduce)')
    let raf=0,bounds,x=0,y=0
    const draw=()=>{
      raf=0
      bounds??=cover.getBoundingClientRect()
      const nx=(x-bounds.left)*2/Math.max(1,bounds.width)-1
      const ny=(y-bounds.top)*2/Math.max(1,bounds.height)-1
      // Only the diagram moves. Updating inherited properties on the plate
      // would restyle every ring, label and tick for every pointer packet.
      diagram.style.translate=(nx*9).toFixed(2)+'px '+(ny*6).toFixed(2)+'px'
      diagram.style.rotate=(nx*3.5).toFixed(2)+'deg'
    }
    const move=e=>{
      if(reduce.matches)return
      x=e.clientX;y=e.clientY
      if(!raf)raf=requestAnimationFrame(draw)
    }
    const reset=()=>{
      cancelAnimationFrame(raf);raf=0;bounds=null
      diagram.style.translate=diagram.style.rotate=''
    }
    cover.addEventListener('pointermove',move)
    cover.addEventListener('pointerleave',reset)
    window.addEventListener('resize',reset)
    window.addEventListener('scroll',reset,true)
    reduce.addEventListener('change',reset)
    return ()=>{
      cancelAnimationFrame(raf)
      cover.removeEventListener('pointermove',move)
      cover.removeEventListener('pointerleave',reset)
      window.removeEventListener('resize',reset)
      window.removeEventListener('scroll',reset,true)
      reduce.removeEventListener('change',reset)
    }
  },[])
  return ref
}

export function Home({s}){
  const plate=usePlateMotion()
  React.useEffect(()=>{
    if(s.loading)return
    let work,observer,cancelLabels
    const start=()=>{
      observer?.disconnect()
      work=requestIdleCallback(prepareSurface)
      cancelLabels=prepareLabels()
    }
    if(performance.getEntriesByName('first-contentful-paint').length)start()
    else{
      // Let the compositor start and put the actual home screen on screen
      // before requesting the WebGL device from the same GPU process.
      observer=new PerformanceObserver(entries=>{
        if(entries.getEntriesByName('first-contentful-paint').length)start()
      })
      observer.observe({type:'paint',buffered:true})
    }
    return ()=>{observer?.disconnect();cancelIdleCallback(work);cancelLabels?.()}
  },[s.loading])
  const [version,choose]=React.useState('')
  const versions=s.rescues||[],rescue=versions.find(x=>x.id===version)||versions[0]
  const dates=React.useMemo(()=>versions.length>0?new Intl.DateTimeFormat(s.uiLanguage,{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):null,[s.uiLanguage,versions.length>0])
  const stamp=time=>{const date=new Date(time);return Number.isFinite(+date)?dates.format(date):''}
  return <main className="startPage">
    <header className="homeMast">
      <div className="homeBrand"><TemplateIcon size={24}/><b>PAXALLAX3.2</b></div>
      <div className="homeMastActions">
        <span className="homeVersion">STUDIO</span>
        <div className="homeMastButtons">
          <QueueIndicator home/>
          <Button className="homeTextBtn" icon={Palette} size={14} tip="偏好设置 (Ctrl+,)" onClick={()=>modal('prefs')}>偏好设置</Button>
          <Button className="homeTextBtn" icon={Keyboard} size={14} tip="快捷键 (?)" onClick={()=>modal('help')}>快捷键</Button>
        </div>
      </div>
    </header>
    <div className="homeBody">
      <section className="homePlate" ref={plate}>
        <div className="homeAtmos" aria-hidden="true">
          <i className="homeHalation"/><i className="homeHalationSilver"/><i className="homeHalationCore"/>
          <i className="homeArc a1"/><i className="homeArc a2"/><i className="homeArc a3"/>
          <i className="homeCross tl"/><i className="homeCross tr"/><i className="homeCross bl"/><i className="homeCross br"/>
        </div>
        <div className="homeHero">
          <HomeArt/>
          <CalibrationRuler/>
        </div>
        <div className="homeWord">
          <h1>PAXALLAX3.2</h1>
          <p>手绘与抠图 · 骨骼动画 · 三维合成</p>
        </div>
      </section>
      <section className="homeBay">
        <div className="homeBayArcs" aria-hidden="true"><i/><i/></div>
        <div className="homeFiles">
          <i className="homeTick tr" aria-hidden="true"/><i className="homeTick bl" aria-hidden="true"/>
          <div className="homeFilesHead">
            <h2>项目</h2>
            <div className="homeDots" aria-hidden="true"><i/><i/><i/><i/></div>
          </div>
          <div className="homeButtons">
            <Button kind="solid" icon={Plus} size={18} onClick={()=>modal('new')} disabled={s.loading} title={commandLabel('new')}>新建项目</Button>
            <Button kind="soft" icon={FolderOpen} size={18} onClick={()=>openFile()} disabled={s.loading} title={commandLabel('open')}>{s.readingProject?<span role="status">读取工程…</span>:'打开项目'}</Button>
          </div>
          {rescue&&<section className="rescuePanel" aria-label="恢复副本">
            <RotateCcw size={18}/><div>
              <strong>应急恢复副本</strong>
              {versions.length>1?<select value={rescue.id} aria-label="选择恢复版本" onChange={e=>choose(e.target.value)}>
                {versions.map(x=><option translate="no" value={x.id} key={x.id}>{stamp(x.time)}　{x.title}</option>)}
              </select>:<span translate="no" title={rescue.title}>{stamp(rescue.time)}　{rescue.title}</span>}
            </div>
            <Button kind="soft" tip="恢复这个版本并另存" disabled={s.loading} onClick={()=>recover(rescue.id)}>恢复副本</Button>
          </section>}
          <div className="homeRule" aria-hidden="true"/>
          <div className="recentTitle">
            <History size={15}/><h3>最近项目</h3>
            <div className="spacer"/>
            {s.hasBackup&&<Button className="homeRecover" icon={RotateCcw} size={13} tip="恢复自动草稿" onClick={()=>recover()}>恢复自动草稿</Button>}
            <span className="recentCount">{String(s.recent.length).padStart(2,'0')}</span>
          </div>
          <section className="recentFiles">
            {s.recent.map(path=><div className="recentRow" key={path}>
              <button translate="no" onClick={()=>recentFile(path)} title={path}>
                <span className="docIcon"><FileVideo size={17}/></span>
                <span><strong translate="no">{path.split(/[\\/]/).at(-1).replace(/\.pvx$/i,'')}</strong><small translate="no">{path}</small></span>
                <ArrowUpRight size={15}/>
              </button>
              <Button icon={X} size={14} tip="从最近项目中移除记录，保留本地文件" onClick={()=>recentFile(path,true)}/>
            </div>)}
            {!s.recent.length&&<div className="recentEmpty">
              <span className="recentEmptyIcon"><FolderInput size={20}/></span>
              <div>
                <b>{s.loading&&!s.readingProject?'正在启动…':'还没有打开过项目'}</b>
                <p>新建项目，或把 .pvx 工程文件拖到这里打开</p>
              </div>
            </div>}
          </section>
        </div>
      </section>
    </div>
  </main>
}
