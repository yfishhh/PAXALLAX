// Offline inventory of localizable UI literals. This tooling never reads projects.
import fs from 'node:fs'
import {transformSync} from 'esbuild'
const file='src/locale/en.json',cjk=/[\u3400-\u9fff]/
const dict=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
const inventory=new Map()
const files=['src','native'].flatMap(d=>fs.readdirSync(d,{recursive:true})
  .map(n=>d+'/'+n.replaceAll('\\','/'))
  .filter(n=>/\.(?:jsx|mjs|css|cs)$/.test(n)&&!n.startsWith('src/locale/')))
function record(s,path){
  const k=s.trim()
  if(!cjk.test(k))return
  // Effect implementations combine program text and catalogue entries.
  if(path==='src/shaders.mjs'&&k.includes('void main('))return
  if(path.startsWith('src/fx3/')&&k.includes('|')&&k.includes('\n')){
    for(const row of k.split('\n')){
      const [,label]=row.split('|')
      if(label&&cjk.test(label))record(label,path)
    }
    return
  }
  let item=inventory.get(k)
  if(!item)inventory.set(k,item={key:k,files:[],count:0})
  if(!item.files.includes(path))item.files.push(path)
  item.count++
}
for(const path of files){
  let s=fs.readFileSync(path,'utf8')
  if(!cjk.test(s))continue
  if(path.endsWith('.css')){
    for(const m of s.matchAll(/content\s*:\s*(["'])(.*?)\1/g))record(m[2],path)
    continue
  }
  if(!path.endsWith('.cs')){
    s=transformSync(s,{loader:path.endsWith('.jsx')?'jsx':'js',target:'es2020',
      charset:'utf8',legalComments:'none',supported:{'template-literal':false}}).code
  }
  for(const m of s.matchAll(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g)){
    let v=m[0]
    if(!cjk.test(v))continue
    try{v=JSON.parse(v)}catch{v=v.slice(1,-1).replaceAll("\\'","'")}
    record(v,path)
  }
}
const list=[...inventory.values()].sort((a,b)=>b.files.length-a.files.length||b.count-a.count||
  a.files[0].localeCompare(b.files[0],'en'))
const todo=list.filter(q=>!dict[q.key])
if(process.argv.includes('--inventory')){
  fs.mkdirSync('build/review-lab',{recursive:true})
  fs.writeFileSync('build/review-lab/labels.json',JSON.stringify(list))
}
const invalid=Object.entries(dict).filter(([k,v])=>!k||k!==k.trim()||!v||typeof v!=='string'||cjk.test(v))
console.log({strings:list.length,localized:list.length-todo.length,missing:todo.length,
  chars:todo.reduce((n,v)=>n+v.key.length,0),invalid:invalid.length})
if(invalid.length){console.error(invalid.slice(0,5));process.exitCode=1}
if(process.argv.includes('--strict')&&todo.length){console.log(todo.slice(0,4));process.exitCode=1}
