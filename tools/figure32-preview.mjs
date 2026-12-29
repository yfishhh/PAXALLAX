// A silent two-up study for the README. Both sides use the same rendered
// frame. The left adds a diagram from the evaluated joints, never a keyframe
// interpolated by the recording script. Only the built-in test cutout is used.
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {runner} from '../tests/pv32.mjs'
import {drawDummy} from '../tests/figure32-fixture.mjs'

const dir='build/32/rig-frames/'
fs.mkdirSync(dir,{recursive:true})
await runner('rig-preview',async({page,url})=>{
  await page.goto(url+'/tests/render.html')
  const png=await page.evaluate(drawDummy)
  await page.evaluate(async png=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {layer,empty,sceneAt}=await import('/src/project.mjs')
    const t=await import('/src/figure.mjs')
    const {figureFit}=await import('/src/figure-fit.mjs')
    const src=new Image()
    src.src='data:image/png;base64,'+png
    await src.decode()
    const p={...empty(),width:900,height:900,frames:100,fps:24}
    const l=layer(p,'image',0,{w:900,h:900,asset:'demo'})
    p.layers=[l]
    let serial=1000
    t.installFigure(l,'full',figureFit(l,'full',src),()=>'pp'+serial++)
    for(const [name,f,d,intensity] of [['wave',0,44,64],['nod',0,32,75],['sway',0,44,39],['breath',0,96,58],['step',48,48,54]]){
      t.applyMotion(l,t.motionPlan(l,f,d,name,intensity))
    }
    const surface=document.createElement('canvas')
    const r=new Renderer(surface,()=>src)
    const c=document.createElement('canvas')
    c.width=960;c.height=430
    const g=c.getContext('2d')
    const line=(a,b,w,color)=>{
      g.strokeStyle=color;g.lineWidth=w;g.beginPath();g.moveTo(...a);g.lineTo(...b);g.stroke()
    }
    const text=(s,x,y,color='#b3b3b3')=>{
      g.fillStyle=color;g.font='bold 13px Consolas, monospace';g.fillText(s,x,y)
    }
    const point=([x,y])=>[240+x*.4,206+y*.4]
    const frames=[...new Set(Object.values(l.k).flatMap(rows=>rows.map(k=>k.f)))].sort((a,b)=>a-b)
    window.frameAt=f=>{
      const state=t.figureState(sceneAt(p,f).map.get(l.id))
      r.render(p,f,{width:900,height:900,transparent:true})
      g.fillStyle='#151515';g.fillRect(0,0,c.width,c.height)
      g.fillStyle='#1e1e1e';g.fillRect(480,0,480,388)
      line([480,0],[480,388],1,'#3b3b3b')
      g.save()
      g.globalAlpha=.6
      g.drawImage(surface,60,26,360,360)
      g.restore()
      g.drawImage(surface,540,26,360,360)
      text('01   /   RIG',20,26);text('02   /   RENDER',500,26)
      for(const [a,b] of t.figureEdges(state.rig)){
        const x=point(state.points[a]),y=point(state.points[b])
        line(x,y,4,'#131313');line(x,y,1.5,'white')
      }
      for(const [key,p] of Object.entries(state.points)){
        const [x,y]=point(p)
        g.save()
        g.translate(x,y)
        g.beginPath()
        if(key==='root'){g.rotate(Math.PI/4);g.rect(-5,-5,10,10)}
        else if(t.isEnd(key))g.roundRect(-6,-6,12,12,3)
        else g.arc(0,0,4.3,0,Math.PI*2)
        g.lineWidth=1.8;g.strokeStyle='#fff';g.fillStyle='#191919';g.fill();g.stroke()
        g.restore()
      }
      g.fillStyle='#101010';g.fillRect(0,388,960,42)
      text('F '+String(f).padStart(2,'0'),20,413,'#e8e8e8')
      text('24 FPS',894,413)
      line([87,409],[862,409],1,'#515151')
      for(const i of frames){
        g.save();g.translate(87+775*i/96,409);g.rotate(Math.PI/4)
        g.fillStyle=i<=f?'#eee':'#606060';g.fillRect(-2.7,-2.7,5.4,5.4);g.restore()
      }
      const x=87+775*f/96
      line([x,395],[x,423],1.7,'white')
      return c.toDataURL('image/png').split(',')[1]
    }
    window.disposeView=()=>r.dispose()
  },png)
  for(let f=0;f<96;f++){
    const data=await page.evaluate(f=>window.frameAt(f),f)
    fs.writeFileSync(dir+String(f).padStart(3,'0')+'.png',Buffer.from(data,'base64'))
  }
  await page.evaluate(()=>window.disposeView())
})

const ffmpeg=process.env.PAXALLAX_ENCODER_DIR?path.join(process.env.PAXALLAX_ENCODER_DIR,'ffmpeg.exe'):'ffmpeg'
execFileSync(ffmpeg,['-hide_banner','-v','error','-nostdin','-y','-framerate','24','-i',dir+'%03d.png',
  '-filter_complex','split[a][b];[a]palettegen=max_colors=96:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
  '-loop','0','docs/character-rig.gif'],{windowsHide:true})
console.log('Character rig preview',fs.statSync('docs/character-rig.gif').size)
