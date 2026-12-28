import {cleanGrade,linear} from './grade.mjs'

function curve(...points){return points.map(([x,y])=>[x/100,y/100])}
const identity=linear()
const soft=curve([0,7],[24,22],[53,55],[81,86],[100,96])
const punch=curve([0,0],[22,15],[51,52],[75,83],[100,100])
const low=curve([0,2],[28,15],[60,55],[83,80],[100,96])
const air=curve([0,8],[24,30],[60,72],[84,91],[100,100])
const print=curve([0,4],[20,17],[50,50],[77,84],[100,95])
const amber=curve([0,1],[34,31],[67,72],[100,100])
const dusk=curve([0,13],[27,36],[65,66],[100,94])
const tones=rows=>Array.from({length:8},(_,i)=>rows[i]||[0,0,0])
const catalog=[
  ['日常',[
    ['透亮', {exposure:.18,contrast:8,highlights:-12,shadows:12,vibrance:19,detail:13}],
    ['自然肤色',{warmth:8,tint:4,highlights:-22,shadows:10,contrast:5,bands:tones({0:[3,-6,3],1:[-2,-9,8],2:[-8,-14,3]}),diffusion:10}],
    ['薄雾清晨',{exposure:.22,warmth:-7,saturation:-18,curves:[air],wheels:[[-6,-4,0],[1,-2,0],[5,7,1]],diffusion:18,bloom:22}],
    ['暖阳',{warmth:21,exposure:.18,shadows:9,whites:-14,vibrance:18,wheels:[[-8,-3,-3],[4,2,0],[9,12,0]],bloom:16}],
    ['深蓝时分',{warmth:-19,contrast:12,whites:8,vibrance:10,bands:tones({3:[15,-26,-6],4:[8,18,3],5:[-7,24,-18]}),vignette:18}],
    ['低饱和',{warmth:5,saturation:-40,shadows:16,highlights:-13,curves:[soft],bands:tones({0:[-5,34,4],1:[3,16,2],5:[-9,16,-7]})}]
  ]],
  ['胶片',[
    ['暮色负片',{warmth:8,contrast:5,saturation:-16,curves:[print,amber,identity,dusk],grain:18,grainSize:1.6,vignette:24}],
    ['琥珀海岸',{warmth:8,tint:6,curves:[punch],wheels:[[-25,-5,4],[8,3,1],[14,16,-4]],bands:tones({1:[-5,14,3],3:[-27,-32,-10],5:[-22,15,-13]}),grain:8}],
    ['浅粉反转',{warmth:6,tint:11,saturation:-18,highlights:-8,curves:[air],wheels:[[9,-13,0],[6,-5,4],[9,4,0]],bloom:20,grain:11}],
    ['旧纸放映',{warmth:24,saturation:-58,fade:23,curves:[print],grain:26,grainSize:1.7,grainColor:0,detail:-16,vignette:34}],
    ['钨丝片场',{warmth:-14,tint:7,curves:[print],wheels:[[-16,-10,0],[6,2,-2],[24,17,4]],bloom:24,threshold:71,grain:14,vignette:22}],
    ['北方公路',{warmth:-12,contrast:13,fade:8,saturation:-30,curves:[soft],bands:tones({2:[-15,7,-12],3:[-19,-16,-7],5:[0,3,-18]}),detail:20,grain:9}]
  ]],
  ['夜景',[
    ['霓虹街口',{contrast:16,vibrance:25,tint:7,wheels:[[-9,-27,-4],[6,-17,1],[27,-8,1]],bands:tones({4:[-10,25,0],5:[11,22,-5],7:[-10,28,4]}),bloom:24,threshold:54,vignette:22}],
    ['午夜钴蓝',{exposure:-.18,contrast:17,warmth:-16,wheels:[[-12,-22,-5],[-4,-13,1],[3,-3,0]],curves:[low],saturation:-16,detail:12,vignette:26}],
    ['红色信号',{contrast:18,blacks:-8,highlights:9,wheels:[[9,-9,-3],[9,-3,0],[8,-2,3]],bands:tones({0:[-4,22,0],1:[-20,6,-4],2:[-21,-77,-5],3:[0,-100,-2],4:[0,-100,-6],5:[0,-100,-10],6:[0,-85,-6],7:[18,-45,-3]})}],
    ['冷银',{warmth:-21,highlights:6,blacks:-5,vibrance:-14,saturation:-42,curves:[punch],detail:33,grain:9}],
    ['紫电',{contrast:17,vibrance:30,wheels:[[1,-18,-2],[14,-19,0],[1,-4,5]],bands:tones({4:[15,16,-3],5:[19,38,2],6:[8,14,0]}),bloom:18,threshold:56}],
    ['月光漫反射',{exposure:-.12,warmth:-17,tint:-3,curves:[soft],saturation:-35,bloom:43,threshold:44,radius:32,diffusion:25,vignette:31}]
  ]],
  ['黑白',[
    ['银盐',{saturation:-100,contrast:13,curves:[print],grain:24,grainColor:0,detail:18,vignette:17}],
    ['硬光',{saturation:-100,contrast:39,pivot:53,blacks:-9,whites:11,detail:40,curves:[punch]}],
    ['纸白',{saturation:-100,exposure:.28,contrast:9,curves:[air],grain:12,grainColor:0,diffusion:17}],
    ['暗房',{saturation:-100,contrast:8,curves:[low],detail:14,grain:22,grainColor:0,vignette:49,reach:66}],
    ['硒调',{saturation:-100,curves:[soft,identity,identity,dusk],grain:15,grainColor:0,bloom:8}],
    ['棕褐印相',{saturation:-100,curves:[print,amber,identity,low],grain:18,grainColor:0,vignette:30}]
  ]]
]
export const gradePresets=catalog.flatMap(([group,items],i)=>items.map(([name,v],j)=>({
  id:'base-'+i+'-'+j,name,group,grade:cleanGrade({...v,name})
})))
export const presetGroups=[...catalog.map(a=>a[0]),'我的']

