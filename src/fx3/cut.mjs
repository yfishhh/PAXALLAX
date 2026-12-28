import {turn,center} from './common.mjs'
export const cut={
  prefix:'cut',section:'裁切与留白',category:'构图',tag:'遮幅 形状 相框 蒙版 边界',
  params:[['裁切',100,0,100,'%'],['尺寸',76,1,400,'%'],turn,['宽高比',126,1,480,'%'],...center,['羽化',2,0,600,'px'],['反相',0,0,1],['描边',2,0,130,'px'],['底色不透明度',0,0,100,'%']],colors:['#fff0dd','#110f19'],
  hint:'默认裁掉选框外的透明区域。可叠加到其他画面上，也可填入实色背景。',
  common:`
    vec2 z=(uv-p2.xy*.01)*aspect*twist(radians(p.z))*200./p.y;
    z.x*=100./p.w;
    float x=z.x,y=z.y,r=length(z),h=az(z),d=0.;
  `,target:'d',resolve:`
    float edge=d*p.y*.005*res.y*(p2.w>.5?-1.:1.),w=p2.z+.57;
    float keep=1.-smoothstep(-w,w,edge),border=p3.x==0.?0.:1.-smoothstep(.5*p3.x-.6,.5*p3.x+.6,abs(edge));
    vec4 area=mix(vec4(colorB,1.)*a*p3.y*.01,src,keep);
    outColor=mix(src,mix(area,vec4(colorA,1.)*a,border),p.x*.01);
  `,rows:`
Ticket|票根切孔|max(sdBox(z,vec2(1.27,.74)),.105-length(vec2(abs(x)-1.27,stripe(y*3.)/3.)))
Lozenge|菱形留白|taxi(z)-1.27
Oval|椭圆卡纸|r-1.
Film|胶片圆角|sdBox(z,vec2(1.26,.71))-.18
Lens|猫眼窗口|max(length(z+vec2(0.,.7)),length(z-vec2(0.,.7)))-1.56
Pear|梨形光阑|r-.94+.3*y
Hex|六角留孔|ngon(z,6.)-.96
Arch|拱门画框|max(abs(x)-.85,max(y<0.?-y-1.:length(vec2(x,y-.2))-.85,-1.))
Wave|浪形遮幅|max(abs(y+.16*sin(4.*x))-.73,abs(x)-1.53)
Book|书页折角|max(sdBox(z,vec2(1.16,1.)),x+y-1.65)
Room|双扇窗口|sdBox(vec2(abs(x)-.66,y),vec2(.59,.95))-.028
Scope|圆环剪影|abs(r-.84)-.34
Slices|三联竖幅|max(sdBox(z,vec2(1.46,1.)),stripe(x+.5)*-1.+.032)
Heart|心形留白|length(vec2(x,y-.55*sqrt(abs(x))+.24))-.86
Flower|花瓣框|r-.93-.17*sin(8.*h)
Spot|云团框|r-.93-.13*cos(5.*h)-.07*cos(9.*h)
Screen|圆屏电视框|pow(square(square(x*.83))+square(square(y)),.25)-1.
Stamp|邮票齿边|sdBox(z,vec2(1.32,.9))+.054*cos(x*42.)*cos(y*42.)
Slant|斜体字幕窗|sdBox(vec2(x+.48*y,y),vec2(1.58,.52))
Stripe|对角遮片|max(abs(x+y*.94)-.47,abs(x-y)-2.)
Shield|盾形画框|max(max(y-.93,abs(x)-.98),.67*abs(x)-y-1.14)
Marker|地图针孔|min(length(z-vec2(0.,.26))-.82,max(abs(x)+.61*(-y-1.13),y))
Rip|手撕边框|max(abs(x)-1.43,abs(y)-.81-.17*fbm1(x*8.,sign(y)))
Tag|标签切口|max(sdBox(z,vec2(1.5,.68)),.32-abs(abs(x)-1.49)-abs(y))
Mouth|胶囊窗口|segment(z,vec2(-.74,0.),vec2(.74,0.))-.7
Corner|四角开窗|sdBox(abs(z)-vec2(.7,.54),vec2(.62,.46))-.04
Crowd|交叠连环|min(length(z-vec2(.58,0.)),length(z+vec2(.58,0.)))-.87
Fan|扇形遮片|max(r-1.3,max(.4-r,-y-.33*abs(x)))
Bowtie|领结遮幅|max(abs(x)-1.43,abs(y)-.42*abs(x)-.36)
Prism|三角形框|ngon(twist(-PI*.5)*z,3.)-.72
Burst|放射贴纸|r-.92-.26*tri(h*17./TAU)
Polaroid|偏心留边框|sdBox(z-vec2(.0,.18),vec2(.94,.88))
`}

