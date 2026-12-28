import {wipeBase} from './wipe-base.mjs'
export const wipe={
  ...wipeBase,prefix:'wipe',section:'几何擦除',
  rows:`
Sail|风帆揭开|x+.16*sin(y*k+seed)*sin(x*3.14)
Zip|拉链合拢|y*.72+.56*abs(z.x)+.06*sign(sin(x*k*6.28))
Orbit|环形追逐|fract(h+r*.16*k)
Arc|拱形抬幕|.76*y+.86*z.x*z.x
Pin|夹角对开|2.*abs(x-.5)+.08*sin(y*k)
Eye|双向眼睑|abs(z.y)*1.6+square(z.x)*.89
Fold|折扇合页|tri(h*floor(k))*.76+r*.39
Box|方框回收|1.-2.*boxLen(z)
Diamond|菱阵交替|.5*tri(x*k)+.5*tri(y*k)
Funnel|旋入中心|r*.91+.32*fract(h*k+r*3.)
Fan|风车叶轮|fract(h*floor(k))
Ball|台球碰边|length(vec2(x-.5+.23*sin(y*k),y-.52))*1.32
Square|方格涟漪|tri(boxLen(z)*k)
Folded|反复折纸|.57*x+.43*tri(y*k+x*2.)
Wave|多重波峰|.69*y+.31*tri(x*k)
Stairs|双向台阶|(floor(y*k)+x*k)/(2.*k)
Leaves|柳叶穿梭|.51*x+.49*abs(sin((y+.26*x)*k*2.))
Mouth|牙缝开合|abs(z.y)*1.55+.24*tri(k*x)
Star|星爆光阑|r*(1.02+.89*tri(floor(k)*h))
Honey|蜂窝展开|ngon(honey(z*k),6.)*2.
Bow|弓形扫镜|length(vec2(x+1.,z.y*1.3))-.95
Hook|钩形卷入|.52*y+.48*tri(h+r*k*.31)
Page|对折翻页|.62*abs(x-y)+.38*y
Drape|布帘滑落|y*.69+.31*abs(cos(x*k*2.12+seed))
Orbitals|同心多环|fract(r*k)
Chev|箭羽划过|.63*x+.37*abs(z.y*2.)
Hour|漏斗擦除|clamp(.5+(square(z.x)-square(z.y))*1.91,0.,1.)
Break|分段帘幕|mix(x,1.-x,mod(floor(y*k),2.))
Radial|射线内聚|.84-r*.86+.16*sin(h*TAU*floor(k))
Leaf|对称卷叶|length(vec2(z.x+.15*sin(z.y*k),z.y*.76))*1.5
Bend|双曲分界|.5+1.96*z.x*z.y
Wheel|光轮切入|.5+.5*cos(az(z)*floor(k)+sin(4.*r))
`}

