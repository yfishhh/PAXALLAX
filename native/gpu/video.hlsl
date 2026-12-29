// Progressive, limited-range BT.709 NV12 only. Match the centered chroma
// sample positions of the browser decoder. Two-plane integer loads retain
// the quarter-texel fractions before matrix conversion and final rounding.
Texture2D<float> luma : register(t0);
Texture2D<float2> chroma : register(t1);
float4 main(float4 pixel : SV_Position) : SV_Target {
    int2 p = int2(pixel.xy);
    uint w,h;
    chroma.GetDimensions(w,h);
    int2 a = p / 2;
    int2 b = clamp(a + (p % 2) * 2 - 1, int2(0,0), int2(w,h)-1);
    float2 c0 = lerp(chroma.Load(int3(a,0)), chroma.Load(int3(b.x,a.y,0)), .25);
    float2 c1 = lerp(chroma.Load(int3(a.x,b.y,0)), chroma.Load(int3(b,0)), .25);
    float2 uv = (lerp(c0,c1,.25)*255.0-128.0)/224.0;
    float y = (luma.Load(int3(p,0))*255.0-16.0)/219.0;
    return float4(y + 1.5748*uv.y, y - .187324273*uv.x - .468124273*uv.y, y + 1.8556*uv.x, 1);
}
