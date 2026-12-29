using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
namespace Tideframe {
  partial class Studio {
    string report {get{return Path.Combine(root,"report.log");}}
    void Log(string what){File.AppendAllText(report,DateTime.Now.ToString("HH:mm:ss")+" "+what+"\r\n",Encoding.UTF8);}
    async Task Expect(string condition,int attempts=140){
      for(int i=0;i<attempts;i++){
        await Task.Delay(120);
        try{if(await web.ExecuteScriptAsync("Boolean("+condition+")")=="true")return;}catch(InvalidOperationException){}
      }
      string body=await web.ExecuteScriptAsync("document.body.innerText.slice(0,330)");
      throw new Exception("Timed out: "+condition+" / "+body);
    }
    async Task ClickControl(string condition){
      await Expect("("+condition+")&&!("+condition+").disabled");
      var res=await web.ExecuteScriptAsync("(()=>{("+condition+").click();return true})()");
      if(res!="true")throw new Exception("Cannot click "+condition);
    }
    static string Button(string label){
      return "Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='"+label+"'||b.getAttribute('aria-label')==='"+label+"')";
    }
    async Task CheckSaveOption(bool enable){
      await ClickControl("document.querySelector('header button[aria-label^=偏好设置]')");
      string toggle="document.querySelector('dialog [aria-label=自动保存工程]')";
      string minutes="document.querySelector('dialog button[aria-label=自动保存间隔]')";
      await Expect(toggle);
      await Expect("document.querySelector('dialog [aria-label=\"DirectX 11\"]')?.getAttribute('aria-checked')==='true'");
      if(enable){
        if(await web.ExecuteScriptAsync(toggle+".getAttribute('aria-checked')==='false'")=="true")await ClickControl(toggle);
        await ClickControl(minutes);
        string field="document.querySelector('dialog input[aria-label=自动保存间隔]')";
        await Expect(field);
        await web.ExecuteScriptAsync("(()=>{const n="+field+";n.focus();n.value='7';n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new FocusEvent('focusout',{bubbles:true}))})()");
        await Expect(minutes+"?.innerText.includes('7')");
        await Shot("preferences");
      }else{
        await Expect(toggle+".getAttribute('aria-checked')==='true'&&"+minutes+"?.innerText.includes('7')");
        await ClickControl(toggle);
        await Expect(toggle+".getAttribute('aria-checked')==='false'&&!"+minutes);
        Log("Automatic save interval survived reload and can be disabled");
      }
      await ClickControl("Array.from(document.querySelectorAll('dialog button')).find(b=>b.innerText.trim()==='完成')");
      await Expect("!"+toggle);
    }
    async Task CheckLive(){
      await Expect("document.querySelector('select[aria-label=预览精度]')?.value==='live'");
      await ClickControl("document.querySelector('button[aria-label^=播放].play')");
      bool seen=false;
      for(int i=0;i<70;i++){
        await Task.Delay(90);
        if(directDevice!=null&&directDevice.panel!=null&&directDevice.panel.Visible&&directDevice.panel.Width>100){seen=true;break;}
      }
      if(!seen)throw new Exception("The shipping Direct3D monitor never became visible");
      Log("Production Direct3D monitor shown on "+directDevice.name);
      await ClickControl("document.querySelector('button[aria-label^=暂停].play')");
      for(int i=0;i<35&&directDevice!=null&&directDevice.panel!=null&&directDevice.panel.Visible;i++)await Task.Delay(80);
      if(directDevice!=null&&directDevice.panel!=null&&directDevice.panel.Visible)throw new Exception("Direct3D monitor covered editor on pause");
    }
    async Task Shot(string name){
      await Task.Delay(260);
      using(var f=File.Create(Path.Combine(root,name+".png")))await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,f);
    }
    async void Smoke(object sender,CoreWebView2NavigationCompletedEventArgs args){
      web.NavigationCompleted-=Smoke;
      bool failed=false;
      try{
        if(!args.IsSuccess)throw new Exception(args.WebErrorStatus.ToString());
        await Expect("!window.testStudio && document.querySelector('.homeButtons')");
        Log("Production WebView2 and empty home");
        await ClickControl(Button("新建项目"));
        await Expect("document.querySelector('input[aria-label=合成名称]')");
        string title="原生恢复 "+DateTime.UtcNow.Ticks.ToString();
        await web.ExecuteScriptAsync("(()=>{const el=document.querySelector('input[aria-label=合成名称]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'"+title+"');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
        await ClickControl(Button("创建项目"));
        await Expect("document.querySelector('.projectTitle')?.textContent.includes('"+title+"')");
        await CheckSaveOption(true);
        await ClickControl(Button("新建文字图层"));
        await Expect("document.querySelector('#composition')?.width>300");
        await Task.Delay(1150);
        if(!dirty||!File.Exists(recovery)||!File.ReadAllText(recovery).Contains(title))throw new Exception("Draft missing");
        await ClickControl(Button("新建形状图层"));
        await Expect("document.querySelector('.placementBar')&&document.querySelectorAll('.trackBlock').length===1");
        await ClickControl(Button("在合成中心放置"));
        await Expect("document.querySelectorAll('.trackBlock').length===2");
        await ClickControl(Button("更多图层"));
        await ClickControl(Button("粒子图层"));
        await Expect("document.querySelectorAll('.trackBlock').length===3");
        await CheckLive();
        await ClickControl("document.querySelector('header button[aria-label^=撤销]')");
        await Expect("document.querySelectorAll('.trackBlock').length===2");
        await ClickControl("document.querySelector('.sourceNav [title*=特效]')||Array.from(document.querySelectorAll('.sourceNav button')).find(b=>b.innerText.trim()==='特效')");
        await ClickControl(Button("应用「抽帧」"));
        await ClickControl(Button("按间隔"));
        await ClickControl(Button("一拍三"));
        await Expect("document.querySelector('.tempoTag')?.textContent.includes('抽帧')");
        await Expect("document.querySelectorAll('.trackLabel').length>=3");
        await web.ExecuteScriptAsync("window.dispatchEvent(new ErrorEvent('error',{message:'WebGL reset. api_key=DO_NOT_STORE_THIS'}))");
        await Expect("document.querySelector('.rescueStatus')?.textContent.includes('已保存')");
        await Shot("incident");
        string record=File.ReadAllText(RescueFiles()[0]);
        if(!record.Contains("stepTime")||!record.Contains("interval")||!record.Contains(title)||!record.Contains("\"type\":\"shape\"")||!record.Contains("\"type\":\"text\""))throw new Exception("Lost change in rescue");
        if(!File.Exists(Program.CrashLogFile)||File.ReadAllText(Program.CrashLogFile).Contains("DO_NOT_STORE_THIS"))throw new Exception("Log missing or redaction failed");
        Log("Exception captured, sensitive field filtered and both unsaved layers written");
        await ClickControl(Button("重新载入界面"));
        await Expect("document.querySelector('.rescuePanel')?.textContent.includes('"+title+"')");
        await Shot("rescue");
        await ClickControl(Button("恢复副本"));
        await Expect("document.querySelector('.projectTitle')?.textContent.includes('"+title+"') && document.querySelectorAll('.trackLabel').length>=3");
        await Expect("!document.querySelector('header button[aria-label^=保存工程]')?.disabled");
        if(!dirty)throw new Exception("Recovered document must be unsaved");
        await ClickControl("document.querySelector('header button[aria-label^=保存工程]')");
        for(int i=0;i<60&&dirty;i++)await Task.Delay(150);
        string saved=File.ReadAllText(Path.Combine(root,"result.pvx"));
        if(dirty||!saved.Contains("stepTime")||!saved.Contains("interval")||!saved.Contains(title)||!saved.Contains("\"type\":\"shape\"")||!saved.Contains("\"type\":\"text\""))throw new Exception("Recovered file did not save");
        await CheckSaveOption(false);
        await Shot("recovered");
        Log("Reloaded, restored and saved a new project through production UI");
        // Use the actual release bundle, real locally installed model and PNG worker.
        // The builtin is generated locally, so the test needs no user's media.
        await ClickControl(Button("预设素材库"));
        await ClickControl(Button("加入合成「暗月」"));
        await Expect("document.querySelectorAll('.trackBlock').length===3");
        await ClickControl("document.querySelector('.modeStrip button[title=深度图]')");
        await ClickControl(Button("生成深度图"));
        await Expect("!document.querySelector('.dpPrompt') && /^(GPU|CPU)$/.test(document.querySelector('.dpDevice')?.innerText)");
        await ClickControl(Button("导出 16 位 PNG"));
        await Expect("document.querySelector('.dpStatus')?.innerText.includes('已导出 16 位灰度 PNG')");
        byte[] png=File.ReadAllBytes(Path.Combine(root,"result.png"));
        if(png.Length<60||png[0]!=137||png[1]!=80||png[24]!=16||png[25]!=0)throw new Exception("Expected a 16-bit grayscale PNG");
        await Shot("depth");
        string device=await web.ExecuteScriptAsync("document.querySelector('.dpDevice').innerText");
        await ClickControl(Button("应用到图层"));
        await Expect("!document.querySelector('dialog.depth') && document.querySelector('[aria-label=编辑深度图]')");
        await ClickControl("document.querySelector('header button[aria-label^=保存工程]')");
        for(int i=0;i<70&&dirty;i++)await Task.Delay(150);
        saved=File.ReadAllText(Path.Combine(root,"result.pvx"));
        if(dirty||!saved.Contains("\"depthMap\":")||!saved.Contains("\"bits\":16")||!saved.Contains("stepTime"))throw new Exception("Depth or earlier recovery missing after save");
        // Exercise the production bundle through real controls. The QA picker
        // returns result.png, which must remain the existing gray16 export.
        await ClickControl("document.querySelector('header .exportBtn')");
        await Expect("document.querySelector('dialog.export select[aria-label=导出格式]')");
        await web.ExecuteScriptAsync("(()=>{const s=document.querySelector('dialog.export select[aria-label=导出格式]');s.value='png';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
        await Expect("!document.querySelector('dialog.export select[aria-label=输出帧率]')");
        await ClickControl(Button("加入渲染队列"));
        await Expect("document.querySelector('.p32Job')");
        await Expect("document.querySelector('.p32Job[data-state=done]')",260);
        await Shot("queue");
        await ClickControl(Button("继续编辑"));
        await Expect("!document.querySelector('dialog[open]')");
        byte[] original=File.ReadAllBytes(Path.Combine(root,"result.png"));
        if(!System.Linq.Enumerable.SequenceEqual(png,original))throw new Exception("Queue replaced existing output");
        byte[] output=File.ReadAllBytes(Path.Combine(root,"result (2).png"));
        if(dirty||output.Length<80||output[0]!=137||output[24]!=8||output[25]!=6)throw new Exception("Expected separate RGBA output and unchanged project");
        Log("SUCCESS Production queue, collision-safe PNG output, recovery, depth estimate on "+device+", gray16 PNG and project save");
      }catch(Exception err){
        failed=true;Log("FAILED "+err);
      }
      if(failed)try{await Shot("problem");}catch{}
      allowClose=true;Close();
    }
  }
}
