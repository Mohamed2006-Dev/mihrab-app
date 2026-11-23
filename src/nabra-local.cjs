'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),readline=require('node:readline');
function create({configPath,runtime}){
 let child,pending,id=0,idle,diagnostic='';
 function config(){return JSON.parse(fs.readFileSync(configPath,'utf8').replace(/^\uFEFF/,''));}
 function status(){try{const c=config();return {available:[c.python,c.model,c.adapter].every(p=>typeof p==='string'&&fs.existsSync(p)),loaded:!!child,busy:!!pending,diagnosticMode:!!c.rawDebugMode};}catch{return {available:false,loaded:false,busy:false};}}
 function cancel(){clearTimeout(idle);const old=child;child=null;old?.kill();if(pending){clearTimeout(pending.timer);pending.reject(new Error('CANCELLED'));pending=null;}}
 function start(){
  const c=config();const process=spawn(c.python,['-u',runtime,configPath],{windowsHide:true,cwd:path.dirname(runtime),stdio:['pipe','pipe','pipe'],env:{...processEnv(),HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'}});
  child=process;
  process.stderr.on('data',data=>{diagnostic=(diagnostic+data.toString()).slice(-6000);});
  process.on('error',error=>{if(child===process){cancel();}});
  process.on('exit',()=>{if(child===process){child=null;if(pending){clearTimeout(pending.timer);pending.reject(new Error('RUNTIME_EXITED'));pending=null;}}});
  readline.createInterface({input:process.stdout}).on('line',line=>{
   let result;try{result=JSON.parse(line);}catch{return;}
   if(!pending||result.id!==pending.id||child!==process)return;
   const job=pending;pending=null;clearTimeout(job.timer);
   result.ok?job.resolve({answer:result.answer,seconds:result.seconds,formatError:result.formatError,raw:result.raw,rawResponse:result.rawResponse,contextUsage:result.contextUsage}):job.reject(new Error(result.error||'INFERENCE_FAILED'));
   idle=setTimeout(cancel,120000);idle.unref();
  });
 }
 function processEnv(){return {...process.env,PYTHONIOENCODING:'utf-8'};}
 async function chat(payload){
  if(!payload||!Array.isArray(payload.messages)||payload.messages.length<1||payload.messages.length>40||JSON.stringify(payload).length>512000)throw new Error('INVALID_REQUEST');
  for(const m of payload.messages)if(!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>16000)throw new Error('INVALID_MESSAGE');
  if(!['ar','en','fr','tr','ur','bn','id'].includes(payload.language))throw new Error('INVALID_LANGUAGE');
  if(pending)throw new Error('BUSY');
  if(!status().available)throw new Error('MODEL_NOT_CONFIGURED');
  clearTimeout(idle);if(!child)start();
  return new Promise((resolve,reject)=>{
   const key=++id;pending={id:key,resolve,reject,timer:setTimeout(()=>{cancel();},240000)};
   child.stdin.write(JSON.stringify({id:key,messages:payload.messages,scope:payload.scope||null,systemPrompt:payload.systemPrompt,language:payload.language,diagnosticMode:!!config().rawDebugMode})+'\n',error=>{if(error)cancel();});
  });
 }
 return {status,chat,cancel,getDiagnostic:()=>diagnostic};
}
module.exports={create};
