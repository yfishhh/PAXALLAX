import React from 'react'
import {ColorField,Field,Row,Switch} from './ui.jsx'
import {assign,get} from './state.mjs'

export function ShadowOptions({l,studio=false}){
  const hasLight=l.shadowOnly&&get().p.layers.some(x=>x.type==='light'&&x.lightType!=='ambient'&&x.lightOn!==false&&!x.hidden&&x.shadows)
  return <>
    <Row title="只显示阴影"><Switch label="只显示阴影" checked={!!l.shadowOnly} onChange={shadowOnly=>assign({shadowOnly})}/></Row>
    {l.shadowOnly&&<>
      <Row title="阴影颜色"><ColorField color={l.shadowTint} tip="接影颜色" onChange={shadowTint=>assign({shadowTint},'shadowTint')}/></Row>
      <Field l={l} prop="shadowMix" min={0} max={200} unit="%"/>
      <p className="hint">{!hasLight?'请添加一盏开启阴影的非环境光，并在光源与此表面之间放置投影物体。':studio?'建模视口保留实体外观。返回合成查看接影效果。':'表面本身透明，只留下其他 3D 图层投下的影子。'}</p>
    </>}
  </>
}

