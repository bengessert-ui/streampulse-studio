param([string]$DllPath, [string]$JournalPath, [int]$Strip = 0, [string]$Mode = 'run')
$ErrorActionPreference = 'Stop'
$source = @'
using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public static class StudioVoiceMeeter {
 [DllImport("__DLL__", CallingConvention=CallingConvention.StdCall)] static extern int VBVMR_Login();
 [DllImport("__DLL__", CallingConvention=CallingConvention.StdCall)] static extern int VBVMR_Logout();
 [DllImport("__DLL__", CallingConvention=CallingConvention.StdCall)] static extern int VBVMR_IsParametersDirty();
 [DllImport("__DLL__", CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)] static extern int VBVMR_GetParameterFloat(string name, out float value);
 [DllImport("__DLL__", CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)] static extern int VBVMR_SetParameterFloat(string name, float value);
 [DllImport("__DLL__", CallingConvention=CallingConvention.StdCall, CharSet=CharSet.Ansi)] static extern int VBVMR_GetParameterStringA(string name, StringBuilder value);
 static float Read(int strip) { VBVMR_IsParametersDirty(); float value; if(VBVMR_GetParameterFloat("Strip["+strip+"].B1", out value)!=0) throw new Exception("Mikrofonspur nicht lesbar"); return value; }
 static float ReadParam(string name) { VBVMR_IsParametersDirty(); float value; if(VBVMR_GetParameterFloat(name,out value)!=0) throw new Exception("Route nicht lesbar: "+name); return value; }
 static void WriteParam(string name,float value) {
   if(VBVMR_SetParameterFloat(name,value)!=0) throw new Exception("Route nicht schaltbar: "+name);
   for(int i=0;i<20;i++){Thread.Sleep(50);if(Math.Abs(ReadParam(name)-value)<0.1)return;}
   throw new Exception("Route nicht bestaetigt: "+name);
 }
 static void Write(int strip, float value) {
   if(VBVMR_SetParameterFloat("Strip["+strip+"].B1", value)!=0) throw new Exception("B1 konnte nicht geschaltet werden");
   for(int i=0;i<20;i++) { Thread.Sleep(50); if(Math.Abs(Read(strip)-value)<0.1) return; }
   throw new Exception("B1-Schaltung wurde nicht bestaetigt");
 }
 static void Restore(string journal) {
   if(!File.Exists(journal)) return;
   string text=File.ReadAllText(journal);
   if(!text.Contains("=")) { string[] old=text.Split(','); text="Strip["+int.Parse(old[0])+"].B1="+int.Parse(old[1]); }
   foreach(string line in text.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries)) {
     string[] pair=line.Split('=');
     if(pair.Length!=2 || !System.Text.RegularExpressions.Regex.IsMatch(pair[0],@"^Strip\[[0-2]\]\.(B1|A[1-3])$") || (pair[1]!="0" && pair[1]!="1")) throw new Exception("Ungueltige Wiederherstellungsdatei");
     if(ReadParam(pair[0])<0.5 && pair[1]=="1") WriteParam(pair[0],1);
   }
   File.Delete(journal);
 }
 public static void Run(string journal,int strip,string mode) {
   bool logged=false;
   try {
     if(VBVMR_Login()!=0) throw new Exception("VoiceMeeter ist nicht gestartet oder nicht erreichbar");
     logged=true; Thread.Sleep(200); VBVMR_IsParametersDirty();
     if(mode=="probe") { Console.WriteLine("READY:"+(Read(strip)>0.5?"1":"0")); return; }
     if(mode=="inspect") {
       var snapshot=new StringBuilder("{\"strips\":[");
       for(int i=0;i<3;i++) {
         if(i>0)snapshot.Append(",");
         var device=new StringBuilder(512);
         VBVMR_GetParameterStringA("Strip["+i+"].device.name",device);
         snapshot.Append("{\"index\":").Append(i).Append(",\"deviceBase64\":\"").Append(Convert.ToBase64String(Encoding.UTF8.GetBytes(device.ToString()))).Append("\"");
         foreach(string bus in new[]{"B1","A1","A2","A3"}) {
           float value; int result=VBVMR_GetParameterFloat("Strip["+i+"]."+bus,out value);
           snapshot.Append(",\"").Append(bus).Append("\":").Append(result==0?(value>0.5?"1":"0"):"null");
         }
         snapshot.Append("}");
       }
       snapshot.Append("]}");
       Console.WriteLine("STATE:"+snapshot);Console.WriteLine("READY:INSPECT");return;
     }
     Restore(journal);
     if(mode=="recover") { Console.WriteLine("RESTORED"); return; }
     if(strip<0 || strip>2) throw new Exception("Ungueltige Mikrofonspur");
     var label=new StringBuilder(512);
     if(VBVMR_GetParameterStringA("Strip["+strip+"].device.name",label)!=0 || label.Length==0) throw new Exception("Keine Hardware-Mikrofonspur ausgewaehlt");
     string name=label.ToString().ToLowerInvariant();
     if(name.Contains("cable") || name.Contains("voicemeeter") || name.Contains("virtual")) throw new Exception("Bitte die echte Mikrofonspur auswaehlen, nicht das Kabel");
     int cable=-1;
     for(int i=0;i<3;i++) { var device=new StringBuilder(512); if(VBVMR_GetParameterStringA("Strip["+i+"].device.name",device)==0 && device.ToString().ToLowerInvariant().Contains("cable output")) {cable=i;break;} }
     if(cable<0 || cable==strip) throw new Exception("CABLE Output muss als separate Hardware-Spur in VoiceMeeter eingerichtet sein");
     if(Read(cable)<0.5) throw new Exception("CABLE Output liegt nicht auf B1. Bitte den Kabelweg in VoiceMeeter pruefen; StreamPulse aendert ihn nicht automatisch");
     // Both the raw microphone and processed cable can reach headphones through
     // VoiceMeeter. Own-voice monitoring must have exactly one owner during this
     // explicitly enabled session; all routes are restored afterwards.
     var routes=new List<string>{"Strip["+strip+"].B1"};
     foreach(int input in new[]{strip,cable}) for(int bus=1;bus<=3;bus++) routes.Add("Strip["+input+"].A"+bus);
     var saved=new List<string>(); foreach(string route in routes) saved.Add(route+"="+(ReadParam(route)>0.5?"1":"0"));
     Directory.CreateDirectory(Path.GetDirectoryName(journal));
     File.WriteAllText(journal,string.Join("\n",saved));
     foreach(string route in routes) WriteParam(route,0);
     Console.WriteLine("READY"); Console.Out.Flush();
     while(true) {
       Task<string> line=Task.Run(()=>Console.ReadLine());
       if(!line.Wait(8000)) break;
       if(line.Result!="pulse") break;
       foreach(string route in routes) if(ReadParam(route)>0.5) throw new Exception("VoiceMeeter-Route waehrend der Sitzung geaendert: "+route+". Voice Changer wurde zur Vermeidung doppelter Stimmen beendet");
       if(Read(cable)<0.5) throw new Exception("CABLE Output erreicht B1 nicht mehr. Voice Changer beendet");
     }
   } catch(Exception error) { Console.WriteLine("ERROR:"+error.Message); }
   finally {
     if(logged) {
       try { if(mode!="probe" && mode!="inspect") {Restore(journal); Console.WriteLine("RESTORED");} }
       catch(Exception error) { Console.WriteLine("ERROR:Wiederherstellung fehlgeschlagen: "+error.Message); }
       VBVMR_Logout();
     }
   }
 }
}
'@
Add-Type -TypeDefinition ($source.Replace('__DLL__', $DllPath.Replace('\','\\')))
[StudioVoiceMeeter]::Run($JournalPath, $Strip, $Mode)
