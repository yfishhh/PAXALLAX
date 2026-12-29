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
const ramp=(mapColors,mapMix,mapMid=50,mapLuma=0)=>({mapColors,mapMix,mapMid,mapLuma})
const richShadows=curve([0,38],[28,62],[58,54],[90,35],[100,30])
const softColors=curve([0,49],[26,52],[58,46],[88,38],[100,34])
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
  ]],
  ['人像',[
    ['瓷白柔光',{exposure:.24,tint:5,highlights:-24,whites:5,shadows:13,relations:{4:softColors},bands:tones({1:[-4,-10,7]}),detail:-15,diffusion:21,bloom:12}],
    ['午后茶室',{warmth:13,contrast:8,curves:[print],wheels:[[-13,2,2],[8,4,0],[13,8,0]],bands:tones({2:[-16,-18,0],3:[-20,-44,6]}),halation:22,radius:11,grain:9}],
    ['清透冷白',{warmth:-13,shadows:12,channels:[[99,4,-3,1],[3,96,1,0],[8,-12,102,3]],keepLuma:true,bands:tones({0:[8,-9,6],1:[1,-5,11],4:[4,13,0]}),detail:6}],
    ['蜜桃逆光',{exposure:.1,warmth:7,tint:6,curves:[air],...ramp(['#371e4b','#e58c88','#fff3cc'],24,56,38),halation:46,threshold:64,radius:21}],
    ['舞台肖像',{contrast:15,whites:-7,blacks:-4,relations:{3:richShadows},wheels:[[-4,-13,-1],[7,4,0],[3,1,0]],vignette:32,reach:62,detail:16}],
    ['阴天素描',{saturation:-45,contrast:17,warmth:-5,curves:[soft],channels:[[109,-6,-3,0],[8,96,-4,0],[12,9,79,0]],grain:15,grainColor:0}]
  ]],
  ['动画',[
    ['晴空列车',{exposure:.15,vibrance:28,curves:[punch],bands:tones({2:[-9,-7,7],3:[-17,22,5],4:[0,26,2],5:[-9,15,9]}),bloom:12,detail:15}],
    ['樱色分镜',{shadows:15,tint:9,contrast:-6,relations:{4:softColors},...ramp(['#382857','#f7b0c5','#fff8df'],35,59,25),diffusion:16}],
    ['青蓝线稿',{channels:[[82,0,18,0],[-9,94,15,0],[-3,3,100,0]],keepLuma:true,detail:61,contrast:22,blacks:-5,curves:[print],vibrance:21}],
    ['海风汽水',{warmth:-8,shadows:11,contrast:11,bands:tones({3:[21,-9,5],4:[-9,25,7],5:[-27,12,10]}),wheels:[[-12,-11,0],[-4,6,1],[11,12,0]],halation:25,halationHue:194}],
    ['赤橙爆裂',{contrast:26,whites:9,curves:[punch],bands:tones({0:[10,27,0],1:[-10,30,2],3:[-20,-62,0],5:[12,-45,-8]}),halation:59,threshold:57,radius:12,detail:24}],
    ['夜航来信',{exposure:-.16,contrast:21,channels:[[94,-12,18,1],[2,76,22,-1],[3,9,95,3]],wheels:[[-8,-18,-3],[3,-11,0],[27,10,1]],halation:27,halationHue:313,vignette:21}]
  ]],
  ['舞台',[
    ['频闪银幕',{contrast:29,curves:[low],saturation:-68,detail:27,whites:16,halation:56,halationHue:206,radius:12,threshold:55}],
    ['蓝紫巡演',{tint:6,blacks:-10,contrast:18,wheels:[[9,-29,-5],[-13,-18,2],[27,-9,0]],relations:{3:richShadows},bloom:18,halation:37,halationHue:255}],
    ['红灯暗场',{...ramp(['#070410','#9f051a','#fff2c2'],79,60,12),contrast:20,curves:[low],halation:42,halationHue:2,radius:26,grain:9}],
    ['金属低音',{warmth:-11,saturation:-19,contrast:23,channels:[[105,-6,1,0],[9,80,11,-2],[12,-21,112,-1]],detail:49,grain:11,vignette:21,relations:{4:softColors}}],
    ['洋红追光',{...ramp(['#0e0a29','#923972','#ffd9c7'],39,57,60),tint:13,curves:[punch],bloom:29,threshold:69,halation:38,halationHue:327}],
    ['落幕余烬',{warmth:16,whites:-11,wheels:[[-14,-10,-2],[10,1,-2],[15,12,1]],curves:[print],halation:71,halationHue:21,radius:22,grain:18,vignette:38}]
  ]],
  ['映射',[
    ['蓝晒海报',{...ramp(['#050926','#1c52cd','#e7fdff'],100,51,11),contrast:17,grain:15,grainColor:0,detail:23}],
    ['暮紫烫金',{...ramp(['#151024','#814086','#ffdb87'],100,42,13),curves:[punch],halation:23}],
    ['黑樱桃',{...ramp(['#090707','#891333','#fff3f2'],100,62),contrast:23,detail:12,grain:8}],
    ['铜版蚀刻',{...ramp(['#181313','#b06535','#fff1bf'],100,47,24),contrast:34,detail:52,grain:24,grainColor:0}],
    ['反相月食',{...ramp(['#ffe4cf','#6653a8','#060714'],100,44),curves:[soft],vignette:18}],
    ['深海荧光',{...ramp(['#050519','#0e6897','#f9ffc3'],91,63,26),curves:[low],bloom:28,threshold:57,halation:30,halationHue:181}]
  ]]
]
export const gradePresets=catalog.flatMap(([group,items],i)=>items.map(([name,v],j)=>({
  id:'base-'+i+'-'+j,name,group,grade:cleanGrade({...v,name})
})))
export const presetGroups=[...catalog.map(a=>a[0]),'我的']

