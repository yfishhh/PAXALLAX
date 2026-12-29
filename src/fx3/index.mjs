import {basis} from './common.mjs'
import {bend} from './bend.mjs'
import {facet} from './facet.mjs'
import {panel} from './panel.mjs'
import {signal} from './signal.mjs'
import {trail} from './trail.mjs'
import {grade} from './grade.mjs'
import {press} from './press.mjs'
import {pen} from './pen.mjs'
import {line} from './line.mjs'
import {grain} from './grain.mjs'
import {light} from './light.mjs'
import {air} from './air.mjs'
import {cut} from './cut.mjs'
import {wipe} from './wipe.mjs'
import {scatter} from './scatter.mjs'
import {split} from './split.mjs'
import {beat} from './beat.mjs'
import {diffraction} from './diffraction.mjs'
import {letter} from './letter.mjs'
import {crystal} from './crystal.mjs'
const book=[bend,split,scatter,wipe,cut,air,light,grain,line,pen,press,grade,trail,signal,panel,facet,beat,diffraction,letter,crystal]
export const v3Specs={},fxMeta={},v3Types=[]
const batches=[]
for(const f of book){
  const rows=f.rows.trim().split('\n').map(line=>{
    const [suffix,name,...body]=line.trim().split('|')
    const id='px'+f.prefix[0].toUpperCase()+f.prefix.slice(1)+suffix,expr=body.join('|'),split=expr.lastIndexOf(';')+1
    if(!suffix||!expr||!name||v3Specs[id])throw new Error('特效条目无效 '+id)
    const index=v3Types.length
    v3Types.push(id)
    v3Specs[id]=[name,f.category,f.params,f.colors||null,f.hint]
    fxMeta[id]={section:f.section,tag:f.tag,index,animated:f.animated||false,latest:!!f.latest}
    return {index,code:expr.slice(0,split)+' '+f.target+'='+expr.slice(split)+';'}
  })
  for(let i=0;i<rows.length;i+=8)batches.push({family:f,rows:rows.slice(i,i+8)})
}
// Group related operations, compiling one small set only on first use.
export function compileAtlas(prelude,offset,chunks,indices){
  const header=prelude.replace('void main(){',basis+'\nvoid main(){')
  for(const {family:f,rows} of batches){
    const body=rows.map(({index,code})=>{
      indices[offset+index]=chunks.length
      return 'if(mode=='+(offset+index)+'){'+code+'}'
    }).join('\nelse ')
    chunks.push(header+'\n'+f.common+'\n'+body+'\n'+f.resolve+'\n}')
  }
}

