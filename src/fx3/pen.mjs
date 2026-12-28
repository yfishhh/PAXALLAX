import {mixParam,ink,writeRGB} from './common.mjs'
export const pen={
  prefix:'pen',section:'轮廓笔触',category:'风格',tag:'描边 线稿 插画 油画 漫画 刻线',
  params:[mixParam,['笔宽',2.1,.15,64,'px'],['笔锋',27,-360,360,'°'],['压力',105,0,300,'%'],['颗粒',12,0,100,'%'],['色调偏移',0,-100,100,'%']],colors:['#241629','#fdf3dd'],
  hint:'根据局部亮度、明暗方向和相邻像素生成笔触。笔锋控制采样方向。',
  common:`
    vec2 U=direction(p.z),X=U*p.y/res,V=cw(U)*p.y/res;
    vec3 R=at(uv+X).rgb,L=at(uv-X).rgb,T=at(uv+V).rgb,B=at(uv-V).rgb;
    vec3 avg=(R+L+T+B)*.25,lo=min(min(R,L),min(T,B)),hi=max(max(R,L),max(T,B));
    float Y=luma(c),x=luma(R-L),y=luma(T-B),h=az(vec2(x,y)),lap=Y-luma(avg);
    float e=clamp((length(vec2(x,y))+abs(lap))*p.w*.016,0.,1.);
    float dust=noise(floor(loc)),g=dot(loc,U)/max(.5,p.y);
    vec3 K=colorA,W=colorB,ink=mix(K,W,Y),paint=vec3(0.);
  `,target:'paint',resolve:`
    paint=mix(c,paint,min(1.,p.w*.01))+(dust-.5)*p2.x*.0035+p2.y*.005;
  `+writeRGB,
  rows:`
Gouache|刮刀厚彩|mix(floor(avg*6.)/6.,hi,e*.82)+lap*.4
Blade|钢刻刃面|mix(K,W,clamp(.52+x*1.6-y*.84,0.,1.))
Noir|黑纸反铅|mix(K,W,sqrt(e)*(.5+.48*Y))
Manga|漫画阴影面|mix(mix(W,ink,step(Y,.49)),K,smoothstep(.1,.48,e))
Bleed|水墨渗边|mix(c*.68+ink*.32,lo*1.08,e)+vec3(.055)
Bloom|白粉描线|mix(c,W,pow(e,.7))
Nib|钢笔飞白|mix(W,K,smoothstep(.18,.64,e+.21*dust-Y*.17))
Lino|套色油印|mix(mix(K,W,floor(Y*4.)*.25),R*.74+T*.25,e)
Shadow|阴面起稿|mix(W,ink,1.-Y)*mix(vec3(1.),K,smoothstep(.03,.44,-lap))
Tint|轮廓染色|mix(c,mix(K,W,.5+.5*cos(h)),e)
Mesh|勾线色块|floor(c*5.+.5)/5.*(1.-e*.87)+K*e
Wood|木针浮雕|mix(ink,W,.28)*(.89+.45*x-.55*y+.16*sin(g*4.2+Y*6.))
Prism|断彩描边|mix(c,vec3(hi.r,lo.g,R.b),.53+e*.39)
Torn|墨痕擦拭|mix(K,W,smoothstep(.33,.57,Y+lap+dust*.16-e*.31))
Chisel|双刀凹痕|mix(W,K,clamp(abs(x-y)*2.3+.25*(1.-Y),0.,1.))
Grit|颗粒墨线|mix(ink,vec3(dust*.45),e*.85)
Grid|格线渲染|mix(c*.76+W*.24,K,e*step(.28,tri(g*.68)))
Glow|彩墨暗边|mix(c*c*.64,hi*.86+vec3(.28),sqrt(e))
Rise|向光挑笔|mix(avg,W,smoothstep(.0,.6,x+.3*y))*max(.58,1.+lap)
Slope|阴阳双色边|mix(K,W,.5+clamp(x*.9+lap,-.5,.5))*mix(vec3(1.),c,.42)
Stencil|孔版墨迹|mix(K,W,step(.38+.12*sin(g),Y-e*.32))
Frost|蜡笔浮色|mix(avg*.78+W*.22,c,(dust*.7+.3)*e)+vec3(lap*.34)
Draft|底稿细描|mix(W,K,clamp(e*.68+.45*(1.-Y)*step(.68,tri(g)),0.,1.))
Colorburn|墨边焦烧|mix(c,lo*lo,e*.83+.17)*.93
Satin|缎面高低光|mix(ink,c,.68)+lap*.45+cos(h*2.)*e*.2
Brush|侧锋平涂|mix(R,L,step(.0,y))*.64+c*.36+lap*.2
Nacre|珠光边缘|mix(c,W*vec3(.96,.84,1.)+hi*.16,e*(.6+.4*sin(h*3.)))
Sugar|糖霜勾边|mix(floor(hi*6.)/6.,W,smoothstep(.12,.67,abs(lap)))
Wax|油蜡推色|mix(avg,hi*.76+lo*.24,.28)+(R-L)*.18+lap*.25
Tree|锯木刻痕|mix(ink,K,clamp(e+.23*sin(g*2.+h),0.,1.))
Inkdrop|泼墨留白|mix(W,mix(K,lo,.36),smoothstep(.35,.63,e+.84*(1.-Y)))
Velour|丝绒滚边|mix(avg*.85,vec3(Y)*K+hi*.56,e)+vec3(.06)
`}

