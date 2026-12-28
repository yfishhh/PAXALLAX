import {clamp} from './math.mjs'

// Store the table by value so grades remain portable after the original
// .cube moves. The shared output range preserves negative and over-white
// entries and the red component is the fastest varying coordinate.
const triple=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isFinite(n)&&Math.abs(n)<=65504)
export function checkCube(lut){
  const {size,min,max,lo,hi,data}=lut||{}
  if(!Number.isInteger(size)||size<2||size>65||!triple(min)||!triple(max)||min.some((v,i)=>v>=max[i])||
     !Number.isFinite(lo)||!Number.isFinite(hi)||lo>hi||lo< -65504||hi>65504||
     typeof data!=='string'||data.length!==size**3*8||/[^A-Za-z0-9+/]/.test(data))throw Error('调色 LUT 数据有误，请重新导入 .cube 文件')
  return {name:String(lut.name||'自定义 LUT').slice(0,120),min,max,lo,hi,size,data}
}
export function parseCube(raw,fileName){
  if(typeof raw!=='string'||raw.length>32*1024*1024)throw Error('LUT 文本超过 32 MB')
  let name='',size=0,min=[0,0,0],max=[1,1,1],lo=Infinity,hi=-Infinity,values,next=0
  const rows=raw.replace(/^\uFEFF/,'').split(/\r\n?|\n/)
  for(let i=0;i<rows.length;i++){
    const line=rows[i].split('#')[0].trim()
    if(!line)continue
    const [field,...rest]=line.split(/\s+/)
    if(field==='TITLE'){name=rest.join(' ').replace(/^"|"$/g,'');continue}
    if(field==='LUT_1D_SIZE')throw Error('请选择 3D LUT 文件，当前文件包含一维表')
    if(field==='LUT_3D_SIZE'){
      size=Number(rest[0])
      if(values||rest.length!==1||!Number.isInteger(size)||size<2||size>65)throw Error('仅支持单个 2 至 65 阶 3D LUT')
      values=new Float32Array(size**3*3)
      continue
    }
    if(field==='DOMAIN_MIN'||field==='DOMAIN_MAX'){
      const colors=rest.map(Number)
      if(!triple(colors))throw Error('第 '+(i+1)+' 行的输入范围无效')
      if(field==='DOMAIN_MIN')min=colors;else max=colors
      continue
    }
    if(field==='LUT_3D_INPUT_RANGE'&&rest.length===2){
      min=Array(3).fill(Number(rest[0]));max=Array(3).fill(Number(rest[1]))
      continue
    }
    if(!values)throw Error('找不到 LUT_3D_SIZE，请选择标准 .cube 文件')
    const color=[field,...rest].map(Number)
    if(!triple(color)||next>=values.length)throw Error('第 '+(i+1)+' 行的颜色数据无效')
    for(const v of color){values[next++]=v;lo=Math.min(lo,v);hi=Math.max(hi,v)}
  }
  if(!values||next!==values.length)throw Error('LUT 文件不完整，颜色行数与阶数不符')
  const bytes=new Uint8Array(values.length*2),factor=65535/(hi-lo||1)
  for(let i=0;i<values.length;i++){
    const n=clamp(Math.round((values[i]-lo)*factor),0,65535)
    bytes[2*i]=n&255;bytes[2*i+1]=n>>8
  }
  let binary=''
  for(let j=0;j<bytes.length;j+=24576)binary+=String.fromCharCode(...bytes.subarray(j,j+24576))
  return checkCube({name:name||fileName?.replace(/\.cube$/i,'')||'自定义 LUT',size,min,max,lo,hi,data:btoa(binary)})
}
export function unpackCube(lut){
  const buf=atob(lut.data),out=new Float32Array(lut.size**3*4),factor=(lut.hi-lut.lo)/65535
  for(let k=0,n=0;k<buf.length;){
    for(let i=0;i<3;i++){out[n++]=lut.lo+factor*(buf.charCodeAt(k)+256*buf.charCodeAt(k+1));k+=2}
    out[n++]=1
  }
  return out
}
export function cubeText(values,size,title){
  const entries=[`TITLE "${String(title||'PAXALLAX').replace(/["#\r\n]/g,' ').slice(0,80)}"`,'LUT_3D_SIZE '+size,'DOMAIN_MIN 0 0 0','DOMAIN_MAX 1 1 1']
  for(let i=0;i<values.length;i+=4)entries.push([values[i],values[i+1],values[i+2]].map(n=>clamp(n,0,1).toFixed(6)).join(' '))
  return entries.join('\n')+'\n'
}
