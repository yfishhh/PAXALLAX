import {strength,turn} from './common.mjs'

// A highlight gather in source pixels. Each PS invocation uses a bounded
// number of taps. Threshold uses straight luma, the energy uses coverage.
export const diffraction={
  prefix:'spark',category:'光影',section:'衍射与散光',tag:'灯光 光学 星芒 散景 高光 闪耀 拖尾 diffraction flare anamorphic glint star',latest:true,
  params:[strength,['光芒长度',38,1,720,'px'],turn,['高光起点',58,0,100,'%'],['亮点增益',158,0,650,'%'],['染色比例',58,0,100,'%'],['亮点柔度',20,1,100,'%'],['采样数',24,6,48]],
  colors:['#86baff','#ffceac'],
  hint:'从画面亮部生成星芒和散光。降低高光起点可捕捉暗处灯光，增大采样数可减轻长光线的断纹。',
  common:`
    if(p.x<=0.){outColor=src;return;}
    vec3 energy=vec3(0.);
    float countFx=floor(p2.w+.5),totalFx=0.,rad=radians(p.z);
    for(int j=0;j<48;j++){
      float i=float(j);
      if(i>=countFx)break;
      float q=(i+.5)/countFx,u=2.*q-1.,k=q;
      float fade=1.,ink=q;
      vec2 delta=vec2(0.);
  `,target:'delta',resolve:`
      vec2 point=uv+delta*p.y/res;
      float w=fade*(1.-.77*k);
      totalFx+=w;
      if(any(lessThan(point,vec2(0.)))||any(greaterThan(point,vec2(1.))))continue;
      vec4 px=at(point);
      float Y=luma(px.rgb)/max(px.a,.00001);
      float cut=p.w*.01,soft=p2.z*.005;
      float bright=smoothstep(cut-soft,cut+soft,Y);
      vec3 tinted=mix(px.rgb,px.a*Y*mix(colorA,colorB,ink),p2.y*.01);
      energy+=w*bright*tinted;
    }
    vec3 lightFx=clamp(energy*p2.x*.01/max(totalFx,.0001),0.,1.);
    float alphaFx=max(lightFx.r,max(lightFx.g,lightFx.b));
    vec4 resultFx=vec4(src.rgb+lightFx*(1.-src.rgb),a+alphaFx*(1.-a));
    outColor=mix(src,resultFx,p.x*.01);
  `,
  rows:`
Anamorph|宽银幕光划|k=abs(u);vecAngle(rad)*u
Cross|十字衍射|float ray=mod(i,4.);ink=.5+.5*cos(ray*PI*.5);vecAngle(rad+ray*PI*.5)*q
Hex|六芒滤镜|float ray=mod(i,6.);ink=mod(ray,2.);vecAngle(rad+ray*TAU/6.)*sqrt(q)
Halo|高光环斑|k=.5;ink=.5+.5*sin(q*TAU);vecAngle(rad+q*TAU)*(.48+.07*cos(q*TAU*6.))
Swirl|旋涡散景|float ray=mod(i,2.)*PI;vecAngle(rad+ray+q*3.5)*q
Fan|扇形炫光|float angleFx=rad+(mod(i,4.)-1.5)*.31;vecAngle(angleFx)*q
Comet|彗尾散光|float s=mod(i,2.)*2.-1.;twist(rad)*vec2(q,.63*q*q+s*.068*q)
Prism|光谱星雨|k=abs(u);ink=step(.0,u);float b=mod(i,3.)-1.;twist(rad)*vec2(u,b*(.05+.19*k))
`
}
