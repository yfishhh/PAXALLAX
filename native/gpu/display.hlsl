// The composition is always rendered at its own pixel dimensions.
// Only this monitor filter knows the size of the on-screen viewport.
Texture2D<float4> surface : register(t0);
SamplerState linearClamp : register(s0);
cbuffer Display : register(b0) {
    float2 original;
    float2 screen;
};
float4 main(float4 pixel : SV_Position, float2 uv : TEXCOORD0) : SV_Target {
    if (all(original == screen)) return surface.Load(int3(int2(pixel.xy),0));
    float2 footprint = original / screen;
    if (max(footprint.x,footprint.y) <= 1.25) return surface.SampleLevel(linearClamp,uv,0);
    // Integrate the pixel footprint. A single bilinear fetch would skip
    // the thin strokes of moving type on a zoomed-out 4K canvas.
    int n = min(4, (int)ceil(max(footprint.x,footprint.y)*0.66));
    float2 first = uv + (0.5 / n - 0.5) / screen;
    float4 sum = 0;
    [loop] for (int y=0; y<n; ++y) {
        [loop] for (int x=0; x<n; ++x) {
            sum += surface.SampleLevel(linearClamp,first + float2(x,y)/(n*screen),0);
        }
    }
    return sum / (n*n);
}
