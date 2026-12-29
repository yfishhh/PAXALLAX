import {strength,phase} from './common.mjs'

// A common contour field accepts cut-out glyphs and ordinary footage.
// For translucent sources, grow only the portions explicitly painted by a row.
export const letter={
  prefix:'letter',category:'风格',section:'字形与轮廓',tag:'字幕 歌词 PV 文字 描边 剪影 标题 typography text outline edge bevel lyric',latest:true,animated:true,
  params:[strength,['轮廓半径',8,1,140,'px'],['方向角',35,-720,720,'°'],['流速',.42,-5,5],phase,['内部对比',77,0,200,'%'],['光带宽度',34,1,100,'%'],['光带间距',120,4,2400,'px']],
  colors:['#503ffa','#ffdcac'],
  hint:'优先使用透明文字、图标或抠像素材。在不透明画面中，内部对比决定是否提取明暗边界。流速为 0 时可用相位手动控制。',
  common:`
    if(p.x==0.){outColor=src;return;}
    float t=time*p.w+p2.x/360.,rad=radians(p.z);
    vec2 dir=vecAngle(rad);
    float slide=dot(loc,dir)/p2.w-t;
    float trailFx=pulse(stripe(slide),p2.z*.005);
    float inside=0.,outside=0.,Y=luma(c),contrastFx=0.,raiseFx=0.;
    vec2 normalFx=vec2(0.);
    for(int j=0;j<12;j++){
      float theta=float(j)*TAU/12.;
      vec2 v=vecAngle(theta);
      vec4 q=at(uv+v*p.y/res);
      vec4 halfPx=at(uv+v*.48*p.y/res);
      outside=max(outside,max(q.a,halfPx.a)-a);
      inside=max(inside,a-min(q.a,halfPx.a));
      float yDelta=Y*q.a-luma(q.rgb);
      contrastFx=max(contrastFx,abs(yDelta));
      normalFx+=v*(a-q.a+yDelta*p2.y*.01);
      raiseFx=max(raiseFx,abs(luma(q.rgb)-luma(halfPx.rgb)));
    }
    float rim=clamp(max(inside,contrastFx*a*p2.y*.015),0.,1.);
    float strokeFx=max(rim,outside);
    float side=dot(normal2(normalFx),dir);
    vec3 pigment=mix(colorA,colorB,trailFx);
    float cover=a;
    vec3 inkFx=src.rgb;
  `,target:'inkFx',resolve:`
    outColor=mix(src,vec4(clamp(inkFx,0.,cover),cover),p.x*.01);
  `,
  rows:`
Inline|双色包边|cover=min(1.,a+outside);mix(src.rgb,colorB*a,rim)+outside*mix(colorA,colorB,.2*trailFx)
Light|描边流光|cover=min(1.,a+outside*trailFx);src.rgb+(cover-src.rgb)*pigment*max(0.,strokeFx*(.42+.58*trailFx))
Bevel|斜面烫银|float v=.5+.5*sin(11.*side+t*TAU);vec3 foil=mix(colorA,colorB,v);mix(src.rgb,foil*a,max(rim,raiseFx*.77))
Cut|镂空灯管|float film=clamp(.12+1.8*strokeFx,0.,1.);cover=min(1.,a*film+outside);cover*mix(c,pigment,smoothstep(.01,.33,strokeFx))
Shadow|双色错版字|vec2 d=dir*p.y/res*(.8+.27*sin(TAU*t));vec4 q=at(uv-d),b=at(uv+d);float k=max(q.a,b.a);cover=max(a,k);src.rgb*.7+.3*vec3(q.r,src.g,b.b)*a+(cover-a)*mix(colorA,colorB,step(q.a,b.a))
Chisel|凿刻阴影|float h=clamp(.5+.5*side+.21*sin(t*TAU),0.,1.);vec3 deep=mix(c*.25+colorA*.25,c*.65+colorB*.6,h);mix(src.rgb,deep*a,rim)
Dashed|虚线切边|float d=smoothstep(.42,.49,tri(slide))*strokeFx;cover=min(1.,a+outside*d);mix(src.rgb,colorB*a,d)+colorA*outside*d
Ribbon|丝带扫字|float band=smoothstep(.07,.95,trailFx);cover=min(1.,a+outside*.46);mix(src.rgb,pigment*a,.13+.27*rim+.6*band)+outside*.46*colorB
`
}
