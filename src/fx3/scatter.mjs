import {wipeBase} from './wipe-base.mjs'
export const scatter={
  ...wipeBase,prefix:'scatter',section:'碎片转场',tag:'碎片 消散 转场 破碎 拆解 粒化',
  common:wipeBase.common+`
    vec2 q=l*k,id=floor(q),v=fract(q)-.5;
    float J=noise(id+seed),X=noise(vec2(id.x,seed)),V=noise(vec2(id.y,seed)),Y=luma(c);
  `,rows:`
Pixel|随机组块|noise(floor(q*vec2(3.,2.))+seed)
Fire|灰烬上扬|.54*y+.46*warpNoise(q*vec2(.9,.45)+seed)
Snow|飞雪消散|.64*noise(floor(loc)+seed)+.36*y
Ink|洇墨侵蚀|warpNoise(q*.71+seed)
Shutter|错落栅栏|.45*X+.55*mix(y,1.-y,step(.5,X))
Truss|横条抽离|.61*x+.39*V
Fall|降落瓦片|.52*J+.48*y
Shards|三角崩裂|noise(id+seed+step(v.x,v.y)*32.)
Scribble|铅笔擦除|.48*x+.36*noise(vec2(floor(q.y*7.),seed))+.16*tri(q.y*7.)
Glass|玻璃碎散|.54*vor(q+seed)+.46*J
Sand|风蚀颗粒|.63*x+.37*noise(floor(q*13.)+seed)
Melt|胶膜溶蚀|.56*vnoise(q*.51+seed)+.44*(1.-Y)
Lace|花边粉碎|.56*J+.44*tri(az(v)*.97)
Bloom|亮部剥离|.72*(1.-Y)+.28*J
Shade|暗部渗开|.63*Y+.37*warpNoise(q+seed)
Smoke|烟迹退场|.32*(1.-y)+.68*warpNoise(q*.36+vec2(2.*vnoise(q),seed))
Comet|星团消去|.56*J+.58*length(v)
Queue|错列翻牌|.39*x+.35*X+.26*fract(y*k)
Hex|六角崩解|vec2 g=q-honey(q);noise(floor(g*2.+.31)+seed)
Drip|雨帘转场|.52*y+.32*X+.16*tri(q.x)
Bit|位图筛除|.63*J+.37*bayer4(loc)
Weave|马赛克斜织|.57*noise(vec2(floor(q.x+q.y),seed))+.43*x
Rings|破环扩散|.5*noise(vec2(floor(r*k*2.),seed))+.35*r+.22*h
Air|碎屑外爆|.57*noise(floor(vec2(h*k*3.,r*k))+seed)+.62*r
Books|书页飞散|.35*V+.37*x+.28*fract(y*k)
Slip|断带平移|.55*noise(floor(q*vec2(.22,4.))+seed)+.45*mix(x,1.-x,step(.58,V))
Wind|风化噪边|.51*x+.49*vnoise(vec2(q.x,q.y*4.)+seed)
Print|网点吞没|.52*J+.48*boxLen(v)*2.
Wire|裂纹离场|.43*vnoise(q+seed)+.84*abs(vor(q*1.5)-.48)
Grove|枝叶落幕|.43*noise(floor(q-vec2(y*k*.4,-x*k*.3))+seed)+.57*tri(y+x*.36)
Lines|亮边破除|.44*J+.56*min(1.,edgeMag(uv,2.))
Mix|散列解码|.42*noise(floor(q*vec2(2.,1.))+seed)+.35*X+.23*V
`}

