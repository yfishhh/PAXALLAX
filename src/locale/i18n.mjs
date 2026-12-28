import english from './en.json' with {type:'json'}

// UI text only. Project data and command identifiers stay in the source
// language. Loading a document is deliberately independent of this setting.
const preference='paxallax.language'
export function savedLanguage(){
  try{return localStorage.getItem(preference)==='en'?'en':'zh-CN'}catch{return 'zh-CN'}
}
let language=savedLanguage()
export const uiLanguage=()=>language
export function setUiLanguage(value,persist=true){
  if(value!=='zh-CN'&&value!=='en')return false
  language=value
  if(globalThis.document?.documentElement)document.documentElement.lang=value
  if(!persist)return true
  try{localStorage.setItem(preference,value);return true}catch{return false}
}

const ideograph=/[\u3400-\u9fff]/
const punctuation={'「':'“','」':'”','　':' ','。':'. ','、':', ','，':', ','：':': ','？':'? ','！':'! ','；':'. ','（':' (','）':')','【':'[','】':']'}
const contains=k=>Object.hasOwn(english,k)
let tree
function phrases(){
  // Lazily index labels for generated notices and composite tooltips.
  const root=new Map()
  for(const [label,value] of Object.entries(english)){
    let node=root
    for(const c of label){
      if(!node.has(c))node.set(c,new Map())
      node=node.get(c)
    }
    node.output=value
  }
  return root
}
function assemble(source){
  tree??=phrases()
  let text='',lastWord=false
  for(let i=0;i<source.length;){
    const c=source[i]
    // Delimited filenames and project names belong to the author.
    if(c==='「'){
      const end=source.indexOf('」',i+1)
      if(end>=0){
        text+=(lastWord?' ':'')+'“'+source.slice(i+1,end)+'”'
        i=end+1;lastWord=true;continue
      }
    }
    let hit,end,node=tree
    for(let j=i;j<source.length;j++){
      node=node.get(source[j])
      if(!node)break
      if(node.output){hit=node.output;end=j+1}
    }
    if(hit){
      if(/[\p{L}\d%)\]”]$/u.test(text)&&/^[\p{L}\d(]/u.test(hit))text+=' '
      text+=hit;i=end;lastWord=true
    }else{
      if(lastWord&&/[A-Za-z0-9]/.test(c)&&!/[\s(/-]$/.test(text))text+=' '
      text+=punctuation[c]??c
      i++;lastWord=false
    }
  }
  return text.replace(/[ \t]{2,}/g,' ').replace(/ +([,.?!])/g,'$1').trim()
}
function formatLabel(s){
  // Effect labels come from the catalog. Only the target is authored, and
  // it may itself be a UI term, contain quotes or span multiple lines.
  if(s.startsWith('已添加「')){
    const m=/^已添加「([^」]+)」到 ([\s\S]+)$/.exec(s)
    if(m)return 'Added “'+enText(m[1])+'” to '+m[2]
  }
  if(s.startsWith('请在效果面板调整已添加的「')&&s.endsWith('」'))
    return 'Edit “'+enText(s.slice(s.indexOf('「')+1,-1))+'” in Effects.'
  if(s.startsWith('请先选中视频图层，再应用「')&&s.endsWith('」'))
    return 'Select a video layer before applying “'+enText(s.slice(s.indexOf('「')+1,-1))+'”.'
  if(s.includes('\n'))return s.split('\n').map(enText).join('\n')
  const split=s.indexOf('　')
  if(split>0)return enText(s.slice(0,split))+'  '+enText(s.slice(split+1))
  // Protect editor-provided identifiers even if they are also UI terms.
  if(/^(?:[a-z]:[\\/]|\\\\|https?:\/\/|blob:|file:|data:)/i.test(s))return s
  if(s.startsWith('绑定')&&contains(s.slice(2)))return 'Assign '+english[s.slice(2)]
  if(s.startsWith('解除绑定')&&contains(s.slice(4)))return 'Unbind '+english[s.slice(4)]
  if(s.startsWith('第')&&/^第\s*\d+\s*帧$/.test(s))return 'Frame '+s.match(/\d+/)[0]
  if(s.includes('「')&&s.indexOf('」')>s.indexOf('「')){
    let at=0,result=''
    for(const m of s.matchAll(/「([^」]*)」/g)){
      const prefix=s.slice(at,m.index+1)
      result+=enText(prefix)+m[1]
      at=m.index+m[0].length-1
    }
    return result+enText(s.slice(at))
  }
  return assemble(s)
}
export function enText(original){
  if(typeof original!=='string')return original
  if(!ideograph.test(original))return original==='「'?'“':original==='」'?'”':original
  if(contains(original))return english[original]
  const k=original.trim()
  const result=contains(k)?english[k]:formatLabel(k)
  if(k===original)return result
  return original.slice(0,original.indexOf(k))+result+original.slice(original.indexOf(k)+k.length)
}
export const tr=s=>language==='en'?enText(s):s
export function searchLabel(label,query){
  const q=String(query??'').trim().toLowerCase()
  return !q||label.toLowerCase().includes(q)||enText(label).toLowerCase().includes(q)
}
