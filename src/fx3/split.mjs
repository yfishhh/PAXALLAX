import {mixParam,turn,speed,center,phase} from './common.mjs'
export const split={
  prefix:'split',section:'分色光学',category:'色彩',tag:'色差 RGB 三色分离 色散 棱镜',animated:true,
  params:[mixParam,['分离距离',9,-240,240,'px'],turn,['转速',.18,-10,10],...center,phase,['中间通道',12,-100,100,'%'],['反向色偏',100,-200,200,'%'],['明暗保护',24,0,100,'%']],
  hint:'按区域分开采样三个颜色通道，明暗保护可减轻白边和黑边。分离距离支持负值。',
  common:`
    mat2 spin=twist(radians(p.z));
    vec2 z=(uv-p2.xy*.01)*aspect*spin,n=normal2(z);
    float x=z.x,y=z.y,r=length(z),h=az(z),Y=luma(c),t=TAU*time*p.w+radians(p2.z);
    vec2 d=vec2(0.);
  `,target:'d',resolve:`
    vec2 shift=spin*d*p.y/res;
    vec4 A=atMirror(uv+shift,1.),B=atMirror(uv+cw(shift)*p2.w*.01,1.),C=atMirror(uv-shift*p3.x*.01,1.);
    vec3 rgb=vec3(A.r,B.g,C.b)/max(vec3(A.a,B.a,C.a),vec3(.00001));
    rgb=clamp(rgb+p3.y*.01*(Y-luma(rgb)),0.,1.);
    outColor=vec4(mix(c,rgb,p.x*.01)*a,a);
  `,rows:`
Crescent|月弧色移|vec2(1.-cos(h+t),sin(h+t))*.74
Lens|焦外色散|n*r*r*2.*(.8+.2*cos(t))
Fringe|暗角紫边|n*max(.0,1.-Y)*smoothstep(.24,.86,r)
Tango|舞步分色|vec2(sign(sin(16.*x+t)),sin(y*8.-t))*.66
Edge|边缘错光|vecAngle(t)*min(1.6,edgeMag(uv,1.8))
Crown|冠状虹彩|n*(.62+.47*cos(h*7.+t))
Tilt|斜面偏色|vec2(y*2.,x)*cos(.6*t)
Fold|折射色带|vec2(tri(7.*x+.15*t),tri(9.*y-.2*t))-.5
Ring|彩环离焦|cw(n)*sin(20.*r+t)
Sail|棱面帆影|vecAngle(floor(h*2.)*.5+t*.26)*(.46+r)
Iris|虹膜分色|vec2(sin(10.*h+t),cos(8.*h-t))*smoothstep(.0,.55,r)
Back|逆光散色|vecAngle(t)*Y*Y*1.7
Grid|晶格三色|normal2(fract(z*7.+t*.16)-.5)*.72
Water|水光折色|vec2(cos(y*24.+t+sin(8.*x)),sin(14.*x-t))*.7
Gate|镜门红蓝|vec2(sign(x),.15*cos(6.*y+t))*pulse(y,.68)
Halo|薄膜干涉|vecAngle(17.*r+t)*(.36+.42*sin(11.*h))
Orbit|偏心镜差|normal2(z-.45*vecAngle(t))*.8
Copy|复写错色|vec2(.76,.26)*sign(Y-.46+.1*sin(t))
Drape|帘幕分色|vec2(cos(16.*x-t),y*.36)*sign(y)
Spring|弹性虹影|vec2(sin(5.*x+t)*cos(13.*y),cos(7.*x-t)*sin(21.*y))
Feather|羽状棱镜|vec2(.5,sign(y))*sin(x*25.+abs(y)*13.-t)
Patch|局部错版|(twoNoise(floor(z*8.)+floor(t))-.5)*1.67
Tone|色相位移|vecAngle((c.r-c.b)*6.+t)*min(1.,length(c-Y)*2.)
Spool|拧转光谱|cw(z)*(1.44+.46*sin(t+4.*r))
Pipe|管面横差|vec2(x*1.4,sign(cos(x*12.+t))*.31)
Scan|错行色偏|vec2(sign(mod(floor(loc.y*.5),2.)-.5)*(.62+.31*cos(t+y*7.)),0.)
Focus|中心光裂|n*exp(-r*3.)*(1.4+.5*sin(t))
Dash|电光条码|vec2(n1(floor(y*45.),floor(t*2.)),.28*cos(x*24.))
Arc|彩弧漏光|vecAngle(h+1.24)*pulse(r-.48-.15*sin(t),.31)
Pinch|极点重色|vec2(-x,y)*sin(t+r*9.)*1.9
Vertical|垂直悬色|vec2(.11*sin(x*5.+t),sign(y)*pow(abs(y*2.),.72))
Diamond|钻形虹膜|vec2(sign(x),sign(y))*(.65+.31*cos(taxi(z)*24.-t))
`}

