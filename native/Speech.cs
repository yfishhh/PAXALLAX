using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Obj = System.Collections.Generic.Dictionary<string,object>;

namespace Tideframe {
  partial class Studio {
    DateTime microphoneTicket=DateTime.MinValue;
    bool microphoneOK,voiceSession;
    CancellationTokenSource recognizer;
    const string voiceModel="ggml-large-v3-turbo-q5_0.bin";
    void StopSpeech(){
      microphoneTicket=DateTime.MinValue;
      if(recognizer!=null)try{recognizer.Cancel();}catch{}
    }
    // File names and command-line switches are controlled by the host. Never
    // give the decoder a URL, a project-supplied argument list or raw lyrics.
    async Task<object> Listen(Obj input,string path){
      if(recognizer!=null)throw new Exception("上一次识别还在结束，请稍后再试");
      var job=recognizer=new CancellationTokenSource();
      try{return await Task.Run(()=>SpeechPass(input,path,job.Token));}
      catch(OperationCanceledException){throw new Exception("识别已取消");}
      finally{recognizer=null;job.Dispose();}
    }
    void SpeechStep(string phase,int percent){
      Send(new {@event="speechProgress",data=new {phase,percent}});
    }
    static void WaitForSpeech(Process proc,CancellationToken cancel,Action<string> progress,string failure){
      using(proc)
      using(cancel.Register(()=>{try{if(!proc.HasExited)proc.Kill();}catch{}})){
        var output=proc.StandardOutput.ReadToEndAsync();
        string line;
        while((line=proc.StandardError.ReadLine())!=null)if(progress!=null)progress(line);
        proc.WaitForExit();output.GetAwaiter().GetResult();
        cancel.ThrowIfCancellationRequested();
        if(proc.ExitCode!=0)throw new Exception(failure+"（代码 "+proc.ExitCode+"）");
      }
    }
    object SpeechPass(Obj m,string path,CancellationToken cancel){
      var speech=Path.Combine(root,"speech");
      string exe=Path.Combine(speech,"whisper-cli.exe"),model=Path.Combine(speech,voiceModel);
      if(!File.Exists(exe)||!File.Exists(model)||new FileInfo(model).Length!=574041195)throw new Exception("离线识别组件不完整，请重新解压 speech 目录");
      var language=S(m,"language","auto");
      if(!Array.Exists(new[]{"zh","en","ja","ko","es","fr","de","ru","it","pt","auto","yue"},x=>x==language))throw new Exception("请选择支持的语言");
      double offset=D(m,"from",0,86400),seconds=D(m,"seconds",.05,7200);
      bool song=S(m,"mode")=="song";
      var temp=Path.Combine(Path.GetTempPath(),"PaxVoice-"+Guid.NewGuid().ToString("N"));
      var wav=Path.Combine(temp,"in.wav");
      var result=Path.Combine(temp,"text.json");
      Directory.CreateDirectory(temp);
      try{
        cancel.ThrowIfCancellationRequested();
        SpeechStep("decode",1);
        var filters=song?"aformat=channel_layouts=mono,highpass=f=100,lowpass=f=7500,equalizer=f=2500:t=q:w=1.1:g=3,dynaudnorm=f=180:g=7:p=0.88:m=4":"highpass=f=65";
        string args="-nostdin -protocol_whitelist file -ss "+Fmt(offset)+" -i "+Quote(path)+" -map 0:a:0 -vn -sn -dn -t "+Fmt(seconds)+" -af "+Quote(filters)+" -ac 1 -ar 16000 -acodec pcm_s16le -f wav "+Quote(wav);
        WaitForSpeech(Run("ffmpeg",args),cancel,null,"无法读取音轨，请确认文件包含可播放的人声");
        if(new FileInfo(wav).Length<4020)throw new Exception("音轨太短，请选择有声音的范围");
        var peak=0;
        using(var audio=File.OpenRead(wav)){
          audio.Position=Math.Min(audio.Length,128);
          var block=new byte[32768];int n;
          while(peak<80&&(n=audio.Read(block,0,block.Length))>1){
            for(int i=0;i<n-1;i+=2)peak=Math.Max(peak,Math.Abs((int)BitConverter.ToInt16(block,i)));
            cancel.ThrowIfCancellationRequested();
          }
        }
        if(peak<80)throw new Exception("没有检测到声音，请检查源音轨或录音设备");
        cancel.ThrowIfCancellationRequested();
        SpeechStep("listen",4);
        var threads=Math.Max(1,Math.Min(8,Environment.ProcessorCount-1));
        // Whisper's max-len counts UTF-8 bytes. Keep Latin words together.
        var asiatic=language=="zh"||language=="ja"||language=="ko"||language=="yue"||language=="auto";
        int length=N(m,"length",6,52);
        string flags=" -pp -ojf -ml "+(asiatic?length*3:length)+(asiatic?"":" -sow")+" -t "+threads+" -bs "+(song?"5":"3");
        var worker=new ProcessStartInfo{
          FileName=exe,WorkingDirectory=temp,Arguments="-m "+Quote(model)+" -l "+language+flags+" -of text -f in.wav",
          UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true,
          StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        WaitForSpeech(Process.Start(worker),cancel,line=>{
          int i=line.IndexOf("progress =",StringComparison.Ordinal),j=line.LastIndexOf('%'),percent;
          if(i>=0&&j>i+10&&int.TryParse(line.Substring(i+10,j-i-10).Trim(),out percent))
            SpeechStep("listen",Math.Min(98,4+percent*94/100));
        },"离线识别失败，请检查 speech 目录和可用内存");
        cancel.ThrowIfCancellationRequested();
        if(!File.Exists(result))throw new Exception("没有生成识别结果，请缩短选区再试");
        var serializer=new JavaScriptSerializer{MaxJsonLength=134217728,RecursionLimit=32};
        var record=serializer.Deserialize<Obj>(File.ReadAllText(result,Encoding.UTF8));
        var rows=new List<object>();
        foreach(Obj seg in (System.Collections.IEnumerable)record["transcription"]){
          var times=(Obj)seg["offsets"];
          string words=S(seg,"text").Trim();
          if(words.Length==0)continue;
          double total=0;int count=0;
          var tokens=new List<object>();
          if(seg.ContainsKey("tokens"))foreach(Obj tok in (System.Collections.IEnumerable)seg["tokens"]){
            var text=S(tok,"text");
            if(text.StartsWith("[_")||text.Length==0)continue;
            double prob;
            if(double.TryParse(S(tok,"p"),NumberStyles.Float,CultureInfo.InvariantCulture,out prob)){total+=prob;count++;}
            if(!tok.ContainsKey("offsets"))continue;
            var t=(Obj)tok["offsets"];
            tokens.Add(new object[]{text,t["from"],t["to"]});
          }
          rows.Add(new {text=words,start=times["from"],end=times["to"],score=count==0?0:total/count,tokens});
        }
        SpeechStep("complete",100);
        return new {rows,language=S((Obj)record["result"],"language",language)};
      }finally{
        foreach(var file in new[]{wav,result})try{File.Delete(file);}catch{}
        try{Directory.Delete(temp,false);}catch{}
      }
    }
  }
}
