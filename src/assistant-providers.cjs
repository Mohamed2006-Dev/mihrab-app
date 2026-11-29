'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{trustOf}=require('./assistant-trust.cjs');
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
// output contract of the on-device model (nabra-eval/small-model): one action, tools named as in its training data
const SMALL_SCHEMA={type:'object',properties:{action:{type:'string',enum:['rewrite','clarify','explain','repair','reply','refuse','tool_call']},text:{type:'string'},code:{type:'string'},
 tool:{type:'string',enum:['','read_editor','read_wird','tajweed','prayer_times','app_guide']},args:{type:'object'}},required:['action','text']};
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
 async function models(c){const p=preset(c.id);if(c.id==='nabra'){const small=smallNabra();if(!small)throw Error('MODEL_NOT_CONFIGURED');await gguf.start(small);return [path.basename(small.modelPath)];}
  if(c.id==='gguf'){await gguf.start(c);return ['mihrab-local'];}
  const headers={};if(c.key)headers.Authorization='Bearer '+c.key;
  const r=await request(c.endpoint+'/models',{headers});if(!Array.isArray(r.data))throw Error('INVALID_MODELS_RESPONSE');return r.data.map(r=>String(r.id)).map(id=>p.id==='gemini'?id.replace(/^models\//,''):id);
 }
 async function test(input){const c=candidate(input,true),ids=await models(c);const model=c.model||ids[0];const found=!c.model||ids.includes(c.model);if(c.id!=='nabra'&&model&&found){let base=c.endpoint,key=c.key;if(c.id==='gguf'){const r=await gguf.start(c);base=r.endpoint;key=r.key;}const headers={'Content-Type':'application/json'};if(key)headers.Authorization='Bearer '+key;const r=await request(base+'/chat/completions',{method:'POST',headers,body:JSON.stringify({model,messages:[{role:'user',content:'Reply with OK only.'}],stream:false,...generationOptions(c.id,128)})});if(!r.choices?.[0]?.message?.content?.trim())throw Error('EMPTY_PROVIDER_RESPONSE');}return {connected:true,modelFound:found,models:ids.slice(0,500)};}
 // gpt-oss spends most output tokens on hidden reasoning: ask for low effort (supported by Groq/OpenAI for these models only)
 function generationOptions(id,limit=2048,model=''){return {...(id==='openai'?{max_completion_tokens:limit}:{max_tokens:limit}),...(id==='deepseek'?{thinking:{type:'disabled'}}:{}),...(id==='openrouter'?{usage:{include:true}}:{}),...(/gpt-oss/i.test(model)?{reasoning_effort:'low'}:{})};}
 // Nabra 0.8B (nabra-eval/small-model): newest nabra-rN-q4_k_m.gguf next to the repository + the llama-server built for it.
 // Development layout only; a packaged build will ship its own paths.
 function smallNabra(){
  try{const root=path.join(path.dirname(systemPath),'..','..'),dir=path.join(root,'nabra-eval','small-model','gguf'),serverPath=path.join(root,'nabra-eval','llama.cpp','build','bin','llama-server.exe');
   const rank=f=>Number((f.match(/^nabra-r(\d+)-/i)||[])[1]||0);
   const file=fs.readdirSync(dir).filter(f=>/^nabra-r\d+-q4_k_m\.gguf$/i.test(f)).sort((a,b)=>rank(b)-rank(a))[0];
   return file&&fs.existsSync(serverPath)?{id:'gguf',modelPath:path.join(dir,file),serverPath}:null;}catch{return null;}
 }
 // the short prompt it was trained with, one JSON object enforced by the server's grammar, no thinking, greedy;
 // the renderer sends one turn (plus tool results) and runs the tools itself
 async function smallChat(c,payload){
  const system=fs.readFileSync(path.join(path.dirname(systemPath),'nabra-small-system.txt'),'utf8').trim(),model=path.basename(c.modelPath);
  const controller=new AbortController();abort=controller;const timer=setTimeout(()=>controller.abort(),120000),started=Date.now();
  try{
   const r=await request(c.endpoint+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.key},signal:controller.signal,body:JSON.stringify({model:'mihrab-local',
    messages:[{role:'system',content:system},...payload.messages],stream:false,temperature:0,max_tokens:400,chat_template_kwargs:{enable_thinking:false},
    response_format:{type:'json_schema',json_schema:{name:'nabra',schema:SMALL_SCHEMA}}})});
   const raw=String(r.choices?.[0]?.message?.content||''),answer=extractJson(raw);
   return {answer,rawResponse:raw,raw,formatError:answer&&typeof answer==='object'?undefined:'INVALID_JSON',seconds:(Date.now()-started)/1000,providerId:'nabra',model,
    runtimeContext:{assistantName:'Nabra',providerId:'nabra',model,executionMode:'nabra-small',systemPromptSha256:crypto.createHash('sha256').update(system).digest('hex')}};
  }finally{clearTimeout(timer);if(abort===controller)abort=null;}
 }
 function status(){const d=read(),p=preset(d.selected);const small=p.id==='nabra'?smallNabra():null;
  if(small)return {available:true,loaded:false,busy:false,diagnosticMode:false,providerId:'nabra',providerLabel:'Nabra',model:path.basename(small.modelPath),protocol:'nabra-small',kind:'local',trust:'local-trained'};
  if(p.id==='gguf'&&/^nabra-/i.test(path.basename(d.profiles.gguf?.modelPath||'')))return {available:true,diagnosticMode:false,providerId:'gguf',providerLabel:'GGUF',model:path.basename(d.profiles.gguf.modelPath),protocol:'nabra-small',kind:'local',trust:'local-trained'};
  if(p.id==='nabra')return {available:false,loaded:false,busy:false,diagnosticMode:false,providerId:'nabra',providerLabel:'Nabra',model:'Nabra 0.8B (not found)',kind:'local',trust:'local-trained'};/* 2B runtime disabled */const r=d.profiles[p.id];return {available:!!r&&(p.kind!=='external'||!!(memoryKeys.get(p.id)||r.credential)),diagnosticMode:false,providerId:p.id,providerLabel:p.name,model:r?.model||path.basename(r?.modelPath||''),external:p.kind==='external',kind:p.kind,trust:trustOf(p.id,r?.model||'',r?.endpoint||p.endpoint)};}
 // External / unbundled models: a compact prompt. The Wird, the editor, the language reference and app facts are
 // fetched through tools only when needed; no live context or app policy is inlined in every request.
 function prompt(payload,c){
  // propose_recitation_plan is left out: weak models turned every code request into "memorization or review?"
  const tools=require('./ui/assistant-tools.js')({}).list().filter(t=>!['get_privacy_links','get_app_links','propose_recitation_plan'].includes(t.name))
    .map(t=>t.name+'('+Object.keys(t.parameters||{}).join(',')+')').join('; ');
  const base=fs.readFileSync(path.join(path.dirname(systemPath),'nabra-external-system.txt'),'utf8').trim();
  // restricted models (assistant-trust.cjs) may not explain from their own knowledge
  // trusted models may explain freely, still inside the hard rules above (no religious content, tajweed only from the
  // engine, code only through the parser): the "short" length rule no longer applies to discussions
  const trust=trustOf(c.id,c.model,c.endpoint),strict=trust==='trusted'?'\nTRUSTED MODEL: you may express yourself freely and in depth. When the user discusses, asks why, compares (each vs all, reply vs between…), disagrees or wants to understand, give a complete explanation with reasons and small valid examples, as long as it needs to be. Stay short for greetings, plain code requests and questions outside the app (2-3 sentences, no code). TAJWEED PROTOCOL (every tajweed question, including comparisons and follow-ups): (1) BEFORE writing anything about tajweed, call lookup_tajweed for exactly the scope of the question: each rule it names ("madd tabii" and "madd badal" = two calls, one per turn), the quoted word or phrase, or the surah:ayah. (2) Wait for the results; never answer from memory, even partly, even if you are sure. (3) Then explain by REPHRASING the engine definitions more clearly without changing their meaning: what each rule is, its letters and length exactly as returned, and for a comparison the difference between the two returned definitions. (4) Use ONLY the examples the engine returned (its words and positions); never search for or invent another example of the same pattern. (5) If the engine returns nothing for a part, say so for that part instead of filling it in. (6) Questions about a WHOLE family (how many types of madd, which kinds of idgham, all noon/meem rules, "are there more?") need the family query, not single names: call lookup_tajweed with the family (e.g. "أنواع المدود", "أحكام النون الساكنة والتنوين", "أحكام الميم الساكنة"); it returns the complete list of that family in the engine. Then fetch any member you explain in detail. Never say a list is complete unless it came from a family query. (7) COUNTS (harakat): read them from the "length" field of each returned rule: a number = that many counts (2), "4|5" = 4 or 5, "2|4|6" = 2, 4 or 6 by the reading; null = the rule has no length (not a madd or timing rule): say so, never estimate one. Never say you cannot explain. The hard rules above still apply.':trust==='restricted'?'\nRESTRICTED MODE: state only facts returned by the tools in this conversation. Never explain tajweed, Quran, app features or language rules from your own knowledge: call the tool, and if it has no answer say you do not know. Never guess numbers, names or rules.':'';
  const system=base+'\nTools: '+tools+'\nApp interface language (only if the user\'s language is unclear): '+payload.language+strict;
  const runtimeContext={assistantName:'Nabra',providerId:c.id,model:c.model||'mihrab-local',executionMode:'external',policyVersion:'mihrab-external-lean-v1',trust,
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
   if(ch==='"')inString=true;else if(ch==='{')depth++;else if(ch==='}'&&--depth===0){try{return JSON.parse(text.slice(start,i+1));}catch{try{return JSON.parse(text.slice(start,i+1).replace(/\u(?![0-9a-fA-F]{4})/g,'').replace(/,\s*([}\]])/g,'$1'));}catch{return null;}}}}
  return null;
 }
 async function chat(payload){
  if(!payload||!Array.isArray(payload.messages)||!payload.messages.length||payload.messages.length>40||JSON.stringify(payload).length>512000)throw Error('INVALID_REQUEST');
  if(payload.messages.some(m=>!['user','assistant'].includes(m.role)||typeof m.content!=='string'||m.content.length>16000))throw Error('INVALID_MESSAGE');
  const d=read(),small=d.selected==='nabra'?smallNabra():null;
  if(small){   // built-in Nabra = the on-device 0.8B model when it is present (the 2B runtime below is the fallback)
   nabra.cancel();const runtime=await gguf.start(small);
   return smallChat({...small,endpoint:runtime.endpoint,key:runtime.key},payload);
  }
  // the 2B runtime (nabra-runtime.py) is disabled for now: built-in Nabra is the 0.8B model only
  if(d.selected==='nabra'){nabra.cancel();throw Error('MODEL_NOT_CONFIGURED');}
  const c=active();nabra.cancel();let base=c.endpoint,key=c.key,model=c.model;
  if(c.id==='gguf'){const runtime=await gguf.start(c);base=runtime.endpoint;key=runtime.key;model='mihrab-local';}
  // Nabra 0.8B (fine-tuned): the short prompt it was trained with, one JSON object enforced by the server's grammar,
  // no thinking, greedy. The renderer sends one turn (plus tool results) and runs the tools itself.
  if(c.id==='gguf'&&payload.protocol==='nabra-small')return smallChat({...c,endpoint:base,key},payload);
  const prepared=prompt(payload,c);const controller=new AbortController();abort=controller;const timer=setTimeout(()=>controller.abort(),180000),started=Date.now();
  try{
   const headers={'Content-Type':'application/json'};if(key)headers.Authorization='Bearer '+key;
   let r;
   try{r=await request(base+'/chat/completions',{method:'POST',headers,signal:controller.signal,body:JSON.stringify({model,messages:prepared.messages,stream:false,...generationOptions(c.id,Math.max(64,Math.min(2048,Number(payload.maxTokens)||2048)),model)})});}
   catch(error){
    // Groq + gpt-oss: the model tried its native tool-call format; the attempted call is in failed_generation -> recover it
    let body=null;try{body=JSON.parse(error.body||'');}catch{}
    const failed=body?.error?.code==='tool_use_failed'&&typeof body.error.failed_generation==='string'?body.error.failed_generation:null;
    if(!failed){if(error.body)error.message+=':'+String(body?.error?.code||body?.error?.type||'').replace(/[^a-z0-9_]/gi,'').slice(0,40);throw error;}
    r={choices:[{message:{content:failed}}],usage:null,recoveredFrom:'tool_use_failed'};
   }
    const msg = r.choices?.[0]?.message;
    const content = msg?.content;
    let raw = typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map(v => v.text || '').join('')
        : null;
    // Native tool calling (Gemini, OpenAI…): the call is in message.tool_calls and content is empty.
    // Turn the first call into our own JSON contract instead of treating the reply as empty.
    const call = Array.isArray(msg?.tool_calls) ? msg.tool_calls.find(t => t?.function?.name) : null;
    if (!raw?.trim() && call) {
      let args = call.function.arguments ?? {};
      if (typeof args === 'string') { try { args = JSON.parse(args || '{}'); } catch { args = {}; } }
      raw = JSON.stringify({ action: 'tool_call', name: call.function.name, arguments: args && typeof args === 'object' && !Array.isArray(args) ? args : {} });
    }

    if (!raw?.trim()) {
      console.error('[nabra:chat] Empty content in provider response:', JSON.stringify(r, null, 2));
      throw Error(r.choices?.[0]?.finish_reason === 'length' ? 'PROVIDER_OUTPUT_LIMIT' : 'INVALID_PROVIDER_RESPONSE');
    }
   let answer=extractJson(raw);if(!answer)answer={action:'reply',message:raw};
   // a JSON fragment quoted inside a prose reply (e.g. `{}` while explaining blocks) is not the reply: keep the text
   const CONTRACT=['action','command','tool','name','function','recipient_name','message','code'];
   if(answer&&typeof answer==='object'&&!Array.isArray(answer)&&!CONTRACT.some(k=>k in answer))answer={action:'reply',message:raw};
   if(!answer||typeof answer!=='object'||Array.isArray(answer))answer={action:'reply',message:raw};
   // Accept a provider's command alias without rewriting the original response.
   if(!answer.action&&['compile','repair','reply','clarify','offer_alternative','tool_call'].includes(answer.command))answer={...answer,action:answer.command};
   if(!answer.action&&(answer.tool||answer.name||answer.function))answer={...answer,action:'tool_call'};
   // native call shape {"name":..,"arguments":..} or {"recipient_name":"functions.x",...}
   if(!answer.action&&typeof answer.recipient_name==='string')answer={action:'tool_call',name:answer.recipient_name.replace(/^functions\./,''),arguments:answer.parameters||answer.arguments||{}};
   return {answer,runtimeContext:prepared.runtimeContext,rawResponse:raw,seconds:(Date.now()-started)/1000,providerId:c.id,model,contextUsage:{usage:r.usage||null,recoveredFrom:r.recoveredFrom||null,historyMessagesReceived:payload.messages.length}};
  }catch(error){if(error.name==='AbortError')throw Error('CANCELLED');if(error.code==='NETWORK_DISABLED'||error.message==='NETWORK_DISABLED')throw Error('NETWORK_DISABLED');if(/^PROVIDER_|INVALID_/.test(error.message))throw error;throw Error('PROVIDER_CONNECTION_FAILED');}
  finally{clearTimeout(timer);if(abort===controller)abort=null;}
 }
 return {get,save,test,status,chat,cancel,clearStoredKey};
}
module.exports={create,presets};
