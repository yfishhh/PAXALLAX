// Offline Shader Model 5 compiler. No shader compiler or source files are
// required by the installed application.
#include <windows.h>
#include <d3dcompiler.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
int main(int argc,char **argv){
  int failed=0;
  for(int i=1;i<argc;i++){
    char *name=argv[i]+1;
    char path[256];
    if(strlen(name)>120)return 2;
    snprintf(path,sizeof(path),"%s.hlsl",name);
    FILE *file=fopen(path,"rb");
    if(!file)return 3;
    fseek(file,0,SEEK_END);
    long size=ftell(file);
    fseek(file,0,SEEK_SET);
    char *data=(char*)malloc(size);
    if(!data||fread(data,1,size,file)!=(size_t)size)return 4;
    fclose(file);
    ID3DBlob *code=nullptr,*errors=nullptr;
    const char *type=argv[i][0]=='v'?"vs_5_0":argv[i][0]=='c'?"cs_5_0":"ps_5_0";
    HRESULT hr=D3DCompile(data,size,path,nullptr,nullptr,"main",type,
      D3DCOMPILE_OPTIMIZATION_LEVEL3|D3DCOMPILE_ENABLE_STRICTNESS,0,&code,&errors);
    free(data);
    if(errors){
      if(FAILED(hr))fprintf(stderr,"%s\n",(const char*)errors->GetBufferPointer());
      errors->Release();
    }
    if(FAILED(hr)){failed++;continue;}
    snprintf(path,sizeof(path),"%s.cso",name);
    file=fopen(path,"wb");
    if(!file||fwrite(code->GetBufferPointer(),1,code->GetBufferSize(),file)!=code->GetBufferSize()||fclose(file))return 5;
    code->Release();
  }
  printf("Compiled %d of %d shader programs\n",argc-1-failed,argc-1);
  return failed?1:0;
}
