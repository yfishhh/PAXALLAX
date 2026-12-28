// Local motion estimation helper. The host passes a duplicated handle to a
// dedicated WebView2 shared buffer, never a source or destination file name.
// RGBX pairs in, two backward sampling offsets and a visibility mask out.
#define INITGUID
#define COBJMACROS
#define WIDL_C_INLINE_WRAPPERS
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <io.h>
#include <fcntl.h>
#include <emmintrin.h>
#include "dml_provider_factory.h"

#define MAX_AREA (1024u*1024u)
#define MAX_EDGE 1280u
#define CAPACITY (9u*MAX_AREA)
#define DISPATCH 0x33584d50u
#define REUSE_PAIR 0x33584d51u
#define NEXT_PAIR 0x33584d52u

static const OrtApi *api;
static OrtEnv *env;
static OrtMemoryInfo *memory;
static int cpu,split,no_direct,no_pack,no_features;
static int require_direct,require_features,require_pack;
enum Graph { PLANAR, RGBA, FEATURES };
static int failed(OrtStatus *s);
#include "motion-dx.h"
typedef struct {
    int w,h,packed;
    OrtSession *session;
    MotionTransfer transfer;
    float *work;
    float scale[2];
    OrtValue *input[6];
} Engine;
static Engine slots[2];

