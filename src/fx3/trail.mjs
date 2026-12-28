import {mixParam,turn,center} from './common.mjs'
export const trail={
  prefix:'trail',section:'轨迹虚化',category:'模糊',tag:'拖影 散焦 景深 虚化 路径',
  params:[mixParam,['半径',18,0,800,'px'],turn,['纵横比',92,0,500,'%'],...center,['高光权重',24,0,300,'%'],['采样数',17,3,41]],
  hint:'按不同光斑形状或运动轨迹采样。增加高光权重保留亮点，预览卡顿时可先调低采样数。',
  common:`
    mat2 spin=twist(radians(p.z));
    vec2 z=(uv-p2.xy*.01)*aspect*spin;
    float r=length(z),h=az(z),Y=luma(c);
    vec2 n=normal2(z),d=vec2(0.);
    vec4 sum=vec4(0.);float total=0.,N=floor(p2.w+.5);
    for(int it=0;it<41;it++){
      if(float(it)>=N)break;
      float j=float(it),q=j/(N-1.),u=q*2.-1.,t=q*TAU,b=(j+.5)/N;
  `,target:'d',resolve:`
      vec4 k=atMirror(uv+spin*(d*vec2(1.,p.w*.01))*p.y/res,1.);
      float weight=1.+p2.z*.01*square(luma(k.rgb))*3.;
      sum+=k*weight;total+=weight;
    }
    outColor=mix(src,sum/total,p.x*.01);
  `,rows:`
Arc|弯月拖光|vec2(u,.76*u*u)
Hour|沙漏光斑|vec2(u*cos(t),u)
Ring|空心环斑|vecAngle(t)
Tri|三角散焦|vecAngle(t)/max(.1,ngon(vecAngle(t),3.)*1.8)
Square|方框散焦|vecAngle(t)*.72/boxLen(vecAngle(t))
Star|星芒虚焦|vecAngle(t)*(.63+.37*cos(t*5.))
Crown|锯齿光轮|vecAngle(t)*(.4+.6*tri(7.*q))
Comma|逗号焦影|vecAngle(t*.69)*sqrt(q)
Twist|盘旋残光|vecAngle(t*2.)*q
Spiral|收束速线|vecAngle(h+q*1.6)*r*2.*q
Bow|蝴蝶光阑|vec2(cos(t),sin(t*2.)*.6)
Fork|分岔快门|vec2(q,sign(mod(j,2.)-.5)*q*.68)
Wobble|急刹余震|vec2(cos(t*1.5),.6*sin(t*3.))*exp(-1.8*q)
Starfish|海星散焦|vecAngle(floor(q*4.999)*TAU*.2)*fract(b*5.)
Comb|梳状重影|vec2(floor(u*2.+.5)*.5,.36*fract(4.*q))
Diam|菱形孔径|vecAngle(t)*sqrt(b)/taxi(vecAngle(t))
Oval|猫眼焦斑|twist(h)*vec2(.5*cos(t)*(1.-.6*r),sin(t))
Aperture|六叶散景|vec2 v=vecAngle(j*2.4);v*sqrt(b)*.85/ngon(v,6.)
Disperse|烟花扩散|vecAngle(j*2.4+h)*b*b*(.35+2.*r)
Field|景深分区|vecAngle(j*2.4)*sqrt(b)*smoothstep(.02,.42,abs(z.y-.15*z.x))
Contour|轮廓方向柔化|vec2 g=vec2(luma(at(uv+vec2(.002,0.)).rgb),luma(at(uv+vec2(0.,.003)).rgb))-Y;u*cw(normal2(g))
Light|高光拉影|vec2(q*sqrt(Y)*1.7,.08*cos(t))
Dark|暗部扩散|vecAngle(j*2.4)*sqrt(b)*(1.-Y)
Radial|透视弧线|r*(vecAngle(h+u*.85)-n)*2.
Tilt|侧风拖尾|vec2(q,sin(q*PI)*z.y)*sign(z.x+.0001)
Scatter|跳格拖尾|vec2(floor(q*5.)*.3,floor(q*5.)*.08)*sign(mod(j,2.)-.5)
Heart|心形散景|vec2(sin(t)*sin(t)*sin(t),.82*cos(t)-.32*cos(2.*t)-.125*cos(3.*t)-.065*cos(4.*t))
Knot|纽结散焦|vec2(cos(2.*t),sin(3.*t))*.82
Petal|梅花散焦|vecAngle(t)*cos(t*3.)
Prism|三束分光|vecAngle(floor(b*3.)*TAU/3.)*fract(b*3.)
Pendulum|摆锤拖光|vec2(sin(u*1.9),.5-cos(u*1.9))*.8
Etch|断续风痕|vec2((2.*step(.45,q)-1.)*(.4+.6*abs(u)),.13*sin(t*4.))
`}

