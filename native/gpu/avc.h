// Optional in-device video input. This header is included inside px after
// Stream and Ref. The transform receives Annex B data, never file paths or
// a request for another timestamp. The caller retains its verified source.
struct ComTask {
  HRESULT result=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
  ~ComTask(){if(SUCCEEDED(result))CoUninitialize();}
};

// Media Foundation is absent on some editions of Windows. Keep the rest of
// the D3D compositor usable there. Resolve the platform from System32 only.
struct MediaPlatform {
  HMODULE lib=nullptr;
  bool started=false;
  decltype(&MFStartup) start=nullptr;
  decltype(&MFShutdown) stop=nullptr;
  decltype(&MFCreateDXGIDeviceManager) createManager=nullptr;
  decltype(&MFCreateMediaType) createType=nullptr;
  decltype(&MFCreateMemoryBuffer) createBuffer=nullptr;
  decltype(&MFCreateSample) createSample=nullptr;
  template<class T> void load(T &entry,const char* name){
    entry=reinterpret_cast<T>(GetProcAddress(lib,name));REQUIRE(entry);
  }
  void initialize(){
    if(started)return;
    if(!lib)lib=LoadLibraryExW(L"mfplat.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
    REQUIRE(lib);
    load(start,"MFStartup");load(stop,"MFShutdown");
    load(createManager,"MFCreateDXGIDeviceManager");load(createType,"MFCreateMediaType");
    load(createBuffer,"MFCreateMemoryBuffer");load(createSample,"MFCreateSample");
    GPU(start(MF_VERSION,MFSTARTUP_LITE));started=true;
  }
  ~MediaPlatform(){if(started)stop();if(lib)FreeLibrary(lib);}
};

class VideoInput {
  static constexpr LONGLONG instant=166667;
  static constexpr U unset=~0u;
  struct Request{U magic,session,w,h,rank,tail,count;};
  struct Packet{U index,rank,key,size;};
  MediaPlatform platform;
  Ref<IMFDXGIDeviceManager> manager;
  Ref<IMFTransform> decoder;
  Ref<ID3D11Texture2D> picture;
  std::unordered_map<U,Ref<IMFSample>> samples;
  U next=unset,last=unset,misses=0;
  bool drained=false;

