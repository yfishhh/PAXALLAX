export const boardFragment=`
uniform sampler2D inkMap,cutMap;
uniform vec4 boardFlags;
vec4 withBoard(vec2 q){
  vec4 pixel=texture(source,q);
  if(boardFlags.x>.5)pixel=vec4(0.);
  if(boardFlags.z>.5){
    float cut=texture(cutMap,q).r;
    if(boardFlags.w>0.&&cut>.0&&cut<.99){
      // Pull colour from the more opaque side of a matte, keeping the original alpha.
      vec2 stepUV=1./vec2(textureSize(cutMap,0));
      vec2 x=vec2(stepUV.x,0.),y=vec2(0.,stepUV.y);
      vec2 grad=vec2(texture(cutMap,q+x).r-texture(cutMap,q-x).r,texture(cutMap,q+y).r-texture(cutMap,q-y).r);
      vec2 pick=q+2.*stepUV*grad/max(.00001,length(grad));
      vec4 inside=texture(source,pick);
      float weight=boardFlags.w*(1.-cut)*step(cut,texture(cutMap,pick).r);
      pixel.rgb=mix(pixel.rgb,pixel.a*inside.rgb/max(.0001,inside.a),weight);
    }
    pixel*=cut;
  }
  if(boardFlags.y>.5){
    vec4 ink=texture(inkMap,q);
    pixel=ink+pixel*(1.-ink.a);
  }
  return pixel;
}
`

