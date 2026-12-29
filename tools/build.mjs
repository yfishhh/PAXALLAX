import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {buildIcons} from './icons.mjs'
const test=process.argv.includes('--test')
// Exercise the minified distribution in isolation before updating the
// installed desktop editor. Staging never contains the test API.
const staged=process.argv.includes('--stage')
if(test&&staged)throw Error('Choose either a test build or a staged release')
const app=test?'build/testapp':staged?'build/distribution/PAXALLAX3.2':'PAXALLAX3.2'
const out=test&&!process.argv.includes('--app-ui')?'build/test-ui':app+'/ui'
for(const dir of [out,app+'/licenses','build'])fs.mkdirSync(dir,{recursive:true})
// Only the test harness reads the example fixtures. Staging must have the
// exact same UI layout as the installed release.
if(test)fs.cpSync('assets',out+'/assets',{recursive:true})
buildIcons(out)
fs.copyFileSync('src/fbx.wasm',out+'/fbx.wasm')
fs.copyFileSync('src/fx3/library.pxt',out+'/library.pxt')
const libraryVersion=createHash('sha256').update(fs.readFileSync(out+'/library.pxt')).digest('hex').slice(0,16)
fs.copyFileSync('tools/ufbx/LICENSE',app+'/licenses/ufbx.txt')
const html=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; worker-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob: https://*.tideframe.local; media-src 'self' blob: https://*.tideframe.local; connect-src 'self' blob: https://*.tideframe.local">
<link rel="preload" as="script" href="./studio.js" fetchpriority="high"><link rel="icon" href="./favicon.svg"><link rel="stylesheet" href="./studio.css"><title>PAXALLAX3.2</title></head>
<body><div id="root"></div><script src="./studio.js" defer></script></body></html>`
fs.writeFileSync(out+'/index.html',html)
for(const name of ['react','react-dom','scheduler','lucide-react','planck','mp4box']){
  const root='node_modules/'+name
  const file=fs.readdirSync(root).find(name=>/^LICENSE(\.md|\.txt)?$/i.test(name))
  if(file)fs.copyFileSync(root+'/'+file,app+'/licenses/'+name+'.txt')
}
const dest=out
fs.copyFileSync('node_modules/polygon-clipping/LICENSE.md',app+'/licenses/polygon-clipping.txt')
fs.copyFileSync('node_modules/robust-predicates/LICENSE',app+'/licenses/robust-predicates.txt')
const splay=fs.readFileSync('node_modules/splaytree/README.md','utf8').split('## License').at(-1).trim()
if(!splay.startsWith('The MIT License'))throw Error('Missing splaytree license')
fs.writeFileSync(app+'/licenses/splaytree.txt',splay+'\n')
if(!test)for(const file of ['快速上手.txt','Quick-start.txt','Tripo-MCP.md','3.1.md','3.1-Guide.html','3.2.md','3.2-Guide.html'])fs.copyFileSync('docs/'+file,app+'/'+file)
await build({entryPoints:['src/frame-worker.mjs'],outfile:dest+'/frame-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{'import.meta.url':'self.location.href',TESTING:String(test),'process.env.NODE_ENV':'"production"'}})
await build({entryPoints:['src/dx/encode-worker.mjs'],outfile:dest+'/dx-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{'import.meta.url':'self.location.href',TESTING:String(test),'process.env.NODE_ENV':'"production"'}})
const frameVersion=createHash('sha256').update(fs.readFileSync(dest+'/frame-worker.js')).update(fs.readFileSync(dest+'/dx-worker.js')).digest('hex').slice(0,16)
await build({entryPoints:['src/app.jsx'],jsxFactory:'uiElement',inject:['src/locale/element.mjs'],outfile:dest+'/studio.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{'import.meta.url':'document.baseURI',FRAME_VERSION:JSON.stringify(frameVersion),PROOF_VERSION:JSON.stringify(libraryVersion),TESTING:String(test),'process.env.NODE_ENV':'"production"'}})
await build({entryPoints:['src/tracking-worker.mjs'],outfile:dest+'/tracking-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{'import.meta.url':'document.baseURI',TESTING:String(test)}})
await build({entryPoints:['src/model-worker.mjs'],outfile:dest+'/model-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{'import.meta.url':'document.baseURI',TESTING:String(test)}})
await build({entryPoints:['src/physics-worker.mjs'],outfile:dest+'/physics-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{TESTING:String(test)}})
for(const pkg of ['ag-psd','base64-js','pako'])fs.copyFileSync('node_modules/'+pkg+'/LICENSE',app+'/licenses/'+pkg+'.txt')
const zlibNotice=fs.readFileSync('node_modules/pako/lib/zlib/inflate.js','utf8').replaceAll('\r\n','\n').match(/\/\/ \(C\) 1995-2013[\s\S]*?source distribution\./)
if(!zlibNotice)throw Error('Missing bundled zlib notice')
fs.appendFileSync(app+'/licenses/pako.txt','\n\nlib/zlib\n'+zlibNotice[0]+'\n')
await build({entryPoints:['src/psd-worker.mjs'],outfile:dest+'/psd-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120']})
await build({entryPoints:['src/still-worker.mjs'],outfile:dest+'/still-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120']})
await build({entryPoints:['src/decode-worker.mjs'],outfile:dest+'/decode-worker.js',bundle:true,minify:true,legalComments:'eof',target:['chrome120']})
await build({entryPoints:['src/beat-worker.mjs'],outfile:dest+'/beat-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120']})
await build({entryPoints:['src/voice-worklet.mjs'],outfile:dest+'/voice-worklet.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120']})
await build({entryPoints:['src/fx3/tile-worker.mjs'],outfile:dest+'/tile-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120'],define:{'import.meta.url':'self.location.href',TESTING:String(test),'process.env.NODE_ENV':'"production"'}})
console.log('PAXALLAX3.2 UI built at '+dest)
await build({entryPoints:['src/depth/worker.mjs'],outfile:dest+'/depth-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120']})
await build({entryPoints:['src/board/worker.mjs'],outfile:dest+'/board-worker.js',bundle:true,minify:!test,legalComments:'eof',target:['chrome120']})
