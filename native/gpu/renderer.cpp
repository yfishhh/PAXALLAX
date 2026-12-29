// PAXALLAX desktop renderer. One immediate D3D11 context per live monitor.
// The host serializes work on its background queue. This file has no UI,
// clock, project file or network dependencies.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <initguid.h>
#include <d3d11_1.h>
#include <d3d10.h>
#include <dxgi1_6.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mferror.h>
#include <mftransform.h>
#include <stdint.h>
#include <string.h>
#include <stdio.h>
#include <math.h>
#include <vector>
#include <unordered_map>
#include <algorithm>
#include <memory>
#include <utility>

namespace px {
using U=uint32_t;
struct Failure{int line;HRESULT hr;};
#define REQUIRE(test) do{if(!(test))throw Failure{__LINE__,E_INVALIDARG};}while(false)
#define GPU(code) do{HRESULT status=(code);if(FAILED(status))throw Failure{__LINE__,status};}while(false)

template<class T> struct Ref {
  T* p=nullptr;
  Ref()=default;
  Ref(const Ref&)=delete;
  Ref& operator=(const Ref&)=delete;
  Ref(Ref&& r) noexcept : p(r.p){r.p=nullptr;}
  Ref& operator=(Ref&& r) noexcept {if(this!=&r){reset();p=r.p;r.p=nullptr;}return *this;}
  void reset(){if(p){p->Release();p=nullptr;}}
  T** put(){reset();return &p;}
  T* operator->()const{return p;}
  explicit operator bool()const{return p!=nullptr;}
  ~Ref(){reset();}
};

struct Attribute{U location,size;};
struct ProgramInfo {
  U offset,length,bytes,samplers,vertex,inputs;
  Attribute attrs[8];
};
#include "shaders.h"
struct Shader {
  Ref<ID3D11VertexShader> vs;
  Ref<ID3D11PixelShader> ps;
  Ref<ID3D11Buffer> constants;
  std::unordered_map<U,Ref<ID3D11InputLayout>> layouts;
};

// Headers are copied to local variables before validation. Large pixel
// payloads stay in the mapped buffer, with a validated, immutable length.
struct Stream {
  const U *p,*end;
  const U* take(size_t n){
    REQUIRE(n<=size_t(end-p));
    auto result=p;p+=n;return result;
  }
  U word(){return *take(1);}
  template<class T>T read(){
    static_assert(sizeof(T)%4==0);
    T result;
    memcpy(&result,take(sizeof(T)/4),sizeof(T));
    return result;
  }
  const void* bytes(U n){return take((size_t(n)+3)/4);}
};
struct TextureSpec{U id,fmt,w,h,d,dim,levels;};
struct Upload{U id,x,y,z,w,h,d,flags,len;};
struct Copy{U from,to,x,y,w,h,dx,dy;};
struct Rect{int x,y,w,h;};
struct Clear{U flags,id,zid,slice;float rgba[4],depth;Rect rect;};
struct Draw{U vs,ps,kind,count,instances,start,flags,rt,second,depth,slice;Rect view,clip;};
struct Binding{U id,state;};
struct Vertex{U id,stride,offset,divisor,size;};
struct Binary{U id,len,index,used;};
struct Frame{U magic,version,words,output,width,height,draws,reserved;};
struct Format{
  DXGI_FORMAT pixel,srv,depth;
  U bytes;
};
constexpr DXGI_FORMAT none=DXGI_FORMAT_UNKNOWN;
constexpr Format formats[]={
  {none,none,none,0},
  {DXGI_FORMAT_R8G8B8A8_UNORM,DXGI_FORMAT_R8G8B8A8_UNORM,none,4},
  {DXGI_FORMAT_R16G16B16A16_UINT,DXGI_FORMAT_R16G16B16A16_UINT,none,8},
  {DXGI_FORMAT_R8_UNORM,DXGI_FORMAT_R8_UNORM,none,1},
  {DXGI_FORMAT_R8G8_UNORM,DXGI_FORMAT_R8G8_UNORM,none,2},
  {DXGI_FORMAT_R16G16B16A16_FLOAT,DXGI_FORMAT_R16G16B16A16_FLOAT,none,8},
  {DXGI_FORMAT_R32G32B32A32_FLOAT,DXGI_FORMAT_R32G32B32A32_FLOAT,none,16},
  {DXGI_FORMAT_R32_TYPELESS,DXGI_FORMAT_R32_FLOAT,DXGI_FORMAT_D32_FLOAT,4},
  {DXGI_FORMAT_R24G8_TYPELESS,DXGI_FORMAT_R24_UNORM_X8_TYPELESS,DXGI_FORMAT_D24_UNORM_S8_UINT,4}
};
struct Texture {
  TextureSpec s={};
  size_t cost=0;
  Ref<ID3D11Texture2D> plane;
  Ref<ID3D11Texture3D> volume;
  Ref<ID3D11ShaderResourceView> srv;
  Ref<ID3D11RenderTargetView> rtv;
  std::vector<Ref<ID3D11DepthStencilView>> depth;
  ID3D11Resource* resource(){return volume?static_cast<ID3D11Resource*>(volume.p):plane.p;}
};
struct Buffer{U size=0,index=0;Ref<ID3D11Buffer> value;};
struct Stats{
  U width=0,height=0,draws=0,uploads=0,bytes=0,resources=0;
  uint64_t resident=0;
  double submitMs=0,totalMs=0,presentMs=0;
};
static double now(){
  LARGE_INTEGER t,hz;
  QueryPerformanceCounter(&t);QueryPerformanceFrequency(&hz);
  return t.QuadPart*1000.0/hz.QuadPart;
}
static U levels(U w,U h,U d=1){
  U n=1;
  for(U k=std::max(w,std::max(h,d));k>1;k>>=1)n++;
  return n;
}
static bool fits(U start,U n,U limit){return n>0&&start<=limit&&n<=limit-start;}
static RECT region(Rect box,U w,U h){
  const auto limit=[](int64_t v,U top){return LONG(std::max<int64_t>(0,std::min<int64_t>(v,top)));};
  return {limit(box.x,w),limit(box.y,h),limit(int64_t(box.x)+box.w,w),limit(int64_t(box.y)+box.h,h)};
}
static void packPremultiplied(U* out,const U* src,size_t n){
  // Unassociated bytes from Canvas2D. Integer rounding keeps flat areas
  // and partially transparent text edges independent of CPU float mode.
  for(size_t i=0;i<n;i++){
    U p=src[i],a=p>>24;
    if(a==255){out[i]=p;continue;}
    const auto scale=[a](U c){return (c*a+127)/255;};
    out[i]=(a<<24)|(scale((p>>16)&255)<<16)|(scale((p>>8)&255)<<8)|scale(p&255);
  }
}
static uint16_t halfBits(U b){
  // round-to-nearest-even (including subnormals) for a float LUT
  U sign=(b>>16)&0x8000u,frac=b&0x7fffffu;int e=int((b>>23)&255)-112;
  if(e>=31)return uint16_t(sign|0x7c00u|((e==143&&frac)?0x200u:0));
  if(e< -10)return uint16_t(sign);
  U shift=e<=0?U(14-e):13u;
  if(e<=0)frac|=0x800000u;
  U m=(frac+((1u<<(shift-1))-1u)+((frac>>shift)&1u))>>shift;
  return uint16_t(sign+U(std::max(0,e))*1024u+m);
}

#include "avc.h"
class Device {
  Ref<IDXGIFactory2> factory;
  Ref<ID3D11Device> gpu;
  Ref<ID3D11DeviceContext> ctx;
  Ref<ID3D11DeviceContext1> ext;
  Ref<ID3D11RasterizerState> raster[2];
  Ref<ID3D11DepthStencilState> zstates[8];
  Ref<ID3D11BlendState> blends[64];
  Ref<ID3D11SamplerState> samplers[128];
  Ref<ID3D11Buffer> defaults[2];
  Shader programs[programCount+2];
  VideoInput video;
  std::unordered_map<U,Texture> textures;
  std::unordered_map<U,Buffer> buffers;
  std::vector<U> scratch;
  Ref<ID3D11Texture2D> staging;
  Ref<IDXGISwapChain1> swap;
  Ref<ID3D11RenderTargetView> back;
  HWND window=nullptr;
  HANDLE timer=nullptr;
  U sw=0,sh=0,rw=0,rh=0;
  size_t used=0,limit=1536ULL<<20;
  Stats stats;
  U target[3]={};
  U currentPS=~0u,currentVS=~0u;
  U boundP=0,boundV=0;
  U frameId=0;
public:
  wchar_t adapter[160]={};
  void initialize(){
    // Use an actual hardware adapter. Software rendering would compete
    // with the UI and is deliberately left to the compatibility path.
    Ref<IDXGIFactory6> f6;
    Ref<IDXGIAdapter1> chosen;
    if(SUCCEEDED(CreateDXGIFactory1(__uuidof(IDXGIFactory6),reinterpret_cast<void**>(f6.put())))){
      for(U i=0;i<16;i++){
        Ref<IDXGIAdapter1> candidate;
        if(FAILED(f6->EnumAdapterByGpuPreference(i,DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE,__uuidof(IDXGIAdapter1),reinterpret_cast<void**>(candidate.put()))))break;
        DXGI_ADAPTER_DESC1 d={};
        if(SUCCEEDED(candidate->GetDesc1(&d))&&!(d.Flags&DXGI_ADAPTER_FLAG_SOFTWARE)){
          chosen=std::move(candidate);break;
        }
      }
    }
    D3D_FEATURE_LEVEL level=D3D_FEATURE_LEVEL_11_0;
    const auto create=[&](IDXGIAdapter* card){
      return D3D11CreateDevice(card,card?D3D_DRIVER_TYPE_UNKNOWN:D3D_DRIVER_TYPE_HARDWARE,nullptr,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT,&level,1,D3D11_SDK_VERSION,gpu.put(),nullptr,ctx.put());
    };
    if(!chosen||FAILED(create(chosen.p)))GPU(create(nullptr));
    GPU(ctx->QueryInterface(__uuidof(ID3D11DeviceContext1),reinterpret_cast<void**>(ext.put())));
    Ref<IDXGIDevice> dx;
    Ref<IDXGIAdapter> card;
    GPU(gpu->QueryInterface(__uuidof(IDXGIDevice),reinterpret_cast<void**>(dx.put())));
    GPU(dx->GetAdapter(card.put()));
    GPU(card->GetParent(__uuidof(IDXGIFactory2),reinterpret_cast<void**>(factory.put())));
    DXGI_ADAPTER_DESC desc={};
    GPU(card->GetDesc(&desc));
    wcsncpy(adapter,desc.Description,127);
    if(desc.DedicatedVideoMemory>0)limit=std::clamp<size_t>(desc.DedicatedVideoMemory/3,384ULL<<20,3072ULL<<20);
    for(U i=0;i<2;i++){
      D3D11_RASTERIZER_DESC rs={};
      rs.FillMode=D3D11_FILL_SOLID;rs.CullMode=D3D11_CULL_NONE;rs.DepthClipEnable=TRUE;rs.ScissorEnable=i;
      rs.FrontCounterClockwise=TRUE;
      GPU(gpu->CreateRasterizerState(&rs,raster[i].put()));
      float a=float(i),v[]={a,a,a,1};
      D3D11_SUBRESOURCE_DATA data={v,0,0};
      D3D11_BUFFER_DESC desc={16,D3D11_USAGE_IMMUTABLE,D3D11_BIND_VERTEX_BUFFER,0,0,0};
      GPU(gpu->CreateBuffer(&desc,&data,defaults[i].put()));
    }
    ready(0);ready(programCount);
  }
  ~Device(){
    if(timer)CloseHandle(timer);
    if(ctx){ctx->ClearState();ctx->Flush();}
  }
  void reset(){
    video.release();
    ctx->ClearState();
    currentVS=currentPS=~0u;
    frameId=boundV=boundP=0;
    textures.clear();buffers.clear();used=0;
    staging.reset();rw=rh=0;
    scratch.clear();scratch.shrink_to_fit();
    ctx->Flush();
  }
  void ready(U n){
    auto &entry=programs[n];const auto &info=library[n];
    if(entry.ps||entry.vs)return;
    const char* code=shaderBytes+info.offset;
    if(info.vertex)GPU(gpu->CreateVertexShader(code,info.length,nullptr,entry.vs.put()));
    else GPU(gpu->CreatePixelShader(code,info.length,nullptr,entry.ps.put()));
    if(info.bytes){
      D3D11_BUFFER_DESC desc={info.bytes,D3D11_USAGE_DYNAMIC,D3D11_BIND_CONSTANT_BUFFER,D3D11_CPU_ACCESS_WRITE,0,0};
      GPU(gpu->CreateBuffer(&desc,nullptr,entry.constants.put()));
    }
  }
  void constant(U n,const void *data){
    auto &info=library[n];auto &entry=programs[n];
    if(!info.bytes)return;
    D3D11_MAPPED_SUBRESOURCE dst={};
    GPU(ctx->Map(entry.constants.p,0,D3D11_MAP_WRITE_DISCARD,0,&dst));
    memcpy(dst.pData,data,info.bytes);
    ctx->Unmap(entry.constants.p,0);
    if(info.vertex)ctx->VSSetConstantBuffers(0,1,&entry.constants.p);
    else ctx->PSSetConstantBuffers(0,1,&entry.constants.p);
  }
  void release(U id){
    auto i=textures.find(id);
    if(i!=textures.end()){used-=i->second.cost;textures.erase(i);return;}
    auto j=buffers.find(id);
    if(j!=buffers.end()){used-=j->second.size;buffers.erase(j);}
  }
  Texture& get(U id){
    auto it=textures.find(id);
    REQUIRE(it!=textures.end());
    return it->second;
  }
  Texture& allocate(TextureSpec s){
    REQUIRE(s.id&&s.fmt>=1&&s.fmt<=8&&s.dim<=2&&s.w&&s.h&&s.w<=16384&&s.h<=16384&&s.d&&s.d<=2048);
    REQUIRE((s.dim||s.d==1)&&textures.size()<32768&&s.levels>=1&&s.levels<=levels(s.w,s.h));
    const Format& fmt=formats[s.fmt];
    auto cost=size_t(s.w)*s.h*s.d*fmt.bytes;
    if(s.levels>1)cost+=cost/2;
    release(s.id);
    REQUIRE(cost<=limit&&used<=limit-cost);
    Texture t;t.s=s;t.cost=cost;
    if(s.dim==2){
      REQUIRE(!fmt.depth&&s.w<=2048&&s.h<=2048&&s.levels==1);
      D3D11_TEXTURE3D_DESC desc={s.w,s.h,s.d,1,fmt.pixel,D3D11_USAGE_DEFAULT,D3D11_BIND_SHADER_RESOURCE,0,0};
      GPU(gpu->CreateTexture3D(&desc,nullptr,t.volume.put()));
      GPU(gpu->CreateShaderResourceView(t.volume.p,nullptr,t.srv.put()));
    }else{
      D3D11_TEXTURE2D_DESC desc={};
      desc.Width=s.w;desc.Height=s.h;desc.MipLevels=s.levels;desc.ArraySize=s.d;desc.SampleDesc.Count=1;
      desc.Format=fmt.pixel;desc.Usage=D3D11_USAGE_DEFAULT;
      desc.BindFlags=D3D11_BIND_SHADER_RESOURCE|(fmt.depth?D3D11_BIND_DEPTH_STENCIL:D3D11_BIND_RENDER_TARGET);
      if(s.levels>1){REQUIRE(!fmt.depth&&s.fmt!=2);desc.MiscFlags=D3D11_RESOURCE_MISC_GENERATE_MIPS;}
      GPU(gpu->CreateTexture2D(&desc,nullptr,t.plane.put()));
      D3D11_SHADER_RESOURCE_VIEW_DESC read={};read.Format=fmt.srv;
      if(s.dim==1){
        read.ViewDimension=D3D11_SRV_DIMENSION_TEXTURE2DARRAY;
        read.Texture2DArray={0,s.levels,0,s.d};
      }else{
        read.ViewDimension=D3D11_SRV_DIMENSION_TEXTURE2D;
        read.Texture2D={0,s.levels};
      }
      GPU(gpu->CreateShaderResourceView(t.plane.p,&read,t.srv.put()));
      if(fmt.depth)t.depth.resize(s.d);
      else if(s.dim==0)GPU(gpu->CreateRenderTargetView(t.plane.p,nullptr,t.rtv.put()));
    }
    used+=cost;
    auto& entry=textures[s.id];entry=std::move(t);
    return entry;
  }
  ID3D11DepthStencilView* depth(U id,U slice){
    auto &t=get(id);
    REQUIRE(slice<t.depth.size());
    auto &d=t.depth[slice];
    if(!d){
      D3D11_DEPTH_STENCIL_VIEW_DESC desc={};desc.Format=formats[t.s.fmt].depth;
      if(t.s.dim){
        desc.ViewDimension=D3D11_DSV_DIMENSION_TEXTURE2DARRAY;
        desc.Texture2DArray={0,slice,1};
      }else desc.ViewDimension=D3D11_DSV_DIMENSION_TEXTURE2D;
      GPU(gpu->CreateDepthStencilView(t.plane.p,&desc,d.put()));
    }
    return d.p;
  }
  void upload(Stream& in){
    auto u=in.read<Upload>();
    auto &t=get(u.id);const auto &s=t.s;
    REQUIRE(fits(u.x,u.w,s.w)&&fits(u.y,u.h,s.h)&&fits(u.z,u.d,s.d)&&s.fmt<=6);
    REQUIRE(!(u.flags&~7u)&&(!(u.flags&1)||s.fmt==1)&&(!(u.flags&2)||s.fmt==5));
    const U stride=formats[s.fmt].bytes*u.w;
    const size_t outBytes=size_t(stride)*u.h*u.d;
    REQUIRE(outBytes*((u.flags&2)?2:1)==u.len);
    const U* data=static_cast<const U*>(in.bytes(u.len));
    if(u.flags){
      scratch.resize((outBytes+3)/4);
      auto* dst=reinterpret_cast<unsigned char*>(scratch.data());
      auto* src=reinterpret_cast<const unsigned char*>(data);
      const U sourceStride=(u.flags&2)?stride*2:stride;
      for(U z=0;z<u.d;z++)for(U y=0;y<u.h;y++){
        auto from=src+(z*u.h+y)*sourceStride;
        auto to=dst+(z*u.h+((u.flags&4)?u.h-y-1:y))*stride;
        if(u.flags&1)packPremultiplied(reinterpret_cast<U*>(to),reinterpret_cast<const U*>(from),u.w);
        else if(u.flags&2)for(U x=0;x<u.w*4;x++)reinterpret_cast<uint16_t*>(to)[x]=halfBits(reinterpret_cast<const U*>(from)[x]);
        else memcpy(to,from,stride);
      }
      data=scratch.data();
    }
    U sub=0,z=u.z;
    if(s.dim==1){REQUIRE(u.d==1);sub=u.z*s.levels;z=0;}
    D3D11_BOX box={u.x,u.y,z,u.x+u.w,u.y+u.h,z+u.d};
    ctx->UpdateSubresource(t.resource(),sub,&box,data,stride,stride*u.h);
    stats.uploads++;stats.bytes+=u.len;
  }
  void mipmap(U id){
    auto &t=get(id);
    REQUIRE(t.s.dim<2&&t.s.fmt<=6&&t.s.fmt!=2);
    if(t.s.levels==1){
      if(t.s.w==1&&t.s.h==1)return;
      auto s=t.s;s.levels=levels(s.w,s.h);
      auto old=std::move(t.plane);
      auto &mip=allocate(s);
      for(U i=0;i<s.d;i++)ctx->CopySubresourceRegion(mip.plane.p,i*s.levels,0,0,0,old.p,i,nullptr);
    }
    ctx->GenerateMips(get(id).srv.p);
  }
  void copy(Copy c){
    auto &src=get(c.from),&dst=get(c.to);
    REQUIRE(src.s.fmt==dst.s.fmt&&src.s.id!=dst.s.id&&src.s.dim==0&&dst.s.dim==0);
    REQUIRE(fits(c.x,c.w,src.s.w)&&fits(c.y,c.h,src.s.h)&&fits(c.dx,c.w,dst.s.w)&&fits(c.dy,c.h,dst.s.h));
    if(c.w==src.s.w&&c.h==src.s.h&&c.w==dst.s.w&&c.h==dst.s.h&&src.s.levels==dst.s.levels)
      ctx->CopyResource(dst.plane.p,src.plane.p);
    else{
      REQUIRE(src.s.fmt<7);
      D3D11_BOX box={c.x,c.y,0,c.x+c.w,c.y+c.h,1};
      ctx->CopySubresourceRegion(dst.plane.p,0,c.dx,c.dy,0,src.plane.p,0,&box);
    }
  }
  void clear(Clear c){
    if((c.flags&1)&&c.id){
      auto &t=get(c.id);REQUIRE(t.rtv);
      if(c.flags&4){
        auto rect=region(c.rect,t.s.w,t.s.h);
        if(rect.left<rect.right&&rect.top<rect.bottom)ext->ClearView(t.rtv.p,c.rgba,&rect,1);
      }else ctx->ClearRenderTargetView(t.rtv.p,c.rgba);
    }
    if((c.flags&2)&&c.zid){
      auto view=depth(c.zid,c.slice);
      if(c.flags&4){
        auto &s=get(c.zid).s;
        auto rect=region(c.rect,s.w,s.h);
        float val[]={c.depth,0,0,0};
        if(rect.left<rect.right&&rect.top<rect.bottom)ext->ClearView(view,val,&rect,1);
      }else ctx->ClearDepthStencilView(view,D3D11_CLEAR_DEPTH,c.depth,0);
    }
  }
  void createBuffer(Stream& in){
    auto b=in.read<Binary>();
    REQUIRE(b.id&&b.len>0&&b.len<=256*1024*1024&&b.index<=1&&buffers.size()<32768);
    REQUIRE(!b.used||b.used==b.len);
    release(b.id);REQUIRE(used+b.len<=limit);
    D3D11_BUFFER_DESC desc={b.len,D3D11_USAGE_DEFAULT,UINT(b.index?D3D11_BIND_INDEX_BUFFER:D3D11_BIND_VERTEX_BUFFER),0,0,0};
    D3D11_SUBRESOURCE_DATA data={in.bytes(b.used),0,0};
    auto &entry=buffers[b.id];
    GPU(gpu->CreateBuffer(&desc,b.used?&data:nullptr,entry.value.put()));
    entry.index=b.index;entry.size=b.len;used+=b.len;
  }
  Buffer& findBuffer(U id){
    auto i=buffers.find(id);REQUIRE(i!=buffers.end());return i->second;
  }
  void updateBuffer(Stream& in){
    auto &entry=findBuffer(in.word());
    U offset=in.word(),n=in.word();
    if(!n)return;
    REQUIRE(fits(offset,n,entry.size));
    D3D11_BOX box={offset,0,0,offset+n,1,1};
    ctx->UpdateSubresource(entry.value.p,0,&box,in.bytes(n),n,n);
  }
  ID3D11SamplerState* sampler(U flags){
    REQUIRE(flags<128);
    auto &s=samplers[flags];
    if(!s){
      D3D11_SAMPLER_DESC desc={};
      const U bits=((flags&1)?0:16)|((flags&2)?0:4)|((flags&4)?1:0)|((flags&64)?128:0);
      desc.Filter=D3D11_FILTER(bits);
      desc.AddressU=(flags&8)?D3D11_TEXTURE_ADDRESS_WRAP:D3D11_TEXTURE_ADDRESS_CLAMP;
      desc.AddressV=(flags&16)?D3D11_TEXTURE_ADDRESS_WRAP:D3D11_TEXTURE_ADDRESS_CLAMP;
      desc.AddressW=(flags&32)?D3D11_TEXTURE_ADDRESS_WRAP:D3D11_TEXTURE_ADDRESS_CLAMP;
      desc.ComparisonFunc=D3D11_COMPARISON_LESS_EQUAL;
      desc.MaxAnisotropy=1;
      desc.MaxLOD=(flags&4)?D3D11_FLOAT32_MAX:0.0f;
      GPU(gpu->CreateSamplerState(&desc,s.put()));
    }
    return s.p;
  }
  ID3D11DepthStencilState* zstate(U key){
    REQUIRE(key<8&&key!=4);
    auto &s=zstates[key];
    if(!s){
      D3D11_DEPTH_STENCIL_DESC d={};
      d.DepthEnable=key!=0;
      d.DepthWriteMask=(key&4)?D3D11_DEPTH_WRITE_MASK_ALL:D3D11_DEPTH_WRITE_MASK_ZERO;
      constexpr D3D11_COMPARISON_FUNC func[]={D3D11_COMPARISON_ALWAYS,D3D11_COMPARISON_LESS,D3D11_COMPARISON_LESS_EQUAL,D3D11_COMPARISON_GREATER_EQUAL};
      d.DepthFunc=func[key&3];
      GPU(gpu->CreateDepthStencilState(&d,s.put()));
    }
    return s.p;
  }
  ID3D11BlendState* blend(U op,U mask){
    REQUIRE(op<=3&&mask<=15);
    auto &state=blends[op*16+mask];
    if(!state){
      D3D11_BLEND_DESC d={};
      auto &t=d.RenderTarget[0];
      t.BlendEnable=op!=0;
      t.SrcBlend=t.SrcBlendAlpha=D3D11_BLEND_ONE;
      t.DestBlend=op==2?D3D11_BLEND_ONE:op==3?D3D11_BLEND_INV_SRC_COLOR:D3D11_BLEND_INV_SRC_ALPHA;
      t.DestBlendAlpha=op==2?D3D11_BLEND_ONE:D3D11_BLEND_INV_SRC_ALPHA;
      t.BlendOp=t.BlendOpAlpha=D3D11_BLEND_OP_ADD;t.RenderTargetWriteMask=BYTE(mask);
      GPU(gpu->CreateBlendState(&d,state.put()));
    }
    return state.p;
  }
  void bindInputs(U vs,U count,U instances,U kind,Stream &in){
    auto &prog=programs[vs];
    const auto &s=library[vs];
    if(kind==3){
      auto &index=findBuffer(in.word());
      REQUIRE(index.index&&count<=index.size/4);
      ctx->IASetIndexBuffer(index.value.p,DXGI_FORMAT_R32_UINT,0);
    }
    if(!s.inputs){ctx->IASetInputLayout(nullptr);return;}
    D3D11_INPUT_ELEMENT_DESC elems[8]={};
    ID3D11Buffer *vbs[8]={};
    U strides[8]={},offsets[8]={},instanced=0;
    constexpr DXGI_FORMAT vectors[]={none,none,DXGI_FORMAT_R32G32_FLOAT,DXGI_FORMAT_R32G32B32_FLOAT,DXGI_FORMAT_R32G32B32A32_FLOAT};
    for(U i=0;i<s.inputs;i++){
      const auto a=in.read<Vertex>();
      auto &desc=elems[i];const auto &attr=s.attrs[i];
      desc.SemanticName="TEXCOORD";desc.SemanticIndex=attr.location;
      desc.InputSlot=i;desc.Format=vectors[attr.size];
      if(a.id){
        auto &entry=findBuffer(a.id);
        REQUIRE(a.stride>0&&a.stride<=2048&&a.size==attr.size&&a.divisor<=1&&!entry.index);
        REQUIRE(fits(a.offset,a.size*4,entry.size));
        if(a.divisor||kind!=3){
          U n=a.divisor?instances:count;
          REQUIRE(uint64_t(n-1)*a.stride+a.offset+a.size*4<=entry.size);
        }
        strides[i]=a.stride;offsets[i]=a.offset;vbs[i]=entry.value.p;
        if(a.divisor){
          desc.InputSlotClass=D3D11_INPUT_PER_INSTANCE_DATA;desc.InstanceDataStepRate=1;instanced|=1u<<i;
        }
      }else vbs[i]=defaults[a.stride==0x3f800000?1:0].p;
    }
    auto &layout=prog.layouts[instanced];
    if(!layout)GPU(gpu->CreateInputLayout(elems,s.inputs,shaderBytes+s.offset,s.length,layout.put()));
    ctx->IASetInputLayout(layout.p);
    ctx->IASetVertexBuffers(0,s.inputs,vbs,strides,offsets);
  }
  void bindProgram(U n,Stream &in){
    const auto &s=library[n];
    auto &prog=programs[n];
    ID3D11ShaderResourceView *images[16]={};
    ID3D11SamplerState *filters[16]={};
    for(U i=0;i<s.samplers;i++){
      auto b=in.read<Binding>();
      // Inactive branches can retain a texture binding from an earlier
      // pass. Never read the current render target as its own input.
      if(b.id&&b.id!=target[0]&&b.id!=target[1]&&b.id!=target[2])images[i]=get(b.id).srv.p;
      filters[i]=sampler(b.state);
    }
    constant(n,in.bytes(s.bytes));
    if(s.vertex){
      if(currentVS!=n){ctx->VSSetShader(prog.vs.p,nullptr,0);currentVS=n;}
      U slots=std::max(boundV,s.samplers);
      if(slots)ctx->VSSetShaderResources(0,slots,images);
      if(s.samplers)ctx->VSSetSamplers(0,s.samplers,filters);
      boundV=s.samplers;
    }else{
      if(currentPS!=n){ctx->PSSetShader(prog.ps.p,nullptr,0);currentPS=n;}
      U slots=std::max(boundP,s.samplers);
      if(slots)ctx->PSSetShaderResources(0,slots,images);
      if(s.samplers)ctx->PSSetSamplers(0,s.samplers,filters);
      boundP=s.samplers;
    }
  }
  void draw(Stream &in){
    auto d=in.read<Draw>();
    REQUIRE(d.ps<programCount&&d.vs<programCount&&library[d.vs].vertex&&!library[d.ps].vertex);
    REQUIRE(d.kind<4&&d.instances>0&&d.count>0&&uint64_t(d.instances)*d.count<=64000000u&&d.start<64000000);
    REQUIRE(d.view.w>0&&d.view.h>0&&d.view.w<=16384&&d.view.h<=16384);
    REQUIRE(d.rt||d.depth);
    ready(d.vs);ready(d.ps);
    target[0]=d.rt;target[1]=d.second;target[2]=d.depth;
    const auto &spec=get(d.rt?d.rt:d.depth).s;
    ID3D11RenderTargetView* outputs[2]={};
    for(U k=0;k<2;k++)if(target[k]){
      auto &t=get(target[k]);
      REQUIRE(t.rtv&&t.s.w==spec.w&&t.s.h==spec.h);
      outputs[k]=t.rtv.p;
    }
    if(d.depth){
      const auto &z=get(d.depth).s;
      REQUIRE(z.w==spec.w&&z.h==spec.h);
    }
    auto *z=d.depth?depth(d.depth,d.slice):nullptr;
    ctx->OMSetRenderTargets(d.second?2:d.rt?1:0,outputs,z);
    ctx->OMSetBlendState(blend(d.flags&3,(d.flags>>5)&15),nullptr,~0u);
    ctx->OMSetDepthStencilState(zstate((d.flags>>2)&7),0);
    D3D11_VIEWPORT vp={float(d.view.x),float(d.view.y),float(d.view.w),float(d.view.h),0,1};
    ctx->RSSetViewports(1,&vp);
    bool clip=(d.flags&512)!=0;
    ctx->RSSetState(raster[clip].p);
    if(clip){
      auto box=region(d.clip,spec.w,spec.h);
      if(box.right<box.left)box.right=box.left;
      if(box.bottom<box.top)box.bottom=box.top;
      ctx->RSSetScissorRects(1,&box);
    }
    bindInputs(d.vs,d.count,d.instances,d.kind,in);
    bindProgram(d.vs,in);bindProgram(d.ps,in);
    ctx->IASetPrimitiveTopology(d.kind==0?D3D11_PRIMITIVE_TOPOLOGY_POINTLIST:d.kind==2?D3D11_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP:D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    if(d.kind==3)ctx->DrawIndexed(d.count,d.start,0);
    else if(d.instances>1)ctx->DrawInstanced(d.count,d.instances,d.start,0);
    else ctx->Draw(d.count,d.start);
    stats.draws++;
  }
  int decode(U *mem,U bytes,HRESULT* error){
    ComTask com;
    try{
      GPU(com.result);
      REQUIRE(mem&&bytes>=28&&bytes<=13*1024*1024&&bytes%4==0);
      Stream in={mem,mem+bytes/4};
      const bool ready=video.decode(gpu.p,ctx.p,in);
      // A Media Foundation transform may change immediate context state.
      currentVS=currentPS=~0u;
      return ready?1:0;
    }catch(const Failure& ex){*error=ex.hr;}
    catch(...){*error=E_FAIL;}
    currentVS=currentPS=~0u;
    video.release();
    return -1;
  }
  void placeVideo(Stream& in){
    auto &t=get(in.word());
    const U sid=in.word(),rank=in.word();
    REQUIRE(video.session&&video.session==sid&&video.rank==rank&&video.y&&video.uv);
    REQUIRE(t.s.fmt==1&&t.s.w==video.w&&t.s.h==video.h&&t.rtv);
    ready(programCount+1);
    D3D11_VIEWPORT view={0,0,float(video.w),float(video.h),0,1};
    ctx->RSSetViewports(1,&view);ctx->RSSetState(raster[0].p);
    ctx->OMSetRenderTargets(1,&t.rtv.p,nullptr);
    ctx->OMSetBlendState(nullptr,nullptr,~0u);ctx->OMSetDepthStencilState(zstate(0),0);
    ctx->IASetInputLayout(nullptr);
    ctx->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    ctx->VSSetShader(programs[0].vs.p,nullptr,0);currentVS=0;
    ctx->PSSetShader(programs[programCount+1].ps.p,nullptr,0);currentPS=programCount+1;
    ID3D11ShaderResourceView* inputs[]={video.y.p,video.uv.p};
    ctx->PSSetShaderResources(0,2,inputs);
    ctx->Draw(3,0);
    inputs[0]=inputs[1]=nullptr;
    ctx->PSSetShaderResources(0,2,inputs);
    ctx->OMSetRenderTargets(0,nullptr,nullptr);
  }
  void setupWindow(HWND hwnd,U w,U h){
    REQUIRE(IsWindow(hwnd)&&w>=1&&h>=1&&w<=16384&&h<=16384);
    if(swap&&hwnd==window&&w==sw&&h==sh&&back)return;
    ctx->OMSetRenderTargets(0,nullptr,nullptr);back.reset();
    if(swap&&hwnd==window)GPU(swap->ResizeBuffers(2,w,h,DXGI_FORMAT_UNKNOWN,0));
    else{
      swap.reset();
      DXGI_SWAP_CHAIN_DESC1 d={};
      d.Width=w;d.Height=h;d.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
      d.SampleDesc.Count=1;d.BufferUsage=DXGI_USAGE_RENDER_TARGET_OUTPUT;
      d.BufferCount=2;d.Scaling=DXGI_SCALING_STRETCH;
      d.SwapEffect=DXGI_SWAP_EFFECT_FLIP_DISCARD;
      d.AlphaMode=DXGI_ALPHA_MODE_IGNORE;
      GPU(factory->CreateSwapChainForHwnd(gpu.p,hwnd,&d,nullptr,nullptr,swap.put()));
      factory->MakeWindowAssociation(hwnd,DXGI_MWA_NO_ALT_ENTER);
    }
    Ref<ID3D11Texture2D> color;
    GPU(swap->GetBuffer(0,__uuidof(ID3D11Texture2D),reinterpret_cast<void**>(color.put())));
    GPU(gpu->CreateRenderTargetView(color.p,nullptr,back.put()));
    window=hwnd;sw=w;sh=h;
  }
  void present(Texture &t,HWND hwnd,U w,U h,double deadline){
    setupWindow(hwnd,w,h);
    float display[]={float(t.s.w),float(t.s.h),float(w),float(h)};
    constant(programCount,display);
    D3D11_VIEWPORT view={0,0,float(w),float(h),0,1};
    ctx->RSSetViewports(1,&view);ctx->RSSetState(raster[0].p);
    ctx->OMSetRenderTargets(1,&back.p,nullptr);
    ctx->OMSetBlendState(nullptr,nullptr,~0u);
    ctx->OMSetDepthStencilState(zstate(0),0);
    ctx->IASetInputLayout(nullptr);
    ctx->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    ctx->VSSetShader(programs[0].vs.p,nullptr,0);currentVS=0;
    ctx->PSSetShader(programs[programCount].ps.p,nullptr,0);currentPS=programCount;
    auto filter=sampler(0);
    ctx->PSSetSamplers(0,1,&filter);
    ctx->PSSetShaderResources(0,1,&t.srv.p);boundP=std::max(1u,boundP);
    ctx->Draw(3,0);
    // Already due, already drawn. In a mixed-rate clip a repeated source
    // needs almost no work. Match it to the measured phase of real uploads
    // without spinning, holding the UI thread, or decoding ahead.
    if(deadline>0){
      const double begin=now();
      if(begin+0.35<deadline){
        ctx->Flush();
        if(!timer)timer=CreateWaitableTimerExW(nullptr,nullptr,0x00000002,TIMER_MODIFY_STATE|SYNCHRONIZE);
        LARGE_INTEGER left;
        left.QuadPart=-LONGLONG((deadline-now())*10000.0);
        if(timer&&left.QuadPart<0&&SetWaitableTimer(timer,&left,0,nullptr,nullptr,FALSE))
          WaitForSingleObject(timer,12);
        stats.presentMs=now()-begin;
      }
    }
    GPU(swap->Present(0,0));
  }
  void readback(Texture &t,void *mem,U capacity){
    U w=t.s.w,h=t.s.h;
    REQUIRE(t.s.fmt==1&&t.s.dim==0&&w*h<=capacity/4);
    if(rw!=w||rh!=h||!staging){
      D3D11_TEXTURE2D_DESC s={};
      s.Width=w;s.Height=h;s.MipLevels=1;s.ArraySize=1;s.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
      s.SampleDesc.Count=1;s.Usage=D3D11_USAGE_STAGING;s.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
      GPU(gpu->CreateTexture2D(&s,nullptr,staging.put()));
      rw=w;rh=h;
    }
    ctx->CopySubresourceRegion(staging.p,0,0,0,0,t.plane.p,0,nullptr);
    D3D11_MAPPED_SUBRESOURCE result={};
    GPU(ctx->Map(staging.p,0,D3D11_MAP_READ,0,&result));
    if(result.RowPitch==w*4)memcpy(mem,result.pData,w*h*4);
    else for(U y=0;y<h;y++)memcpy(static_cast<char*>(mem)+y*w*4,static_cast<char*>(result.pData)+y*result.RowPitch,w*4);
    ctx->Unmap(staging.p,0);
  }
  Stats render(U* mem,U bytes,U capacity,HWND hwnd,U width,U height,U mode,U phase){
    const double start=now();
    stats={};
    REQUIRE(mem&&bytes>=sizeof(Frame)&&bytes<=capacity&&capacity<=256u*1024*1024&&bytes%4==0);
    Stream in={mem,mem+bytes/4};
    Frame frame=in.read<Frame>();
    REQUIRE(frame.magic==0x58504150u&&frame.version==packetVersion&&frame.words==bytes/4&&frame.draws<200000&&frame.output);
    U operations=0;
    while(in.p!=in.end){
      REQUIRE(++operations<500000);
      switch(in.word()){
        case 1:allocate(in.read<TextureSpec>());break;
        case 2:upload(in);break;
        case 3:release(in.word());break;
        case 4:copy(in.read<Copy>());break;
        case 5:clear(in.read<Clear>());break;
        case 6:draw(in);break;
        case 7:mipmap(in.word());break;
        case 8:createBuffer(in);break;
        case 9:updateBuffer(in);break;
        case 10:placeVideo(in);break;
        default:throw Failure{__LINE__,E_NOTIMPL};
      }
    }
    auto &out=get(frame.output);
    REQUIRE(frame.draws==stats.draws&&out.s.w==frame.width&&out.s.h==frame.height&&out.s.fmt==1&&out.s.dim==0);
    stats.width=frame.width;stats.height=frame.height;
    stats.resources=U(textures.size()+buffers.size());stats.resident=used;
    stats.submitMs=now()-start;
    frameId=frame.output;
    if(mode&1)present(out,hwnd,width,height,phase?start+std::min(phase,10000u)*.001:0);
    if(mode&2)readback(out,mem,capacity);
    if(!mode)ctx->Flush();
    GPU(gpu->GetDeviceRemovedReason());
    stats.totalMs=now()-start;
    return stats;
  }
  void capture(U* mem,U capacity){readback(get(frameId),mem,capacity);}
};
}
#define API extern "C" __declspec(dllexport)
#define CATCH catch(const px::Failure &e){if(error)*error=e.hr;return e.line;}catch(...){if(error)*error=E_FAIL;return -1;}
API const char *px_layout(){return px::layoutJson;}
API const wchar_t *px_adapter(px::Device *d){return d?d->adapter:L"";}
API int px_open(px::Device **out,HRESULT *error){
  try{
    auto d=std::make_unique<px::Device>();
    d->initialize();*out=d.release();return 0;
  }CATCH
}
API int px_frame_v4(px::Device *d,px::U *mem,px::U bytes,px::U capacity,HWND hwnd,px::U width,px::U height,px::U mode,px::U phase,px::Stats *out,HRESULT *error){
  try{*out=d->render(mem,bytes,capacity,hwnd,width,height,mode,phase);return 0;}CATCH
}
API int px_capture(px::Device *d,px::U *mem,px::U capacity,HRESULT *error){
  try{d->capture(mem,capacity);return 0;}CATCH
}
API int px_video(px::Device *d,px::U *mem,px::U bytes,HRESULT* error){
  return d->decode(mem,bytes,error);
}
API void px_reset(px::Device *d){px::ComTask com;if(d)d->reset();}
API void px_close(px::Device *d){px::ComTask com;delete d;}