static void check(OrtStatus *status){
    if(!status)return;
    fprintf(stderr,"ONNX: %s\n",api->GetErrorMessage(status));
    api->ReleaseStatus(status);
    exit(13);
}
#define ORT(op,...) check(api->op(__VA_ARGS__))
static int failed(OrtStatus *s){
    if(!s)return 0;
    fprintf(stderr,"GPU: %s\n",api->GetErrorMessage(s));
    api->ReleaseStatus(s);
    return 1;
}
static void init(void){
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE lib=LoadLibraryExW(L"onnxruntime.dll",NULL,LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!lib)exit(10);
    const OrtApiBase* (ORT_API_CALL *base)(void)=(void*)GetProcAddress(lib,"OrtGetApiBase");
    if(!base||!(api=base()->GetApi(ORT_API_VERSION)))exit(11);
    ORT(CreateEnv,ORT_LOGGING_LEVEL_ERROR,"PAXALLAX.motion",&env);
    ORT(DisableTelemetryEvents,env);
    ORT(CreateCpuMemoryInfo,OrtArenaAllocator,OrtMemTypeDefault,&memory);
}
static void release(Engine *e){
    if(e->session)api->ReleaseSession(e->session);
    clear_dx(&e->transfer);
    for(int i=0;i<6;i++)if(e->input[i])api->ReleaseValue(e->input[i]);
    free(e->work);memset(e,0,sizeof(*e));
}
static OrtValue *tensor(float *ptr,int channels,int h,int w){
    OrtValue *out=NULL;int64_t dims[]={1,channels,h,w};
    ORT(CreateTensorWithDataAsOrtValue,memory,ptr,(size_t)w*h*channels*sizeof(float),dims,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT,&out);
    return out;
}
static OrtValue *pixels8(float *ptr,int h,int w){
    OrtValue *out=NULL;int64_t dims[]={1,h,w,4};
    ORT(CreateTensorWithDataAsOrtValue,memory,ptr,(size_t)w*h*4,dims,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8,&out);
    return out;
}
static OrtSession *create(Engine *e,int w,int h,int gpu,enum Graph graph){
    OrtSessionOptions *opt;OrtSession *session=NULL;
    ORT(CreateSessionOptions,&opt);
    SYSTEM_INFO info;GetSystemInfo(&info);
    int n=(int)info.dwNumberOfProcessors-1;
    ORT(SetIntraOpNumThreads,opt,gpu?1:n<1?1:n>8?8:n);
    ORT(SetInterOpNumThreads,opt,1);
    ORT(AddSessionConfigEntry,opt,"session.intra_op.allow_spinning","0");
    ORT(SetSessionExecutionMode,opt,ORT_SEQUENTIAL);
    ORT(SetSessionGraphOptimizationLevel,opt,ORT_ENABLE_ALL);
    ORT(AddFreeDimensionOverrideByName,opt,"height",h);
    ORT(AddFreeDimensionOverrideByName,opt,"width",w);
    const OrtDmlApi *dml=NULL;
    if(gpu){
        ORT(DisableMemPattern,opt);
        if(failed(api->GetExecutionProviderApi("DML",ORT_API_VERSION,(const void**)&dml))||!dml)goto done;
        OrtDmlDeviceOptions prefs={HighPerformance,Gpu};
        if(failed(dml->SessionOptionsAppendExecutionProvider_DML2(opt,&prefs)))goto done;
    }
    const wchar_t *model=graph==FEATURES?L"motion-flow.onnx":graph==RGBA?L"motion-gpu.onnx":L"motion.onnx";
    OrtStatus *err=api->CreateSession(env,model,opt,&session);
    if(gpu){if(failed(err))session=NULL;}else check(err);
    if(session&&graph!=PLANAR&&!no_direct){
        MotionTransfer *dx=&e->transfer;
        dx->dml=dml;
        // Both sessions must share the same device and queue. If creating
        // either fails, discard the split graph and try the one-piece model.
        if(!dml->GetDMLCommandQueue||failed(dml->GetDMLCommandQueue(opt,&dx->queue))||
           (graph==FEATURES&&failed(api->CreateSession(env,L"motion-features.onnx",opt,&dx->head)))||
           !build_dx(dx,h,w)){
            clear_dx(dx);
            if(graph==FEATURES){api->ReleaseSession(session);session=NULL;}
            else no_direct=1; // The RGBA graph also accepts CPU-backed inputs.
        }
    }
done:
    api->ReleaseSessionOptions(opt);
    return session;
}
static int recent;
static Engine *get_engine(int w,int h){
    for(int i=0;i<2;i++)if(slots[i].session&&slots[i].w==w&&slots[i].h==h){
        recent=i;return &slots[i];
    }
    Engine *e=&slots[1-recent];
    release(e);
    if(!cpu){
        if(split&&!no_direct&&!no_features&&
           GetFileAttributesW(L"motion-features.onnx")!=INVALID_FILE_ATTRIBUTES&&
           GetFileAttributesW(L"motion-flow.onnx")!=INVALID_FILE_ATTRIBUTES){
            e->session=create(e,w,h,1,FEATURES);
            if(!e->session)no_features=1;
        }
        if(!e->session&&GetFileAttributesW(L"motion-gpu.onnx")!=INVALID_FILE_ATTRIBUTES)
            e->session=create(e,w,h,1,RGBA);
        e->packed=e->session!=NULL;
        if(!e->session)e->session=create(e,w,h,1,PLANAR);
    }
    if(!e->session){
        cpu=1;release(&slots[recent]);e->session=create(e,w,h,0,PLANAR);
    }
    recent=1-recent;
    int n=w*h;
    e->w=w;e->h=h;
    const size_t grid=e->packed?2ull*n+1:7ull*n;
    e->work=malloc((grid+(e->packed?w+h:2ull*n))*sizeof(float));
    if(!e->work)exit(16);
    e->scale[0]=2.f/(w-1);e->scale[1]=2.f/(h-1);
    if(e->packed){
        for(int x=0;x<w;++x)e->work[grid+x]=x*e->scale[0]-1.f;
        for(int y=0;y<h;++y)e->work[grid+w+y]=y*e->scale[1]-1.f;
        if(e->transfer.src){
            memcpy(e->transfer.src+grid,e->work+grid,(w+h)*sizeof(float));
            memcpy(e->transfer.src+grid+w+h,e->scale,sizeof(e->scale));
        }
        e->input[3]=tensor(e->work+grid,1,1,w);
        e->input[4]=tensor(e->work+grid+w,1,h,1);
        e->input[0]=pixels8(e->work,h,w);
        e->input[1]=pixels8(e->work+n,h,w);
        e->input[2]=tensor(e->work+2*n,1,1,1);
    }else{
        for(int y=0;y<h;++y)for(int x=0;x<w;++x){
            e->work[grid+y*w+x]=x*e->scale[0]-1.f;
            e->work[grid+n+y*w+x]=y*e->scale[1]-1.f;
        }
        e->input[3]=tensor(e->work+grid,2,h,w);
        e->input[0]=tensor(e->work,3,h,w);
        e->input[1]=tensor(e->work+3*n,3,h,w);
        e->input[2]=tensor(e->work+6*n,1,h,w);
    }
    e->input[e->packed?5:4]=tensor(e->scale,2,1,1);
    return e;
}
// All values are pixel displacements. Keeping border coordinates and the
// normalized grid in float32 prevents a half-pixel bias on HD material.
static uint16_t fp16(float value){
    uint32_t bits;
    memcpy(&bits,&value,sizeof(bits));
    uint32_t mag=(bits&0x7fffffffu)+0x1000u;
    if(mag<0x38800000u||mag>0x46000000u)return 0;
    return (uint16_t)(((bits>>16)&0x8000u)|((mag-0x38000000u)>>13));
}
// Byte-identical to fp16, including half-up ties and rejection of
// subnormal or invalid flow. SSE2 is part of the x64 baseline.
static inline __m128i flow4(const float *src){
    const __m128i bits=_mm_castps_si128(_mm_loadu_ps(src));
    const __m128i mag=_mm_add_epi32(_mm_and_si128(bits,_mm_set1_epi32(0x7fffffff)),_mm_set1_epi32(0x1000));
    const __m128i valid=_mm_and_si128(
        _mm_cmpgt_epi32(mag,_mm_set1_epi32(0x387fffff)),
        _mm_cmpgt_epi32(_mm_set1_epi32(0x46000001),mag));
    const __m128i sign=_mm_and_si128(_mm_srli_epi32(bits,16),_mm_set1_epi32(0x8000));
    const __m128i value=_mm_srli_epi32(_mm_sub_epi32(mag,_mm_set1_epi32(0x38000000)),13);
    return _mm_and_si128(_mm_or_si128(value,sign),valid);
}
static void interleave(uint8_t *data,const float *v,int w,int h,int W,int N){
    uint16_t *xy=(uint16_t*)data;
    uint8_t *mask=data+8*w*h;
    for(int y=0;y<h;y++){
        int x=0;
        for(;x<=w-4;x+=4){
            int i=y*w+x,j=y*W+x;
            const __m128 a=_mm_loadu_ps(v+j+4*N);
            if(_mm_movemask_ps(_mm_and_ps(_mm_cmpge_ps(a,_mm_setzero_ps()),_mm_cmple_ps(a,_mm_set1_ps(1.00001f))))!=15)exit(19);
            const __m128i t=_mm_cvttps_epi32(_mm_add_ps(_mm_mul_ps(a,_mm_set1_ps(255.f)),_mm_set1_ps(.5f)));
            const __m128i s=_mm_packs_epi32(t,t);
            uint32_t packed=(uint32_t)_mm_cvtsi128_si32(_mm_packus_epi16(s,s));
            memcpy(mask+i,&packed,4);
            const __m128i u=_mm_or_si128(flow4(v+j),_mm_slli_epi32(flow4(v+j+N),16));
            const __m128i z=_mm_or_si128(flow4(v+j+2*N),_mm_slli_epi32(flow4(v+j+3*N),16));
            _mm_storeu_si128((__m128i*)(xy+i*4),_mm_unpacklo_epi32(u,z));
            _mm_storeu_si128((__m128i*)(xy+i*4+8),_mm_unpackhi_epi32(u,z));
        }
        for(;x<w;x++){
            int i=y*w+x,j=y*W+x;
            float a=v[j+4*N];
            if(!(a>=0.f&&a<=1.00001f))exit(19);
            mask[i]=(uint8_t)(255.f*a+.5f);
            for(int c=0;c<4;c++)xy[4*i+c]=fp16(v[j+c*N]);
        }
    }
}

