import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
const {page,url,close,errors}=await launch()
try{
  await page.goto(url+'/tests/render.html')
  const output=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {layer,empty,key,setParent}=await import('/src/project.mjs')
    const {nullParentPlan}=await import('/src/parent-null.mjs')
    const r=new Renderer(document.querySelector('canvas'),()=>null)
    const samples=[]
    for(const three of [false,true]){
      const p={...empty(),width:640,height:360,fps:30,frames:40,blurSamples:4}
      const old=layer(p,'null',0,{x:281,y:156,three:true,rx:12,ry:16,scale:94})
      const item=layer(p,'shape',2,{origin:0,end:34,x:310,y:139,w:240,h:141,ax:21,ay:31,rz:25,fill:'#44aaff',three,z:-50,motionBlur:true})
      const sub=layer(p,'shape',3,{origin:1,end:31,x:345,y:169,w:55,h:90,fill:'#d35832',three,z:80,motionBlur:true})
      p.layers=[sub,item,old]
      setParent(p,item,old.id,12);setParent(p,sub,item.id,12)
      key(old,'ry',0,0);key(old,'ry',34,47)
      key(old,'rz',0,10);key(old,'rz',34,95)
      key(item,'position',2,[216,154,-56]);key(item,'position',33,[436,198,61])
      key(item,'scale',3,82);key(item,'scale',28,116)
      const plan=nullParentPlan(p,item,12),next=structuredClone(p)
      plan.apply(next,next.layers[1])
      const frame=(proj,f)=>{
        const buffer=new Uint8Array(proj.width*proj.height*4)
        r.render(proj,f,{transparent:true,noDisplay:true});r.read(buffer)
        return buffer
      }
      const stats={three,frames:0,covered:0,changed:0,max:0,motion:0,parentMovement:0}
      let prev=null
      for(let f=3;f<33;f+=2){
        const before=frame(p,f),after=frame(next,f)
        stats.frames++
        for(let i=0;i<before.length;i++){
          if(i%4===3&&before[i]>0)stats.covered++
          if(before[i]!==after[i]){stats.changed++;stats.max=Math.max(stats.max,Math.abs(before[i]-after[i]))}
          if(prev&&prev[i]!==before[i])stats.motion++
        }
        prev=before
      }
      const before=frame(next,12)
      plan.control.x+=33
      const moved=frame({...next,layers:next.layers.map(l=>l.id===plan.control.id?{...l}:l)},12)
      stats.parentMovement=moved.reduce((n,v,i)=>n+Number(v!==before[i]),0)
      samples.push(stats)
    }
    return samples
  })
  console.log(output)
  for(const s of output){
    assert.ok(s.covered>10000&&s.motion>10000&&s.parentMovement>5000)
    assert.equal(s.changed,0)
  }
  assert.deepEqual(errors,[])
}finally{await close()}
