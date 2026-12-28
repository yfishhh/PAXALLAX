import {mixParam,turn,ink,writeRGB} from './common.mjs'
export const press={
  prefix:'press',section:'印刷网纹',category:'风格',tag:'凹版 印刷 木刻 漫画 丝网',
  params:[['混合',96,0,100,'%'],['网距',10,1,240,'px'],['版角',14,-360,360,'°'],['墨量',100,0,240,'%'],['边缘柔度',16,0,100,'%'],['原色',18,0,100,'%']],colors:ink,
  hint:'第一色为墨，第二色为纸。小网距可调柔度缓解细纹闪烁。',
  common:`
    vec2 z=(loc-.5*res)*twist(radians(p.z))/p.y,v=fract(z)-.5;
    float x=v.x,y=v.y,h=az(v),r=length(v),i=floor(z.x),j=floor(z.y),m=mod(i+j,2.);
    float Y=luma(c),q=0.;
  `,target:'q',resolve:`
    float width=max(.012,1./p.y*.42+p2.x*.0022);
    float inkCoverage=1.-smoothstep(-width,width,q-(1.-Y)*p.w*.01);
    vec3 paint=mix(colorB,colorA,inkCoverage);
    paint=mix(paint,paint*c*1.4,p2.y*.01);
  `+writeRGB,
  rows:`
Pip|方点胶印|2.*boxLen(v)
Twine|编绳网|2.*stripe(x+.18*sin(y*6.28))
Rhomb|菱目版纹|taxi(v)
Plus|十字切孔|2.9*min(abs(x),abs(y))
Bar|竹节钢印|2.*max(abs(x),.6*abs(y))
Oval|椭球网点|length(v*vec2(2.38,1.31))
Seed|种子斜纹|length(vec2(x+.4*y,y*1.3))*1.53
Spoke|辐条版|tri(h*1.114)*.72+.5*r
Quartz|尖晶印|ngon(v,5.)*2.
Circle|环形铅版|abs(r-.31)*3.8
Moon|弯月蚀刻|max(length(v+vec2(.14,0.)),.58-length(v-vec2(.18,0.)))*1.56
Hex|蜂窝胶印|ngon(honey(z),6.)*1.93
Twist|漩涡排线|tri(r*1.72+h/TAU)
Arch|鱼鳞网纹|tri(length(vec2(x,fract(z.y+i*.5)))*1.24)
Saw|鱼骨版|tri(z.y+sign(m-.5)*abs(x))
Grit|粗砂飞墨|.36*noise(floor(loc))+.64*noise(floor(z))
Weave|经纬刻度|mix(abs(x),abs(y),m)*1.81+min(abs(x),abs(y))*.38
Bracket|括号网纹|2.*abs(abs(x)+.62*y*y-.28)+.6*abs(y)
Crown|四瓣墨印|r*(1.84+.57*cos(4.*h))
Twirl|指纹圈|tri(length(z)*.55+.12*sin(z.x*1.47))
Worm|木纹套印|tri(z.y+.32*warpNoise(z*.7)*4.)
Square|套方印|tri(boxLen(v)*2.)
Cut|梯田刀痕|tri(z.y+.25*floor(z.x*3.))
Wave|正弦网线|.5+.25*cos(6.28*x)+.25*sin(6.28*y)
Index|页码齿纹|.55*tri(z.x)+.45*tri(3.*z.y)
Stitch|针脚织纹|2.*segment(v,vec2(-.26,-.2),vec2(.25,.18))
Knot|绳结网|abs(abs(x)*2.-sin(y*6.28))*.86
Wheel|梅轮网目|min(ngon(v,3.),ngon(-v,3.))*2.58
Chess|双向阴刻|mix(2.*r,1.-1.63*r,m)
Flake|雪花网孔|2.6*abs(polarCell(v,6.).y)+.77*r
Pollen|花粉网|vor(z)*1.29
Cells|冰裂板纹|abs(vor(z)-.42)*3.15
`}

