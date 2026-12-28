// One isolated, offline CPU session per open board. No project paths or file
// operations on behalf of the web view. The protocol accepts RGB pixels and points.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <io.h>
#include <fcntl.h>
#include "onnxruntime_c_api.h"

static const OrtApi *ort;
static OrtSession *vision,*decoder;
static OrtEnv *env;
static OrtMemoryInfo *memory;
static OrtValue *state[2];
static void check(OrtStatus *error){
    if(!error)return;
    fprintf(stderr,"%s\n",ort->GetErrorMessage(error));
    ort->ReleaseStatus(error);
    exit(12);
}
#define RUN(op,...) check(ort->op(__VA_ARGS__))
static void inspect(OrtSession *s,int inputs){
    OrtAllocator *alloc;size_t count;
    RUN(GetAllocatorWithDefaultOptions,&alloc);
    if(inputs)RUN(SessionGetInputCount,s,&count);
    else RUN(SessionGetOutputCount,s,&count);
    for(size_t i=0;i<count;i++){
        OrtTypeInfo *ti;const OrtTensorTypeAndShapeInfo *shape;
        char *name;size_t n;int64_t dims[12];ONNXTensorElementDataType dtype;
        if(inputs){
            RUN(SessionGetInputName,s,i,alloc,&name);
            RUN(SessionGetInputTypeInfo,s,i,&ti);
        }else{
            RUN(SessionGetOutputName,s,i,alloc,&name);
            RUN(SessionGetOutputTypeInfo,s,i,&ti);
        }
        RUN(CastTypeInfoToTensorInfo,ti,&shape);
        RUN(GetTensorElementType,shape,&dtype);
        RUN(GetDimensionsCount,shape,&n);
        if(n>12)exit(11);
        RUN(GetDimensions,shape,dims,n);
        printf("%s %s (%d) ",inputs?"Input":"Output",name,dtype);
        for(size_t j=0;j<n;j++)printf(" %lld",(long long)dims[j]);
        puts("");alloc->Free(alloc,name);ort->ReleaseTypeInfo(ti);
    }
}
static void init(void){
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE lib=LoadLibraryExW(L"onnxruntime.dll",NULL,LOAD_LIBRARY_SEARCH_APPLICATION_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    if(!lib){fprintf(stderr,"Missing runtime %lu\n",GetLastError());exit(10);}
    const OrtApiBase* (ORT_API_CALL *getbase)(void)=(void*)GetProcAddress(lib,"OrtGetApiBase");
    if(!getbase||!(ort=getbase()->GetApi(ORT_API_VERSION)))exit(10);
    OrtSessionOptions *opt;
    RUN(CreateEnv,ORT_LOGGING_LEVEL_ERROR,"paxallax",&env);
    RUN(CreateSessionOptions,&opt);
    SYSTEM_INFO sys;GetSystemInfo(&sys);
    int threads=(int)sys.dwNumberOfProcessors-1;
    RUN(SetIntraOpNumThreads,opt,threads>6?6:threads<1?1:threads);
    RUN(SetInterOpNumThreads,opt,1);
    RUN(AddSessionConfigEntry,opt,"session.intra_op.allow_spinning","0");
    RUN(SetSessionGraphOptimizationLevel,opt,ORT_ENABLE_ALL);
    RUN(CreateSession,env,L"vision_encoder.onnx",opt,&vision);
    RUN(CreateSession,env,L"prompt_encoder_mask_decoder.onnx",opt,&decoder);
    RUN(CreateCpuMemoryInfo,OrtArenaAllocator,OrtMemTypeDefault,&memory);
    ort->ReleaseSessionOptions(opt);
}

#define SIDE 1024
#define AREA (SIDE*SIDE)
#define TILE (256*256)
#define MAX_INPUT 97
static void consume(void *p,size_t n){
    if(n&&fread(p,1,n,stdin)!=n)exit(21);
}
static OrtValue *tensor(void *ptr,size_t bytes,int64_t *dims,size_t n,ONNXTensorElementDataType dtype){
    OrtValue *value;
    RUN(CreateTensorWithDataAsOrtValue,memory,ptr,bytes,dims,n,dtype,&value);
    return value;
}
static float *values(OrtValue *out,size_t expected){
    OrtTensorTypeAndShapeInfo *info;ONNXTensorElementDataType type;size_t count;void *ptr;
    RUN(GetTensorTypeAndShape,out,&info);
    RUN(GetTensorElementType,info,&type);
    RUN(GetTensorShapeElementCount,info,&count);
    if(type!=ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT||count!=expected)exit(19);
    ort->ReleaseTensorTypeAndShapeInfo(info);
    RUN(GetTensorMutableData,out,&ptr);
    return (float*)ptr;
}
static void release_state(void){
    for(int i=0;i<2;i++)if(state[i]){ort->ReleaseValue(state[i]);state[i]=NULL;}
}
static void encode(uint32_t w,uint32_t h){
    if(w<1||w>SIDE||h<1||h>SIDE)exit(22);
    unsigned char row[SIDE*4];
    float *data=calloc(3*AREA,sizeof(float));
    if(!data)exit(24);
    for(uint32_t y=0;y<h;y++){
        consume(row,4*w);
        for(uint32_t x=0;x<w;x++){
            uint32_t k=SIDE*y+x;
            data[k]=(row[x*4]/255.f-.485f)/.229f;
            data[AREA+k]=(row[x*4+1]/255.f-.456f)/.224f;
            data[2*AREA+k]=(row[x*4+2]/255.f-.406f)/.225f;
        }
    }
    int64_t shape[]={1,3,SIDE,SIDE};
    const char *inputs[]={"pixel_values"};
    const char *outputs[]={"image_embeddings","image_positional_embeddings"};
    OrtValue *img=tensor(data,3*AREA*sizeof(float),shape,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT);
    release_state();
    RUN(Run,vision,NULL,inputs,(const OrtValue* const*)&img,1,outputs,2,state);
    ort->ReleaseValue(img);
    free(data);
}
static void predict(uint32_t n){
    if(n<1||n>=MAX_INPUT||!state[0])exit(23);
    float points[2*MAX_INPUT];int64_t labels[MAX_INPUT];int box=0;
    for(uint32_t k=0;k<n;k++){
        uint32_t raw[3];consume(raw,sizeof(raw));
        if(raw[0]>=SIDE||raw[1]>=SIDE||raw[2]>3)exit(25);
        points[k*2]=(float)raw[0];points[k*2+1]=(float)raw[1];
        labels[k]=raw[2];if(raw[2]>=2)box++;
    }
    if(!box){points[2*n]=0;points[2*n+1]=0;labels[n++]=-1;}
    int64_t shape[]={1,1,n,2};
    OrtValue *args[]={
        tensor(points,2*n*sizeof(float),shape,4,ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT),
        tensor(labels,n*sizeof(int64_t),shape,3,ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64),
        state[0],state[1]
    };
    const char *inputs[]={"input_points","input_labels","image_embeddings","image_positional_embeddings"};
    const char *outputs[]={"iou_scores","pred_masks"};
    OrtValue *out[2]={0};
    RUN(Run,decoder,NULL,inputs,(const OrtValue *const*)args,4,outputs,2,out);
    float *scores=values(out[0],3),*masks=values(out[1],3*TILE);
    uint8_t packed[3*TILE];
    for(size_t k=0;k<3*TILE;k++){
        float a=masks[k]*11.f+128.f;packed[k]=a<=0.f?0:a>255.f?255:(uint8_t)a;
    }
    if(fwrite(scores,sizeof(float),3,stdout)!=3||fwrite(packed,1,3*TILE,stdout)!=3*TILE||fflush(stdout))exit(26);
    for(int i=0;i<2;i++){ort->ReleaseValue(args[i]);ort->ReleaseValue(out[i]);}
}
int main(int argc,char**argv){
    init();
    if(argc>1&&strcmp(argv[1],"--inspect")==0){
        inspect(vision,1);inspect(vision,0);inspect(decoder,1);inspect(decoder,0);
    }else{
        _setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
        uint32_t buf[3];
        while(fread(buf,sizeof(uint32_t),3,stdin)==3){
            if(buf[0]||buf[1])encode(buf[0],buf[1]);
            predict(buf[2]);
        }
    }
    release_state();ort->ReleaseMemoryInfo(memory);
    ort->ReleaseSession(vision);ort->ReleaseSession(decoder);ort->ReleaseEnv(env);
    return 0;
}
