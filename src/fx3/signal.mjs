import {mixParam,turn} from './common.mjs'
export const signal={
  prefix:'signal',section:'信号故障',category:'风格',tag:'跳帧 故障 断层 信号 数字',animated:true,
  params:[mixParam,['分片数',24,2,400],turn,['更新率',12,0,90,'Hz'],['撕裂',66,-1000,1000,'px'],['闪色',24,0,100,'%'],['种子',11,0,9999]],colors:['#ff6565','#7f98ff'],
  hint:'更新率控制每秒故障次数。拖动种子可选择不同的分片，闪色为零时仅保留位移。',
  common:`
    mat2 spin=twist(radians(p.z));
    vec2 st=center*aspect*spin*p.y,id=floor(st),f=fract(st);
    float x=st.x,y=st.y,i=id.x,j=id.y,t=floor(time*p.w)+p2.z,s=time*p.w;
    float b=noise(id+t),u=noise(vec2(i,t)),v=noise(vec2(j,t)),Y=luma(c);
    vec2 d=vec2(0.);
  `,target:'d',resolve:`
    vec4 sm=atMirror(uv+spin*d*p2.x/res,1.);
    sm.rgb=mix(sm.rgb,sm.a*mix(colorA,colorB,clamp(.5+.5*(d.x-d.y),0.,1.)),p2.y*.01*min(1.,length(d)));
    outColor=mix(src,sm,p.x*.01);
  `,rows:`
Rail|横向脱轨|vec2(step(.66,v)*(v-.8)*6.,.04*(b-.5))
Pack|丢包方阵|step(.72,b)*floor((twoNoise(id+t)-.5)*8.)*.35
Clock|时基漂移|vec2(n1(y*.16,t)*.6,fract(s*.08)-.5)
Roll|拖带卷轴|vec2(v-.5,.3)*pulse(fract(y/p.y-s*.07)-.5,.21)
Tear|锯齿跳线|vec2(fract(x*.23-y*.16+s*.16)-.5,0.)*step(.42,v)
Bleed|亮区误码|vec2(1.-Y,v-.5)*step(.56,max(Y,b*Y*2.))
Cross|十字断码|vec2(step(.8,v)*n1(x,t),step(.8,u)*n1(y,t))
Trap|磁头夹滞|vec2(0.,(f.y-.5)*v*2.)*step(.57,b)
Bit|位移量化|vec2(floor(Y*5.)-2.,b-.5)*vec2(.35,.09)*step(.44,u)
Fold|倒行折返|vec2(-f.x*step(.5,v),f.y*step(.7,b))
Stripe|磁条抖动|vec2(sign(sin(3.*y))*v*v,.18*cos(x*.4+t))
Stretch|竖向断流|vec2((f.x-.5)*.12,(u-.55)*2.)*step(.35,u)
Ghost|同步重影|vec2(.18*sin(y*.8+t)+.68*step(.6,Y),v*.14)
Deck|磁带拱起|vec2(cos(y+t)*.05,fbm1(.14*x,4.)*.65+pulse(y-6.*sin(t),4.)*.8)
Mesh|格栅缺口|vec2(u,-v)*(1.-step(.19,min(f.x,f.y)))*step(.3,b)
Stream|雨列跳格|vec2(u-.5,fract(y/p.y+t*.03+u)-.5)*step(.58,fract(u+t*.045))
Fray|波峰毛刺|vec2(v-.5,b-.5)*pow(abs(sin(.37*y+.06*x+t)),9.)*2.
Code|编码漂块|vec2 g=floor(st/vec2(4.,2.));(twoNoise(g+t)-.5)*step(.38,noise(g.yx-t))*1.7
Repeat|重复采样|vec2(mod(x,4.)*.3-.6,.1*v)*step(.5,noise(vec2(floor(j*.25),t)))
Band|频带重排|vec2(0.,sign(sin(y*.39+t))*floor(v*3.)*.36)
Pixel|碎像边缘|float m=edgeMag(uv,1.5);vec2(b-.5,v-.5)*smoothstep(.1,.65,m)*1.7
Invert|负片闪切|vec2(Y-.5,.1*sin(t))*sign(u*2.-1.)*step(.3,b)
Worm|游移干扰|vec2(cos(x*.24+t),sin(x*.24+t))*pulse(y-5.*sin(x*.2+t),2.6)
Cell|电弧脉络|vec2(.6,-.35)*pulse(vor(st*.28+t*.02)-.32,.18)
Switch|奇偶场偏移|sign(mod(j,2.)-.5)*vec2(.2+v*.6,.12*cos(x+t))
Zip|拉链卡带|vec2(sign(f.x-.5)*v,.36)*pulse(x-6.*n1(y*.2,t),3.)
Oval|扇区坏点|float k=floor(az(st)*4.);vecAngle(k+t)*step(.57,noise(vec2(k,floor(length(st)*.5)+t)))
Slope|斜向脉码|vec2(.7,-.32)*step(.72,noise(vec2(floor(x+y),t)))*(b+.2)
Queue|缓存挤压|vec2(u*v,0.)*pulse(fract(x*.06+.05*s)-.5,.3)
Phase|相位断裂|vecAngle(t+floor(Y*6.)*2.)*step(.5,v)*(.25+Y)
Punch|信号塌点|normal2(st)*step(.54,noise(vec2(floor(length(st)),t)))*sin(t+.66*length(st))
Stitch|帧缝跳点|vec2(v-.5,u-.5)*2.*step(.66,noise(floor(st*vec2(.13,2.))+t))*step(.24,Y)
`}

