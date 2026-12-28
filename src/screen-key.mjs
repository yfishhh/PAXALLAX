export const keyColors=[
  ['绿幕','#00ff00'],['蓝幕','#0000ff'],['红幕','#ff0000'],['黑幕','#000000'],['白幕','#ffffff']
]
export const keySpec=['一键去幕','色彩',[
  ['底色容差',40,0,100,'%'],['边缘柔和',32,0,100,'%'],['净化溢色',75,0,100,'%'],['阴影兼容',82,0,100,'%'],
  ['边缘收缩',0,-4,4,'px'],['边缘羽化',.6,0,6,'px'],['前景保护',8,0,100,'%'],['效果强度',100,0,100,'%']
],['#00ff00']]
export const toHex=rgb=>'#'+rgb.map(v=>Math.min(255,Math.max(0,Math.round(v))).toString(16).padStart(2,'0')).join('')
export function samplePlate(canvas,x,y,r=2){
  const i=Math.round(x*(canvas.width-1)),j=Math.round(y*(canvas.height-1))
  const a=canvas.getContext('2d').getImageData(i-r,j-r,2*r+1,2*r+1).data
  const colors=[[],[],[]]
  for(let i=0;i<a.length;i+=4)if(a[i+3]>24)for(let j=0;j<3;j++)colors[j].push(a[i+j])
  if(!colors[0].length)return null
  return toHex(colors.map(values=>values.sort((a,b)=>a-b)[values.length>>1]))
}
// Quantize by hue rather than raw RGB so folds and shadows vote for the
// same cloth. Border pixels count more than the center of the subject.
export function dominantScreen(data,w,h){
  const bins=new Map()
  let total=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=(y*w+x)*4
    if(data[k+3]<160)continue
    const r=data[k],g=data[k+1],b=data[k+2],lo=Math.min(r,g,b),hi=Math.max(r,g,b)
    const sat=(hi-lo)/(hi+1),key=hi-lo>18&&sat>.17
    const hue=Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b)
    const bucket=key?(Math.round(hue*12/Math.PI)+24)%24:24+Math.floor((lo+hi+20)/60)
    const border=Math.min(x/w,y/h,(w-1-x)/w,(h-1-y)/h)
    const weight=border<.05?4.2:border<.125?2.2:border<.25?1.1:.4
    total+=weight
    const bin=bins.get(bucket)||{rgb:[0,0,0],n:0,votes:0,edges:0,match:0,swatch:-1}
    const gain=weight*(key?.5+hi/255:1)
    // Keep a weighted majority candidate per hue. Generated plates often have
    // a perfectly solid fill with a handful of anti-aliased boundary pixels.
    const swatch=(r<<16)|(g<<8)|b
    bin.match+=swatch===bin.swatch?gain:-gain
    if(bin.match<0){bin.swatch=swatch;bin.match=-bin.match}
    bin.n+=gain
    bin.votes+=weight*(key?1.28:1)
    bin.edges|=(x<w*.05?1:0)|(y<h*.05?2:0)|(x>=w*.95?4:0)|(y>=h*.95?8:0)
    for(let j=0;j<3;j++)bin.rgb[j]+=gain*data[k+j]
    bins.set(bucket,bin)
  }
  let winner,score=0
  for(const bin of bins.values()){
    const n=bin.edges.toString(2).replaceAll('0','').length
    const strength=bin.votes*(.3+.175*n)
    if(strength>score){score=strength;winner=bin}
  }
  if(!winner||score<total*.22)return null
  if(winner.match>winner.n*.48)return '#'+winner.swatch.toString(16).padStart(6,'0')
  return toHex(winner.rgb.map(v=>v/winner.n))
}
export function estimateScreen(input){
  try{
    if(!input||input.readyState<2)return null
    const canvas=document.createElement('canvas'),size=64
    canvas.width=canvas.height=size
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(input,0,0,size,size)
    return dominantScreen(ctx.getImageData(0,0,size,size).data,size,size)
  }catch{return null}
}

