import {turn,phase,writeRGB} from './common.mjs'
export const grain={
  prefix:'grain',section:'表面肌理',category:'质感',tag:'纸纹 纹理 材质 颗粒 材料',
  params:[['混合',52,0,100,'%'],['纹理尺寸',38,1,800,'px'],turn,['漂移',0,-6,6],phase,['凹凸反差',125,0,480,'%'],['保留原色',57,0,100,'%']],colors:['#291e2a','#fff3e3'],
  hint:'先调纹理尺寸和角度，再选取暗纹、亮纹的颜色。漂移可使纹理随时间平移。',
  common:`
    float t=time*p.w+radians(p2.x);
    vec2 z=loc*twist(radians(p.z))/p.y+vec2(t,t*.21),v=fract(z)-.5;
    float x=z.x,y=z.y,r=length(v),h=az(v),u=vnoise(z),j=noise(floor(z)),m=0.;
  `,target:'m',resolve:`
    float q=clamp(.5+(m-.5)*p2.y*.01,0.,1.);
    vec3 paint=mix(mix(colorA,colorB,q),mix(c*(q*2.),1.-(1.-c)*(2.-2.*q),step(.5,q)),p2.z*.01);
  `+writeRGB,
  rows:`
Oil|油渍波纹|.5+.46*cos(29.*warpNoise(z*.54)+2.*sin(y))
Bark|树皮细裂|warpNoise(z*vec2(4.,.48)+.8*u)
Maple|枫木年轮|tri(5.*length(z*.44)+2.4*warpNoise(z*.43))
Granite|花岗岩粒|.28*u+.45*noise(floor(z*10.))+.27*vor(z*4.)
Ice|碎冰裂面|smoothstep(.12,.56,vor(z*1.85))*.62+u*.38
Sand|海滩细砂|.6*noise(floor(z*14.))+.4*vnoise(z*3.)
Marble|云石流层|smoothstep(.24,.78,tri(y*.55+3.*warpNoise(z*.38)))
Leather|皮革压纹|.36*warpNoise(z*7.)+.64*pulse(vor(z*2.)-.38,.4)
Canvas|麻布经纬|.5+.2*cos(x*39.)+.21*sin(y*36.)+.09*cos((y-x)*17.)
Braid|斜纹编织|.2+.6*tri(mix(x,y,mod(floor(x)+floor(y),2.)))+.16*j
Foam|海绵气孔|1.-smoothstep(.18,.59,vor(z*2.2)+.24*vnoise(z*8.))
Mica|云母薄片|noise(floor(z*3.)+floor(u*5.))
Enamel|珐琅裂彩|.2+.54*j+.26*smoothstep(.0,.16,boxLen(v))
Carbon|碳丝斜布|.48+.27*sin((x+y)*6.28)+.18*sign(sin(x*12.))*cos(y*31.)
Chrome|镜面褶皱|.5+.47*sin(y*4.+7.*u+sin(9.*x))
Ink|墨池晕圈|tri(vnoise(z*.74)*2.)*.7+.3*u
Dust|石墨薄屑|.55+.36*noise(floor(z*8.))-.44*step(.65,vnoise(z*vec2(.67,12.)))
Crater|环形山|.34*u+.66*exp(-square((vor(z)-.31)*7.))
Linen|旧麻纤维|.32*vnoise(vec2(x*.2,y*21.))+.68*vnoise(vec2(x*24.,y*.33))
Washi|手抄纸絮|.41*warpNoise(z*3.)+.39*u+.2*noise(floor(loc))
Scale|鳞片叠纹|.28*j+.72*tri(length(vec2(v.x,fract(y+.5*floor(x))))*1.3)
Velvet|细密绒面|.7*warpNoise(vec2(x*7.,y*.97))+.3*tri(x*23.+u)
Metal|锤纹铜面|.5+.36*cos(6.*vor(z))+.12*sin(37.*u)
Chip|斑驳剥落|smoothstep(.38,.59,warpNoise(z)+.18*(noise(floor(z*9.))-.5))
Net|钢丝网孔|1.-smoothstep(.28,.46,min(abs(v.x),abs(v.y))+.16)
Glass|钻花玻璃|.5+.26*sin(6.*h)+.22*cos(r*13.)
Stone|水磨石片|floor(warpNoise(z*1.9)*5.)*.24
Patch|拼接布样|.14+.55*j+.28*sin(17.*mix(x,y,step(.5,j)))
Groove|黑胶细槽|.5+.22*cos(length(z)*62.)+.27*cos(az(z)*4.)
Fibre|木浆粗丝|.3*u+.7*tri(x*5.+n1(y*.8,2.)+vnoise(z*5.))
Coral|珊瑚孔隙|.62*vor(z*2.)+.38*step(.48,vnoise(z*4.))
Pebble|鹅卵石墙|.38*u+.62*exp(-3.5*dot(honey(z),honey(z)))
`}

