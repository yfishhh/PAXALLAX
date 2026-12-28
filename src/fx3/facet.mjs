import {mixParam,turn,center} from './common.mjs'
export const facet={
  prefix:'facet',section:'几何折面',category:'扭曲',tag:'多棱 镜面 极坐标 透视',
  params:[['形变',100,0,100,'%'],['范围',64,5,500,'%'],turn,['折面数',6,2,40],...center,['内旋',18,-720,720,'°'],['采样缩放',100,2,1000,'%']],
  hint:'以中心为轴折叠图像。内旋与采样缩放只影响折射图案，可用于制作转场。',
  common:`
    mat2 spin=twist(radians(p.z));
    float scale=p.y*.01,k=floor(p.w+.5),w=TAU/k;
    vec2 z=(uv-p2.xy*.01)*aspect*spin/scale,o=vec2(0.);
    float x=z.x,y=z.y,r=max(.0001,length(z)),h=az(z),i=floor(h/w+.5),m=h-i*w;
    vec2 n=z/r;
  `,target:'o',resolve:`
    vec2 pick=spin*twist(radians(p2.z))*o*scale*100./p2.w/aspect+p2.xy*.01;
    outColor=atMirror(mix(uv,pick,p.x*.01),1.);
  `,rows:`
Prism|多面棱柱|polarCell(z,k)-vec2(.37,0.)
Gear|齿轮镜|vecAngle(h+.25*i)*(r-.28*tri(h/w))
Petal|花瓣反卷|vecAngle(abs(m)*k*.6)*vec2(r-.5,r)*vec2(1.,sign(sin(h*k)))
Star|星形翻折|vecAngle(m)*abs(r-.32-.22*tri(h/w+.5))
Octave|八度回廊|vecAngle(h+floor(r*k)*.53)*fract(r*k)/k*3.
Fan|纸扇透视|vec2(tan(clamp(m,-1.35,1.35))*.38,r-.5)
Screw|螺丝光圈|vecAngle(h+k*r)*(mod(r,.6)-.3)
Cap|穹顶翻转|z/(.36+r*r)*(.5+sin(k*r)*.08)
Diamond|菱晶折面|vec2(abs(x+y),abs(x-y))*(.5+.08*k)-.38
Stairs|折梯透视|vec2(x*(1.+floor(y*k)/k),sin(y*w)/w)
Gate|双开透镜|vec2(sign(x)*sqrt(abs(x))*.8,y/(.4+abs(x)*k*.3))
Roll|卷入长轴|vec2(sin(x*k)/k*2.,y*(1.+.6*cos(x*k)))
River|河谷压缩|vec2(x,.45*sign(y)*log(1.+abs(y)*k))
Box|盒心反射|float b=max(.05,boxLen(z));z*(abs(.46-b)+.04)/(b+.15/k)
Corolla|花冠映射|vecAngle(m*i)*vec2(r*cos(h*k),r-.32)
Orbit|轨道错层|float j=floor(r*k);vecAngle(h+j*.28)*vec2(r,tri(r*k)/k+j/k)
Reach|远点隧洞|vec2(h/PI,log(.05+r)*.17*k)
Altitude|柱面抬升|vec2(h/w*.18,(y+.25)*(.5+r))
Dome|球面砖|vec2 f=fract(z*k*.5)-.5;(z-f*2./k)+f*(.34+dot(f,f)*2.)
Clover|四叶对折|vec2(abs(x)-.4,abs(y)-.27)*(1.+cos(k*h)*.3)
Bird|折翼投影|vec2(x,y+.5*abs(x))*vec2(1.,cos(k*x))
Wedge|切面变焦|vecAngle(h)*r*(.72+.12*mod(i,4.))+vecAngle(i*w)*.13
Pipe|反向管心|vec2(mod(h/w,1.)-.5,1./(.5+r)-1.)
Dart|箭头反射|vec2(abs(x)-.3,y-abs(x)*.42)*sign(cos(k*x))
Aperture|机械叶片|vecAngle(m)*r+vecAngle(i*w)*(.28+.22*r)
Sphere|星球坐标|vec2(asin(clamp(x,-1.,1.))/PI,atan(y,.45+abs(x)*w)*.55)
Axis|多轴玻璃|vec2(sign(x)*tri(abs(x)*k*.5),sign(y)*tri(abs(y)*k*.33))*.48
Tunnel|方井深入|float b=max(boxLen(z),.025);z/b*fract(-log(b)*k*.36)*.65
Lattice|格点吸附|vec2 v=honey(z*k);z-v/k+v*dot(v,v)*2.
Corner|折角榫接|vec2 g=abs(z);(g.x>g.y?g:g.yx)*vec2(1.,-1.)+vec2(-.33,.12)*w
Spiral|蚊香镜阵|vec2(fract(r*k-h/TAU)-.5,(r-.5)*cos(h))
Lotus|莲座圆镜|vec2 g=vecAngle(i*w)*.48;g+(z-g)*(.8/max(.15,length(z-g)*2.))
`}

