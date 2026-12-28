import {mixParam,writeRGB} from './common.mjs'
export const grade={
  prefix:'grade',section:'分光调色',category:'色彩',tag:'对比 调色 色调 胶片 亮度',
  params:[mixParam,['中点',48,2,98,'%'],['色相偏转',0,-360,360,'°'],['饱和度',100,0,250,'%'],['色带浓度',54,0,100,'%'],['对比',100,0,300,'%']],
  colors:['#365698','#ffbc81'],
  hint:'色带在不同明度区间重新分配颜色。中点移动暗部与亮部分界。',
  common:`
    float cut=p.y*.01,Y=luma(c),L=smoothstep(.0,cut,Y)*.5+.5*smoothstep(cut,1.,Y),M=4.*L*(1.-L);
    float lo=min(c.r,min(c.g,c.b)),hi=max(c.r,max(c.g,c.b)),sat=hi-lo;
    vec3 A=colorA,B=colorB,G=vec3(Y),d=c-Y,H=mix(A,B,L);
    vec3 paint=vec3(0.);
  `,target:'paint',resolve:`
    paint=mix(paint,paint*H*1.48,p2.x*.004);
    paint=mix(vec3(luma(paint)),hueShift(paint,p.z),p.w*.01);
    paint=(paint-.5)*p2.y*.01+.5;
    `+writeRGB,
  rows:`
Fog|雾面染印|c*(.72+.15*L)+A*.35*(1.-L)+B*.18*L
Coal|煤灰分色|mix(c*.38,vec3(hi),L)+d*.3+B*L*L*.14
Band|夹层色带|mix(c,mix(A,B,Y),M*.8)
Cross|交叉冲洗|vec3(smoothstep(.1,.94,c.r),pow(max(c.g,0.),.9),.16+.76*c.b)
Milk|乳白高调|sqrt(max(c,0.))*.82+vec3(.15)+B*L*.08
Steel|钢蓝银幕|G*1.12+d*.26+A*(1.-L)*.23-B*.05
Wick|灯芯保色|mix(G*.72+A*.14,c,smoothstep(.02,.65,c.r-c.b))
Slate|冷灰留蓝|mix(G,c*1.23,smoothstep(.0,.36,c.b-c.r))*.96
Acid|反转染料|1.-mix(1.-c,abs(c.brg-.63)*1.75,.72)
Braid|通道编织|mix(c.gbr,c.brg,M)
Grind|颗粒提纯|floor(c*4.+vec3(.42,.12,.8))/4.+d*.24
Knee|高光软膝|c/(.88+c*.52)+B*.11*L
CoalRed|红外黑阶|vec3(.9*c.b+.11*c.r,lo+.1*c.g,.76*c.g+.12*c.b)+A*L*.18
Split|分频漂白|mix((c+c.bgr)*.5,1.-(1.-c)*(1.-G),L)
Peak|峰值取色|mix(c,step(vec3(hi-.05),c)*Y*1.62,sat)
Ink|溶墨暗调|mix(A*.18,vec3(1.),vec3(L*L))+d*.44
Mono|明暗反差染|mix(B,A,smoothstep(.23,.83,abs(L-.5)*2.))*Y*1.7
Ice|琥珀映冰|mix(mix(A,c,lo),mix(B,c,sat),M)*(.33+Y)
Halo|银白肩部|c+M*.18*B+vec3(L*L*.2)-.06
Freeze|极冷阴影|vec3(c.r*L,c.g*(.7+.45*L),c.b*.8+.25*(1.-Y))+A*.1
Wave|正弦感光|.5-.45*cos(c*vec3(4.,5.,6.))
Gamma|彩色幂曲线|pow(max(c,0.),vec3(.7,1.3,.91)+A*.2)
Stain|暗红转印|mix(vec3(c.r*.78,c.g*.62,c.b*.51),B,step(.49,L)*.44)
Neg|负片留亮|mix(1.-c,c,smoothstep(.18,.76,L))
Dodge|分色增光|1.-(1.-c)*(1.-H*M*.65)
Delta|色差假彩|vec3(abs(c.r-c.b),abs(c.g-c.r),abs(c.b-c.g))*1.63+.3*G
Dusk|晚霞留白|mix(vec3(hi*.65,lo*.8,Y*.82),1.-(1.-c)*(1.-B*.58),L)
Velvet|丝绒浓度|mix(c*c*(3.-2.*c),c+.14*H,sat)
Atlas|四色等高|mix(mix(A*.38,A,step(.26,L)),mix(B,vec3(.98),step(.8,L)),step(.52,L))
Neutral|中性色着染|mix(c,H*(.36+Y),1.-smoothstep(.05,.58,sat))
Dual|互补暗角调色|mix(c,1.-H,abs(c.g-c.r)*.75)+d*.38
Kohl|黑金轮廓色|mix(A*.06,B*1.16,smoothstep(.14,.94,hi*L))+vec3(lo*.2)
`}

