import {mixParam,turn,center,speed} from './common.mjs'
export const panel={
  prefix:'panel',section:'画幅编排',category:'构图',tag:'重复 分镜 排列 拼贴 分屏',animated:true,
  params:[['混合',100,0,100,'%'],['纵向格数',3,1,36],turn,['步进',.24,-10,10],...center,['单幅大小',96,10,500,'%'],['间隔',1.5,0,30,'%']],colors:['#08080b'],
  hint:'将画面拆成多格。间隔色可以修改，也可以把步进设为零固定构图。',
  common:`
    float k=p.y,t=p.w*time;
    vec2 z=(uv-p2.xy*.01)*aspect*twist(radians(p.z))*k;
    vec2 g=z+.5,id=floor(g),f=fract(g)-.5,o=vec2(0.);
    float x=z.x,y=z.y,r=length(z),h=az(z),i=id.x,j=id.y;
    float b=mod(i+j,2.),e=noise(id);
  `,target:'o',resolve:`
    vec2 q=fract(o+.5)-.5;
    float gap=p2.w*.01,fade=max(.001,min(.018,k/res.y));
    float coverage=gap<.0001?1.:1.-smoothstep(.5-gap-fade,.5-gap+fade,boxLen(q));
    vec4 tile=atMirror(q*100./p2.z+.5,1.);
    outColor=mix(src,mix(vec4(colorA*tile.a,tile.a),tile,coverage),p.x*.01);
  `,rows:`
Brick|错列画幅|vec2(x+j*.5+t,y)
Snake|蛇形走片|vec2(x*(1.-2.*mod(j,2.))+t,y)
Stack|竖版叠映|vec2(x*.55,y+i*.33+t)
Polaroid|散落拍立框|twist((e-.5)*.52)*f+vec2(0.,.12*sin(t*6.+e*31.))
Zoom|伸缩棋盘|f*mix(.64,1.32,b)+vec2(t*b,.0)
Card|翻动卡片|vec2(f.x/max(.18,abs(cos(TAU*t+i+j*.7))),f.y)
Fence|穿插条带|vec2(x*2.+t,y+floor(x*2.)*.42)
Vista|横幅走廊|vec2(x*.38,y*1.36+t)
Blind|百页分镜|vec2(x*.75+t*cos(j),y*2.)
Spokes|环形胶片|vec2((h/TAU+.5)*floor(k*3.)+t,r)
Oval|椭圆相册|vec2(az(z*vec2(.66,1.))/TAU*floor(k*4.)-t,length(z*vec2(.66,1.))-.5)
Vortex|螺旋影带|vec2(h/TAU*floor(k*4.)+r,r-h/TAU-t)
Slope|斜轨缩影|vec2(x+.52*y+t,y-.34*x)
Honey|蜂巢相册|vec2 v=honey(z-vec2(t,0.));v*vec2(.98,.87)
Triangle|三角分幅|vec2 v=fract(g+vec2(t,0.))-.5;v.x+v.y<0.?v:-v.yx
Page|林立书页|float u=floor(g.x*1.8);vec2(x*1.8,y*.5+.25*sin(t*6.+u)+.28*abs(f.x))
Sphere|滚动玻璃砖|vec2(asin(clamp(f.x*2.,-1.,1.))/PI+t,asin(clamp(f.y*2.,-1.,1.))/PI)
Stair|梯级片墙|vec2(f.x*(1.+.24*mod(j,4.)),f.y)+vec2(t,.16*i)
Drift|浮动橱窗|vec2(x+t*sin(y*2.),y+.19*cos(x*3.+t))
Cross|经纬穿画|mix(vec2(x+t,y),vec2(y-t,x),b)
Fold|折页对景|vec2(tri(.5*x+t),y-j*.5)
Gate|主副画框|boxLen(z)<.96?z*.5:vec2(x+t,y+.5)
Clock|时钟相墙|twist(floor((t+e)*4.)*PI*.5)*f
Barcode|宽窄条码|vec2(f.x*(1.+noise(vec2(i))*.95),y*.5+t*sign(cos(i*7.)))
Bridge|桥拱分格|vec2(x+.2*sin(y*2.),y+.58*abs(sin(x*1.7+t)))
Frame|同心画框|float s=max(1.,ceil(boxLen(z)));z/s*.5+vec2(t*s*.18,0.)
Index|底片索引|vec2(x*1.2+t+floor(y*1.2)*.08,y*1.2+.04*sin(x))
Pitch|俯角幕墙|vec2(x/(1.6+abs(y)*.45),y*.74+t)
Carousel|旋转阅片|vec2(sin(x)*1.5+t,y/max(.52,1.+.4*cos(x)))
Fan|摆扇画册|vec2(x+.45*floor(y+.5)+t,sign(y)*abs(y)*(.75+abs(x)*.3))
Flicker|跳格相箱|vec2(x+floor(t*8.+e*2.)*.22,y)+twoNoise(id+floor(t*7.))*.36
Port|双窗透叠|vec2(2.*abs(x)-.5,y*.7+floor(abs(x)*2.)*.18-t)
`}

