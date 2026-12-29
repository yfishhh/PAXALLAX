import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
const dir=path.resolve(process.argv[2]||'build/32/native')
const run=(cmd,args)=>execFileSync(path.join(dir,'encoder',cmd+'.exe'),['-v','error',...args],{windowsHide:true,maxBuffer:32*1024*1024})
const jobs=JSON.parse(fs.readFileSync(path.join(dir,'test-profile/RenderQueue32/queue.json'),'utf8'))
const find=title=>jobs.find(j=>j.title===title)
const file=title=>find(title).output
const streams=title=>JSON.parse(run('ffprobe',['-show_streams','-of','json',file(title)])).streams
const check=(title,count,pixel,codec)=>{
  const row=find(title)
  assert.equal(row.state,'done',title+' '+row.error)
  assert.equal(row.done,count)
  const [s]=streams(title)
  assert.equal(s.width,480)
  assert.equal(s.height,270)
  assert.equal(s.codec_name,codec)
  if(count>1){assert.equal(+s.nb_frames,count);assert.equal(s.avg_frame_rate,'30/1')}
  if(pixel)assert.equal(s.pix_fmt,pixel)
  console.log(title,s.codec_name,s.profile,s.pix_fmt,count)
  return s
}
check('Orbit',420,'yuv420p','h264')
assert.match(check('Master',18,'yuv422p10le','prores').profile,/HQ/)
assert.match(check('Alpha',18,'yuva444p12le','prores').profile,/4444/)
for(const title of ['Large','Recover','Interrupted'])check(title,1,'rgba','png')
check('Puppet',18,'yuva444p12le','prores')
const wrist=[0,8,17].map(f=>{
  const rgba=run('ffmpeg',['-i',file('Puppet'),'-vf','select=eq(n\\,'+f+')','-frames:v','1','-pix_fmt','rgba','-f','rawvideo','pipe:1'])
  let x=0,y=0,area=0
  for(let i=0;i<rgba.length;i+=4)if(rgba[i+3]>140&&rgba[i]>195){
    x+=i/4%480+.5;y+=Math.floor(i/1920)+.5;area++
  }
  assert.ok(area>100&&area<300,'Hand area '+area)
  assert.ok(Math.abs(x/area-338.66)<2,'Hand X '+x/area)
  return +(y/area).toFixed(2)
})
assert.ok(Math.abs(wrist[0]-139.32)<2&&Math.abs(wrist[2]-88.32)<2&&wrist[1]>93&&wrist[1]<134,'Hand Y '+wrist)
console.log('Puppet · hand Y at 0, 8, 17',wrist)
check('Edited later',30,'yuv420p','h264')
assert.equal(streams('Edited later')[1]?.codec_name,'aac')
assert.equal(fs.readdirSync(dir).some(n=>n.startsWith('.tf-')),false,'Aborted work left temporary files')
assert.equal(fs.readdirSync(path.join(dir,'test-profile/RenderQueue32')).some(n=>n.endsWith('.pvx')),false,'Internal snapshot left behind')
assert.equal(new Set(jobs.map(j=>j.output)).size,jobs.length)
const sequence=file('Soft edge % alpha')
const names=fs.readdirSync(sequence).sort()
assert.deepEqual(names,Array.from({length:18},(_,i)=>'frame_'+String(i).padStart(6,'0')+'.png'))
function centroid(file,i=0,alpha=false){
  const data=run('ffmpeg',['-i',file,'-vf','select=eq(n\\,'+i+')'+(alpha?',alphaextract':''),'-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'])
  assert.equal(data.length,480*270)
  assert.ok(data[0]<32,'Expected empty background, got '+data[0])
  let count=0,total=0
  for(let i=0;i<data.length;i++)if(data[i]>200){count++;total+=i%480}
  assert.ok(count>2000&&count<14400,'Unexpected area '+count)
  return +(total/count+.5).toFixed(2)
}
const positions=[0,209,419].map(i=>centroid(file('Orbit'),i))
const alphas=[0,17].map(i=>centroid(path.join(sequence,names[i]),0,true))
const prores=[0,17].map(i=>centroid(file('Alpha'),i,true))
console.log({positions,alphas,prores})
assert.ok(positions[0]<90&&positions[2]>390&&Math.abs(positions[1]-240)<8)
assert.ok(alphas[0]<90&&alphas[1]>390)
assert.ok(prores.every((v,i)=>Math.abs(v-alphas[i])<2))
console.log('Background snapshots / retry / PNG sequence / 422 HQ / 4444 / AAC verified')
