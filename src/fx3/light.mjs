import {strength,turn,speed,phase,center,beam,writeRGB} from './common.mjs'
export const light={
  prefix:'light',section:'光场与投影',category:'光影',tag:'布光 追光 透光 光学 投影',animated:true,
  params:[strength,['尺度',40,1,400,'%'],turn,['漂移',.12,-6,6],...center,phase,['阴影',15,0,100,'%'],['聚光',110,4,500,'%']],colors:beam,
  hint:'光场与图层明暗混合。移动中心控制落点，调节聚光或阴影突出主体。',
  common:`
    float t=time*p.w*TAU+radians(p2.z);
    vec2 z=(uv-p2.xy*.01)*aspect*twist(radians(p.z))*100./p.y;
    float x=z.x,y=z.y,r=length(z),h=az(z),Y=luma(c),m=0.;
  `,target:'m',resolve:`
    float w=pow(clamp(m,0.,1.),p3.x*.01);
    vec3 tone=mix(colorA,colorB,.5+.5*sin(.98*x+t+2.*y));
    vec3 paint=1.-(1.-c*(1.-p2.w*.01*(1.-w)))*(1.-tone*w);
  `+writeRGB,
  rows:`
Spot|漫射柔光箱|exp(-1.8*square(sdBox(z,vec2(.55,.24))))
Cove|幕墙反光|exp(-square(y-.35*cos(x+t))*.94)*(.68+.29*cos(4.*x+t))
Cinema|放映窗光|float d=max(.04,1.4-y);pulse(x/d-.34*sin(t),.53)*smoothstep(-1.4,1.2,y)
Venetian|纱帘光栅|smoothstep(.12,.72,tri(x*3.+.1*t+.18*y))*pulse(y,1.72)
Glass|彩窗投影|.81*pulse(vor(z*2.+.28*t)-.33,.22)
Prism|折角反光|pulse(abs(x)+.8*y-.25*sin(t),.58)
Fresnel|外轮反射|pow(smoothstep(.28,1.6,r),2.)*(.52+.48*cos(h+t))
Rim|背光勾边|edgeMag(uv,3.)*smoothstep(-1.,1.,x*cos(t)+y*sin(t))
Lumen|点光扩散|1./(.9+5.*dot(z-vec2(.6*cos(t),.4*sin(t)),z-vec2(.6*cos(t),.4*sin(t))))
Studio|双侧轮廓光|pulse(abs(x)-1.-.25*sin(t),.61)*exp(-.48*y*y)
Interior|落日门廊|pulse(sdBox(z+vec2(sin(t)*.14,0.),vec2(.52,.87)),.44)
Truss|灯架光斑|pulse(length(vec2(stripe(x*.93+.1*t),y)),.42)
Sun|云隙日光|smoothstep(.24,.8,warpNoise(vec2(5.*az(z-vec2(.0,2.)),t*.21)))*(.7+.3*y)
Fog|雾中起光|.79*warpNoise(z*1.7+vec2(.34*t,.13*t))*smoothstep(-1.2,.64,y)
Aerial|沿街长灯|pulse(y-.48, .24)*(.24+.76*tri(x*1.6+t*.35))
Dawn|晨曦地平线|exp(-abs(y+.57+.16*sin(t))*2.7)*(.64+.36*cos(x*1.8))
Wings|蝶翼片光|.67*exp(-abs(y)*2.)*abs(sin(h*2.+.55*t))*smoothstep(.0,.68,r)
Sweep|线形扫亮|pulse(x+.6*y-2.4*sin(t),.64)
Pearl|珍珠反射|pulse(r-.69,.48)*max(.18,.65+.35*cos(h+t))
Boxes|舞台天窗|vec2 v=fract(z*vec2(1.35,1.)+.12*t)-.5;1.-smoothstep(-.09,.27,sdBox(v,vec2(.28,.3)))
Laser|窄缝透光|exp(-13.*abs(x-.2*sin(3.*y+t)))+.27*pulse(x,.72)
Wheel|旋转光栅|pulse(stripe(2.4*r+.23*t),.18)*(.55+.45*cos(h*3.+t))
Cabinet|玻璃展柜|.85*pulse(boxLen(z*vec2(.6,1.))-.91,.27)*(.76+.23*cos(t+x))
Relay|对向探灯|max(pulse(x-y*.5-.5*cos(t),.35),pulse(x+y*.5+.5*cos(t),.35))
Pearlescence|偏振虹膜|.8*pulse(sin(4.*r+t+cos(h*3.)),.67)*smoothstep(.0,.58,r)
Hearth|壁炉映照|smoothstep(.16,.91,warpNoise(vec2(x*4.,y*2.+t))+(.26-y*.33))
Scatter|镜尘聚光|(.28+.64*step(.83,noise(floor(z*26.+t))))*pulse(r,1.8)
Cloth|丝幕高光|.87*pow(.5+.5*sin(9.*x+sin(2.*y+t)+vnoise(z*4.)),5.)
Reservoir|水面反射光|pulse(tri(.38*y+warpNoise(z*vec2(1.,4.)+.2*t)*2.)-.56,.23)*.8
Path|空中灯轨|pulse(y+.6*sin(x*1.6+t),.32)*(.5+.5*tri(x*3.-t))
Spill|色光飘移|smoothstep(.25,1.9,x+sin(t)*.85-y*.36)
Diamond|宝石折光|pow(tri(h*1.91+t*.18),2.)*exp(-r*.68)+.21*(1.-Y)
`}

