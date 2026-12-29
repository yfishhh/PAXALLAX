import {activeMattes,matteModes,matteOps} from './track-matte.mjs'
import {screenMasks} from './mask-path.mjs'
import {screenVertex} from './shaders.mjs'
import {clamp} from './math.mjs'
import {visual} from './project.mjs'
import {sceneItem} from './presentation-layers.mjs'

// Input textures and ledgers are premultiplied RGBA. Nested coverage is taken
// before inverting the channel, so an empty source still inverts to full white.
const frag=`#version 300 es
precision highp float;
uniform sampler2D source,matte,base,trackMatte;
uniform int channel,operation;
uniform vec4 levels;
uniform vec2 weight;
in vec2 uv;
out vec4 outColor;
void main(){
  vec4 src=texture(source,uv)*levels.x*texture(matte,uv).a*texture(trackMatte,uv).a;
  int c=channel/2;
  float v=c==0?src.a:c==1?dot(src.rgb,vec3(.2126,.7152,.0722)):c==2?src.r:c==3?src.g:src.b;
  v=clamp((v-levels.y)/max(.00001,levels.z-levels.y),0.,1.);
  if((channel & 1)==1)v=1.-v;
  if(operation>=0){
    float a=texture(base,uv).a;
    float combined=operation==0?a+v*(1.-a):operation==1?a*(1.-v):operation==2?a*v:a+v-2.*a*v;
    v=mix(a,combined,weight.x);
  }
  outColor=vec4(mix(1.,clamp(v,0.,1.),weight.y));
}`
const modes=Object.keys(matteModes),ops=Object.keys(matteOps)
// Only a single, non-inverted, fully weighted matte can prove that a
// whole subtree is transparent without rendering it. Test cuts against
// the shutter centre, just like resolveTrack (hidden sources are valid).
export function emptyMatte(scene,l,depth=0){
  if(!l.matteSource||l.matteEnabled===false||l.matteExt?.some(x=>x.enabled!==false)||
    (l.matteMode||'alpha')!=='alpha'||(l.matteMix??100)!==100||depth>6)return false
  let source=sceneItem(scene,l.matteSource)
  if(scene.reference&&source&&source.motionBlur!==true)source=sceneItem(scene.reference,l.matteSource)
  const frame=scene.reference?.f??scene.f
  return !source||source.id===l.id||!visual(source)||source.start>frame||source.end<=frame||
    source.opacity<=0||emptyMatte(scene,source,depth+1)
}
function input(r,slot,unit){
  if(slot>=0){r.sample(slot,unit);return}
  const gl=r.gl
  gl.activeTexture(gl.TEXTURE0+unit)
  gl.bindTexture(gl.TEXTURE_2D,r.white)
  gl.activeTexture(gl.TEXTURE0)
}
// Stages 4,5 are reusable footage buffers. 6–8 belong to glow. Each
// nesting level has a pair of independent single-channel coverage targets.
export function resolveTrack(r,scene,l,program,depth=0){
  const list=activeMattes(l)
  if(!list.length||depth>6)return -1
  const gl=r.gl,frame=scene.reference?.f??scene.f
  const pass=r.maskPass??=program(gl,screenVertex,frag)
  let prev=-1
  const blur=clamp(l.matteBlur||0,0,300)
  for(const [index,m] of list.entries()){
    const target=9+2*depth+(index%2)
    let source=sceneItem(scene,m.id)
    if(scene.reference&&source&&source.motionBlur!==true)source=sceneItem(scene.reference,m.id)
    let raw=-1,nested=-1,opacity=0
    if(source&&visual(source)&&source.id!==l.id&&source.start<=frame&&frame<source.end&&source.opacity>0){
      nested=resolveTrack(r,scene,source,program,depth+1)
      // Slot 4 remains valid until another source or a blur writes it.
      // A fixed shape with no camera, parent, lights or time inputs can be
      // reused as the moving title passes through it during the shutter.
      if(r.staticMatte===source&&!scene.camera&&!scene.ortho&&!r.lighting.lights.length)raw=4
      else{
        r.staticMatte=null
        raw=r.renderLayerToStage(scene,source,4,5)
        if(!r.options.referencePath&&raw===4&&scene.reference&&!scene.camera&&!scene.ortho&&
          !r.lighting.lights.length&&source.type==='shape'&&!source.parent&&!source.fx.length&&
          !source.matteSource&&!source.grade&&!source.surfaceTrack&&!source.planePin?.enabled&&
          !source.board&&!source.depthMap?.enabled&&!source.masks?.length&&!source.shadowOnly&&
          !Object.keys(source.k).length&&!Object.values(source.expr||{}).some(Boolean)&&
          !source.musicDrive&&!source.puppet&&source.physics==='off'&&source.reactive==='none')r.staticMatte=source
      }
      opacity=clamp(source.opacity*.01,0,1)
    }
    if(raw<0){r.staticMatte=null;r.target(4,true);raw=4;opacity=0}
    if(blur>.001){
      r.staticMatte=null
      const temp=raw===4?5:4
      r.effect(raw,temp,'blur',[blur,0])
      raw=temp===4?5:4
      r.effect(temp,raw,'blur',[0,blur])
    }
    // No second pass to copy alpha into RGB: the compositor reads only
    // alpha. Slots 4/5 are private until the next top-level resolution.
    if(!depth&&!r.options.referencePath&&list.length===1&&m.mode==='alpha'&&opacity===1&&
      nested<0&&!screenMasks(source)&&!l.matteBlack&&(l.matteWhite??100)===100&&(l.matteMix??100)===100)return raw
    r.target(target)
    const u=pass.use()
    r.sample(raw)
    input(r,prev,1);input(r,nested,3)
    r.mattes.bind(source,scene.p,Math.max(.5,r.w/scene.p.width),scene)
    const black=clamp((l.matteBlack??0)*.01,0,.9999),white=clamp((l.matteWhite??100)*.01,black+.0001,1)
    gl.uniform4f(u.levels,opacity,black,white,0)
    gl.uniform1i(u.channel,Math.max(0,modes.indexOf(m.mode)))
    gl.uniform1i(u.operation,prev<0?-1:ops.indexOf(m.op))
    gl.uniform2f(u.weight,clamp(m.strength*.01,0,1),index===list.length-1?clamp((l.matteMix??100)*.01,0,1):1)
    gl.drawArrays(gl.TRIANGLES,0,3)
    prev=target
  }
  return prev
}

export {frag}
