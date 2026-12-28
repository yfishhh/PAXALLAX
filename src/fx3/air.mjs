import {strength,turn,speed,writeRGB} from './common.mjs'
export const air={
  prefix:'air',section:'漂浮微景',category:'光影',tag:'粒子 星尘 雨雪 氛围 飘落 散景',animated:true,
  params:[strength,['密度',8,1,90],turn,speed,['单体大小',68,2,180,'%'],['虚实',20,0,100,'%'],['种子',7,0,9999],['闪烁',46,0,100,'%']],colors:['#fff0cf','#a7b8fc'],
  hint:'旋转决定飘动方向。两层错速漂移产生远近感，负流速可以反转方向。',
  common:`
    vec3 cloud=vec3(0.);
    for(int lane=0;lane<2;lane++){
      float t=time*p.w,s=1.+float(lane)*.64;
      vec2 q=center*aspect*twist(radians(p.z))*p.y*s+vec2(.0,t*1.7/s)+p2.z;
      float u=noise(vec2(floor(q.x),p2.z));q.y+=u*(2.+t*.74);
      vec2 cell=floor(q);float j=noise(cell),k=noise(cell+16.);
      float ph=t*2.4+k*TAU,F=.5+.5*cos(ph);
      vec2 pos=fract(q)-.5+.32*(twoNoise(cell)-.5)+vec2(.05*sin(ph),.0);
      vec2 z=pos*100./(p2.x*(.52+.45*j));
      float x=z.x,y=z.y,r=length(z),h=az(z),d=0.;
  `,target:'d',resolve:`
      float feather=.008+p2.y*.002+min(.11,p.y*s/res.y);
      float alpha=(1.-smoothstep(-feather,feather,d))*smoothstep(.0,.12,.5-boxLen(fract(q)-.5));
      cloud+=mix(colorA,colorB,k)*alpha*(1.-p2.w*.01*(1.-F))*(.62+j*.5)/s;
    }
    vec3 paint=1.-(1.-c)*(1.-cloud);
  `+writeRGB,
  rows:`
Snow|初雪绒花|r-.16
Flake|六角晶雪|max(abs(polarCell(z,6.).y)-.026,r-.41)
Drizzle|微雨斜丝|segment(z,vec2(-.06,-.43),vec2(.09,.4))-.022
Drops|雨滴泪痕|length(vec2(1.4*x,y*.77))-.2+.2*y
Stars|十字星尘|min(abs(x),abs(y))+.28*r-.14
Dust|明灭浮尘|r-.11*F
Petals|樱瓣轻旋|vec2 v=twist(ph)*z;length(v*vec2(1.,1.6))-.28+.08*abs(sin(az(v)))
Tile|纸片飘落|sdBox(twist(ph)*z,vec2(.22,.1*abs(cos(ph))+.04))
Circles|泡沫升腾|abs(r-.26)-.028-.01*cos(h-ph)
Spark|金属火星|length(vec2(x*3.,y*.7))-.14+.16*y
Needle|流星余迹|max(abs(x+.27*y)-.04-.065*y,abs(y)-.47)
Star|五角星屑|r-.26-.1*cos(5.*h+ph)
Bokeh|柔焦漂灯|r-.28-.08*cos(ph)
Hex|六边散射|ngon(twist(ph*.26)*z,6.)-.24
Luna|细小月牙|max(r-.32,.28-length(z-.13*vecAngle(ph)))
Quads|方孔漂移|abs(boxLen(twist(ph)*z)-.22)-.046
Cross|加号漫游|min(sdBox(z,vec2(.27,.04)),sdBox(z,vec2(.04,.27)))
Leaves|秋叶翻滚|vec2 v=twist(ph)*z;abs(v.y)+2.*square(v.x)-.24
Tri|三角碎屑|ngon(twist(ph)*z,3.)-.16
Diamond|菱光落粒|taxi(z*vec2(1.4,.8))-.32
Comma|逗点浮标|min(r-.115,segment(z,vec2(.0,-.1),vec2(-.11,-.24))-.036)
Confetti|绸带彩屑|max(abs(x-.1*sin(10.*y+ph))-.064,abs(y)-.33)
Meteor|扇形星火|max(abs(y)-.38,abs(x)-.24*(y+.38))
Orbit|双星相伴|min(length(z-.16*vecAngle(ph)),length(z+.16*vecAngle(ph)))-.105
Film|跳动片段|vec2 v=twist(k*PI)*z;max(abs(v.y)-.26,abs(v.x)-.075*step(.38,tri(v.y*6.)))
Pollen|小花飘尘|r-.17-.095*sin(h*4.+ph)
Heart|心形光屑|length(vec2(x,y-.3*sqrt(abs(x))))-.23
Ray|指南星芒|max(min(abs(x)*2.,abs(y))-.035,r-.45*F)
Chip|多边光片|max(ngon(z,5.)-.23,.08-r)
Burst|微型烟花|max(abs(polarCell(z,9.).y)-.022,abs(r-.32*F)-.09)
Wings|蝶群|length(vec2(abs(x)-.155,.8*y))-.14-.04*cos(3.*ph)
Grain|散落米粒|vec2 v=twist(k*PI+sin(ph)*.37)*z;length(v*vec2(2.1,.68))-.18
`}

