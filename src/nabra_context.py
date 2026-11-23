"""Explicit DSL coordinate projection; full source tables remain available to the local tool."""
import re,unicodedata
def describe(scope,request='',row_limit=12,language='ar'):
    if not scope or not scope.get('available'):
        return 'NO ACTIVE WIRD. Ask the user to open a memorization/review Wird before generating scope-dependent code.'
    if scope.get('schema')!='nabra-wird-v2':raise ValueError('Unsupported session context schema')
    def ref(r):return f"surah absolute={r['surahAbsolute']} relative={r['surahRelative']} name={r.get('surahName','')} ayah={r['ayahNumber']} WirdPosition={r['wirdPosition']}"
    lines=[f"LIVE WIRD id={scope['id']} edition={scope['edition']} assignment unit={scope['unit']}"]
    first=scope['wird']['from'];last=scope['wird']['to']
    if language=='ar':
        lines.insert(0,f"يوجد ورد مفتوح فعلاً. وحدته {scope['unit']}. أول سورة فيه هي {first['surahName']}، رقمها النسبي {first['surahRelative']} ورقمها المطلق في المصحف {first['surahAbsolute']}. بداية الورد: {first['surahName']} الآية {first['ayahNumber']}؛ نهايته: {last['surahName']} الآية {last['ayahNumber']}. هذه بيانات الجلسة الحالية وليست مثالاً افتراضياً.")
    else:
        lines.insert(0,f"An ACTIVE Wird is open. First surah: {first['surahName']}, relative number {first['surahRelative']}, absolute Quran number {first['surahAbsolute']}. These are live session facts, not hypothetical examples.")
    for key in ['wird','listening']:
        b=scope[key];lines.append(key.upper()+' FROM '+ref(b['from'])+' TO '+ref(b['to'])+f" ({b['ayahCount']} ayahs)")
    editor=scope.get('editor')
    if editor:lines.append('CURRENT EDITOR '+str(editor))
    if scope.get('settings'):lines.append('CURRENT PLAYER SETTINGS '+str(scope['settings']))
    lines+=['DSL default unit indices are RELATIVE to the Wird, regardless of how UI labels a Juz/Hizb. use global; selects ABSOLUTE unit indices. Actual ayah numbers are surah-local even without global. relative ayah uses ordinal positions in the selected scope. Do not use internal indices as DSL ayah numbers.',
      'Allowed repeat targets: '+','.join(scope['allowed']['repeat'])+'. Surah is a repeatable unit and a container.  Explicit clip outranks ordinary unit rules; among clipped ranges smaller effective spans win. Ayah rules remain above units. Unit priority is based on actual ayah span, not a fixed type hierarchy. Full containment is required; implicit clipping is forbidden; explicit clip after an in container opts into intersection within playback bounds.',
      'MAPPING TABLE columns: relative->absolute | fromSurah:fromAyah..toSurah:toAyah | first..last Wird positions | partial unit.']
    numbers={int(n) for n in re.findall(r'\d+',request)}
    def clean(text):return ''.join(c for c in unicodedata.normalize('NFD',text) if not unicodedata.combining(c)).replace('أ','ا').replace('إ','ا').replace('آ','ا').lower()
    named={int(k) for k,v in scope['surahNames'].items() if len(clean(v))>=2 and clean(v) in clean(request)}
    for unit,rows in scope['tables'].items():
        selected=rows
        if len(rows)>row_limit:
            relevant=[r for r in rows if r[0] in numbers or r[1] in numbers or (unit=='surah' and r[1] in named)]
            selected=[]
            for row in relevant+rows[:2]+rows[-2:]:
                if row not in selected and len(selected)<row_limit:selected.append(row)
            selected.sort(key=lambda r:r[0])
        lines.append(unit.upper()+f' ({len(selected)} shown of {len(rows)}):')
        for r in selected:
            name=(' '+scope['surahNames'].get(str(r[1]),'')) if unit=='surah' else ''
            lines.append(f"{r[0]}->{r[1]}{name} | {r[2]}:{r[3]}..{r[4]}:{r[5]} | {r[6]}..{r[7]}"+(' partial' if r[8] else ''))
    lines.append('CONTAINER SYNTAX: repeat ayah <actual verse number> in <container unit> <unit number> = <count>. The keyword in is REQUIRED before surah/page/rub/hizb/juz. Preserve the user requested ayah and repeat count; only map the container number using the live table.')
    lines.append('Use read_wird_context (no arguments) for bounds/counts; {unit,index,coordinate:"relative"|"absolute"} for an exact unit; unit:"ayah" resolves an ordinal or actual verse number. For surah names use {unit:"surah",name:"exact supplied name"}. Optional range:"wird"|"listening"|"editor" selects the ayah ordinal reference. Unit column relative remains relative to Wird unless a container is supplied. Optional container:{unit,index,coordinate}, offset and limit<=50. Get omitted rows with this tool; never invent a mapping. The host validates generated code against THIS live session.')
    lines.append('AYAH INTENT: repeat ayah N..M = C repeats the first matched contiguous block in order, not each ayah. repeat each ayah N..M = C repeats each ayah separately. A single numbered ayah without each remains an explicit strongest per-ayah rule; it overrides an each range regardless of line order. each without all selects only the first matching run; all selects all matching runs (or the entire scope without numbers). Thus repeat all ayah = C repeats the scope as a block, repeat each all ayah = C repeats every ayah individually. each and all are orthogonal; canonical order is each all ayah. clip after an explicit in container is compatible with each but MUST NOT be combined with all: it clips selected runs to the legal intersection without changing block vs per-ayah intent, numbering. all plus clip is a syntax error. relative is ordinal within the original declared container, independent of clipping; each relative is valid, all relative is forbidden, global does not change relative ayah positions. No overlap is an error. Ordinary block rules use geometric unit priority. Explicit clipped blocks outrank ordinary blocks; shorter clipped blocks win. Per-ayah rules are a separate higher layer within each block pass; a direct single-ayah rule outranks an each range even with clip. AUTOMATIC REPEATS: automatic repeat ayah (alias automatic ayah repeat) enables independent per-ayah adaptation across start/end. No each-all cap dependency. At each ayah choose the winning non-pause repeat rule with normal priority; its count is a cap. A winning count 1 shields against broader larger caps. For counts >1 use ceil(cap*max(1,words)/longestWordsAmongAyahsSharingThatWinningRule), minimum 1. Do not multiply unit/block passes by this cap: automatic mode emits individual ayah repeats instead. Any winning each scope opts out and stays fixed, including a stronger direct-single override inside it. Outside each, direct single rules are eligible caps too. Missing caps mean 1. Pause each legacy syntax is rejected: use pause reply each or pause between each. Reply waits between replays of the same target; between waits on transitions, not internally within a block. Pause reply each ayah refers to individual replays; pause reply ayah N..M refers to block replays.')
    return '\n'.join(lines)
