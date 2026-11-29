(() => {
  const definitions=Object.freeze([
    {name:'get_app_guide',description:'Read the bundled app structure, feature guide, declared privacy summary and assistant limits. No Quran/hadith/tafsir content.',parameters:{section:'optional overview|features|privacy|assistant|limitations|sources; default overview'}},
    {name:'get_app_links',description:'Read public HTTPS links already present in the app UI, without opening or fetching them. No arbitrary URL or religious content retrieval.',parameters:{}},
    {name:'read_wird_context',description:'Read live Wird bounds, explicit relative/absolute unit mappings and ayah references. No execution.',parameters:{unit:'optional surah|page|rub|hizb|juz|ayah',index:'optional positive integer',name:'optional exact surah name',coordinate:'relative|absolute',container:'optional {unit,index,coordinate}',range:'optional wird|listening|editor; ayah ordinal reference',offset:'optional integer',limit:'1..50'}},
    {name:'read_current_recitation_code',description:'Read a fresh snapshot of the current editor draft and Wird bounds; never alter or execute it.',parameters:{}},
    {name:'propose_recitation_plan',description:'Suggest an editable session in the current Wird; never apply it automatically.',parameters:{mode:'memorization|review',intensity:'light|balanced|focused',ayahRepeats:'1..10; maximum when automatic',pageRepeats:'1..10; each page separately',automatic:'boolean',pauseReplySeconds:'0..3600',pauseBetweenSeconds:'0..3600',speed:'0.75..1.5'}},
    {name:'get_prayer_times',description:'Read current prayer times from Mihrab local engine.',parameters:{}},
    {name:'get_privacy_links',description:'Read configured policy links. Never invent a missing URL.',parameters:{}},
    {name:'get_dsl_reference',description:'The complete compact recitation-language reference. Fetch once per conversation before writing or explaining code.',parameters:{}},
    {name:'lookup_tajweed',description:'Verified tajweed answer (Hafs): a rule name, a quoted Quran word, or surah:ayah. Repeat its result; never add tajweed facts of your own.',parameters:{query:'string'}},
    {name:'validate_recitation_code',description:'Parse code inside the current Wird, without playing or executing it.',parameters:{code:'string, 1..12000 characters'}}
  ]);
  function proposePlan(args) {
    const allowed=['mode','intensity','ayahRepeats','pageRepeats','automatic','pauseReplySeconds','pauseBetweenSeconds','speed'];
    if(Object.keys(args).some(key=>!allowed.includes(key)))throw new TypeError('Unknown plan setting');
    if(!['memorization','review'].includes(args.mode))throw new TypeError('Choose memorization or review');
    const intensity=args.intensity??'balanced';
    if(!['light','balanced','focused'].includes(intensity))throw new TypeError('Invalid intensity');
    const tier=['light','balanced','focused'].indexOf(intensity),fresh=args.mode==='memorization';
    const count=(name,fallback)=>{
      const value=args[name]??fallback;
      if(!Number.isInteger(value)||value<1||value>10)throw new TypeError(name+' must be an integer from 1 through 10');
      return value;
    };
    const seconds=(name,fallback)=>{
      const value=args[name]??fallback;
      if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>3600)throw new TypeError(name+' must be 0 through 3600 seconds');
      return value;
    };
    const ayahRepeats=count('ayahRepeats',fresh?[3,5,7][tier]:[1,2,3][tier]);
    const pageRepeats=count('pageRepeats',1);
    if(args.automatic!==undefined&&typeof args.automatic!=='boolean')throw new TypeError('automatic must be boolean');
    const automatic=ayahRepeats>1&&(args.automatic??fresh);
    const pauseReplySeconds=ayahRepeats>1?seconds('pauseReplySeconds',fresh?[1,2,3][tier]:[0,1,2][tier]):seconds('pauseReplySeconds',0);
    const pauseBetweenSeconds=seconds('pauseBetweenSeconds',0);
    const speed=args.speed??(fresh?.9:1);
    if(typeof speed!=='number'||!Number.isFinite(speed)||speed<.75||speed>1.5)throw new TypeError('Speed must be 0.75 through 1.5');
    const lines=['set speed = '+speed];
    if(pageRepeats>1)lines.push('repeat each all page = '+pageRepeats);
    if(automatic)lines.push('automatic repeat ayah '+ayahRepeats+' times');
    else lines.push('repeat each all ayah = '+ayahRepeats);
    if(ayahRepeats>1&&pauseReplySeconds)lines.push('pause reply each all ayah = '+pauseReplySeconds+'s');
    if(pauseBetweenSeconds)lines.push('pause between each all ayah = '+pauseBetweenSeconds+'s');
    return {scope:'current_wird',settings:{mode:args.mode,intensity,ayahRepeats,pageRepeats,automatic,pauseReplySeconds,pauseBetweenSeconds,speed},
      countMeaning:automatic?'maximum_by_ayah_length':'fixed_per_ayah',pageMeaning:'repeat each available page separately, fully contained inside the current Wird',
      code:lines.join('\n'),requiresConfirmation:true,applied:false,
      estimatedDuration:null,limitations:['Starting suggestion, not an assessment of memory or a guarantee of memorization.','No future-day scheduling is performed.','Duration requires actual audio metadata and cannot be promised from the plan alone.']};
  }
  const DSL_REFERENCE="Recitation DSL (one statement per line; // comments).\nNUMBERS: units juz hizb rub page surah ayah. Unit numbers are relative to the current Wird (1 = first in it) unless the first line is `use global;`. Ayah numbers are real verse numbers of their surah. Ranges a..b inclusive.\nBOUNDS (optional, before other lines): `bounds <unit> n [ayah a] -> <same unit> m [ayah b]` or `start <unit> n [ayah a]` + `end <unit> m [ayah b]`.\nREPEAT: `repeat [each] [all|relative] <unit> [n[..m]] [in <unit> k[..l]] [clip] [options] = count [times]` (count 1..10; `times` optional).\n each = every unit/ayah separately (`repeat each page 1..2 = 2` repeats page 1 twice, then page 2 twice; `repeat each ayah 1..2 = 2` repeats ayah 1 twice, then ayah 2 twice). Without `each`, ANY range repeats as ONE contiguous block (`repeat page 1..2 = 2` plays page 1+2 together, twice). all = every match (no number: whole scope); relative = ordinal position. `all` and `relative` never together.\n in = container, must exist in the Wird; a unit only partly inside a container is an error unless `clip` (plays the overlap).\n options after the target, any order: `pause reply Ns` (between repeats of the same target), `pause between Ns` (before moving on), `speed x` (0.75..1.5), `clip`.\nPAUSE LINE: `pause reply <target> = Ns` / `pause between <target> = Ns` (0s..60min). SPEED LINE: `set speed = x` or `set <target> speed = x`. A dedicated line overrides an inline option.\nAUTOMATIC: `automatic repeat ayah <N> [times]` (or `= <N> [times]`, N 1..10, `times` optional) scales each ayah's repeats by its word length up to N independently, without changing block repeats. Explicit ayah repeat rules still override it.\nBLOCKS: `repeat <target> {` lines `} [= n [times]] [pause reply Ns] [pause between Ns]`. Do NOT use `each` on a block header (`{}` already runs per instance of the target). Numbers inside are local to the instance; instances play in order, blocks in written order. Lines outside blocks are ignored with a warning, except `use global;` and bounds written before the first block. A surah or ayah block accepts ayah rules only; a block cannot contain its own unit or a larger one; no `use global;` inside.\nPRIORITY: ayah ranges > surah > other units; a more specific rule beats a general one; `ayah 1` beats `ayah 1..3`; a surah overlapping a page/rub/hizb/juz rule wins (warning). Rules of different layers do not multiply counts.\nAMBIGUITY: an ayah number found in several surahs of the scope is an error; add `in surah n` or use `all`.\nERRORS: `[<Category> Error CODE] line:col — message` (Syntax SYN, Bounds BND, Container CNT, Target TGT, Ambiguity AMB, Value VAL, Range RNG, Block BLK, Conflict CNF); warnings `[Warning CODE] line — message`.\nEXAMPLES: `repeat each all ayah = 3` · `repeat page 1..2 = 2` (one block) · `repeat each page 1..2 = 2` (each page) · `automatic repeat ayah 4 times` · `bounds surah 1 ayah 3 -> surah 1 ayah 10` · `repeat each page 1..2 {` / `repeat each all ayah = 2` / `} = 2 pause between 3s`.";
  function create({getApi,readPrivacyLinks,readAppLinks,validateCode,readCurrentCode,readWirdContext,lookupTajweed}) {
    return Object.freeze({
      list:()=>definitions.map(item=>({...item,parameters:{...item.parameters}})),
      async invoke(name,args={}) {
        try {
          if(!args||typeof args!=='object'||Array.isArray(args))throw new TypeError('Arguments must be an object');
          let data;
          if(name==='get_app_guide') {
            if(Object.keys(args).some(key=>key!=='section')||(args.section!==undefined&&!['overview','features','privacy','assistant','limitations','sources'].includes(args.section)))throw new TypeError('Unknown guide section');
            const api=getApi();if(typeof api?.getAssistantAppGuide!=='function')throw new Error('App guide unavailable');
            const guide=await api.getAssistantAppGuide();
            if(guide?.schema!=='mihrab-assistant-app-map-v1')throw new Error('Invalid app guide');
            const section=args.section||'overview';data={schema:guide.schema,version:guide.version,section,data:guide[section],sources:guide.sources};
          } else if(name==='get_app_links') {
            if(Object.keys(args).length)throw new TypeError('This tool accepts no arguments');
            if(typeof readAppLinks!=='function')throw new Error('App links unavailable');
            const links=[],seen=new Set();for(const item of readAppLinks()) {
              try {const url=new URL(item.url);if(url.protocol!=='https:'||url.username||url.password||url.href.length>2048||[...url.searchParams.keys()].some(key=>/key|token|secret|auth|password|signature/i.test(key))||seen.has(url.href))continue;seen.add(url.href);links.push({title:String(item.title||url.hostname).slice(0,200),url:url.href});if(links.length>=100)break;}catch{}
            }
            data={available:links.length>0,links,fetched:false};
          } else if(name==='read_wird_context') {
            if(typeof readWirdContext!=='function')throw new Error('Session context unavailable');
            data=readWirdContext(args);
          } else if(name==='read_current_recitation_code') {
            if(Object.keys(args).length)throw new TypeError('This tool accepts no arguments');
            if(typeof readCurrentCode!=='function')throw new Error('Current editor is unavailable');
            data=readCurrentCode();
            if(typeof data?.code!=='string')throw new Error('Current editor code is unavailable');
          } else if(name==='propose_recitation_plan') {
            data=proposePlan(args);
            data.validation=validateCode(data.code);
          } else if(name==='get_prayer_times') {
            if(Object.keys(args).length)throw new TypeError('This tool accepts no arguments');
            const api=getApi();if(typeof api?.getPrayerTimes!=='function')throw new Error('Prayer engine unavailable');
            const result=await api.getPrayerTimes();
            if(!Array.isArray(result?.prayers))throw new Error('Prayer times are not available');
            data={retrievedAt:new Date().toISOString(),timeZone:result.timeZone||result.location?.timeZone||null,
              prayers:result.prayers.map(p=>({id:p.id,name:p.name,time:p.time instanceof Date?p.time.toISOString():p.time,time24:p.time24}))};
          } else if(name==='get_privacy_links') {
            if(Object.keys(args).length)throw new TypeError('This tool accepts no arguments');
            const links=[];
            for(const item of readPrivacyLinks()) {
              try { const url=new URL(item.url);if(url.protocol==='https:'&&!url.username&&!url.password)links.push({title:String(item.title||''),url:url.href}); }catch{}
            }
            const api=getApi();const guide=typeof api?.getAssistantAppGuide==='function'?await api.getAssistantAppGuide().catch(()=>null):null;
            data={available:links.length>0,links,policySummaryAvailable:!!guide?.privacy,policySummary:guide?.privacy||null,sources:guide?.sources||[],reason:links.length?null:'No separate privacy URL is configured here. Use the supplied bundled policy summary; do not infer that the app has no policy.'};
          } else if(name==='get_dsl_reference') {
            data={reference:DSL_REFERENCE};
          } else if(name==='lookup_tajweed') {
            if(Object.keys(args).some(key=>key!=='query')||typeof args.query!=='string'||!args.query.trim()||args.query.length>300)throw new TypeError('Provide query with 1..300 characters');
            if(typeof lookupTajweed!=='function')throw new Error('Tajweed engine unavailable');
            data=await lookupTajweed(args.query);
          } else if(name==='validate_recitation_code') {
            if(Object.keys(args).some(key=>key!=='code')||typeof args.code!=='string'||!args.code.trim()||args.code.length>12000)throw new TypeError('Provide code with 1..12000 characters');
            try { data={valid:true,...validateCode(args.code)}; }
            catch(error){ data={valid:false,diagnostic:String(error.message)}; }
          } else throw new TypeError('Unknown or disallowed tool');
          return {ok:true,tool:name,data};
        } catch(error) {return {ok:false,tool:name,error:{type:error.name,message:error.message}};}
      }
    });
  }
  if(typeof window!=='undefined')window.createMihrabAssistantTools=create;
  if(typeof module!=='undefined')module.exports=create;
})();
