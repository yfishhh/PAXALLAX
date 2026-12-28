// Standalone Depth Anything V2 Small inference. The only inputs from the
// editor are RGB pixels in a dedicated mapping and the validated grid size.
// Raw relative inverse depth is returned as float32. The editor keeps the
// shot calibration and stroke history separate from the network prediction.
#define INITGUID
#define COBJMACROS
#define WIDL_C_INLINE_WRAPPERS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <io.h>
#include <fcntl.h>
#include "dml_provider_factory.h"

#define MAX_PIXELS 1048576u
#define MAX_EDGE 1120u
#define COMMAND 0x3350445au
static const OrtApi *api;
static OrtEnv *env;
static OrtMemoryInfo *memory;
static OrtSession *session;
static OrtValue *input,*output;
static int width,height,cpu;
static float conversion[3][256];
static float *plane;

static int failed(OrtStatus *error){
    if(!error)return 0;
    fprintf(stderr,"depth: %s\n",api->GetErrorMessage(error));
    api->ReleaseStatus(error);
    return 1;
}
#define OK(op,...) do{if(failed(api->op(__VA_ARGS__)))exit(32);}while(0)
static void start(void){
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE lib=LoadLibraryExW(L"onnxruntime.dll",NULL,LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!lib)exit(30);
    const OrtApiBase* (ORT_API_CALL *base)(void)=(void*)GetProcAddress(lib,"OrtGetApiBase");
    if(!base||!(api=base()->GetApi(ORT_API_VERSION)))exit(31);
    OK(CreateEnv,ORT_LOGGING_LEVEL_ERROR,"PAXALLAX.depth",&env);
    OK(DisableTelemetryEvents,env);
    OK(CreateCpuMemoryInfo,OrtArenaAllocator,OrtMemTypeDefault,&memory);
    const float mean[]={.485f,.456f,.406f},sd[]={.229f,.224f,.225f};
    for(int c=0;c<3;c++)for(int b=0;b<256;b++)conversion[c][b]=(b/255.f-mean[c])/sd[c];
}
static void clear(void){
    if(input)api->ReleaseValue(input);
    if(output)api->ReleaseValue(output);
    if(session)api->ReleaseSession(session);
    free(plane);
    plane=NULL;input=output=NULL;session=NULL;
    width=height=0;
}
static int initialize(int w,int h,int gpu){
    OrtSessionOptions *o=NULL;
    const OrtDmlApi *dml=NULL;
    OK(CreateSessionOptions,&o);
    SYSTEM_INFO info;GetSystemInfo(&info);
    int n=(int)info.dwNumberOfProcessors-1;
    OK(SetIntraOpNumThreads,o,gpu?1:n<1?1:n>8?8:n);
    OK(SetInterOpNumThreads,o,1);
    OK(SetSessionExecutionMode,o,ORT_SEQUENTIAL);
    OK(AddSessionConfigEntry,o,"session.intra_op.allow_spinning","0");
    OK(SetSessionGraphOptimizationLevel,o,ORT_ENABLE_ALL);
    OK(AddFreeDimensionOverrideByName,o,"batch_size",1);
    OK(AddFreeDimensionOverrideByName,o,"height",h);
    OK(AddFreeDimensionOverrideByName,o,"width",w);
    if(gpu){
        OK(DisableMemPattern,o);
        OrtDmlDeviceOptions device={HighPerformance,Gpu};
        if(failed(api->GetExecutionProviderApi("DML",ORT_API_VERSION,(const void**)&dml))||
           !dml||failed(dml->SessionOptionsAppendExecutionProvider_DML2(o,&device)))goto done;
    }
    if(failed(api->CreateSession(env,L"depth-v2-small.onnx",o,&session)))session=NULL;
done:
    api->ReleaseSessionOptions(o);
    return session!=NULL;
}
static void predict(const uint8_t *rgba,float *dst,int w,int h){
    const size_t n=(size_t)w*h;
    if(width!=w||height!=h||!session){
        clear();
        if(cpu||!initialize(w,h,1)){
            cpu=1;
            if(!initialize(w,h,0))exit(33);
        }
        width=w;height=h;
        plane=malloc(n*3*sizeof(float));
        if(!plane)exit(34);
        const int64_t shape[]={1,3,h,w},result[]={1,h,w};
        OK(CreateTensorWithDataAsOrtValue,memory,plane,n*3*sizeof(float),shape,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&input);
        OK(CreateTensorWithDataAsOrtValue,memory,dst,n*sizeof(float),result,3,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&output);
    }
    for(size_t i=0;i<n;i++){
        plane[i]=conversion[0][rgba[4*i]];
        plane[n+i]=conversion[1][rgba[4*i+1]];
        plane[n*2+i]=conversion[2][rgba[4*i+2]];
    }
    const char *inputs[]={"pixel_values"},*outputs[]={"predicted_depth"};
    const OrtValue *values[]={input};
    OK(Run,session,NULL,inputs,values,1,outputs,1,&output);
    for(size_t i=0;i<n;i++)if(!isfinite(dst[i]))exit(35);
}
int main(int argc,char **argv){
    _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
    if(argc==2&&strcmp(argv[1],"--cpu")==0)cpu=1;
    else if(argc!=1)return 9;
    start();
    uint64_t handle;
    if(fread(&handle,8,1,stdin)!=1)return 0;
    uint8_t *data;
    if(handle){
        data=MapViewOfFile((HANDLE)(uintptr_t)handle,FILE_MAP_WRITE|FILE_MAP_READ,0,0,8ull*MAX_PIXELS);
        CloseHandle((HANDLE)(uintptr_t)handle);
    }else data=malloc(8ull*MAX_PIXELS); // reproducible tests over stdio
    if(!data)return 36;
    float *out=(float*)(data+4*MAX_PIXELS);
    uint32_t cmd[3];
    while(fread(cmd,sizeof(cmd),1,stdin)==1){
        uint32_t w=cmd[1],h=cmd[2];
        if(cmd[0]!=COMMAND||w<28||h<28||w>MAX_EDGE||h>MAX_EDGE||w%14||h%14||w*h>MAX_PIXELS)return 37;
        const size_t n=(size_t)w*h;
        if(!handle&&fread(data,4,n,stdin)!=n)return 38;
        predict(data,out,w,h);
        uint32_t status=cpu?2u:1u;
        if(fwrite(&status,4,1,stdout)!=1||(!handle&&fwrite(out,4,n,stdout)!=n)||fflush(stdout))return 39;
    }
    clear();
    if(handle)UnmapViewOfFile(data);else free(data);
    api->ReleaseMemoryInfo(memory);api->ReleaseEnv(env);
    return 0;
}
