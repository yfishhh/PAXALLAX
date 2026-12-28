import fs from 'node:fs'
import {parseGLB,measureBounds} from '../src/models.mjs'
import {parseFBX} from '../src/fbx.mjs'
import {rigGeometry} from '../src/rig.mjs'
import {pos} from '../src/math.mjs'
import assert from 'node:assert/strict'
const root=process.argv[2]||'tests/fixtures'
const load=f=>fs.readFileSync(root+'/'+f)
const ref=JSON.parse(load(process.argv[2]?'reference.json':'Quartz-reference.json'))
for(const fmt of ['glb','fbx']){
  const m=fmt==='glb'?parseGLB(load('Quartz.glb')):await parseFBX(load('Quartz.fbx'),null,fs.readFileSync('src/fbx.wasm'))
  const {rig}=m
  assert.equal(rig.bones.length,21)
  assert.deepEqual(rig.clips.map(c=>c.name).sort(),['Greeting','Groove'])
  assert.equal(m.parts.length,6)
  let maxJoint=0,maxEdge=0,caseInfo='',count=0
  for(const [rigClip,c] of rig.clips.entries()){
    for(const record of ref[c.name]){
      const {pose,parts}=rigGeometry(m,{rigClip,rigSeconds:record.frame/30})
      const b=measureBounds(parts)
      for(const i of rig.bones){
        const name=rig.nodes[i].name
        const [x,y,z]=record.bones[name]
        const target=pos(rig.space,x,z,-y)
        const d=Math.hypot(...pose.joints[i].map((v,j)=>v-target[j]))
        if(d>maxJoint){maxJoint=d;caseInfo=[name,c.name,record.frame].join('/')}
        count++
      }
      const [[x,y,z],[a,d,e]]=record.bounds
      const lo=pos(rig.space,x,e,-y),hi=pos(rig.space,a,z,-d)
      for(let i=0;i<3;i++)maxEdge=Math.max(maxEdge,Math.abs(b.min[i]-lo[i]),Math.abs(b.max[i]-hi[i]))
    }
  }
  console.log({fmt,count,maxJoint,maxEdge,caseInfo})
  assert.ok(maxJoint<.1&&maxEdge<.1,'Blender and editor diverged on '+fmt)
}