static void packed_input(float *target,const uint8_t *rgba,int w,int h,int W,int H){
    if(w==W&&h==H){memcpy(target,rgba,(size_t)W*H*4);return;}
    for(int y=0;y<H;y++){
        const uint8_t *row=rgba+4*w*(y<h?y:h-1);
        uint8_t *dst=(uint8_t *)(target+y*W);
        memcpy(dst,row,w*4);
        for(int x=w;x<W;x++)memcpy(dst+4*x,row+4*(w-1),4);
    }
}
static void input(float *target,const uint8_t *rgba,int w,int h,int W,int H){
    int N=W*H;
    for(int y=0;y<H;y++){
        const uint8_t *row=rgba+4*w*(y<h?y:h-1);
        float *r=target+y*W,*g=r+N,*b=g+N;
        for(int x=0;x<w;x++){
            r[x]=row[4*x]*(1.f/255.f);
            g[x]=row[4*x+1]*(1.f/255.f);
            b[x]=row[4*x+2]*(1.f/255.f);
        }
        for(int x=w;x<W;x++){r[x]=r[w-1];g[x]=g[w-1];b[x]=b[w-1];}
    }
}
static void infer(const uint8_t *data,uint8_t *result,int w,int h,int t,int repeat){
    const int W=(w+63)&~63,H=(h+63)&~63,N=W*H,size=w*h;
    if(w<1||h<1||w>MAX_EDGE||h>MAX_EDGE||N>MAX_AREA||t<=0||t>=1000000)exit(17);
    Engine *e=get_engine(W,H);
    const char *in_names[]={"a","b","time","grid","scale"},*out_names[]={"field"};
    const char *fast_names[]={"a","b","time","gx","gy","scale"};
    MotionTransfer *dx=&e->transfer;
    if(require_features&&!dx->head)exit(35);
    if(require_pack&&!dx->output)exit(36);
    if(dx->src){
        // A one-piece model keeps RGBA in the original slots. A shift needs
        // both planes uploaded there, even though the first is unchanged.
        if(repeat==2&&!dx->head)repeat=0;
        if(repeat!=1){
            if(!repeat)packed_input(dx->src,data,w,h,W,H);
            packed_input(dx->src+N,data+4*size,w,h,W,H);
        }
        dx->src[2*N]=(float)t*.000001f;
        if(run_dx(dx,e->session,fast_names,out_names,repeat)){
            if(dx->output){
                if(read_pack(result,(const uint8_t *)dx->dest,w,h,W,N))return;
            }else{
                interleave(result,dx->dest,w,h,W,N);
                return;
            }
        }
        // Shared input pixels are still intact, so retry the exact same
        // fraction with ordinary runtime transfers before CPU fallback.
        if(dx->head){
            if(require_features)exit(35);
            no_features=1;
            release(e);
            infer(data,result,w,h,t,0);
            return;
        }
        clear_dx(dx);
        no_direct=1;
    }
    if(require_direct)exit(24);
    if(e->packed){
        packed_input(e->work,data,w,h,W,H);
        packed_input(e->work+N,data+4*size,w,h,W,H);
        e->work[2*N]=(float)t*.000001f;
    }else{
        input(e->work,data,w,h,W,H);
        input(e->work+N*3,data+4*size,w,h,W,H);
        for(int i=0;i<N;i++)e->work[6*N+i]=(float)t*.000001f;
    }
    OrtValue *out=NULL;
    OrtStatus *status=api->Run(e->session,NULL,e->packed?fast_names:in_names,(const OrtValue*const*)e->input,e->packed?6:5,out_names,1,&out);
    if(status&&!cpu){
        failed(status);cpu=1;if(out)api->ReleaseValue(out);
        release(&slots[0]);release(&slots[1]);infer(data,result,w,h,t,0);return;
    }
    check(status);
    OrtTensorTypeAndShapeInfo *info;size_t count;ONNXTensorElementDataType type;
    ORT(GetTensorTypeAndShape,out,&info);ORT(GetTensorElementType,info,&type);
    ORT(GetTensorShapeElementCount,info,&count);api->ReleaseTensorTypeAndShapeInfo(info);
    if(type!=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT||count!=5ull*N)exit(18);
    float *v;ORT(GetTensorMutableData,out,(void **)&v);
    interleave(result,v,w,h,W,N);
    api->ReleaseValue(out);
}
int main(int argc,char **argv){
    _setmode(_fileno(stdin),_O_BINARY);
    _setmode(_fileno(stdout),_O_BINARY);
    for(int i=1;i<argc;i++){
        if(strcmp(argv[i],"--cpu")==0)cpu=1;
        else if(strcmp(argv[i],"--no-direct")==0)no_direct=1;
        else if(strcmp(argv[i],"--require-direct")==0)require_direct=1;
        else if(strcmp(argv[i],"--no-features")==0)no_features=1;
        else if(strcmp(argv[i],"--no-pack")==0)no_pack=1;
        else if(strcmp(argv[i],"--require-features")==0)require_features=1;
        else if(strcmp(argv[i],"--require-pack")==0)require_pack=1;
        else if(strcmp(argv[i],"--split")==0)split=1;
        else return 9;
    }
    init();
    uint64_t handle;
    if(fread(&handle,8,1,stdin)!=1)return 0;
    uint8_t *data;
    const size_t offset=split?8ull*MAX_AREA:0;
    if(handle){
        data=MapViewOfFile((HANDLE)(uintptr_t)handle,FILE_MAP_WRITE|FILE_MAP_READ,0,0,offset+CAPACITY);
        CloseHandle((HANDLE)(uintptr_t)handle);
    }else data=malloc(offset+CAPACITY);
    if(!data)return 14;
    uint8_t *result=data+offset;
    uint32_t cmd[4],last_w=0,last_h=0;
    while(fread(cmd,sizeof(cmd),1,stdin)==1){
        if((cmd[0]!=DISPATCH&&(!split||(cmd[0]!=REUSE_PAIR&&cmd[0]!=NEXT_PAIR)))||cmd[1]<1||cmd[2]<1||cmd[1]>MAX_EDGE||cmd[2]>MAX_EDGE||cmd[1]*cmd[2]>MAX_AREA)return 15;
        size_t n=cmd[1]*cmd[2];
        if(!handle&&fread(data,8,n,stdin)!=n)return 20;
        // Repeat and advance are valid only for consecutive immutable
        // inputs at identical dimensions in this process and mapping.
        int repeat=last_w==cmd[1]&&last_h==cmd[2]?(cmd[0]==REUSE_PAIR?1:cmd[0]==NEXT_PAIR?2:0):0;
        infer(data,result,cmd[1],cmd[2],cmd[3],repeat);
        last_w=cmd[1];last_h=cmd[2];
        uint32_t answer=cpu?2u:1u;
        if(fwrite(&answer,4,1,stdout)!=1||(!handle&&fwrite(result,9,n,stdout)!=n)||fflush(stdout))return 21;
    }
    if(handle)UnmapViewOfFile(data);else free(data);
    release(&slots[0]);release(&slots[1]);
    api->ReleaseMemoryInfo(memory);api->ReleaseEnv(env);
    return 0;
}
