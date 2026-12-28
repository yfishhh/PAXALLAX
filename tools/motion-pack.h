// Optional D3D12 output packing. Store the exact same half-up displacement
// and UNORM8 mask bits as interleave(), before crossing the GPU/host bus.
// All dimensions are padded to multiples of 64. A 64-thread group writes
// 256 pixels and a validity word so an invalid mask cannot be published.
#pragma once
#include <d3dcompiler.h>

#define PACK_HLSL(...) #__VA_ARGS__
static const char pack_source[]=PACK_HLSL(
cbuffer Dimensions : register(b0) { uint N; }
RWByteAddressBuffer field : register(u0);
RWByteAddressBuffer packed : register(u1);
groupshared uint bad;
uint4 offsets(uint offset){
    uint4 bits=field.Load4(offset);
    uint4 mag=(bits&0x7fffffffu)+0x1000u;
    uint4 value=((bits>>16)&0x8000u)|((mag-0x38000000u)>>13);
    return (mag>=0x38800000u&&mag<=0x46000000u)?value:0u;
}
[numthreads(64,1,1)]
void main(uint3 tid : SV_DispatchThreadID, uint3 gid : SV_GroupID, uint lane : SV_GroupIndex){
    if(lane==0)bad=0;
    GroupMemoryBarrierWithGroupSync();
    uint i=tid.x*4;
    uint4 xy=offsets(i*4)|(offsets(i*4+4*N)<<16);
    uint4 zw=offsets(i*4+8*N)|(offsets(i*4+12*N)<<16);
    packed.Store4(i*8,    uint4(xy.x,zw.x,xy.y,zw.y));
    packed.Store4(i*8+16, uint4(xy.z,zw.z,xy.w,zw.w));
    float4 alpha=asfloat(field.Load4(i*4+16*N));
    if(!all(alpha>=0.0&&alpha<=1.00001))InterlockedOr(bad,1u);
    precise float4 scale=alpha*255.0;
    precise float4 rounded=scale+0.5;
    uint4 t=uint4(rounded);
    packed.Store(8*N+i,t.x|(t.y<<8)|(t.z<<16)|(t.w<<24));
    GroupMemoryBarrierWithGroupSync();
    if(lane==0)packed.Store(9*N+gid.x*4,bad);
}
);
#undef PACK_HLSL

static size_t packed_bytes(int pixels){
    return 9ull*pixels+sizeof(uint32_t)*(pixels/256);
}
static int init_pack(MotionTransfer *e,int n){
    ID3D12Device *d=e->device;
    int ready=0;
    HMODULE cc=LoadLibraryExW(L"d3dcompiler_47.dll",NULL,LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE dx=LoadLibraryExW(L"d3d12.dll",NULL,LOAD_LIBRARY_SEARCH_SYSTEM32);
    ID3DBlob *code=NULL,*blob=NULL,*error=NULL;
    if(!cc||!dx)goto cleanup;
    __typeof__(&D3DCompile) compile=(__typeof__(&D3DCompile))GetProcAddress(cc,"D3DCompile");
    __typeof__(&D3D12SerializeRootSignature) serialize=(__typeof__(&D3D12SerializeRootSignature))GetProcAddress(dx,"D3D12SerializeRootSignature");
    if(!compile||!serialize)goto cleanup;
    const UINT flags=D3DCOMPILE_OPTIMIZATION_LEVEL3|D3DCOMPILE_IEEE_STRICTNESS;
    if(FAILED(compile(pack_source,sizeof(pack_source)-1,NULL,NULL,NULL,"main","cs_5_0",flags,0,&code,&error))){
        if(error)fprintf(stderr,"Motion packing: %s\n",(const char*)error->lpVtbl->GetBufferPointer(error));
        goto cleanup;
    }
    D3D12_ROOT_PARAMETER args[3]={0};
    args[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;
    args[0].Constants.Num32BitValues=1;
    for(UINT i=1;i<3;i++){
        args[i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_UAV;
        args[i].Descriptor.ShaderRegister=i-1;
    }
    D3D12_ROOT_SIGNATURE_DESC signature={.NumParameters=3,.pParameters=args};
    if(FAILED(serialize(&signature,D3D_ROOT_SIGNATURE_VERSION_1,&blob,NULL)))goto cleanup;
    if(FAILED(ID3D12Device_CreateRootSignature(d,0,blob->lpVtbl->GetBufferPointer(blob),blob->lpVtbl->GetBufferSize(blob),
        &IID_ID3D12RootSignature,(void**)&e->signature)))goto cleanup;
    D3D12_COMPUTE_PIPELINE_STATE_DESC desc={
        .pRootSignature=e->signature,.CS={code->lpVtbl->GetBufferPointer(code),code->lpVtbl->GetBufferSize(code)}};
    if(FAILED(ID3D12Device_CreateComputePipelineState(d,&desc,&IID_ID3D12PipelineState,(void**)&e->pack)))goto cleanup;
    ready=buffer_dx(d,D3D12_HEAP_TYPE_DEFAULT,packed_bytes(n),&e->output);
cleanup:
    if(error)error->lpVtbl->Release(error);
    if(code)code->lpVtbl->Release(code);
    if(blob)blob->lpVtbl->Release(blob);
    if(dx)FreeLibrary(dx);
    if(cc)FreeLibrary(cc);
    return ready;
}
static void pack_dx(MotionTransfer *e,ID3D12GraphicsCommandList *list,int n){
    D3D12_RESOURCE_BARRIER wait={.Type=D3D12_RESOURCE_BARRIER_TYPE_UAV};
    wait.UAV.pResource=e->r[6];
    ID3D12GraphicsCommandList_ResourceBarrier(list,1,&wait);
    ID3D12GraphicsCommandList_SetComputeRootSignature(list,e->signature);
    ID3D12GraphicsCommandList_SetPipelineState(list,e->pack);
    ID3D12GraphicsCommandList_SetComputeRoot32BitConstant(list,0,n,0);
    ID3D12GraphicsCommandList_SetComputeRootUnorderedAccessView(list,1,ID3D12Resource_GetGPUVirtualAddress(e->r[6]));
    ID3D12GraphicsCommandList_SetComputeRootUnorderedAccessView(list,2,ID3D12Resource_GetGPUVirtualAddress(e->output));
    ID3D12GraphicsCommandList_Dispatch(list,n/256,1,1);
}
static int read_pack(uint8_t *dest,const uint8_t *src,int w,int h,int W,int n){
    const uint32_t *flags=(const uint32_t *)(src+9*n);
    for(int i=0;i<n/256;i++)if(flags[i])return 0;
    if(w==W){
        memcpy(dest,src,w*h*8);
        memcpy(dest+8*w*h,src+8*n,w*h);
    }else for(int y=0;y<h;y++){
        memcpy(dest+8*y*w,src+8*y*W,w*8);
        memcpy(dest+8*w*h+y*w,src+8*n+y*W,w);
    }
    return 1;
}
