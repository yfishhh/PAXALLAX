import test from 'node:test'
import assert from 'node:assert/strict'
import {traceContours,labelComponents,analyzeField,simplifyLoop,loopToPath,contoursToPath} from '../src/glyph-path.mjs'

function field(W,H,paint){
  const a=new Uint8Array(W*H)
  const fill=(x0,y0,x1,y1,v=255)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)a[y*W+x]=v}
  paint(fill)
  return a
}
const area=loop=>{
  let s=0
  for(let i=0;i<loop.length;i++){const [x,y]=loop[i],[u,v]=loop[(i+1)%loop.length];s+=x*v-u*y}
  return s/2
}
const W=48,H=48
const ring=field(W,H,fill=>{fill(10,10,20,20);fill(14,14,16,16,0);fill(30,30,34,34)})

test('marching squares closes every contour and orients holes against their shell',()=>{
  const loops=traceContours(ring,W,H)
  assert.equal(loops.length,3)
  const areas=loops.map(area).sort((a,b)=>a-b)
  assert.ok(areas[0]<0,'hole is counter-clockwise')
  assert.ok(Math.abs(areas[0]+4)<.6,'hole area '+areas[0])
  assert.ok(Math.abs(areas[1]-16)<.6,'small square '+areas[1])
  assert.ok(Math.abs(areas[2]-100)<.8,'shell area '+areas[2])
  for(const loop of loops){
    const x=loop.map(p=>p[0]),y=loop.map(p=>p[1])
    assert.ok(Math.min(...x)>=9&&Math.max(...x)<=W-9&&Math.min(...y)>=9&&Math.max(...y)<=H-9)
  }
})
test('a field touching the border still produces closed contours',()=>{
  const edge=field(12,12,fill=>fill(0,0,12,5))
  const loops=traceContours(edge,12,12)
  assert.equal(loops.length,1)
  assert.ok(Math.abs(area(loops[0])-60)<1.5)
})
test('connected components keep touching strokes together and split separate ones',()=>{
  const {labels,count,sizes}=labelComponents(ring,W,H)
  assert.equal(count,2)
  assert.deepEqual(sizes,[96,16])
  assert.equal(labels[12*W+12],0)
  assert.equal(labels[15*W+15],-1,'the hole is not covered')
  assert.equal(labels[32*W+32],1)
})
test('analysis groups contours per component and can merge them into one shape',()=>{
  const parts=analyzeField(ring,W,H)
  assert.equal(parts.length,2)
  assert.equal(parts[0].loops.length,2)
  assert.equal(parts[1].loops.length,1)
  assert.ok(Math.abs(parts[0].w-10)<.8&&Math.abs(parts[0].h-10)<.8)
  const whole=analyzeField(ring,W,H,{parts:false})
  assert.equal(whole.length,1)
  assert.equal(whole[0].loops.length,3)
  assert.ok(whole[0].w>19&&whole[0].h>19)
  assert.deepEqual(analyzeField(new Uint8Array(64),8,8),[])
})
test('contours become finite mask paths recentred on their group',()=>{
  for(const group of analyzeField(ring,W,H)){
    const paths=contoursToPath(group,{eps:.4,scale:2})
    assert.ok(paths.length>=1)
    for(const a of paths){
      assert.ok(a.length>=18&&a.length%6===0)
      assert.ok(a.every(Number.isFinite))
    }
    const xs=paths.flat().filter((_,i)=>i%6===0),ys=paths.flat().filter((_,i)=>i%6===1)
    assert.ok(Math.abs(Math.min(...xs)+group.w/4)<.5&&Math.abs(Math.max(...xs)-group.w/4)<.5)
    assert.ok(Math.abs(Math.min(...ys)+group.h/4)<.5&&Math.abs(Math.max(...ys)-group.h/4)<.5)
  }
})
test('simplification keeps corners and drops redundant points',()=>{
  const square=[[0,0],[10,0],[10,0.02],[10,10],[0,10]]
  const corners=simplifyLoop(square,.5)
  assert.equal(corners.length,4)
  const circle=Array.from({length:720},(_,i)=>[Math.cos(i/720*Math.PI*2)*50,Math.sin(i/720*Math.PI*2)*50])
  const simple=simplifyLoop(circle,.5)
  assert.ok(simple.length>8&&simple.length<60,'points '+simple.length)
  for(const p of loopToPath(square))assert.ok(Number.isFinite(p))
  const flat=loopToPath(corners)
  for(let i=0;i<flat.length;i+=6)assert.deepEqual([flat[i+2],flat[i+3],flat[i+4],flat[i+5]],[0,0,0,0],'corners stay sharp')
  const bent=loopToPath(square)
  assert.ok(Math.hypot(bent[14],bent[15])>0,'a point on a straight run keeps its handles')
  const smooth=loopToPath(simple)
  assert.ok(smooth.some((v,i)=>i%6>=2&&v!==0),'curves keep handles')
  for(let i=0;i<smooth.length;i+=6){
    const prev=simple[(i/6-1+simple.length)%simple.length],next=simple[(i/6+1)%simple.length]
    const tx=smooth[i+4],ty=smooth[i+5],len=Math.hypot(tx,ty)
    assert.ok(len<=Math.hypot(next[0]-simple[i/6][0],next[1]-simple[i/6][1])/3+.001,'handle never overshoots')
    assert.ok(Math.hypot(smooth[i+2],smooth[i+3])<=Math.hypot(prev[0]-simple[i/6][0],prev[1]-simple[i/6][1])/3+.001,'incoming handle never overshoots')
    assert.ok(Math.abs(smooth[i+2]*ty-smooth[i+3]*tx)<1e-6,'both handles share one tangent')
  }
})
