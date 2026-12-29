// Rebuild from the isolated end-to-end run. Embed only known synthetic scenes.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]||'build/31/portable'
const photos={}
for(const file of ['workflow/psd','workflow/import','workflow/folders','workflow/pins','workflow/letters','workflow/link','music/drive','music/parts','performance/profile','workflow/frozen']){
  const png=fs.readFileSync(root+'/'+file+'.png')
  assert.equal(png.subarray(1,4).toString(),'PNG')
  const key=file.split('/')[1]
  const [width,height]=[png.readUInt32BE(16),png.readUInt32BE(20)]
  photos[key]={width,height,url:'data:image/png;base64,'+png.toString('base64')}
}
const shell=fs.readFileSync('tools/guide31.html','utf8')
const svg=fs.readFileSync('assets/mark.svg').toString('base64')
fs.writeFileSync('docs/3.1-Guide.html',shell.replace('@@photos@@',JSON.stringify(photos)).replace('@@mark@@',svg))
console.log('Embedded',Object.keys(photos).length,'local screenshots')
