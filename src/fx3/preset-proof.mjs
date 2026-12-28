import {drawCanvas} from '../draw-canvas.mjs'
import {Renderer} from '../renderer.mjs'
import {proofCanvas} from './proof.mjs'
import {empty,layer} from '../project.mjs'
import {addFx,impactLayer,transitionLayer} from '../catalog.mjs'
import {userFxLayers} from '../userfx.mjs'
let mini,bitmap
export function renderPreset(type,id,preset){
  bitmap??=proofCanvas()
  if(!mini||mini.gl.isContextLost())mini=new Renderer(drawCanvas(),()=>bitmap)
  const p=empty()
  const src=layer(p,'image',0,{asset:'thumb',w:1920,h:1080,three:false})
  if(type==='用户预设'){
    p.layers=[...userFxLayers(p,preset,0),src]
    mini.render(p,Math.max(0,Math.round((preset.span||1)/2)),{width:222,height:125})
  }else{
    const fx=type==='单帧'?impactLayer(p,id,6):type==='转场'?transitionLayer(p,id,0,13):layer(p,'adjust')
    if(type==='特效')addFx(fx,id)
    p.layers=[fx,src]
    if(id==='shadow'||id==='chroma'||id==='screenKey'||id==='tile'){
      p.bg='#444653'
      Object.assign(src,{scale:id==='tile'?52:78})
      if(id==='chroma'||id==='screenKey')fx.fx[0].colors=['#0c5bae']
      src.fx=fx.fx;for(const k in fx)if(k.startsWith('fx')&&k!=='fx')src[k]=fx[k]
      p.layers=[src]
    }
    mini.render(p,6,{width:222,height:125})
  }
  return mini.canvas
}
