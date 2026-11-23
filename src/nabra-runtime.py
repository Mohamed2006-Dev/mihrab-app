"""Offline, lazy-loaded CUDA inference. JSON-lines over private parent/child pipes."""
import os,sys,json,time,traceback
from nabra_context import describe
os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',TOKENIZERS_PARALLELISM='false')
os.environ.pop('SSLKEYLOGFILE',None)
sys.stdout.reconfigure(encoding='utf-8');sys.stdin.reconfigure(encoding='utf-8');sys.stderr.reconfigure(encoding='utf-8')
from pathlib import Path
CONFIG=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))
model=tokenizer=torch=None
def send(value):print(json.dumps(value,ensure_ascii=False),flush=True)
def load():
    global model,tokenizer,torch
    if model is not None:return
    import torch as t
    torch=t
    if not torch.cuda.is_available():raise RuntimeError('CUDA_UNAVAILABLE')
    from transformers import AutoTokenizer,AutoModelForImageTextToText,BitsAndBytesConfig
    from peft import PeftModel
    # Installed Windows Triton/FLA kernels; no downloads or external API calls.
    from nabra_kernels import enable
    enable()
    tokenizer=AutoTokenizer.from_pretrained(CONFIG['adapter'],local_files_only=True,trust_remote_code=False)
    tokenizer.pad_token=tokenizer.eos_token
    torch.backends.cuda.matmul.allow_tf32=True
    base=AutoModelForImageTextToText.from_pretrained(CONFIG['model'],local_files_only=True,trust_remote_code=False,
        device_map={'':0},dtype=torch.float16,attn_implementation='sdpa',
        quantization_config=BitsAndBytesConfig(load_in_4bit=True,bnb_4bit_quant_type='nf4',bnb_4bit_use_double_quant=True,bnb_4bit_compute_dtype=torch.float16))
    model=PeftModel.from_pretrained(base,CONFIG['adapter'],is_trainable=False,local_files_only=True)
    model.eval();model.config.use_cache=True
from transformers import StoppingCriteria, StoppingCriteriaList
class JsonObjectComplete(StoppingCriteria):
    """True once the generated text contains one balanced top-level JSON object (strings and escapes respected)."""
    def __init__(self, prompt_len):
        self.prompt_len = prompt_len
    def __call__(self, input_ids, scores, **kwargs):
        text = tokenizer.decode(input_ids[0, self.prompt_len:], skip_special_tokens=True)
        depth, in_str, esc, started = 0, False, False, False
        for ch in text:
            if in_str:
                if esc: esc = False
                elif ch == '\\': esc = True
                elif ch == '"': in_str = False
                continue
            if ch == '"' and started: in_str = True
            elif ch == '{': depth += 1; started = True
            elif ch == '}' and started:
                depth -= 1
                if depth == 0: return torch.ones(input_ids.shape[0], dtype=torch.bool, device=input_ids.device)
        return torch.zeros(input_ids.shape[0], dtype=torch.bool, device=input_ids.device)
