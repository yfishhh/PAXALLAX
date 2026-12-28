import {strength,turn,speed,center,phase} from './common.mjs'
export const bend={
  prefix:'bend',section:'流体折射',category:'扭曲',tag:'水纹 液态 波动 折射',animated:true,
  params:[strength,['波长',24,2,180,'%'],turn,speed,...center,phase,['位移',45,-800,800,'px']],
  hint:'旋转控制波的传播方向。流速调到零后，可用相位逐帧控制形变。',
  common:`
    mat2 spin=twist(radians(p.z));
    vec2 z=(uv-p2.xy*.01)*aspect*100./p.y*spin;
    float x=z.x,y=z.y,r=length(z),t=time*p.w*TAU+radians(p2.z),h=az(z),Y=luma(c);
    vec2 n=normal2(z),d=vec2(0.);
  `,target:'d',resolve:`
    outColor=atMirror(uv+spin*d*(p.x*.01*p2.w)/res,1.);
  `,
  rows:`
Reed|芦管玻璃|vec2(sin(6.28*x+.4*sin(y+t)),.17*cos(x*3.14+t))
Tide|回流潮线|vec2(cos(y*3.-t+.8*sin(x)),.5*sin(x+y*4.+t))
Foil|皱金箔|vec2(n1(7.*y+t,2.),fbm1(x*5.-t,1.))*sin(x-y+t)
Jelly|软胶弹性|vec2(x,-y)*cos(r*3.-t)/(1.+r*r)
Drop|斜落水滴|vec2 u=fract(z+vec2(.2*t,t)*.27)-.5;u*pulse(length(u),.49)*5.
Vein|岩浆脉络|vec2(vnoise(z*2.+t*.15)-.5,vnoise(z.yx*4.-t*.3)-.5)*sin(16.*warpNoise(z))
Wake|船首尾流|float k=abs(x)+.54*y-.5;vec2(sign(x),.7)*sin(k*9.+t)*exp(-abs(k))
Bloom|花萼震波|n*sin(3.*r+sin(h*6.)-t)*(.7+.3*cos(8.*h+t))
RippleNet|水面交波|vec2(sin(5.*x+t)*cos(4.*y),sin(4.*y-t)*cos(5.*x))
Hour|沙漏束腰|vec2(-x,.3*y)*pulse(y+.2*sin(t),1.9)*.55
Comet|彗核引力|vec2 g=z-vec2(cos(t),.6*sin(t));(g+cw(g)*.6)/(dot(g,g)+.42)
Splash|断环溅射|n*pow(abs(cos(3.*r-t)),9.)*sin(6.*h+2.*r)
Ribbon|丝带翻面|vec2(.15*y*sin(t+x),y*(cos(x*3.+t)-1.)*.4)
Churn|涡旋湍潭|cw(n)*sin(2.*r+.7*t+4.*fbm1(h,1.))*pulse(r,4.)
Caustic|池底水纹|vec2(sin(y*6.+cos(x*8.-t)),cos(x*6.+sin(y*7.+t)))*.68
Pebble|卵石透光|vec2 f=honey(z+vec2(.0,.24*t));f*(1.-1.7*length(f))*6.
Heat|热气上浮|vec2(fbm1(4.*x+sin(4.*y+t),3.),.25*n1(y+t,8.))*smoothstep(-2.,2.,-y)
CrossWind|交叉阵风|vec2(sin(5.*y-t)+.3*sin(13.*y+t),.4*cos(3.*x+2.*y-t))*cos(.7*x)
Sound|音叉共振|vec2(0.,sin(6.*x+t)*cos(2.*y-t)*exp(-.7*abs(y)))
LensGrid|方形软镜|vec2 v=fract(z*1.5+.08*t)-.5;v*pulse(boxLen(v),.5)*3.5
Rock|岩层折弯|vec2(.23*cos(y+t),fbm1(x*.8,3.)*sin(floor(y*4.)*.7+t))
Skin|明度浮膜|(Y-.5)*vec2(cos(2.*x+t),sin(3.*y-t))*1.7
Suction|管道吸入|n*(fract(.55*r-.09*t)-.5)*1.8
Windmill|回转风穴|cw(n)*sin(5.*h-t)*cos(1.6*r)
Fold|折纸山谷|vec2(tri(.64*x+.12*t)-.5,tri(.75*(y+abs(x)*.5)-t*.19)-.5)*1.6
Brine|盐晶渗透|vec2 g=z+sin(t)*.2;vec2(vor(g)-.5,vor(g.yx+11.)-.5)*1.35
Thread|束线牵引|float k=y-.75*cos(x+t);vec2(.2,sign(k))*exp(-abs(k)*4.)*cos(x*7.-t)
Grove|竹影折光|float i=floor(x*2.);vec2((fract(x*2.)-.5)*(n1(i,6.)+1.),.45*sin(y+i+t))
Storm|双涡交汇|vec2 q=z-vec2(sign(x)*1.2,0.);cw(q)*sign(x)*sin(3.*length(q)-t)/(1.+dot(q,q))
Spring|发条扭簧|vec2(cos(4.*h+5.*r-t),sin(3.*h-r+t))*.63
Swim|游鱼绕流|float k=y-.55*sin(x*2.+t);vec2(cos(4.*x+t),sin(4.*x+t))*pulse(k,1.)
Flare|琉璃放射|vec2 m=rotUv(fract(z),t*12.,vec2(1.))-.5;vecAngle(az(m)+h)*(.6+.4*cos(r-t))*length(m)*1.4
`}

