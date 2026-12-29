import {mixParam,center,turn,phase} from './common.mjs'

// Compute the normal field in optical cell coordinates, then return it to
// pixel space. Split RGB only after refraction and keep coverage premultiplied.
export const crystal={
  prefix:'crystal',category:'扭曲',section:'玻璃折射',tag:'透明 水晶 棱镜 彩虹 扭曲 镜片 玻璃 glass lens refraction',latest:true,animated:true,
  params:[mixParam,['纹理间距',48,3,900,'px'],turn,['折射量',66,-250,250,'%'],...center,['边缘色散',18,0,150,'%'],['镜面高光',28,0,100,'%'],['漂移',.16,-5,5],phase],
  hint:'调节纹理间距与折射量控制玻璃表面。把漂移设为 0 可定格，通过相位做动画。',
  common:`
    if(p.x<=0.){outColor=src;return;}
    mat2 rot=twist(radians(p.z));
    float t=time*p3.x+radians(p3.y)/TAU;
    vec2 z=((uv-p2.xy*.01)*res)*rot/p.y-vec2(t,.29*t);
    vec2 tile=floor(z+.5),b=fract(z+.5)-.5;
    float x=z.x,y=z.y,r=length(z),h=az(z);
    vec2 normalFx=vec2(0.);
  `,target:'normalFx',resolve:`
    vec2 shift=rot*normalFx*p.w*.01*p.y/res;
    float disp=p2.z*.01;
    vec4 mid=atMirror(uv+shift,1.);
    if(disp>.00001){
      vec4 left=atMirror(uv+shift*(1.-disp),1.);
      vec4 right=atMirror(uv+shift*(1.+disp),1.);
      mid=vec4(left.r,mid.g,right.b,max(max(left.a,right.a),mid.a));
    }
    float shine=pow(clamp(dot(normalFx,vec2(-.82,-.57))*1.7,0.,1.),3.)*p2.w*.01;
    mid.rgb+=shine*max(vec3(0.),mid.a-mid.rgb);
    outColor=mix(src,mid,p.x*.01);
  `,
  rows:`
Flute|长虹纹玻璃|vec2(1.36*b.x*sqrt(max(0.,1.-2.8*square(b.x))),.09*sin(x*TAU))
Honey|六角晶窗|vec2 q=honey(z);q*1.06/(1.+square(length(q))*.9)
Etch|蚀刻磨砂|vec2 q=z*1.73;vec2(warpNoise(q+1.49),warpNoise(q.yx-3.65))*.92+twoNoise(floor(loc*rot*.67))*.16-.54
Droplet|凝露玻璃|vec2 q=b-.21*(twoNoise(tile)-.5);float f=length(q);float k=.18+.22*noise(tile);q*(-1.32+.89*smoothstep(.2*k,k,f))*(1.-smoothstep(.84*k,k,f))
Rings|菲涅尔波片|float f=fract(r+.24*sin(h*3.+t*TAU)+.5)-.5;normal2(z)*(f*.96+.1*sin(12.*r))
Pleat|折纸棱镜|float flip=mod(tile.x+tile.y,2.)*2.-1.;vec2 d=vec2(sign(b.x),sign(b.y));(abs(b.x)>abs(b.y)?vec2(d.x,0.):vec2(0.,d.y))*(.16+.27*boxLen(b))*flip+.13*b
Pool|泳池水纹|vec2(.27*sin(2.4*y+sin(x*3.1))+.18*cos(4.7*x-y),.3*cos(2.26*x+sin(2.8*y))+.19*sin(4.48*y+x))
Iris|旋切镜面|float blades=14.;float edgeFx=(fract(h*blades/TAU+.12*r+t+.5)-.5)*2.;cw(normal2(z))*edgeFx*min(1.,.18*r)+.21*vecAngle(h+r)
`
}
