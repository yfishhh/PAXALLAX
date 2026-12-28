import {strength,turn,speed,center,phase,beam} from './common.mjs'
export const line={
  prefix:'line',section:'光绘线条',category:'光影',tag:'几何 光效 发光 线条 能量',animated:true,
  params:[strength,['大小',34,1,400,'%'],turn,speed,...center,phase,['线宽',2.8,.1,100,'px'],['光晕',20,0,400,'px'],['叠色',70,0,100,'%']],colors:beam,
  hint:'以线宽塑造光芯，再调光晕。两种颜色沿图案流动，流速支持倒转。',
  common:`
    float t=time*p.w*TAU+radians(p2.z);
    vec2 z=(uv-p2.xy*.01)*aspect*twist(radians(p.z))*100./p.y;
    float x=z.x,y=z.y,r=length(z),h=az(z),s=h+t,d=0.;
  `,target:'d',resolve:`
    d=abs(d)*p.y*.01*res.y;
    float glow=exp(-d/max(.01,p3.x)),core=1.-smoothstep(max(.0,p2.w*.5-.7),p2.w*.5+.7,d);
    vec3 light=mix(colorA,colorB,.5+.5*sin(2.*h+t+r*3.))*glow*.8+core;
    vec3 paint=mix(c+light,1.-(1.-c)*(1.-light),p3.y*.01);
    outColor=vec4(mix(c,clamp(paint,0.,1.),p.x*.01)*a,a);
  `,rows:`
Pulse|心电光迹|y-.85*sin(9.*x-t)*exp(-22.*square(x-.5*sin(t)))
Chirp|扫频光弦|y-.28*cos(9.*x*x-t)
Halo|蚀环|r-.96+.035*sin(9.*h+t)
Lace|环状花丝|r-.8-.19*cos(7.*h+t)-.09*sin(14.*h-t)
Star|五芒轨迹|r*(.74+.43*tri(h*5./TAU+t*.12))-.72
Knot|交叠光扣|min(abs(length(z-vec2(.42,0.))-.63),abs(length(z+vec2(.42,0.))-.63))
Cube|立方灯管|min(abs(ngon(z,6.)-.77),abs(polarCell(z,3.).y)+max(0.,r-.89))
Bar|断点激光|segment(z,vec2(-1.5+.4*sin(t),-.3),vec2(1.3,.22*cos(t)))
Spool|发光弹簧|abs(y-.62*sin(7.*x+t))-.13*cos(7.*x+t)
Neon|电离弧线|y-.32*fbm1(6.*x,t*.2)-.16*n1(x*33.,t)
Orbit|交叉椭圆|min(abs(length(z*vec2(1.,2.5))-.95),abs(length(z*vec2(2.5,1.))-.95))
Fold|折线山脊|y-.56*(tri(x*1.25+t*.08)-.5)
Flutter|拍翼光带|abs(y)-.5*abs(sin(x*3.))*cos(1.4*x+t)
Ray|星门辐射|max(abs(polarCell(z,18.).y),abs(r-.98)-.34-.14*sin(3.*h+t))
Trace|跑灯矩形|float w=mod(h-t,TAU);max(abs(sdBox(z,vec2(1.2,.76))-.13),.4-w)
Snail|螺旋灯管|stripe(r*2.-s/TAU)*.5
Node|分子轨道|vec2 v=polarCell(z,6.);min(abs(r-.88),length(v-vec2(.88,0.))-.09)
Compass|星盘刻线|min(abs(r-1.),max(abs(r-.9)-.06,abs(polarCell(z,36.).y)))
Flame|焰形边线|r+.24*y-.72-.13*sin(h*5.-y*5.+t)
Arrow|流光导向|stripe(x+abs(y)-.16*t)+max(.0,abs(y)-.77)
Scope|光标瞄线|min(abs(r-.6),max(min(abs(x),abs(y)),.4-r))
Radar|探照边界|min(abs(r-1.),segment(z,vec2(0.),vecAngle(t)))
Beat|跳动光柱|float i=floor(x*13.);max(stripe(x*13.)*.077,abs(y)-.7*noise(vec2(i,floor(3.*t))))
Fractal|网状电丝|abs(vor(z*2.+t*.24)-.46)*.37
Dart|星梭|abs(y)-.22*pulse(x-.4*sin(t),1.)*(.5+.5*cos(2.*x))
Plane|透视经纬|min(stripe(x/(.32+abs(y)))*.28,stripe(log(.4+abs(y))*3.+t*.18)*.23)
Sun|日轮短弧|max(abs(r-.95),sin(6.*h+t)*.16)
Rocket|抛物线束|min(abs(y+.5*x*x-.43),abs(y+.4*x*x-.22))
Heart|脉冲爱心|length(vec2(x,y-.55*sqrt(abs(x))))-.78-.04*sin(2.*t)
Helix|双股缠光|min(abs(y-.5*sin(x*5.+t)),abs(y+.5*sin(x*5.+t)))
Square|回旋光框|stripe(boxLen(twist(.4*r+t*.12)*z)*2.3)*.41
Bridge|弦桥|abs(y-.43)-.48*sqrt(abs(sin(3.*x+t)))
`}