  void outputType(){
    Ref<IMFMediaType> t;
    for(U i=0;i<32;i++){
      GPU(decoder->GetOutputAvailableType(0,i,t.put()));
      GUID fmt;
      GPU(t->GetGUID(MF_MT_SUBTYPE,&fmt));
      if(fmt!=MFVideoFormat_NV12)continue;
      UINT64 size=0;
      GPU(t->GetUINT64(MF_MT_FRAME_SIZE,&size));
      REQUIRE(U(size>>32)>=w&&U(size)>=h&&U(size>>32)-w<32&&U(size)-h<32);
      GPU(decoder->SetOutputType(0,t.p,0));
      MFT_OUTPUT_STREAM_INFO result={};
      GPU(decoder->GetOutputStreamInfo(0,&result));
      REQUIRE(result.dwFlags&MFT_OUTPUT_STREAM_PROVIDES_SAMPLES);
      return;
    }
    throw Failure{__LINE__,E_NOINTERFACE};
  }
  void open(ID3D11Device* gpu,const Request& job){
    release();
    platform.initialize();
    if(!manager){
      Ref<ID3D10Multithread> safety;
      GPU(gpu->QueryInterface(__uuidof(ID3D10Multithread),reinterpret_cast<void**>(safety.put())));
      safety->SetMultithreadProtected(TRUE);
      UINT token=0;
      GPU(platform.createManager(&token,manager.put()));
      GPU(manager->ResetDevice(gpu,token));
    }
    session=job.session;w=job.w;h=job.h;
    constexpr GUID codec={0x62ce7e72,0x4c71,0x4d20,{0xb1,0x5d,0x45,0x28,0x31,0xa8,0x7d,0x9d}};
    GPU(CoCreateInstance(codec,nullptr,CLSCTX_INPROC_SERVER,__uuidof(IMFTransform),reinterpret_cast<void**>(decoder.put())));
    Ref<IMFAttributes> attributes;
    GPU(decoder->GetAttributes(attributes.put()));
    UINT aware=0;
    GPU(attributes->GetUINT32(MF_SA_D3D11_AWARE,&aware));REQUIRE(aware);
    GPU(attributes->SetUINT32(MF_LOW_LATENCY,TRUE));
    GPU(decoder->ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER,ULONG_PTR(manager.p)));
    Ref<IMFMediaType> type;
    GPU(platform.createType(type.put()));
    GPU(type->SetGUID(MF_MT_MAJOR_TYPE,MFMediaType_Video));
    GPU(type->SetGUID(MF_MT_SUBTYPE,MFVideoFormat_H264));
    GPU(type->SetUINT32(MF_MT_INTERLACE_MODE,MFVideoInterlace_Progressive));
    GPU(type->SetUINT64(MF_MT_FRAME_SIZE,(UINT64(w)<<32)+h));
    // Ordinal labels are intentionally independent of wall time and VFR
    // timestamps. The editor has already selected one exact source sample.
    GPU(type->SetUINT64(MF_MT_FRAME_RATE,(60ULL<<32)+1));
    GPU(type->SetUINT64(MF_MT_PIXEL_ASPECT_RATIO,(1ULL<<32)+1));
    GPU(decoder->SetInputType(0,type.p,0));
    outputType();
    GPU(decoder->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING,0));
    GPU(decoder->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM,0));
    D3D11_TEXTURE2D_DESC desc={};
    desc.Width=w;desc.Height=h;desc.MipLevels=desc.ArraySize=desc.SampleDesc.Count=1;
    desc.Format=DXGI_FORMAT_NV12;desc.BindFlags=D3D11_BIND_SHADER_RESOURCE;
    GPU(gpu->CreateTexture2D(&desc,nullptr,picture.put()));
    D3D11_SHADER_RESOURCE_VIEW_DESC view={};
    view.ViewDimension=D3D11_SRV_DIMENSION_TEXTURE2D;view.Texture2D.MipLevels=1;
    view.Format=DXGI_FORMAT_R8_UNORM;
    GPU(gpu->CreateShaderResourceView(picture.p,&view,y.put()));
    view.Format=DXGI_FORMAT_R8G8_UNORM;
    GPU(gpu->CreateShaderResourceView(picture.p,&view,uv.put()));
  }
  void receive(U wanted){
    for(U i=0;i<32;i++){
      MFT_OUTPUT_DATA_BUFFER output={};
      DWORD status=0;
      HRESULT hr=decoder->ProcessOutput(0,1,&output,&status);
      if(output.pEvents)output.pEvents->Release();
      Ref<IMFSample> sample;sample.p=output.pSample;
      if(hr==MF_E_TRANSFORM_NEED_MORE_INPUT)return;
      if(hr==MF_E_TRANSFORM_STREAM_CHANGE){outputType();continue;}
      GPU(hr);REQUIRE(sample);
      LONGLONG time=0;
      GPU(sample->GetSampleTime(&time));
      REQUIRE(time>=0&&time%instant==0&&time/instant<unset);
      U label=U(time/instant);
      if(label>=wanted){
        REQUIRE(label-wanted<=12&&samples.size()<5);
        samples[label]=std::move(sample);
      }
    }
    throw Failure{__LINE__,E_UNEXPECTED};
  }
  void send(Stream& in,U wanted){
    auto p=in.read<Packet>();
    REQUIRE(p.key<=1&&p.size>=5&&p.size<=12u*1024u*1024u&&p.index<unset&&p.rank<unset&&!drained);
    REQUIRE(next==unset?p.key==1:p.index==next);
    auto bytes=static_cast<const unsigned char*>(in.bytes(p.size));
    REQUIRE(!bytes[0]&&!bytes[1]&&!bytes[2]&&bytes[3]==1);
    Ref<IMFMediaBuffer> memory;GPU(platform.createBuffer(p.size,memory.put()));
    BYTE *dest=nullptr;GPU(memory->Lock(&dest,nullptr,nullptr));
    memcpy(dest,bytes,p.size);
    GPU(memory->Unlock());GPU(memory->SetCurrentLength(p.size));
    Ref<IMFSample> sample;GPU(platform.createSample(sample.put()));
    GPU(sample->AddBuffer(memory.p));
    GPU(sample->SetSampleTime(p.rank*instant));GPU(sample->SetSampleDuration(instant));
    GPU(sample->SetUINT32(MFSampleExtension_CleanPoint,p.key));
    if(next==unset)GPU(sample->SetUINT32(MFSampleExtension_Discontinuity,TRUE));
    GPU(decoder->ProcessInput(0,sample.p,0));
    next=p.index+1;
    receive(wanted);
  }
