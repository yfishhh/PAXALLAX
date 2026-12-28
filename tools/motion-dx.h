// Persistent DirectML transfers, private to motion-engine.c. One upload and
// one readback allocation per padded size. Use the very same D3D12 queue as
// the inference session. Wait for the GPU fence before reading the result
// or reusing an upload page. No CPU output aliasing or captured graph replay.
#pragma once
typedef struct {
    const OrtDmlApi *dml;
    ID3D12CommandQueue *queue;
    ID3D12Device *device;
    ID3D12CommandAllocator *arena;
    ID3D12CommandList *list[4];
    int swapped;
    ID3D12Fence *fence;
    ID3D12Resource *up,*down,*r[9],*output;
    OrtSession *head;
    ID3D12PipelineState *pack;
    ID3D12RootSignature *signature;
    OrtMemoryInfo *device_info;
    OrtValue *values[9];
    void *ptr[9];
    float *src,*dest;
    HANDLE event;
    uint64_t marker;
} MotionTransfer;

#define FAILED_DX(call) do{HRESULT hr=(call);if(FAILED(hr)){fprintf(stderr,"DX %d %lx\n",__LINE__,(unsigned long)hr);return 0;}}while(0)
static int buffer_dx(ID3D12Device *d, D3D12_HEAP_TYPE type, size_t n, ID3D12Resource **r){
    D3D12_HEAP_PROPERTIES props={.Type=type,.CreationNodeMask=1,.VisibleNodeMask=1};
    D3D12_RESOURCE_DESC desc={.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER,.Width=(n+255)&~(size_t)255,
        .Height=1,.DepthOrArraySize=1,.MipLevels=1,.SampleDesc={1,0},.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR};
    D3D12_RESOURCE_STATES state;
    if(type==D3D12_HEAP_TYPE_DEFAULT){
        desc.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        state=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
    }else if(type==D3D12_HEAP_TYPE_UPLOAD)state=D3D12_RESOURCE_STATE_GENERIC_READ;
    else state=D3D12_RESOURCE_STATE_COPY_DEST;
    FAILED_DX(ID3D12Device_CreateCommittedResource(d,&props,D3D12_HEAP_FLAG_NONE,&desc,state,NULL,&IID_ID3D12Resource,(void**)r));
    return 1;
}
#include "motion-pack.h"
static int build_dx(MotionTransfer *e,int H,int W){
    const int N=H*W;
    const OrtDmlApi *dml=e->dml;
    if(!e->queue)return 0;
    FAILED_DX(ID3D12CommandQueue_GetDevice(e->queue,&IID_ID3D12Device,(void**)&e->device));
    ID3D12Device *device=e->device;
    D3D12_COMMAND_LIST_TYPE kind=ID3D12CommandQueue_GetDesc(e->queue).Type;
    if(kind!=D3D12_COMMAND_LIST_TYPE_DIRECT&&kind!=D3D12_COMMAND_LIST_TYPE_COMPUTE)return 0;
    FAILED_DX(ID3D12Device_CreateFence(device,0,D3D12_FENCE_FLAG_NONE,&IID_ID3D12Fence,(void**)&e->fence));
    e->event=CreateEventW(NULL,FALSE,FALSE,NULL);
    if(!e->event)return 0;
    FAILED_DX(ID3D12Device_CreateCommandAllocator(device,kind,&IID_ID3D12CommandAllocator,(void**)&e->arena));
    size_t lens[]={4*N,4*N,4,4*W,4*H,8,20*N};
    int64_t shapes[][4]={{1,H,W,4},{1,H,W,4},{1,1,1,1},{1,1,1,W},{1,1,H,1},{1,2,1,1},{1,5,H,W}};
    const size_t req=8*N+4*(W+H+3);
    // The optional compute pass only changes where we encode the wire
    // format. Missing compiler or shader support keeps the SSE2 path.
    const int use_pack=!no_pack&&init_pack(e,N);
    const size_t host_out=use_pack?packed_bytes(N):lens[6];
    if(!buffer_dx(device,D3D12_HEAP_TYPE_UPLOAD,req,&e->up)||
       !buffer_dx(device,D3D12_HEAP_TYPE_READBACK,host_out,&e->down))return 0;
    D3D12_RANGE empty={0,0};
    FAILED_DX(ID3D12Resource_Map(e->up,0,&empty,(void**)&e->src));
    FAILED_DX(ID3D12Resource_Map(e->down,0,NULL,(void**)&e->dest));
    if(failed(api->CreateMemoryInfo("DML",OrtDeviceAllocator,0,OrtMemTypeDefault,&e->device_info)))return 0;
    for(int i=7;e->head&&i<=8;i++){
        const size_t size=28ull*N;
        int64_t dims[]={1,7,H,W};
        if(!buffer_dx(device,D3D12_HEAP_TYPE_DEFAULT,size,&e->r[i]))return 0;
        if(failed(dml->CreateGPUAllocationFromD3DResource(e->r[i],&e->ptr[i])))return 0;
        if(failed(api->CreateTensorWithDataAsOrtValue(e->device_info,e->ptr[i],size,dims,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&e->values[i])))return 0;
    }
    // Lists 0 and 1 upload a pair and read the field. List 2 updates
    // only the scalar clock for a second sample from the same pair. List 3
    // advances (A,B) to (B,C) by uploading just C and the new fraction.
    for(int p=0;p<(e->head?4:3);p++){
        ID3D12GraphicsCommandList *list;
        FAILED_DX(ID3D12Device_CreateCommandList(device,0,kind,e->arena,NULL,&IID_ID3D12GraphicsCommandList,(void**)&list));
        e->list[p]=(ID3D12CommandList*)list;
        const int first[]={0,6,2,1},end[]={6,7,3,3};
        size_t offset=p==2?8ull*N:p==3?4ull*N:0;
        for(int i=first[p];i<end[p];i++){
            if(!e->r[i]){
                ONNXTensorElementDataType type=i<2?ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8:ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT;
                if(!buffer_dx(device,D3D12_HEAP_TYPE_DEFAULT,lens[i],&e->r[i]))return 0;
                if(failed(dml->CreateGPUAllocationFromD3DResource(e->r[i],&e->ptr[i])))return 0;
                if(failed(api->CreateTensorWithDataAsOrtValue(e->device_info,e->ptr[i],lens[i],shapes[i],4,type,&e->values[i])))return 0;
            }
            ID3D12Resource *r=e->r[i];
            if(p==1&&use_pack){
                pack_dx(e,list,N);
                r=e->output;
            }
            D3D12_RESOURCE_BARRIER barrier={.Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION};
            barrier.Transition.pResource=r;
            barrier.Transition.Subresource=D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES;
            D3D12_RESOURCE_STATES state=p==1?D3D12_RESOURCE_STATE_COPY_SOURCE:D3D12_RESOURCE_STATE_COPY_DEST;
            barrier.Transition.StateBefore=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
            barrier.Transition.StateAfter=state;
            ID3D12GraphicsCommandList_ResourceBarrier(list,1,&barrier);
            if(p==1)ID3D12GraphicsCommandList_CopyBufferRegion(list,e->down,0,r,0,host_out);
            else ID3D12GraphicsCommandList_CopyBufferRegion(list,r,0,e->up,offset,lens[i]);
            offset+=lens[i];
            barrier.Transition.StateBefore=state;
            barrier.Transition.StateAfter=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
            ID3D12GraphicsCommandList_ResourceBarrier(list,1,&barrier);
        }
        FAILED_DX(ID3D12GraphicsCommandList_Close(list));
    }
    return 1;
}
static int finish_dx(MotionTransfer *e){
    uint64_t id=++e->marker;
    FAILED_DX(ID3D12CommandQueue_Signal(e->queue,e->fence,id));
    FAILED_DX(ID3D12Fence_SetEventOnCompletion(e->fence,id,e->event));
    if(WaitForSingleObject(e->event,20000)!=WAIT_OBJECT_0||ID3D12Fence_GetCompletedValue(e->fence)!=id)return 0;
    return 1;
}
static void clear_dx(MotionTransfer *e){
    if(e->head)api->ReleaseSession(e->head);
    for(int i=0;i<9;i++){
        if(e->values[i])api->ReleaseValue(e->values[i]);
        if(e->ptr[i])failed(e->dml->FreeGPUAllocation(e->ptr[i]));
        if(e->r[i])ID3D12Resource_Release(e->r[i]);
    }
    if(e->device_info)api->ReleaseMemoryInfo(e->device_info);
    if(e->src)ID3D12Resource_Unmap(e->up,0,NULL);
    if(e->dest)ID3D12Resource_Unmap(e->down,0,NULL);
    if(e->up)ID3D12Resource_Release(e->up);
    if(e->down)ID3D12Resource_Release(e->down);
    if(e->output)ID3D12Resource_Release(e->output);
    if(e->pack)ID3D12PipelineState_Release(e->pack);
    if(e->signature)ID3D12RootSignature_Release(e->signature);
    if(e->event)CloseHandle(e->event);
    for(int i=0;i<4;i++)if(e->list[i])ID3D12CommandList_Release(e->list[i]);
    if(e->arena)ID3D12CommandAllocator_Release(e->arena);
    if(e->fence)ID3D12Fence_Release(e->fence);
    if(e->queue)ID3D12CommandQueue_Release(e->queue);
    if(e->device)ID3D12Device_Release(e->device);
    memset(e,0,sizeof(*e));
}
#undef FAILED_DX

