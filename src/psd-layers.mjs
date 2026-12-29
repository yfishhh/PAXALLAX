// Photoshop lists layers from the bottom up; PAXALLAX stores top first.
const modes={
  normal:'normal',darken:'darken',multiply:'multiply','color burn':'colorBurn','linear burn':'linearBurn',
  lighten:'lighten',screen:'screen','color dodge':'colorDodge','linear dodge':'add',
  overlay:'overlay','soft light':'soft','hard light':'hardLight','vivid light':'vividLight','linear light':'linearLight',
  'pin light':'pinLight','hard mix':'hardMix',difference:'difference',exclusion:'exclusion',subtract:'subtract',
  divide:'divide',hue:'hue',saturation:'saturation',color:'color',luminosity:'luminosity'
}
const valid=(w,h)=>w>0&&h>0&&w<=16384&&h<=16384&&w*h<=67108864
export function checkPsd(buffer){
  if(!buffer||buffer.byteLength<26)throw Error('PSD 文件不完整，请重新保存')
  const head=new DataView(buffer,0,26)
  if(head.getUint32(0)!==0x38425053||head.getUint16(4)!==1)throw Error('请使用标准 PSD 文件')
  if(![1,3].includes(head.getUint16(24))||![8,16].includes(head.getUint16(22)))throw Error('请将 PSD 转为 8 位或 16 位 RGB 或灰度后再导入')
  if(!valid(head.getUint32(14),head.getUint32(18)))throw Error('PSD 画布过大，请缩小至 6400 万像素左右再导入')
}
function pixels(image){
  const a=image.data,w=image.width,h=image.height
  if(!valid(w,h)||a.length!==w*h*4)throw Error('图层像素格式或尺寸不受支持，请栅格化后重试')
  if(a.BYTES_PER_ELEMENT===1)return new Uint8ClampedArray(a.buffer,a.byteOffset,a.length)
  const b=new Uint8ClampedArray(a.length)
  for(let i=0;i<a.length;i++)b[i]=a[i]/257
  return b
}
function maskAlpha(data,w,h,left,top,mask){
  if(!mask||mask.disabled||!mask.imageData)return
  const {width:mw,height:mh}=mask.imageData,a=pixels(mask.imageData),density=mask.userMaskDensity??1
  const dx=left-(mask.left??left),dy=top-(mask.top??top),outside=mask.defaultColor??0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=x+dx,j=y+dy,value=i>=0&&j>=0&&i<mw&&j<mh?a[(j*mw+i)*4]:outside
    data[(y*w+x)*4+3]*=1-density*(1-value/255)
  }
}
export async function psdLayers(doc,emit,merged=false){
  const {width,height}=doc,items=[],warnings=new Set(),unique=new Set()
  let budget=0,serial=0
  const note=()=>warnings.add('图层样式、特殊混合与调整层可能有差异。需要完整外观时可导入合并图。')
  async function visit(list,folders,alpha,masks,parent){
    if(folders.length>23)throw Error('PSD 分组过深，请合并部分组后重试')
    const repeats=new Map()
    let base=null
    for(const item of list){
      const label=String(item.name||'Layer').slice(0,160),part=encodeURIComponent(label.toWellFormed?.()??label)
      const n=repeats.get(label)||0
      repeats.set(label,n+1)
      const fallback=parent+'/'+part+'#'+n
      const anchor=Number.isSafeInteger(item.id)&&item.id>0?'id:'+item.id:null
      const key=anchor&&!unique.has(anchor)?anchor:fallback
      unique.add(key)
      const opacity=alpha*(item.opacity??1)*(item.fillOpacity??1)
      const nextMasks=item.mask?[...masks,item.mask]:masks
      if(item.effects||item.adjustment||item.vectorMask||item.realMask||item.mask?.userMaskFeather)note()
      if(item.children){
        if(item.blendMode&&item.blendMode!=='pass through'||opacity!==alpha||item.clipping)note()
        await visit(item.children,[...folders,{key,name:label,hidden:!!item.hidden}],opacity,nextMasks,fallback)
        base=null
        continue
      }
      if(!item.imageData){if(!item.hidden)note();continue}
      const {width:w,height:h}=item.imageData
      if(!w||!h)continue
      budget+=w*h
      if(budget>160000000||++serial>4000)throw Error('PSD 图层像素总量过大，请分批导入或使用合并图')
      const left=item.left||0,top=item.top||0,data=pixels(item.imageData)
      for(const mask of nextMasks)maskAlpha(data,w,h,left,top,mask)
      if(item.clipping){
        if(!base)note()
        else for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const i=left+x-base.left,j=top+y-base.top
          const a=i>=0&&j>=0&&i<base.w&&j<base.h?base.data[(j*base.w+i)*4+3]:0
          data[(y*w+x)*4+3]*=a/255
        }
      }else base={left,top,w,h,data,hidden:!!item.hidden}
      const blend=modes[item.blendMode||'normal']
      if(!blend)note()
      const image=await emit(data,w,h,serial)
      items.push({key,fallback,name:label,folders,w,h,left,top,hidden:!!item.hidden||!!(item.clipping&&base?.hidden),
        blend:blend||'normal',opacity:Math.min(100,Math.max(0,opacity*100)),image})
    }
  }
  if(!merged&&doc.children?.length)await visit(doc.children,[],1,[],'')
  else if(doc.imageData)await visit([{name:'Composite',imageData:doc.imageData}],[],1,[],'')
  if(!items.length)throw Error('PSD 没有可读取的像素图层。请启用最大兼容性保存，或先栅格化图层。')
  return {width,height,merged,items:items.reverse(),warnings:[...warnings]}
}
// A new layer can take the former name of an existing, renamed layer.
// Reserve all ID matches first, then match remaining paths one-to-one.
export function matchArtwork(assets,items){
  const result=new Map(),used=new Set()
  for(const prop of ['key','fallback']){
    const available=new Map()
    for(const a of assets)if(!used.has(a)&&a.psd[prop])available.set(a.psd[prop],a)
    for(const item of items){
      if(result.has(item))continue
      const a=available.get(item[prop])
      if(!a)continue
      result.set(item,a);used.add(a);available.delete(item[prop])
    }
  }
  return result
}
