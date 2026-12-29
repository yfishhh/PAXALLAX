using System;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;
namespace Tideframe {
  partial class Studio {
    string report {get{return Path.Combine(root,"report.log");}}
    void Log(string what){File.AppendAllText(report,DateTime.Now.ToString("HH:mm:ss")+" "+what+"\r\n",Encoding.UTF8);}
    async Task Monitor(string expression,int limit){
      for(int i=0;i<limit;i++){
        await Task.Delay(200);
        var res=await web.ExecuteScriptAsync(expression);
        if(res=="true")return;
        if(res!=null&&res.StartsWith("\""))throw new Exception(res);
      }
      throw new Exception("timeout "+expression);
    }
    async Task TestDraftExport(CrashDialog form,string source,string target){
      var pending=new System.Collections.Generic.Queue<System.Windows.Forms.Control>();
      pending.Enqueue(form);
      while(pending.Count>0){
        var control=pending.Dequeue();
        foreach(System.Windows.Forms.Control c in control.Controls)pending.Enqueue(c);
        if(control.Text!=UiLanguage.Pick("另存最近草稿","Save draft as"))continue;
        var button=(System.Windows.Forms.Button)control;
        button.PerformClick();
        for(int i=0;i<100&&button.Text!=UiLanguage.Pick("草稿已另存","Draft saved as a copy");i++)await Task.Delay(50);
        string original=File.ReadAllText(source);
        if(!File.Exists(target)||File.ReadAllText(target)!=original||button.Enabled)throw new Exception("Native draft export failed");
        bool refused=false;
        try{DuplicateDraft(source,target);}catch(IOException){refused=true;}
        if(!refused||File.ReadAllText(target)!=original)throw new Exception("Native recovery overwrote an existing project");
        Log("Native emergency copy matched draft and protected existing project");
        return;
      }
      throw new Exception("Missing native emergency copy action");
    }
    void TestRestartPrompt(CrashDialog example){
      var pending=new System.Collections.Generic.Queue<System.Windows.Forms.Control>();
      pending.Enqueue(example);
      while(pending.Count>0){
        var control=pending.Dequeue();
        foreach(System.Windows.Forms.Control c in control.Controls)pending.Enqueue(c);
        if(control.Text!=UiLanguage.Pick("重启到主页","Restart to Home"))continue;
        var button=control as System.Windows.Forms.Button;
        button.PerformClick();
        if(example.RequestRestart||button.Text!=UiLanguage.Pick("确认重启","Confirm restart"))throw new Exception("Missing restart confirmation");
        button.PerformClick();
        if(!example.RequestRestart)throw new Exception("Restart action not available");
        return;
      }
      throw new Exception("Missing restart button");
    }
    async Task TestAtomicSave(){
      string path=Path.Combine(root,"write-"+Guid.NewGuid().ToString("N")+".pvx");
      try{
        Write(path,"keep");
        Task write;
        using(var locked=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
          write=Task.Run(()=>Write(path,"next revision",true));
          await Task.Delay(140);
          if(File.ReadAllText(path)!="keep")throw new Exception("Locked file changed during retry");
        }
        await write;
        if(File.ReadAllText(path)!="next revision")throw new Exception("Transient file lock retry failed");
        using(var locked=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
          bool denied=false;
          try{await Task.Run(()=>Write(path,"uncommitted",true));}catch(IOException){denied=true;}
          if(!denied||File.ReadAllText(path)!="next revision")throw new Exception("Could not protect old file on permanent lock");
        }
        if(Directory.GetFiles(root,Path.GetFileName(path)+".*.tmp").Length!=0)throw new Exception("Stale save file");
      }finally{if(File.Exists(path))File.Delete(path);}
      Log("Atomic save retried a transient lock and preserved the original on a permanent lock");
    }
    async void Smoke(object sender,CoreWebView2NavigationCompletedEventArgs e){
      try{
        web.IsMuted=true;
        Log("Page "+e.IsSuccess+" "+e.WebErrorStatus);
        await Monitor("!!window.testStudio && !testStudio.get().loading",100);
        Log("Started");
        await TestAtomicSave();
        if(Program.Redact("Authorization: Bearer confidential-one ; \"apiKey\":\"confidential-two\"").Contains("confidential"))throw new Exception("Diagnostic redaction failed");
        var sourcePath=Path.Combine(root,"input-"+Guid.NewGuid().ToString("N")+".pvx");
        var resultPath=Path.Combine(root,"emergency-"+Guid.NewGuid().ToString("N")+".pvx");
        Write(sourcePath,"{\"title\":\"夜航\"}");
        using(var example=new CrashDialog(UiLanguage.Pick("界面渲染进程无响应","The interface renderer stopped responding"),UiLanguage.Pick("界面渲染繁忙或卡住","The interface renderer is busy"),UiLanguage.Pick("界面渲染进程长时间没有响应。","The renderer has been unresponsive for some time."),UiLanguage.Pick("大素材或复杂效果可能需要更长时间。可以继续等待，也可以重启并在主页查找恢复副本。","Large files and complex effects need more time. Keep waiting or restart and check for a recovery copy on Home."),UiLanguage.Pick("窗口响应检查 · 预览","Window response · Preview"),true,true,DateTime.Now.ToString("MM-dd HH:mm:ss"),async owner=>{await Task.Run(()=>DuplicateDraft(sourcePath,resultPath));return true;})){
          example.StartPosition=System.Windows.Forms.FormStartPosition.Manual;
          example.Location=new System.Drawing.Point(-31000,-31000);
          example.Show(this);
          example.PerformLayout();
          using(var bmp=new System.Drawing.Bitmap(example.Width,example.Height)){
            example.DrawToBitmap(bmp,new System.Drawing.Rectangle(0,0,bmp.Width,bmp.Height));
            bmp.Save(Path.Combine(root,"recovery-window.png"));
          }
          try{await TestDraftExport(example,sourcePath,resultPath);}
          finally{if(File.Exists(sourcePath))File.Delete(sourcePath);if(File.Exists(resultPath))File.Delete(resultPath);}
          TestRestartPrompt(example);example.Close();
        }
        Log("Windows recovery dialog, restart confirmation and redaction OK");
        await Task.Delay(750);
        Log(await web.ExecuteScriptAsync("JSON.stringify([document.body.innerText.slice(0,50),document.querySelector('.errorStage')?.textContent,window.testStudio.resources.size,document.querySelector('#composition')?.width])"));
        using(var target=File.Create(Path.Combine(root,"studio.png"))){
          await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,target);
        }
        string script=File.ReadAllText(Path.Combine(root,"native.js"));
        await web.ExecuteScriptAsync("window.testDir="+json.Serialize(root)+";"+script);
        string old="";
        for(int i=0;i<3000;i++){
          await Task.Delay(200);
          string status=await web.ExecuteScriptAsync("window.testStatus");
          if(status!=old){
            Log(status);old=status;
            if(status.StartsWith("\"Board ")||status.StartsWith("\"Rig ")||status.StartsWith("\"Field ")){
              string snap=status.StartsWith("\"Board ")?"board":status.StartsWith("\"Rig ")?"rig":"field";
              using(var target=File.Create(Path.Combine(root,snap+"-proof.png"))){
                await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,target);
              }
            }
            foreach(string panel in new[]{"queue32-zh","queue32-en","export32-zh","export32-en","queue32-run","encoder-zh","encoder-en","gpu-cache","encoder-done","encoder-auto","depth-zh","depth-en","depth-focus","depth-range","depth-video","depth-paint"}){
              if(status=="\"Capture "+panel+"\""){
                using(var target=File.Create(Path.Combine(root,panel+".png"))){
                  await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,target);
                }
              }
            }
            if(status.StartsWith("\"captions ")){
              using(var target=File.Create(Path.Combine(root,"voice-proof.png"))){
                await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,target);
              }
            }
          }
          if(status=="\"ok\""){
            if(launch!=null||revealTime==0)throw new Exception("Workspace remained covered");
            Log("Revealed "+revealTime);Log("SUCCESS");return;
          }
          if(status.StartsWith("\"ERR"))throw new Exception(status);
        }
        throw new Exception("Timeout");
      }catch(Exception err){Log("FAILED "+err);}
      finally{allowClose=true;Close();}
    }
  }
}