def respond(request):
    load()
    history=[dict(m) for m in request['messages']]
    system=request.get('systemPrompt') or Path(__file__).with_name('nabra-system.txt').read_text(encoding='utf-8')
    max_input_tokens=max(4096,min(16384,int(CONFIG.get('maxInputTokens',8192))))
    base_system=system
    latest=next((m['content'] for m in reversed(history) if m['role']=='user'),'')
    system+='\nLanguage: '+request.get('language','ar')+'\n'+describe(request.get('scope'),latest,language=request.get('language','ar'))
    scope=request.get('scope')
    if scope and scope.get('available'):
        # Restate small, authoritative live facts next to the latest user request.
        # The stored conversation still contains the original human message verbatim.
        row=next((m for m in reversed(history) if m['role']=='user'),None)
        if row is not None:
            grounding={'session_available':True,'syntax':scope.get('syntax'),'unit':scope['unit'],'wird':scope['wird'],'listening':scope['listening'],
              'surahs':[[r[0],r[1],scope['surahNames'].get(str(r[1]),''),r[3],r[5]] for r in scope['tables']['surah'][:20]]}
            row['content']=json.dumps({'live_session_context':grounding,'input':row['content']},ensure_ascii=False)

    received_messages=len(history);projection_rows=12
    while True:
        prompt=tokenizer.apply_chat_template([{'role':'system','content':system}]+history,tokenize=False,add_generation_prompt=True,enable_thinking=False)
        inputs=tokenizer(prompt,add_special_tokens=False,return_tensors='pt')
        if inputs.input_ids.shape[1]<=max_input_tokens:break
        next_user=next((i for i,m in enumerate(history[1:],1) if m['role']=='user'),None)
        if next_user is not None and len(history)-next_user>=3:
            history=history[next_user:]
            continue
        if scope and scope.get('available') and projection_rows>3:
            projection_rows=6 if projection_rows==12 else 3
            system=base_system+'\nLanguage: '+request.get('language','ar')+'\n'+describe(scope,latest,row_limit=projection_rows,language=request.get('language','ar'))
            row=next((m for m in reversed(history) if m['role']=='user'),None)
            if row is not None:
                minimal={'session_available':True,'unit':scope['unit'],'wird':scope['wird'],'listening':scope['listening']}
                row['content']=json.dumps({'live_session_context':minimal,'input':latest},ensure_ascii=False)
            continue
        raise RuntimeError('CONTEXT_TOO_LONG')
    usage={'inputTokens':int(inputs.input_ids.shape[1]),'maxInputTokens':max_input_tokens,'historyMessagesReceived':received_messages,'historyMessagesUsed':len(history),'droppedMessages':received_messages-len(history),'projectionRowsPerUnit':projection_rows,'diagnosticMode':bool(request.get('diagnosticMode'))}
    inputs=inputs.to('cuda');started=time.monotonic()
    with torch.inference_mode():
        # Stop as soon as one complete JSON object has been produced (the contract is ONE object): avoids the model
        # repeating itself until the token limit, which caused garbled replies and ~40 s generations.
        ids=model.generate(**inputs,max_new_tokens=384,max_time=100,do_sample=False,use_cache=True,pad_token_id=tokenizer.pad_token_id,
            repetition_penalty=1.1,stopping_criteria=StoppingCriteriaList([JsonObjectComplete(inputs.input_ids.shape[1])]))
    raw=tokenizer.decode(ids[0,inputs.input_ids.shape[1]:],skip_special_tokens=True)
    usage['outputTokens']=int(ids.shape[1]-inputs.input_ids.shape[1])
    del inputs,ids
    raw_response=raw
    if request.get('diagnosticMode'):
        try:answer=json.loads(raw)
        except ValueError:answer=None
        return {'answer':answer,'rawResponse':raw_response,'raw':raw_response,'seconds':round(time.monotonic()-started,2),'contextUsage':usage}
    raw=raw.strip()
    if raw.startswith('```'):
        raw=raw.split('\n',1)[1].rsplit('```',1)[0].strip()
    try:answer=json.loads(raw)
    except ValueError:return {'formatError':'INVALID_MODEL_JSON','raw':raw,'seconds':round(time.monotonic()-started,2)}
    # Lossless compatibility with the first training phase's text-only action.
    if isinstance(answer,dict) and isinstance(answer.get('message'),str) and not answer.get('code') and answer.get('action') in [None,'acknowledge']:
        answer['action']='reply'
    if not isinstance(answer,dict) or answer.get('action') not in ['reply','compile','repair','clarify','offer_alternative','tool_call']:
        print('Invalid response shape:',list(answer) if isinstance(answer,dict) else type(answer).__name__,file=sys.stderr)
        return {'formatError':'INVALID_MODEL_ACTION','raw':raw,'seconds':round(time.monotonic()-started,2)}
    return {'answer':answer,'rawResponse':raw_response,'seconds':round(time.monotonic()-started,2),'contextUsage':usage}
for line in sys.stdin:
    request=None
    try:
        request=json.loads(line);send({'id':request['id'],'ok':True,**respond(request)})
    except Exception as error:
        traceback.print_exc(file=sys.stderr)
        send({'id':request.get('id') if request else None,'ok':False,'error':str(error)[:400]})
