import {puppetVertex} from '../puppet-draw.mjs'
import * as sh from '../shaders.mjs'
import {addFragment,fourFragment,resolveFragment} from '../motion-blur.mjs'
import {classify,expand,blur} from '../glow-tiles.mjs'
import {shadowVertex,shadowFragment,fogFragment} from '../lighting-shader.mjs'
import {frag} from '../matte-pass.mjs'
import {gradeFragment} from '../grade-shader.mjs'
import {locate,save,coverage} from '../title-fade-shaders.mjs'
import {flowFragments} from '../flow-gl.mjs'
import * as particles from '../particle-draw.mjs'
import * as repeater from '../repeater-draw.mjs'
import {prefilter} from '../depth/lens.mjs'
import {refineFragment,resultFragment} from '../depth/shaders.mjs'

// Kept in the compiled DLL and in the JS packet writer. Version 4 adds
// the in-device video opcode and its separate decoder transaction.
export const protocolVersion=4

const variant=(s,name)=>s.replace('#version 300 es','#version 300 es\n#define '+name+' 1')
const plain=s=>variant(s,'NO_SCENE_LIGHTS')

let library
export const colorPass='orderedColor'
export function shaderLibrary(){
  if(library)return library
  const v=sh.screenVertex
  return library=new Map([
    ['screen',v],['plane',sh.planeVertex],['mesh',sh.meshVertex],['particles',particles.vertex],
    ['copies',repeater.vertex],['locate',locate],['shadow',shadowVertex],
    ['card',plain(sh.planeFragment)],['litCard',sh.planeFragment],['model',plain(sh.meshFragment)],['litModel',sh.meshFragment],
    ['particle',particles.fragment],['repeat',repeater.fragment],['save',save],['fade',coverage],
    ['shadowDepth',shadowFragment],['fog',fogFragment],['matte',frag],
    ['blend',sh.blendFragment],['lanes',variant(sh.blendFragment,'SHUTTER_LANE')],['normal',sh.normalFragment],
    ['add',addFragment],['four',fourFragment],['resolve',resolveFragment],
    ['classify',classify],['expand',expand],['blur',blur],['grade',gradeFragment],
    ['prefilter',prefilter],['refine',refineFragment],['depth',resultFragment],
    [colorPass,sh.orderedColorFragment()],
    ...flowFragments.map((v,i)=>['flow'+i,v]),
    ...sh.fxChunkSources.map((v,i)=>['fx'+i,v]),['puppet',puppetVertex]
  ])
}
export function libraryKey(library){
  // Detect stale builds before the first native draw. This tag covers the
  // shader inputs only. The desktop runtime accepts no executable bytecode.
  let h=2166136261
  for(const [name,src] of library){
    const code=name+'\n'+src
    for(let i=0;i<code.length;i++)h=Math.imul(h^code.charCodeAt(i),16777619)
  }
  return (h>>>0).toString(16)
}