// Operates on premultiplied RGBA. Both the inspector and the render pipeline
// use this program. Neutral backgrounds use brightness and channel extrema.
export const screenKeyShader=`
float skMax(vec3 v){return max(v.r,max(v.g,v.b));}
float skMin(vec3 v){return min(v.r,min(v.g,v.b));}
vec3 skChroma(vec3 v){return v-vec3(dot(v,vec3(.33333333)));}
float skFactor(vec3 c){
  float tol=p.x*.01,soft=p.y*.01,shadow=p.w*.01;
  float peak=skMax(colorA),spread=peak-skMin(colorA);
  if(spread<.085){
    vec3 delta=abs(c-colorA);
    float d=mix(dot(delta,vec3(.2126,.7152,.0722)),skMax(delta),.84);
    float low=tol*.23*(.45+shadow*.65);
    return smoothstep(low,low+.004+soft*.44,d);
  }
  vec3 axis=skChroma(colorA),v=skChroma(c);
  float d=length(axis/max(.001,length(axis))-v/max(.001,length(v)))*.5;
  float top=skMax(c),sat=(top-skMin(c))/max(.01,top);
  float satKey=spread/max(.01,peak);
  float satDiff=abs(sat-satKey)*(.54+.13*(1.-shadow));
  float light=abs(top-peak)*(.52-.5*shadow);
  // A joint color-distance test preserves warm foreground detail on reds
  // and differentiates skin and fabric from moderately saturated backdrops.
  float err=length(vec3(1.16*d,satDiff,light));
  float low=.004+tol*.41;
  float opacity=smoothstep(low,low+.012+soft*.53,err);
  // Protect neutral hair, shadows and nearly black noise even when a large
  // color tolerance is selected. Only the selected hue can be suppressed.
  float darkGuard=1.-smoothstep(.014,.085,top-skMin(c));
  return max(opacity,darkGuard);
}
float skAt(vec2 xy){
  vec4 c=at(xy);
  return c.a<.001?0.:skFactor(c.rgb/c.a);
}
vec4 keyScreen(vec4 src,vec2 coord){
  if(src.a<.0001)return vec4(0.);
  vec3 color=src.rgb/src.a;
  float keep=skFactor(color),raw=keep,contract=p2.x,feather=p2.y;
  if(abs(contract)>.001||feather>.001){
    vec2 stepUV=1./res;
    vec2 dist=max(stepUV*max(abs(contract),feather),.6/vec2(textureSize(source,0)));
    float a=skAt(coord+vec2(dist.x,0.)),b=skAt(coord-vec2(dist.x,0.)),d=skAt(coord+vec2(0.,dist.y)),e=skAt(coord-vec2(0.,dist.y));
    float lo=min(min(a,b),min(d,e)),hi=max(max(a,b),max(d,e));
    float strength=clamp(abs(contract),0.,1.);
    keep=mix(keep,contract>0.?min(lo,keep):max(hi,keep),strength);
    float avg=(a+b+d+e+4.*raw)*.125;
    keep=mix(keep,avg,smoothstep(0.,2.,feather)*.82);
  }
  float protect=clamp(p2.z*.01,0.,1.);
  keep=mix(keep,smoothstep(.0,.52,keep),protect);
  float clean=p.z*.01;
  vec3 foreground=color;
  if(skMax(colorA)-skMin(colorA)<.085){
    vec3 removed=(color-colorA*(1.-keep))/max(.038,keep);
    foreground=mix(color,clamp(removed,0.,1.),clean);
  }else{
    vec3 axis=normalize(skChroma(colorA));
    vec3 tint=skChroma(color);
    float excess=max(0.,dot(tint,axis));
    float cosAngle=excess/max(.001,length(tint));
    float spill=smoothstep(.52,.99,cosAngle);
    float edge=1.-smoothstep(.62,1.,raw);
    foreground-=axis*excess*clean*spill*edge;
  }
  return mix(src,vec4(clamp(foreground,0.,1.),1.)*(src.a*clamp(keep,0.,1.)),p2.w*.01);
}
`
