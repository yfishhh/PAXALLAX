import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
const {page,url,errors,close}=await launch()
try{
  await page.goto(url+'/tests/render.html')
  const result=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs'),{layer,empty,key}=await import('/src/project.mjs')
    const {neutralGrade,cleanGrade}=await import('/src/grade.mjs')
    const {parseCube}=await import('/src/grade-lut.mjs')
    const {gradePresets}=await import('/src/grade-presets.mjs')
    const w=96,h=48,p={...empty(),width:w,height:h,bg:'#777777'}
    const card=document.createElement('canvas')
    card.width=w;card.height=h
    const ctx=card.getContext('2d')
    for(let i=0;i<12;i++)for(let j=0;j<6;j++){
      ctx.fillStyle='hsla('+i*30+',70%,'+(10+j*13)+'%,'+(j?1:i/11)+')'
      ctx.fillRect(i*8,j*8,8,8)
    }
    const src=layer(p,'image',0,{asset:'a',w,h}),adj=layer(p,'adjust')
    p.layers=[adj,src]
    const r=new Renderer(document.querySelector('canvas'),()=>card)
    function read(frame=0){
      r.render(p,frame,{transparent:true})
      const b=new Uint8Array(w*h*4)
      r.read(b);return b
    }
    function diff(a,b,alpha=false){
      let err=0,count=0
      for(let i=0;i<a.length;i++)if((i%4===3)===alpha){err+=Math.abs(a[i]-b[i]);count++}
      return err/count
    }
    const base=read()
    // Forcing a linear RGB lookup must not apply the spare data channel
    // as opacity, including after a previous relation used alpha as data.
    adj.grade=cleanGrade({relations:{3:[[0,.2],[1,.74]]}})
    read()
    adj.grade=cleanGrade({curves:[[[0,0],[.5,.5],[1,1]]]})
    const linearTransfer=diff(base,read())
    if(linearTransfer>.15)throw Error('Linear RGB lookup changed the input '+linearTransfer)
    const g=adj.grade=neutralGrade()
    const neutral=diff(base,read())
    g.warmth=70;g.exposure=.3;g.saturation=23;g.bands[0]=[22,14,8]
    g.curves[0]=[[0,0],[.35,.28],[1,1]]
    const graded=read(),amount=diff(base,graded),alpha=diff(base,graded,true)
    g.enabled=false;const bypass=diff(base,read());g.enabled=true
    adj.gradeMix=0;const mix0=diff(base,read());adj.gradeMix=100
    const cube=r.gradePass().bake(r,g,100)
    const lut=parseCube(cube)
    adj.grade=cleanGrade({lut})
    const baked=diff(graded,read())
    const identity=r.gradePass().bake(r,neutralGrade(),100,5)
    adj.grade=cleanGrade({lut:parseCube(identity)})
    const identityCube=diff(base,read())
    const table=gradePresets.map(it=>{
      adj.grade=it.grade
      const b=read()
      return [it.name,diff(base,b),diff(base,b,true)]
    })
    adj.grade=neutralGrade()
    key(adj,'gradeMix',0,0);key(adj,'gradeMix',20,100)
    adj.grade.exposure=2
    const head=diff(base,read()),mid=diff(base,read(10)),full=diff(base,read(20))
    p.layers=[src]
    src.grade=g
    const onLayer=diff(graded,read())
    src.grade=cleanGrade({isolate:true,keyHue:0,keyWidth:15,exposure:-2})
    const img=read()
    const red=diff(base.slice(w*18*4,(w*18+8)*4),img.slice(w*18*4,(w*18+8)*4))
    const blue=diff(base.slice((w*18+64)*4,(w*18+72)*4),img.slice((w*18+64)*4,(w*18+72)*4))
    r.dispose()
    return {table,amount,alpha,neutral,bypass,mix0,baked,identityCube,head,mid,full,onLayer,red,blue}
  })
  const {table,...summary}=result
  console.log(summary)
  assert.ok(result.neutral<.01&&result.mix0===0&&result.bypass===0&&result.alpha===0&&result.amount>6)
  assert.ok(result.baked<2&&result.identityCube<.04)
  assert.ok(result.mid>result.head+5&&result.full>result.mid+5)
  assert.ok(result.onLayer<.1&&result.red>2&&result.blue===0)
  assert.ok(table.length>=24&&table.every(row=>row[1]>.2&&row[2]===0),JSON.stringify(table))
  assert.deepEqual(errors,[])
  console.log('All grades, neutral, amount animation, alpha, qualifier, curve and 33³ .cube round trip rendered')
}finally{await close()}
