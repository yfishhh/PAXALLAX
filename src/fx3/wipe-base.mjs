import {turn,center} from './common.mjs'
export const wipeBase={
  category:'过渡',tag:'擦除 揭开 转场 消散 过渡',animated:'progress',
  params:[['完成度',46,0,100,'%'],['密度',8,1,90],turn,['羽化',5,0,100,'%'],...center,['边光宽度',1.3,0,50,'%'],['逆向',0,0,1],['种子',3,0,9999]],
  colors:['#ffe8bd','#ff8084'],hint:'完成度从 0 到 100 擦掉当前层，反过来即可显现。放在另一层上方制作转场。',
  common:`
    vec2 z=(uv-p2.xy*.01)*twist(radians(p.z));
    vec2 l=z+.5;float x=l.x,y=l.y,r=length(z),h=az(z)/TAU+.5,k=p.y,seed=p3.x;
    float w=0.;
  `,target:'w',resolve:`
    float progress=p.x*.01,b=p2.z*.01,f=.001+p.w*.005;
    float level=clamp(w,.0001,.9999);
    if(p2.w>.5)level=1.-level;
    float edge=level-mix(-f-b,1.+f+b,progress),keep=smoothstep(-f,f,edge);
    float flash=b<=0.?0.:1.-smoothstep(0.,b,abs(edge));
    outColor=vec4(mix(c,mix(colorA,colorB,smoothstep(-b-.001,b+.001,edge)),flash)*a,a)*keep;
  `
}

