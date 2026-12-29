import assert from 'node:assert/strict'
import {launch} from './browser.mjs'
const {page,url,errors,close}=await launch()
try{
  await page.goto(url+'/tests/render.html')
  const proof=await page.evaluate(async()=>{
    const {Renderer}=await import('/src/renderer.mjs')
    const {layer,empty,key}=await import('/src/project.mjs')
    const {addFx}=await import('/src/catalog.mjs')
    const c=document.createElement('canvas');c.width=c.height=80
    const g=c.getContext('2d');g.fillStyle='white';g.fillRect(36,36,8,8)
    g.fillStyle='red';g.fillRect(54,36,8,8)
    const p={...empty(),width:480,height:320}
    const l=layer(p,'image',0,{w:80,h:80,asset:'test',x:240,y:160})
    p.layers=[l]
    const tile=addFx(l,'tile',[50,50,100,100,500,300,0,0,0])
    key(l,'rz',0,0);key(l,'rz',10,45);key(l,'rz',20,90)
    const r=new Renderer(document.querySelector('canvas'),()=>c)
    const buf=new Uint8Array(p.width*p.height*4)
    const at=(x,y)=>Array.from(buf.subarray(4*(y*480+x),4*(y*480+x)+4))
    function check(f,opts={}){
      r.render(p,f,{transparent:true,noDisplay:true,...opts})
      r.read(buf)
      return [at(240,160),at(320,160),at(160,80),at(338,160),at(333,173),at(320,178)]
    }
    const first=check(0),angled=check(10),straight=check(20)
    const direct=check(10,{onDemand:true,playing:false}),ref=check(10,{referencePath:true})
    l.three=true;l.rx=14;l.ry=-18
    const tilted=check(10)
    l.three=false
    l[tile.id+'_6']=1
    const mirror=check(20),flipped=at(320,142)
    l[tile.id+'_7']=180
    check(20);const phased=at(320,120)
    l[tile.id+'_7']=0
    tile.rotateGroup=true
    const group=check(10)
    l.fx=[];const plain=check(10)
    const err=r.gl.getError();r.dispose()
    return {first,angled,straight,direct,ref,tilted,mirror,flipped,phased,group,plain,err}
  })
  const white=[255,255,255,255],red=[255,0,0,255]
  for(const label of ['first','angled','straight','tilted','mirror']){
    for(const pixel of proof[label].slice(0,3))assert.deepEqual(pixel,white,label)
  }
  assert.deepEqual(proof.first[3],red)
  assert.deepEqual(proof.angled[4],red)
  assert.deepEqual(proof.straight[5],red)
  assert.deepEqual(proof.mirror[5],[0,0,0,0])
  assert.deepEqual(proof.flipped,red)
  assert.deepEqual(proof.phased,white)
  assert.equal(proof.group[1][3],0)
  assert.equal(proof.plain[1][3],0)
  assert.deepEqual(proof.direct,proof.ref)
  assert.equal(proof.err,0)
  assert.deepEqual(errors,[])
  console.log('Fixed tile centres, individual rotations, mirror, phase, XYZ, whole grid and reference')
}finally{await close()}
