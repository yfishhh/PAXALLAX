// Only include the named captures from isolated test sessions.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]||'build/32/portable',desktop=process.argv[3]||'build/32/nativeFinal'
const photos={}
const files=Object.fromEntries('flight graph camera rig lens linked morph letters emitter capture library slots'.split(' ').map(name=>[name,root+'/workflow/'+name]))
files.export=desktop+'/export32-zh'
files.queue=desktop+'/queue32-run'
const figure=['bind','action','wave']
for(const name of figure)files[name]=root+'/figure/'+name
const shell=fs.readFileSync('tools/guide32.html','utf8')
const pages=JSON.parse(shell.split('const pages=')[1].split('\nconst $=')[0])
const required=pages.flatMap(p=>p.views.map(v=>v[0])).filter(k=>k!=='demo')
assert.deepEqual(required,Object.keys(files))
for(const key of required){
  files[key+'-en']=figure.includes(key)?root+'/figure-en/'+key:key==='queue'?desktop+'/queue32-en':key==='export'?desktop+'/export32-en':root+'/workflow-en/'+key
}
for(const [key,file] of Object.entries(files)){
  const png=fs.readFileSync(file+'.png')
  assert.equal(png.subarray(1,4).toString(),'PNG')
  const [width,height]=[png.readUInt32BE(16),png.readUInt32BE(20)]
  assert.ok(width>=1280&&height>=670)
  photos[key]={width,height,url:'data:image/png;base64,'+png.toString('base64')}
}
const svg=fs.readFileSync('assets/mark.svg').toString('base64')
fs.writeFileSync('docs/3.2-Guide.html',shell.replace('@@photos@@',JSON.stringify(photos)).replace('@@mark@@',svg))
console.log('Embedded',Object.keys(photos).length,'local screenshots and interactive camera diagram')
