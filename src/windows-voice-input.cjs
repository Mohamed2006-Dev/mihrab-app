const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {execFile}=require('node:child_process');
function status(){
  const version=os.release().split('.').map(Number);
  return {available:process.platform==='win32'&&version[0]>=10&&version[2]>=16299,mode:'system-dictation'};
}
let pending;
function start(){
  if(!status().available)return Promise.reject(new Error('System dictation unavailable'));
  if(pending)return pending;
  const command=fs.readFileSync(path.join(__dirname,'windows-voice-input.ps1'),'utf8');
  pending=new Promise((resolve,reject)=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',command],{windowsHide:true,timeout:10000,maxBuffer:65536},error=>error?reject(error):resolve({mode:'system-dictation'}))).finally(()=>pending=null);
  return pending;
}
module.exports={status,start};
