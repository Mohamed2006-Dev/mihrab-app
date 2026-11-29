(() => {
  'use strict';
  // Detailed guide to the recitation language for EXTERNAL models, sent together with the compact reference
  // (get_dsl_reference). Every example is data: tests/check-dsl-guide.cjs parses each "ok" example (valid, no warning)
  // and each "wrong" example (rejected or warned) with the real parser, so the guide can never teach invalid code.
  // Shared by mihrab-desktop and mihrab-phone (keep both copies identical). Examples assume a Wird with several surahs.
  const sections = [
    { title: 'HOW A SCRIPT IS READ', text: [
      'A script describes how the CURRENT Wird is played. One statement per line. Nothing outside the Wird can be played.',
      'Unit numbers (surah, page, rub, hizb, juz) are RELATIVE to the Wird: surah 1 = the first surah of the Wird, page 1 = its first page. Read the live Wird (read_wird_context) to map a name or a mushaf number to its relative number.',
      'Ayah numbers are the REAL verse numbers of their surah (ayah 5 of Al-Mulk is ayah 5), so an ayah number alone is ambiguous when several surahs of the Wird have it: always add "in surah N", or use "all".',
      'First line "use global;" ONLY changes how numbers are read: mushaf numbering (page 562, surah 67) instead of Wird-relative numbering. It NEVER extends playback outside the current Wird: a mushaf number outside the Wird is still an error ("outside the playback range"). Use it only when the user gives mushaf numbers and you cannot map them.',
      'Lines starting with // are comments.'] },
    { title: 'REPEAT LINE', text: [
      'repeat [each] [all|relative] <unit> [n[..m]] [in <unit> k[..l]] [clip] [ONE inline pause] [speed x] = count',
      'count is a whole number 1..10 ("= 3" or "= 3 times"). Options go BEFORE "=". At most ONE inline pause per line (reply OR between).',
      'each: applies uniformly to ALL units (ayah, page, surah, rub, hizb, juz). With each, every item in the range repeats separately ("repeat each page 1..2 = 2" -> page 1 twice, then page 2 twice; "repeat each ayah 1..2 = 2" -> 1,1,2,2). Without each, ANY range plays as ONE contiguous block ("repeat page 1..2 = 2" -> page 1+2 together, then page 1+2 together).',
      'all: every match. "repeat each all ayah = 3" = every ayah of the Wird 3 times. "repeat all ayah 5 = 2" = ayah 5 of every surah that has one.',
      'relative: the number is a position inside the container ("the first 3 ayahs of page 2" = relative ayah 1..3 in page 2). all and relative never together.',
      'in: the container must be inside the Wird. A unit only partly inside its container is an error unless clip is added (plays the overlap only).'],
      ok: ['repeat each all ayah = 3', 'repeat ayah 1..5 in surah 1 = 2', 'repeat each ayah 1..5 in surah 1 pause reply 2s = 3', 'repeat each ayah 1..5 in surah 1 speed 1.1 = 2',
        'repeat page 2..3 = 2', 'repeat each page 2..3 = 2', 'repeat surah 1 = 3', 'repeat all ayah 5 = 2', 'repeat each relative ayah 1..3 in page 2 = 2', 'repeat ayah 1..3 in surah 1 clip = 2'] },
    { title: 'PAUSES', text: [
      'pause reply Ns = silence AFTER EACH REPETITION of the same target (time to repeat after the reciter).',
      'pause between Ns = silence BEFORE MOVING ON to the next target (e.g. between one ayah and the next).',
      'Durations: 0s..60min, written 2s or 1min. Inline on a repeat line (one pause only), or as a dedicated line that targets what it applies to; a dedicated line overrides the inline option.',
      'Two pauses for the same target: put one inline and one as a dedicated line, or both as dedicated lines.',
      'Like speed, a pause is written EITHER inline on the repeat line (before "=") OR as its own line ("pause reply <target> = Ns" / "pause between <target> = Ns").',
      'Timelines (A1 = ayah 1, [2s] = silence) — "repeat each ayah 1..2 in surah 1 pause reply 2s = 3": A1 [2s] A1 [2s] A1, then A2 [2s] A2 [2s] A2. Adding "pause between each ayah 1..2 in surah 1 = 3s": A1 [2s] A1 [2s] A1 [3s] A2 [2s] A2 [2s] A2.',
      'Without each the range is ONE target, so reply waits between whole passes: "repeat ayah 1..2 in surah 1 pause reply 2s = 3": A1 A2 [2s] A1 A2 [2s] A1 A2.'],
      ok: ['pause between each all ayah = 2s', 'pause reply each all ayah = 3s', 'pause between page 2 = 5s', 'repeat each all ayah pause reply 1s = 2\npause between each all ayah = 3s',
        'repeat each ayah 1..2 in surah 1 pause reply 2s = 3\npause between each ayah 1..2 in surah 1 = 3s', 'repeat ayah 1..2 in surah 1 pause reply 2s = 3'] },
    { title: 'SPEED', text: [
      'Speed 0.75..1.5 with a DOT (1.2, never 1,2). Whole script: "set speed = 1.2". One target: "set page 2 speed = 0.9", or inline "speed 1.1" before "=".'],
      ok: ['set speed = 1.2', 'set page 2 speed = 0.9', 'set each all ayah speed = 1.1'] },
    { title: 'AUTOMATIC REPEAT (BY LENGTH)', text: [
      '"automatic repeat ayah <N> [times]" (or "automatic repeat ayah = <N> [times]", where N is 1..10 and "times" is optional) is a standalone line that scales each ayah\'s repetitions by its word length up to N.',
      'It works independently without hijacking "repeat all ayah" or block repeats. Explicit ayah repeat rules (such as "repeat each ayah 1..5 in surah 1 = 3") still keep their fixed count for those ayahs.'],
      ok: ['automatic repeat ayah 4 times', 'automatic repeat ayah 3', 'automatic repeat ayah 4 times\nrepeat each ayah 1..5 in surah 1 = 3'] },
    { title: 'BLOCKS', text: [
      'repeat <target> { ... } [= n [times]] [pause reply Ns] [pause between Ns]: for EACH instance of the target (each page of page 1..5, each surah of surah 1..2) the inner lines run as if that instance were the whole Wird (numbers inside are local to it). Do NOT use "each" on a block header (error BLK12); blocks already run per instance.',
      'When a script has blocks, every line OUTSIDE the blocks is IGNORED (warning BLK10), except "use global;" and bounds on the first lines. So speed, pauses and the automatic line go INSIDE the block.',
      'Options after "}" apply to the BLOCK instances: "} = 3 pause between 2s" waits 2s between pages, NOT between ayahs. A pause between ayahs goes inside: "pause between each all ayah = 2s".',
      'A surah or ayah block accepts ayah rules only. A block cannot contain its own unit or a larger one (no page inside a page block, no juz inside a page block). No "use global;" inside a block.'],
      ok: ['repeat page 1..2 {\n  repeat each all ayah = 2\n} = 2 pause between 3s',
        'repeat surah 1..2 {\n  repeat each all ayah = 3\n  repeat ayah 1 = 5\n} = 2',
        'repeat page 1..5 {\n  automatic repeat ayah 4 times\n  pause between each all ayah = 2s\n  set speed = 1.2\n} = 3'] },
    { title: 'BOUNDS', text: [
      'Limit playback inside the Wird, on the first lines: "bounds surah 1 ayah 3 -> surah 1 ayah 10", or "start ..." and "end ..." lines.'],
      ok: ['bounds surah 1 ayah 3 -> surah 1 ayah 10\nrepeat each all ayah = 2', 'start surah 1 ayah 3\nend surah 2 ayah 5\nrepeat each all ayah = 2'] },
    { title: 'PRIORITY', text: [
      'Several rules may cover the same ayah: ayah ranges beat surah, surah beats page/rub/hizb/juz (warning PRI01), a more specific rule beats a general one ("ayah 1" beats "ayah 1..3"). Counts of different rules never multiply.'],
      ok: ['repeat ayah 1 in surah 1 = 5\nrepeat ayah 1..3 in surah 1 = 2'] },
    { title: 'COMMON MISTAKES (WRONG -> RIGHT)', text: [
      'Every WRONG line below is rejected by the parser or silently loses part of the request.'],
      pairs: [
        ['automatic repeat ayah', 'automatic repeat ayah 4', 'A numeric cap from 1 to 10 is required; times is optional'],
        ['automatic repeat each ayah = 4', 'automatic repeat ayah 4 times', 'write "automatic repeat ayah <N> [times]" without "each"'],
        ['repeat each page 1..5 {\n  repeat each all ayah = 4\n} = 3 pause between 2s\nset speed = 1.2', 'repeat each page 1..5 {\n  repeat each all ayah = 4\n  pause between each all ayah = 2s\n  set speed = 1.2\n} = 3', 'speed outside the block is ignored; a pause between ayahs goes inside'],
        ['repeat each ayah 1..5 in surah 1 = 3 pause reply 2s', 'repeat each ayah 1..5 in surah 1 pause reply 2s = 3', 'options go before ='],
        ['repeat each ayah 1..5 in surah 1 pause reply 2s pause between 3s = 3', 'repeat each ayah 1..5 in surah 1 pause reply 2s = 3\npause between each ayah 1..5 in surah 1 = 3s', 'one inline pause per line'],
        ['repeat page 2..3 = 2 (when you wanted each page separately)', 'repeat each page 2..3 = 2', 'without each, page 2..3 repeats as one contiguous block'],
        ['repeat each surah 1 = 2', 'repeat each all ayah in surah 1 = 2', 'every ayah of a surah separately: each + ayah, the surah is the container'],
        ['use global;\nrepeat surah 1 = 2', 'use global;\nrepeat surah 67 = 2', 'use global; does not reach outside the Wird: surah 1 (Al-Fatiha) is not in this Wird'],
        ['repeat ayah 1..3 surah 1 = 2', 'repeat ayah 1..3 in surah 1 = 2', '"in" is required before a container'],
        ['repeat ayah 5 = 2', 'repeat ayah 5 in surah 1 = 2', 'an ayah number alone is ambiguous: add in surah (or use all)'],
        ['repeat ayah 1..3 in page 2 = 2', 'repeat relative ayah 1..3 in page 2 = 2', 'positions inside a page need relative'],
        ['set speed = 1,2', 'set speed = 1.2', 'decimal dot'],
        ['repeat each all ayah = 12', 'repeat each all ayah = 10', 'count 1..10 (above 10: ask the user, never pick a number)'],
        ['repeat surah 1 {\n  repeat page 1 = 2\n}', 'repeat surah 1 {\n  repeat each all ayah = 2\n}', 'a surah block accepts ayah rules only'],
        ['repeat page 1..2 {\n  use global;\n  repeat each all ayah = 2\n}', 'repeat page 1..2 {\n  repeat each all ayah = 2\n}', 'use global; only on the first line, never in a block']] },
    { title: 'HOW TO SHOW CODE IN A REPLY', text: [
      'Every code line goes in a fenced block (```dsl … ```), never as inline `code` on its own line or inside a quote: the reply is shown right-to-left and inline code there wraps and breaks.',
      'Code is ENGLISH only, exactly as it runs: no Arabic or other words inside a code line, no invented placeholders. To describe a pattern, use the English names of the reference (<unit>, <count>) or a real example, and explain in the text or with a // comment on its own line.',
      'Never cut a code line: write it complete. Every example you show must be valid (the app checks each block and hides the ones it rejects).',
      'Explain each example right after it: what it plays, in order.'] },
    { title: 'FROM A REQUEST TO CODE', text: [
      'Request: "every ayah 3 times with 2 seconds to repeat after the reciter" -> repeat each all ayah pause reply 2s = 3',
      'Request: "ayahs 1 to 5 of the first surah as one passage, twice, a bit faster" -> repeat ayah 1..5 in surah 1 speed 1.1 = 2',
      'Request: "pages 1 to 5 as blocks, each block 3 times; inside, each ayah up to 4 times by its length; 2 seconds between ayahs; speed 1.2" -> the block example above ("automatic repeat ayah 4 times", pause between ayahs and speed INSIDE, "} = 3"); no extra repeat-all rule is needed to set the cap.',
      'Before answering, check: every number of the request appears in the code; nothing the user asked is left out or ignored (no setting outside a block); no value was invented. If a value is missing or ambiguous, ask one short question instead of guessing.'],
      ok: ['repeat each all ayah pause reply 2s = 3', 'repeat ayah 1..5 in surah 1 speed 1.1 = 2'] }];
  function render() {
    const out = ['DETAILED GUIDE (read with the compact reference; when they seem to differ, the parser decides).'];
    for (const s of sections) {
      out.push('', '## ' + s.title, ...s.text.map(t => '- ' + t));
      if (s.ok) out.push('Valid examples:', ...s.ok.map(c => '```\n' + c + '\n```'));
      if (s.pairs) for (const [bad, good, why] of s.pairs) out.push('WRONG (' + why + '):', '```\n' + bad + '\n```', 'RIGHT:', '```\n' + good + '\n```');
    }
    return out.join('\n');
  }
  const examples = () => ({ ok: sections.flatMap(s => (s.ok || []).concat((s.pairs || []).map(p => p[1]))), wrong: sections.flatMap(s => (s.pairs || []).map(p => p[0])) });
  const api = { text: render(), examples, version: 'dsl-guide-1' };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabNabraDslGuide = api;
})();
