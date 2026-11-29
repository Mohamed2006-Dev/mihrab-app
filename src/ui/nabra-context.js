(() => {
  const units=['surah','page','rub','hizb','juz'],hierarchy=['juz','hizb','rub','page'];
  function build(state,options={}) {
    if(!state)return {schema:'nabra-wird-v2',available:false};
    const surahs=state.rangeUnits('surah');
    const ref=index=>{const chapter=state.chapterAt(index);return {surahAbsolute:chapter.number,surahRelative:surahs.findIndex(s=>s.number===chapter.number)+1,surahName:chapter.name||state.surahName?.(chapter.number)||'',ayahNumber:state.verseNumber(index),wirdPosition:index-state.first+1};};
    const bounds=(first,last)=>({from:ref(first),to:ref(last),ayahCount:last-first+1});
    const tables={};
    for(const unit of units){
      const rows=state.rangeUnits(unit);
      tables[unit]=rows.map((row,i)=>{
        const original=state.bounds(unit,row.number,true),from=ref(row.start),to=ref(row.end);
        return [i+1,row.number,from.surahAbsolute,from.ayahNumber,to.surahAbsolute,to.ayahNumber,from.wirdPosition,to.wirdPosition,
          !!original&&(original[0]!==row.start||original[1]!==row.end)];
      });
    }
    const minimum=state.unit==='surah'?3:hierarchy.indexOf(state.unit);
    const allowedRepeat=hierarchy.filter((u,i)=>i>=minimum).concat('surah','ayah');
    const validRange=range=>range&&Number.isInteger(range.first)&&Number.isInteger(range.last)&&range.first>=state.first&&range.last<=state.last&&range.first<=range.last;
    return {schema:'nabra-wird-v2',available:true,id:state.identity,edition:state.edition,unit:state.unit,
      wird:bounds(state.first,state.last),listening:validRange(options.listening)?bounds(options.listening.first,options.listening.last):bounds(state.first,state.last),
      editor:options.editor?{valid:!!options.editor.valid,mode:options.editor.global?'absolute_units':'relative_units',
        bounds:validRange(options.editor)?bounds(options.editor.first,options.editor.last):null,diagnostic:options.editor.diagnostic||null}:null,
      displayedBoundaryLabels:options.labels||null,settings:options.settings||null,
      numbering:{unitDefault:'relative_to_wird',absoluteUnitsRequire:'use global;',ayahDefault:'actual_number_within_surah_even_without_global',
        relativeAyah:'position_in_selected_scope',all:'all_matching_intersections',internalIndexesAreNotDSLNumbers:true},
      scopePolicy:{implicitClipping:false,explicitClippingKeyword:'clip',clipRequiresIn:true,clipPreservesEachOrBlockIntent:true,eachKeyword:'each',ayahRangeDefault:'block',allMeaning:'all_matching_runs',containerMustBeFullyInsideListeningBounds:true,targetMustBeFullyInsideContainer:true},
      syntax:{container:'repeat ayah <actual verse number> in <container unit> <unit number> = <count>',connectorRequired:'in',relativeAyah:'repeat relative ayah <scope position> = <count>'},
      allowed:{repeat:allowedRepeat,speed:[...allowedRepeat],containers:[...hierarchy.filter((u,i)=>i>=minimum),'surah']},
      columns:['relative','absolute','fromSurah','fromAyah','toSurah','toAyah','fromWirdPosition','toWirdPosition','partial'],
      tables,surahNames:Object.fromEntries(surahs.map(s=>[s.number,state.surahName?.(s.number)||state.chapterAt(s.start)?.name||'']))};
  }
  function query(snapshot,args={}) {
    if(!snapshot?.available)return {available:false,reason:'No current Wird session'};
    const allowed=['unit','index','coordinate','container','offset','limit','name','range'];
    if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!allowed.includes(k)))throw Error('Unknown context query');
    const cleanName=s=>s.normalize('NFD').replace(/\p{M}/gu,'').replace(/[أإآ]/g,'ا').replace(/^سورة\s*/,'').replace(/[\s_-]+/g,'').toLowerCase();
    if(args.name!==undefined&&(args.unit!=='surah'||typeof args.name!=='string'||!args.name.trim()||args.name.length>80))throw Error('A name query requires a surah name');
    const coordinate=args.coordinate||'relative';if(!['relative','absolute'].includes(coordinate))throw Error('Choose relative or absolute coordinates');
    if(args.unit===undefined){if(args.index!==undefined||args.container!==undefined)throw Error('Specify a unit');return {...snapshot,tables:undefined,counts:Object.fromEntries(units.map(u=>[u,snapshot.tables[u].length]))};}
    if(![...units,'ayah'].includes(args.unit))throw Error('Unknown unit');
    const offset=args.offset??0,limit=args.limit??20;
    if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid pagination');
    if(args.index!==undefined&&(!Number.isInteger(args.index)||args.index<1))throw Error('Index must be a positive integer');
    let lower=1,upper=snapshot.wird.ayahCount;
    if(args.range!==undefined){
      if(!['wird','listening','editor'].includes(args.range))throw Error('Unknown reference range');
      const selected=args.range==='editor'?snapshot.editor?.bounds:snapshot[args.range];
      if(!selected)throw Error('Requested reference range unavailable');lower=selected.from.wirdPosition;upper=selected.to.wirdPosition;
    }
    if(args.container){
      const c=args.container;if(!units.includes(c.unit)||!Number.isInteger(c.index)||c.index<1||!['relative','absolute'].includes(c.coordinate||'relative'))throw Error('Invalid container');
      const row=snapshot.tables[c.unit].find(r=>r[(c.coordinate||'relative')==='relative'?0:1]===c.index);if(!row)throw Error('Container outside current Wird');
      lower=Math.max(lower,row[6]);upper=Math.min(upper,row[7]);if(lower>upper)throw Error('Container outside requested range');
    }
    if(args.unit==='ayah'){
      const spans=snapshot.tables.surah.filter(r=>r[7]>=lower&&r[6]<=upper);
      let results=[];
      for(const row of spans){
        const first=Math.max(lower,row[6]),last=Math.min(upper,row[7]);
        if(args.index===undefined){results.push({surahAbsolute:row[1],surahRelative:row[0],name:snapshot.surahNames[row[1]],fromAyah:row[3]+first-row[6],toAyah:row[3]+last-row[6],fromScopePosition:first-lower+1,toScopePosition:last-lower+1});continue;}
        const position=coordinate==='relative'?lower+args.index-1:row[6]+args.index-row[3];
        if(position>=first&&position<=last)results.push({surahAbsolute:row[1],surahRelative:row[0],name:snapshot.surahNames[row[1]],ayahNumber:row[3]+position-row[6],wirdPosition:position,scopePosition:position-lower+1});
      }
      return {available:true,unit:'ayah',coordinate,total:results.length,results:results.slice(offset,offset+limit),note:coordinate==='absolute'?'Multiple actual ayah-number matches are returned; normal DSL uses the first intersection unless all is explicit.':'Positions are within the requested container, or the Wird if omitted.'};
    }
    let rows=snapshot.tables[args.unit].filter(r=>r[7]>=lower&&r[6]<=upper).map((r,i)=>args.container?[i+1,...r.slice(1)]:r);
    if(args.name!==undefined)rows=rows.filter(r=>cleanName(snapshot.surahNames[r[1]]||'')===cleanName(args.name));
    if(args.index!==undefined)rows=rows.filter(r=>r[coordinate==='relative'?0:1]===args.index);
    return {available:true,unit:args.unit,coordinate,columns:snapshot.columns,total:rows.length,rows:rows.slice(offset,offset+limit),surahNames:snapshot.surahNames};
  }
  const api={build,query};if(typeof module!=='undefined')module.exports=api;if(typeof window!=='undefined')window.MihrabNabraContext=api;
})();
