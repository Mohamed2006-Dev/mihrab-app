'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const presets=[
 {id:'nabra',kind:'local',name:'Nabra',endpoint:''},
 {id:'ollama',kind:'local',name:'Ollama',endpoint:'http://127.0.0.1:11434/v1'},
 {id:'lmstudio',kind:'local',name:'LM Studio',endpoint:'http://127.0.0.1:1234/v1'},
 {id:'gguf',kind:'local',name:'GGUF',endpoint:''},
 {id:'local-custom',kind:'local',name:'OpenAI-compatible',endpoint:'http://127.0.0.1:8080/v1'},
 {id:'openai',kind:'external',name:'OpenAI',endpoint:'https://api.openai.com/v1'},
 {id:'openrouter',kind:'external',name:'OpenRouter',endpoint:'https://openrouter.ai/api/v1'},
 {id:'gemini',kind:'external',name:'Gemini',endpoint:'https://generativelanguage.googleapis.com/v1beta/openai'},
 {id:'groq',kind:'external',name:'Groq',endpoint:'https://api.groq.com/openai/v1'},
 {id:'deepseek',kind:'external',name:'DeepSeek',endpoint:'https://api.deepseek.com/v1'},
 {id:'custom',kind:'external',name:'OpenAI-compatible',endpoint:''},
];
function create({file,safeStorage,nabra,systemPath,defaultServer='',fetchImpl=fetch,gguf}){
 const memoryKeys=new Map(),memorySecret=crypto.randomBytes(32);let abort;
 const read=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return {selected:'nabra',profiles:{}};throw e;}};
 const preset=id=>{const p=presets.find(p=>p.id===id);if(!p)throw Error('UNKNOWN_PROVIDER');return p;};
 function seal(text,persistent){
  if(safeStorage.isEncryptionAvailable())return {type:'os',value:safeStorage.encryptString(text).toString('base64')};
  if(persistent)throw Error('ENCRYPTION_UNAVAILABLE');
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',memorySecret,iv),data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
  return {type:'memory',iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),value:data.toString('base64')};
 }
 function unseal(s){if(!s)return '';if(s.type==='os')return safeStorage.decryptString(Buffer.from(s.value,'base64'));const d=crypto.createDecipheriv('aes-256-gcm',memorySecret,Buffer.from(s.iv,'base64'));d.setAuthTag(Buffer.from(s.tag,'base64'));return Buffer.concat([d.update(Buffer.from(s.value,'base64')),d.final()]).toString('utf8');}
 function endpoint(value,p){
  let url;try{url=new URL(value);}catch{throw Error('INVALID_ENDPOINT');}
  if(url.username||url.password||url.search||url.hash)throw Error('INVALID_ENDPOINT');
  if(p.kind==='local'){if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||!['http:','https:'].includes(url.protocol))throw Error('LOCAL_ENDPOINT_REQUIRED');}
  else if(url.protocol!=='https:')throw Error('HTTPS_REQUIRED');
  return url.href.replace(/\/+$/,'').replace(/\/chat\/completions$/,'');
 }
 function candidate(input,allowEmptyModel=false,allowClearKey=false){
  if(!input||typeof input!=='object')throw Error('INVALID_SETTINGS');const p=preset(input.id),old=read().profiles[p.id]||{};
  if(p.id==='nabra')return {id:p.id};
  if(p.id==='gguf'){
   const modelPath=String(input.modelPath||''),serverPath=String(input.serverPath||defaultServer);
   if(!modelPath.toLowerCase().endsWith('.gguf')||!fs.existsSync(modelPath))throw Error('GGUF_FILE_REQUIRED');
   const handle=fs.openSync(modelPath,'r');const magic=Buffer.alloc(4);try{fs.readSync(handle,magic,0,4,0);}finally{fs.closeSync(handle);}if(magic.toString()!=='GGUF')throw Error('INVALID_GGUF');
   if(path.basename(serverPath).toLowerCase()!=='llama-server.exe'||!fs.existsSync(serverPath))throw Error('LLAMA_SERVER_REQUIRED');
   return {id:p.id,modelPath,serverPath};
  }
  const base=endpoint(String(input.endpoint||p.endpoint),p),model=String(input.model||'').trim();if((!model&&!allowEmptyModel)||model.length>200)throw Error('MODEL_REQUIRED');
  const storage=input.keyStorage||'session';if(!['session','persistent'].includes(storage))throw Error('INVALID_KEY_STORAGE');
  let key='';const provided=typeof input.apiKey==='string'?input.apiKey:'';
  if(provided.length>8192)throw Error('INVALID_API_KEY');
  if(!input.clearKey){
   if(provided)key=provided;
   else{const saved=memoryKeys.get(p.id)||old.credential;if(saved){if(old.endpoint&&new URL(old.endpoint).origin!==new URL(base).origin)throw Error('REENTER_KEY_FOR_NEW_HOST');key=unseal(saved);}}
  }
  if(p.kind==='external'&&!key&&!(allowClearKey&&input.clearKey))throw Error('API_KEY_REQUIRED');
  return {id:p.id,endpoint:base,model,keyStorage:storage,key};
 }
 function hint(saved){if(!saved)return '';const k=unseal(saved);return k.length>8?k.slice(0,3)+'••••••••'+k.slice(-3):k.slice(0,1)+'••••••••••••'+k.slice(-1);}
 function clearStoredKey(input){const id=preset(input?.id).id,d=read();if(d.profiles[id])delete d.profiles[id].credential;if(input.skipConfirmation===true)d.skipKeyChangeConfirmation=true;fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(d,null,2),{mode:0o600});fs.renameSync(temp,file);memoryKeys.delete(id);cancel();return get();}
 function get(){const d=read();return {selected:d.selected,skipKeyChangeConfirmation:!!d.skipKeyChangeConfirmation,presets,profiles:Object.fromEntries(presets.map(p=>{const r=d.profiles[p.id]||{};return [p.id,{endpoint:r.endpoint||p.endpoint,model:r.model||'',keyStorage:r.keyStorage||'session',hasKey:!!(memoryKeys.get(p.id)||r.credential),keyHint:hint(memoryKeys.get(p.id)||r.credential),modelPath:r.modelPath||'',serverPath:r.serverPath||defaultServer}]}))};}
 function save(input){const c=candidate(input,false,true),d=read(),row={...c};delete row.key;
  if(c.key){const encrypted=seal(c.key,c.keyStorage==='persistent');if(c.keyStorage==='persistent'){row.credential=encrypted;memoryKeys.delete(c.id);}else memoryKeys.set(c.id,encrypted);}else memoryKeys.delete(c.id);
  d.profiles[c.id]=row;d.selected=c.id;cancel();fs.mkdirSync(path.dirname(file),{recursive:true});const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(d,null,2),{mode:0o600});fs.renameSync(temp,file);return get();
 }
 function active(){const d=read();const row=d.profiles[d.selected]||{};return candidate({id:d.selected,...row});}
 function cancel(){abort?.abort();abort=null;nabra.cancel();gguf?.stop();}
 async function request(url,options={}){
  const controller=options.signal?null:new AbortController();const timer=controller?setTimeout(()=>controller.abort(),120000):null;
  try{const r=await fetchImpl(url,{...options,redirect:'error',signal:options.signal||controller.signal});
   // keep the provider's error body (no request data) so failures can be diagnosed and some recovered
   if(!r.ok){const error=Error('PROVIDER_HTTP_'+r.status);try{error.body=(await r.text()).slice(0,4000);}catch{}throw error;}
   return await r.json();}
  finally{if(timer)clearTimeout(timer);}
 }
 async function models(c){const p=preset(c.id);if(c.id==='nabra'){if(!nabra.status().available)throw Error('MODEL_NOT_CONFIGURED');return ['Nabra'];}
  if(c.id==='gguf'){await gguf.start(c);return ['mihrab-local'];}
  const headers={};if(c.key)headers.Authorization='Bearer '+c.key;
  const r=await request(c.endpoint+'/models',{headers});if(!Array.isArray(r.data))throw Error('INVALID_MODELS_RESPONSE');return r.data.map(r=>String(r.id)).map(id=>p.id==='gemini'?id.replace(/^models\//,''):id);
 }
 async function test(input){const c=candidate(input,true),ids=await models(c);const model=c.model||ids[0];const found=!c.model||ids.includes(c.model);if(c.id!=='nabra'&&model&&found){let base=c.endpoint,key=c.key;if(c.id==='gguf'){const r=await gguf.start(c);base=r.endpoint;key=r.key;}const headers={'Content-Type':'application/json'};if(key)headers.Authorization='Bearer '+key;const r=await request(base+'/chat/completions',{method:'POST',headers,body:JSON.stringify({model,messages:[{role:'user',content:'Reply with OK only.'}],stream:false,...generationOptions(c.id,128)})});if(!r.choices?.[0]?.message?.content?.trim())throw Error('EMPTY_PROVIDER_RESPONSE');}return {connected:true,modelFound:found,models:ids.slice(0,500)};}
 // gpt-oss spends most output tokens on hidden reasoning: ask for low effort (supported by Groq/OpenAI for these models only)
 function generationOptions(id,limit=2048,model=''){return {...(id==='openai'?{max_completion_tokens:limit}:{max_tokens:limit}),...(id==='deepseek'?{thinking:{type:'disabled'}}:{}),...(/gpt-oss/i.test(model)?{reasoning_effort:'low'}:{})};}
 function status(){const d=read(),p=preset(d.selected);if(p.id==='nabra')return {...nabra.status(),providerId:'nabra',providerLabel:'Nabra',model:'Qwen3.5-2B'};const r=d.profiles[p.id];return {available:!!r&&(p.kind!=='external'||!!(memoryKeys.get(p.id)||r.credential)),diagnosticMode:false,providerId:p.id,providerLabel:p.name,model:r?.model||path.basename(r?.modelPath||''),external:p.kind==='external'};}
 // External / unbundled models: a compact prompt. The Wird, the editor, the language reference and app facts are
 // fetched through tools only when needed; no live context or app policy is inlined in every request.
 function prompt(payload,c){
  // propose_recitation_plan is left out: weak models turned every code request into "memorization or review?"
  const tools=require('./ui/assistant-tools.js')({}).list().filter(t=>!['get_privacy_links','get_app_links','propose_recitation_plan'].includes(t.name))
    .map(t=>t.name+'('+Object.keys(t.parameters||{}).join(',')+')').join('; ');
  const base=fs.readFileSync(path.join(path.dirname(systemPath),'nabra-external-system.txt'),'utf8').trim();
  const system=base+'\nTools: '+tools+'\nApp interface language (only if the user\'s language is unclear): '+payload.language;
  const runtimeContext={assistantName:'Nabra',providerId:c.id,model:c.model||'mihrab-local',executionMode:'external',policyVersion:'mihrab-external-lean-v1',
    systemPromptSha256:crypto.createHash('sha256').update(system).digest('hex')};
  return {messages:[{role:'system',content:system},...payload.messages],runtimeContext};
 }
 // The first balanced JSON object in a reply (providers may wrap it in prose, tags or fences).
 function extractJson(raw){
  const text=raw.trim().replace(/^```(?:json)?\s*\n?/i,'').replace(/\s*```$/,'');
  try{return JSON.parse(text);}catch{}
  const start=text.indexOf('{');if(start<0)return null;
  let depth=0,inString=false,escaped=false;
  for(let i=start;i<text.length;i++){const ch=text[i];
   if(inString){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')inString=false;continue;}
   if(ch==='"')inString=true;else if(ch==='{')depth++;else if(ch==='}'&&--depth===0){try{return JSON.parse(text.slice(start,i+1));}catch{return null;}}}
  return null;
 }
 async function chat(payload){
  if(!payload||!Array.isArray(payload.messages)||!payload.messages.length||payload.messages.length>40||JSON.stringify(payload).length>512000)throw Error('INVALID_REQUEST');
  if(payload.messages.some(m=>!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>16000))throw Error('INVALID_MESSAGE');
  const d=read();if(d.selected==='nabra'){
   const contract=require('./assistant-runtime-policy.cjs').build({providerId:'nabra',model:'Qwen3.5-2B',external:false,baseSystem:fs.readFileSync(systemPath,'utf8')});
   const result=await nabra.chat({...payload,systemPrompt:contract.system});
   return {...result,providerId:'nabra',model:'Qwen3.5-2B',runtimeContext:contract.runtimeContext};
  }
  const c=active();nabra.cancel();let base=c.endpoint,key=c.key,model=c.model;
  if(c.id==='gguf'){const runtime=await gguf.start(c);base=runtime.endpoint;key=runtime.key;model='mihrab-local';}
  const prepared=prompt(payload,c);const controller=new AbortController();abort=controller;const timer=setTimeout(()=>controller.abort(),180000),started=Date.now();
  try{
   const headers={'Content-Type':'application/json'};if(key)headers.Authorization='Bearer '+key;
   let r;
   try{r=await request(base+'/chat/completions',{method:'POST',headers,signal:controller.signal,body:JSON.stringify({model,messages:prepared.messages,stream:false,...generationOptions(c.id,2048,model)})});}
   catch(error){
    // Groq + gpt-oss: the model tried its native tool-call format; the attempted call is in failed_generation -> recover it
    let body=null;try{body=JSON.parse(error.body||'');}catch{}
    const failed=body?.error?.code==='tool_use_failed'&&typeof body.error.failed_generation==='string'?body.error.failed_generation:null;
    if(!failed){if(error.body)error.message+=':'+String(body?.error?.code||body?.error?.type||'').replace(/[^a-z0-9_]/gi,'').slice(0,40);throw error;}
    r={choices:[{message:{content:failed}}],usage:null,recoveredFrom:'tool_use_failed'};
   }
   const content=r.choices?.[0]?.message?.content;const raw=typeof content==='string'?content:Array.isArray(content)?content.map(v=>v.text||'').join(''):null;if(!raw?.trim())throw Error(r.choices?.[0]?.finish_reason==='length'?'PROVIDER_OUTPUT_LIMIT':'INVALID_PROVIDER_RESPONSE');
   let answer=extractJson(raw);if(!answer)answer={action:'reply',message:raw};
   if(!answer||typeof answer!=='object'||Array.isArray(answer))answer={action:'reply',message:raw};
   // Accept a provider's command alias without rewriting the original response.
   if(!answer.action&&['compile','repair','reply','clarify','offer_alternative','tool_call'].includes(answer.command))answer={...answer,action:answer.command};
   if(!answer.action&&(answer.tool||answer.name||answer.function))answer={...answer,action:'tool_call'};
   // native call shape {"name":..,"arguments":..} or {"recipient_name":"functions.x",...}
   if(!answer.action&&typeof answer.recipient_name==='string')answer={action:'tool_call',name:answer.recipient_name.replace(/^functions\./,''),arguments:answer.parameters||answer.arguments||{}};
   return {answer,runtimeContext:prepared.runtimeContext,rawResponse:raw,seconds:(Date.now()-started)/1000,providerId:c.id,model,contextUsage:{usage:r.usage||null,recoveredFrom:r.recoveredFrom||null,historyMessagesReceived:payload.messages.length}};
  }catch(error){if(error.name==='AbortError')throw Error('CANCELLED');if(/^PROVIDER_|INVALID_/.test(error.message))throw error;throw Error('PROVIDER_CONNECTION_FAILED');}
  finally{clearTimeout(timer);if(abort===controller)abort=null;}
 }
 return {get,save,test,status,chat,cancel,clearStoredKey};
}
module.exports={create,presets};