static int run_dx(MotionTransfer *e,OrtSession *session,const char*const *inputs,const char*const *outputs,int repeat){
    ID3D12CommandQueue_ExecuteCommandLists(e->queue,1,&e->list[repeat?1+repeat:0]);
    OrtValue *out=e->values[6];
    const OrtValue *args[6];
    for(int i=0;i<6;i++)args[i]=e->values[i];
    if(e->head){
        // Slots 7 and 8 are the encoded pictures. Reassign their roles
        // instead of copying 7 float planes when B becomes the new A.
        if(repeat==2)e->swapped^=1;
        const char* names[]={"features"};
        for(int i=0;i<2;i++){
            OrtValue *target=e->values[7+(i^e->swapped)];
            args[i]=target;
            if(repeat==1||(i==0&&repeat==2))continue;
            OrtValue *encoded=target;
            const OrtValue *src=e->values[i];
            if(failed(api->Run(e->head,NULL,inputs,&src,1,names,1,&encoded))||target!=encoded){
                if(!finish_dx(e))exit(23);
                if(encoded&&encoded!=target)api->ReleaseValue(encoded);
                return 0;
            }
        }
    }
    OrtStatus *status=api->Run(session,NULL,inputs,args,6,outputs,1,&out);
    const int ok=!failed(status)&&out==e->values[6];
    if(ok)ID3D12CommandQueue_ExecuteCommandLists(e->queue,1,&e->list[1]);
    // Never publish or recycle a readback page on an incomplete fence.
    if(!finish_dx(e))exit(23);
    if(out&&out!=e->values[6])api->ReleaseValue(out);
    return ok;
}
