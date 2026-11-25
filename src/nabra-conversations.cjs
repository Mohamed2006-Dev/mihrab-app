'use strict';
// Personal diagnostics: disk only, fixed local directory, no dialog/network/sync API.
const fs=require('node:fs/promises'),path=require('node:path');
function create(directory){
 const queues=new Map();
 async function write(payload){
  const {id,messages,createdAt}=payload||{};
  if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))throw Error('INVALID_CONVERSATION_ID');
  if(!Array.isArray(messages)||!messages.length||messages.length>10000||JSON.stringify(payload).length>20000000)throw Error('INVALID_CONVERSATION');
  const rows=messages.map(m=>{
   if(!m||!['user','assistant','error'].includes(m.role)||typeof m.content!=='string'||!m.content.trim()||m.content.length>100000||!Number.isFinite(Date.parse(m.timestamp)))throw Error('INVALID_MESSAGE');
   return {role:m.role,content:m.content,timestamp:m.timestamp};
  });
  if(!Number.isFinite(Date.parse(createdAt)))throw Error('INVALID_DATE');
  const events=payload.events||[];
  if(!Array.isArray(events)||events.length>30000)throw Error('INVALID_EVENTS');
  const diagnostics=events.map(e=>{
   // any well-formed event kind (deterministic_reply, reply_failed, …): one new kind must not block the whole export
   if(!e||typeof e.kind!=='string'||!/^[a-z][a-z0-9_]{0,47}$/.test(e.kind)||!Number.isFinite(Date.parse(e.timestamp)))throw Error('INVALID_EVENT');
   return {kind:e.kind,data:e.data,timestamp:e.timestamp};
  });

  await fs.mkdir(directory,{recursive:true});
  const file=path.join(directory,'Nabra-'+id+'.json');
  let previous;
  try{
   const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw Error('INVALID_EXPORT_TARGET');
   previous=JSON.parse(await fs.readFile(file,'utf8'));
   if(previous.conversationId!==id||(previous.messages.length>rows.length||(previous.diagnostics?.length||0)>diagnostics.length))throw Error('STALE_CONVERSATION');
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const providers=[];
  for(const e of diagnostics){const d=e.data;if(e.kind!=='model_response'||typeof d?.model!=='string'||typeof d?.providerId!=='string')continue;const model=d.model.slice(0,200),providerId=d.providerId.slice(0,80);if(!providers.some(p=>p.model===model&&p.providerId===providerId))providers.push({providerId,model,executionMode:d.runtimeContext?.executionMode||(['nabra','ollama','lmstudio','gguf','local-custom'].includes(providerId)?'local':'external')});}
  // Keep per-response provenance in diagnostics; a conversation can switch backends.
  const doc={format:'nabra-conversation-v1',conversationId:id,assistantName:'Nabra',model:providers.length===1?providers[0].model:providers.length>1?'multiple':'unknown',providers,createdAt:previous?.createdAt||createdAt,updatedAt:new Date().toISOString(),messages:rows,diagnostics};
  const temp=file+'.tmp';
  try{await fs.writeFile(temp,JSON.stringify(doc,null,2)+'\n',{encoding:'utf8',mode:0o600});await fs.rename(temp,file);}
  catch(error){await fs.unlink(temp).catch(()=>{});throw error;}
  return {saved:true,updated:!!previous,path:file,messageCount:rows.length};
 }
 function save(payload){
  const id=payload?.id;
  const next=(queues.get(id)||Promise.resolve()).catch(()=>{}).then(()=>write(payload));
  queues.set(id,next);next.finally(()=>{if(queues.get(id)===next)queues.delete(id);}).catch(()=>{});
  return next;
 }
 return {save};
}
module.exports={create};