public:
  Ref<ID3D11ShaderResourceView> y,uv;
  U session=0,rank=unset,w=0,h=0;
  void release(){
    samples.clear();
    if(decoder){
      decoder->ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH,0);
      decoder->ProcessMessage(MFT_MESSAGE_NOTIFY_END_STREAMING,0);
      decoder.reset();
    }
    y.reset();uv.reset();picture.reset();
    next=last=rank=unset;session=misses=0;drained=false;
  }
  ~VideoInput(){release();}
  bool decode(ID3D11Device* gpu,ID3D11DeviceContext* ctx,Stream& in){
    const auto q=in.read<Request>();
    REQUIRE(q.magic==0x31435641&&q.session&&q.w>=2&&q.w<=4096&&q.h>=2&&q.h<=2304);
    REQUIRE(!(q.w%2||q.h%2)&&q.count<=48&&q.rank<unset&&q.tail<=1);
    if(q.session!=session)open(gpu,q);
    REQUIRE(w==q.w&&h==q.h&&(last==unset||last<=q.rank));
    last=q.rank;
    for(auto i=samples.begin();i!=samples.end();)if(i->first<last)i=samples.erase(i);else ++i;
    for(U i=0;i<q.count;i++)send(in,q.rank);
    REQUIRE(in.p==in.end);
    if(q.tail&&!drained){
      GPU(decoder->ProcessMessage(MFT_MESSAGE_COMMAND_DRAIN,0));
      drained=true;
      receive(q.rank);
    }
    if(rank==q.rank)return true;
    auto it=samples.find(q.rank);
    if(it==samples.end()){REQUIRE(++misses<=5);return false;}
    Ref<IMFMediaBuffer> buffer;GPU(it->second->GetBufferByIndex(0,buffer.put()));
    Ref<IMFDXGIBuffer> dx;GPU(buffer->QueryInterface(__uuidof(IMFDXGIBuffer),reinterpret_cast<void**>(dx.put())));
    Ref<ID3D11Texture2D> tex;UINT slice=0;
    GPU(dx->GetResource(__uuidof(ID3D11Texture2D),reinterpret_cast<void**>(tex.put())));
    GPU(dx->GetSubresourceIndex(&slice));
    D3D11_TEXTURE2D_DESC desc={};tex->GetDesc(&desc);
    REQUIRE(desc.Format==DXGI_FORMAT_NV12&&slice<desc.ArraySize&&desc.MipLevels==1);
    REQUIRE(desc.Width>=w&&desc.Width-w<32&&desc.Height>=h&&desc.Height-h<32);
    D3D11_BOX source={0,0,0,w,h,1};
    ctx->CopySubresourceRegion(picture.p,0,0,0,0,tex.p,slice,&source);
    samples.erase(it);misses=0;rank=q.rank;
    return true;
  }
};
