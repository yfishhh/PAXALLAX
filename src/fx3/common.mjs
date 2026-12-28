export const mixParam=['混合',85,0,100,'%'],strength=['强度',75,0,100,'%'],turn=['旋转',0,-720,720,'°'],speed=['流速',.45,-12,12],phase=['相位',0,-1440,1440,'°']
export const center=[['中心 X',50,-150,250,'%'],['中心 Y',50,-150,250,'%']]
export const ink=['#15131e','#fff4dc']
export const beam=['#ffb998','#9dbaff']
export const writeRGB='outColor=vec4(mix(c,clamp(paint,0.,1.),p.x*.01)*a,a);'
export const basis=`
const float PI=3.14159265359,TAU=6.28318530718;
vec2 vecAngle(float t){return vec2(cos(t),sin(t));}
float az(vec2 z){return dot(z,z)<1.e-14?0.:atan(z.y,z.x);}
mat2 twist(float t){vec2 h=vecAngle(t);return mat2(h,-h.y,h.x);}
vec2 cw(vec2 q){return vec2(-q.y,q.x);}
vec2 normal2(vec2 q){return q/max(.00001,length(q));}
float square(float x){return x*x;}
float tri(float x){return 1.-abs(fract(x)*2.-1.);}
vec2 tri(vec2 x){return 1.-abs(fract(x)*2.-1.);}
float boxLen(vec2 u){return max(abs(u.x),abs(u.y));}
float taxi(vec2 u){return abs(u.x)+abs(u.y);}
float pulse(float x,float w){return 1.-smoothstep(.0,max(w,.0001),abs(x));}
float stripe(float x){return abs(fract(x+.5)-.5);}
float warpNoise(vec2 u){return .55*vnoise(u)+.29*vnoise(u*2.11+4.79)+.16*vnoise(u*4.12-10.3);}
vec2 twoNoise(vec2 q){return vec2(noise(q),noise(q.yx+41.2));}
float segment(vec2 v,vec2 l,vec2 r){vec2 d=r-l;return length(v-l-d*clamp(dot(v-l,d)/max(.000001,dot(d,d)),0.,1.));}
float sdBox(vec2 v,vec2 s){vec2 d=abs(v)-s;return length(max(d,0.))+min(max(d.x,d.y),0.);}
float ngon(vec2 v,float n){float h=TAU/n;return length(v)*cos(mod(az(v)+.5*h,h)-.5*h);}
vec2 polarCell(vec2 v,float n){float h=TAU/n;return vecAngle(abs(mod(az(v)+.5*h,h)-.5*h))*length(v);}
vec2 honey(vec2 v){vec2 k=vec2(1.,1.7320508);vec2 x=mod(v+.5*k,k)-.5*k,y=mod(v,k)-.5*k;return dot(x,x)<dot(y,y)?x:y;}
float vor(vec2 st){vec2 f=fract(st),i=floor(st);float b=2.;for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){vec2 g=vec2(j,k);vec2 s=g+twoNoise(g+i)-f;b=min(b,dot(s,s));}return sqrt(b);}
`

