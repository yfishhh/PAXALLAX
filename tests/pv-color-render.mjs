import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
const {page,url,close,errors}=await launch()
try{
  await page.goto(url+'/tests/render.html')
  const metrics=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs'),{layer,empty}=await import('/src/project.mjs')
    const {cleanGrade}=await import('/src/grade.mjs'),{parseCube}=await import('/src/grade-lut.mjs')
    const w=128,h=80,card=document.createElement('canvas')
    card.width=w;card.height=h
    const b=card.getContext('2d')
    for(let j=0;j<8;j++)for(let i=0;i<16;i++){
      b.fillStyle='hsla('+i*22.5+','+(j===1?0:55+i%3*12)+'%,'+(12+j*11)+'%,'+(j===0?i/15:1)+')'
      b.fillRect(i*8,j*10,8,10)
    }
    const p={...empty(),width:w,height:h},adj=layer(p,'adjust'),src=layer(p,'image',0,{asset:'a',w,h})
    p.layers=[adj,src]
    const r=new Renderer(document.querySelector('canvas'),()=>card)
    function draw(g=null,show=false){
      adj.grade=g?cleanGrade(g):null
      r.render(p,0,{transparent:true,gradeKey:show?adj.id:null})
      const frame=new Uint8Array(w*h*4)
      r.read(frame)
      return frame
    }
    function delta(a,b,alpha=false){
      let total=0,count=0,peak=0
      for(let i=0;i<a.length;i++)if((i%4===3)===alpha){
        const d=Math.abs(a[i]-b[i])
        total+=d;peak=Math.max(peak,d);count++
      }
      return {mean:total/count,peak}
    }
    function pixel(img,x,y){return img[4*(y*w+x)]}
    const base=draw()
    const value={mapMid:55,mapLuma:28,mapMix:61,mapColors:['#231535','#ce517c','#fdefd4'],
      channels:[[95,18,-8,4],[5,98,8,-5],[0,-4,110,4]],keepLuma:true,
      relations:[[[0,.54],[.3,.47],[.7,.53],[1,.54]],[[0,.4],[1,.4]],[[0,.51],[1,.51]],[[0,.38],[1,.65]],[[0,.56],[1,.48]]]}
    const graded=draw(value)
    const cube=g=>r.gradePass().bake(r,cleanGrade(g),100)
    const saved=cube(value),again=draw({lut:parseCube(saved)})
    const window={windowMode:'ellipse',winX:25,winY:35,winW:36,winH:50,winSoft:0}
    const area=draw({...value,...window}),sel=draw(window,true)
    const box=draw({...window,windowMode:'box'},true),inv=draw({...window,invertWindow:true},true)
    const linear=draw({...window,windowMode:'linear'},true)
    const turn=draw({...window,windowMode:'linear',winTurn:90},true)
    let outside=0,inside=0,edges=0,maxError=0,maxInverse=0,outsidePeak=0
    for(let off=0;off<sel.length;off+=4){
      maxInverse=Math.max(maxInverse,Math.abs(sel[off]+inv[off]-base[off+3]))
      if(base[off+3]!==255)continue
      if(sel[off]===0){
        outside++
        for(let c=0;c<3;c++)outsidePeak=Math.max(outsidePeak,Math.abs(base[off+c]-area[off+c]))
      }
      else if(sel[off]===255)inside++
      else edges++
      for(let c=0;c<3;c++){
        const amount=sel[off]/255
        maxError=Math.max(maxError,Math.abs(base[off+c]*(1-amount)+graded[off+c]*amount-area[off+c]))
      }
    }
    const hue={isolate:true,keyHue:0,keyWidth:24,keySoft:40}
    const key=draw(hue,true),both=draw({...window,...hue},true)
    let intersectError=0,overlap=0
    for(let o=0;o<sel.length;o+=4)if(base[o+3]===255){
      if(both[o])overlap++
      intersectError=Math.max(intersectError,Math.abs(both[o]-sel[o]*key[o]/255))
    }
    const excluded=cube({...value,...window,halation:83,grain:46,diffusion:40,bloom:52,vignette:42})===saved
    const halo=draw({halation:82,halationHue:20,threshold:68,radius:10})
    const cool=draw({halation:82,halationHue:236,threshold:68,radius:10})
    const result={outside,outsidePeak,inside,edges,maxError,maxInverse,intersectError,overlap,excluded,
      ellipse:[pixel(sel,32,28),pixel(sel,51,44),pixel(box,51,44)],
      linear:[pixel(linear,6,28),pixel(linear,32,28),pixel(linear,60,28)],
      rotated:[pixel(turn,32,11),pixel(turn,32,28),pixel(turn,32,51)],
      roundTrip:delta(graded,again),alpha:Math.max(...[graded,again,area,halo,cool].map(a=>delta(a,base,true).peak)),
      spill:delta(halo,cool),strength:delta(base,graded)}
    r.dispose()
    return result
  })
  console.log(metrics)
  const m=metrics
  assert.deepEqual(m.ellipse,[255,0,255])
  // A rotated ramp retains the same length in pixels on a non-square frame.
  for(const [ramp,distances] of [[m.linear,[-25.5,.5,28.5]],[m.rotated,[-16.5,.5,23.5]]]){
    for(const [i,d] of distances.entries()){
      const expected=255*Math.min(1,Math.max(0,.5+d/(128*.36)))
      assert.ok(Math.abs(ramp[i]-expected)<1)
    }
  }
  assert.equal(m.outsidePeak,0)
  assert.ok(m.outside>5000&&m.inside>1000&&m.edges>20&&m.maxError<2&&m.maxInverse<=1)
  assert.ok(m.intersectError<=1&&m.overlap>0&&m.overlap<m.inside)
  assert.ok(m.roundTrip.mean<1.2&&m.excluded&&m.strength.mean>8&&m.alpha===0&&m.spill.mean>.4)
  assert.deepEqual(errors,[])
  console.log('PASS local grade shapes, drag coordinates, qualifier intersection, alpha, halo, mixer and curve cube round trip')
}finally{await close()}
