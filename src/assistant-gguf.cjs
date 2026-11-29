'use strict';
const {spawn}=require('node:child_process'),net=require('node:net'),crypto=require('node:crypto'),path=require('node:path');
function create(){let child,state,opening,generation=0,idle;
 function stop(){generation++;clearTimeout(idle);child?.kill();child=null;state=null;opening=null;}
 function touch(){clearTimeout(idle);idle=setTimeout(stop,180000);idle.unref();}
 async function start(config){
  if(state?.modelPath===config.modelPath&&state.ready){touch();return state;}
  if(opening&&state?.modelPath===config.modelPath)return opening;
  stop();const current=++generation;
  state={modelPath:config.modelPath,ready:false,key:crypto.randomBytes(24).toString('hex')};
  opening=(async()=>{
   const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.on('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
   if(current!==generation)throw Error('CANCELLED');
   const active=state;active.endpoint='http://127.0.0.1:'+port+'/v1';
   child=spawn(config.serverPath,['-m',config.modelPath,'--alias','mihrab-local','--host','127.0.0.1','--port',String(port),'-c','4096','-np','1','-ngl','99','--jinja'],{windowsHide:true,cwd:path.dirname(config.serverPath),stdio:'ignore',env:{...process.env,LLAMA_API_KEY:active.key}});
   let failure;child.on('error',()=>{failure=true});const proc=child;
   const deadline=Date.now()+180000;
   while(Date.now()<deadline){
    if(current!==generation)throw Error('CANCELLED');
    if(failure||proc.exitCode!==null)throw Error('GGUF_SERVER_FAILED');
    try{const r=await fetch('http://127.0.0.1:'+port+'/health',{headers:{Authorization:'Bearer '+active.key},signal:AbortSignal.timeout(2000),redirect:'error'});if(r.ok){active.ready=true;touch();return active;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,400));
   }
   throw Error('GGUF_LOAD_TIMEOUT');
  })();
  try{return await opening;}catch(error){if(current===generation)stop();throw error;}
 }
 return {start,stop};
}
module.exports={create};
