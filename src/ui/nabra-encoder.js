(() => {
  'use strict';
  // Nabra encoder runtime (shared by mihrab-desktop and mihrab-phone; keep both copies identical).
  // 1) XLM-R Unigram tokenizer reproducing the training tokenizer (WhitespaceSplit + Metaspace '▁' + Viterbi), with offsets.
  // 2) ONNX inference through an injected onnxruntime (onnxruntime-web in the app, onnxruntime-node in tests).
  // 3) Assembler: intent + BIO spans + span roles -> nabra-ir-1, using the rule engine's own number/name readers.
  // No network: the model folder is supplied by the host. Nothing here decides alone: see decide().
  const SPACE = '▁';

  function createTokenizer(tokenizerJson) {
    const model = tokenizerJson.model;
    const vocab = new Map();
    let minScore = Infinity, maxLen = 0;
    model.vocab.forEach(([piece, score], id) => {
      vocab.set(piece, [id, score]); if (score < minScore) minScore = score;
      const len = [...piece].length; if (len > maxLen) maxLen = len;
    });
    const unkId = model.unk_id ?? 3, unkScore = minScore - 10;
    const special = Object.fromEntries((tokenizerJson.added_tokens || []).map(t => [t.content, t.id]));
    const BOS = special['<s>'] ?? 0, EOS = special['</s>'] ?? 2, PAD = special['<pad>'] ?? 1;
    // Normalization: SentencePiece nmt_nfkc (precompiled charsmap) ~ NFKC; parity is measured, not assumed.
    const normalize = s => s.normalize('NFKC');
    // Viterbi over one pre-token ('▁' + word); returns [{id, from, to}] in code-point indices of the pre-token.
    function viterbi(chars) {
      const n = chars.length, best = new Array(n + 1).fill(-Infinity), back = new Array(n + 1);
      best[0] = 0;
      for (let i = 0; i < n; i++) {
        if (best[i] === -Infinity) continue;
        let matched = false;
        let piece = '';
        for (let j = i; j < Math.min(n, i + maxLen); j++) {
          piece += chars[j];
          const hit = vocab.get(piece);
          if (hit) {
            matched = true;
            const s = best[i] + hit[1];
            if (s > best[j + 1]) { best[j + 1] = s; back[j + 1] = { from: i, id: hit[0] }; }
          }
        }
        if (!matched || best[i + 1] === -Infinity) {   // unknown character
          const s = best[i] + unkScore;
          if (s > best[i + 1]) { best[i + 1] = s; back[i + 1] = { from: i, id: unkId }; }
        }
      }
      const out = [];
      for (let k = n; k > 0; k = back[k].from) out.push({ id: back[k].id, from: back[k].from, to: k });
      return out.reverse();
    }
    // Encode one sequence: returns ids + [start,end) offsets into the ORIGINAL string (UTF-16 indices).
    function encodeSequence(text) {
      const ids = [], offsets = [];
      const re = /\S+/gu; let m;
      while ((m = re.exec(text))) {
        const word = m[0], wordStart = m.index;
        // Map normalized code points back to original UTF-16 offsets (per original code point).
        const origCps = [...word], norm = [], normOrig = [];
        let pos = wordStart;
        for (const cp of origCps) { for (const c of [...normalize(cp)]) { norm.push(c); normOrig.push([pos, pos + cp.length]); } pos += cp.length; }
        const chars = [SPACE, ...norm];
        for (const t of viterbi(chars)) {
          const from = Math.max(1, t.from), to = t.to;   // skip the virtual '▁'
          if (t.to <= 1) offsets.push([wordStart, normOrig[0][1]]);       // token that is only '▁' -> first char (as HF)
          else offsets.push([normOrig[from - 1][0], normOrig[to - 2][1]]);
          ids.push(t.id);
        }
      }
      return { ids, offsets };
    }
    // Pair encoding exactly like training: <s> A </s></s> B </s>, sequence ids for B = 1.
    function encodePair(a, b, maxLen = 96) {
      const A = encodeSequence(a), B = encodeSequence(b);
      const roomB = Math.max(0, maxLen - A.ids.length - 4);
      const bIds = B.ids.slice(0, roomB), bOff = B.offsets.slice(0, roomB);
      const ids = [BOS, ...A.ids, EOS, EOS, ...bIds, EOS];
      const seq = [null, ...A.ids.map(() => 0), null, null, ...bIds.map(() => 1), null];
      const offsets = [[0, 0], ...A.offsets, [0, 0], [0, 0], ...bOff, [0, 0]];
      return { ids, seq, offsets };
    }
    return { encodeSequence, encodePair, PAD };
  }

  const ROLE_TYPES = new Set(['NUM', 'NUM_WORD', 'ORDINAL', 'LAST', 'COUNT', 'SURAH_NAME', 'SPEED_VALUE', 'DURATION']);
  const softmax = (row, t = 1) => { const m = Math.max(...row); const e = row.map(x => Math.exp((x - m) / t)); const s = e.reduce((a, b) => a + b, 0); return e.map(x => x / s); };
  const argmax = row => row.reduce((bi, x, i, a) => (x > a[bi] ? i : bi), 0);

  // Runs the ONNX model and decodes spans. ort = onnxruntime module (web or node).
  async function createEncoder({ ort, modelSource, tokenizerJson, labels }) {
    const tokenizer = createTokenizer(tokenizerJson);
    const session = await ort.InferenceSession.create(modelSource, { graphOptimizationLevel: 'all' });
    async function analyse(text, pending = 'none') {
      const enc = tokenizer.encodePair(`pending: ${pending}`, text, labels.max_len || 96);
      const n = enc.ids.length;
      const feeds = {
        input_ids: new ort.Tensor('int64', BigInt64Array.from(enc.ids.map(BigInt)), [1, n]),
        attention_mask: new ort.Tensor('int64', BigInt64Array.from(enc.ids.map(() => 1n)), [1, n])
      };
      const started = (globalThis.performance || Date).now();
      const out = await session.run(feeds);
      const ms = (globalThis.performance || Date).now() - started;
      const rows = (tensor, width) => Array.from({ length: tensor.dims[1] }, (_, i) => Array.from(tensor.data.slice(i * width, (i + 1) * width)));
      const intentP = softmax(Array.from(out.intent_logits.data), labels.intent_temperature || 1);
      const slot = rows(out.slot_logits, labels.bio.length), role = rows(out.role_token_logits, labels.roles.length);
      const refP = softmax(Array.from(out.ref_logits.data));
      const spans = []; let cur = null;
      for (let i = 0; i < n; i++) {
        if (enc.seq[i] !== 1) { cur = null; continue; }
        const [a, b] = enc.offsets[i]; if (a === b) continue;
        const tag = labels.bio[argmax(slot[i])];
        const type = tag.slice(2), slotP = softmax(slot[i])[argmax(slot[i])];
        if (tag.startsWith('B-') || (tag.startsWith('I-') && (!cur || cur.type !== type))) { cur = { type, start: a, end: b, tokens: [i], p: [slotP] }; spans.push(cur); }
        else if (tag.startsWith('I-') && cur) { cur.end = Math.max(cur.end, b); cur.tokens.push(i); cur.p.push(slotP); }
        else cur = null;
      }
      // XLM-R emits a bare '▁' piece whose offset overlaps the next piece ('574' -> '▁'[12,13] + '574'[12,15]),
      // and splits words into touching pieces ('al'+'-'+'mul'+'k'). Same-type spans that overlap or touch are one span.
      for (let i = spans.length - 1; i > 0; i--) {
        const a = spans[i - 1], b = spans[i];
        if (a.type === b.type && b.start <= a.end) { a.end = Math.max(a.end, b.end); a.tokens.push(...b.tokens); a.p.push(...b.p); spans.splice(i, 1); }
      }
      for (const s of spans) {
        s.text = text.slice(s.start, s.end);
        s.confidence = Math.min(...s.p);
        const mean = labels.roles.map((_, k) => s.tokens.reduce((acc, i) => acc + role[i][k], 0) / s.tokens.length);
        const rp = softmax(mean); const r = argmax(rp);
        // Only value spans were trained with a role; units, markers and keywords carry none.
        if (ROLE_TYPES.has(s.type)) { s.role = labels.roles[r]; s.roleConfidence = rp[r]; } else { s.role = null; s.roleConfidence = null; }
        delete s.tokens; delete s.p;
      }
      // v5 heads (when the model has them): clause BIO per token + clause attributes averaged over the clause.
      let clauses = [];
      if (out.clause_logits && labels.clause_bio) {
        const cl = rows(out.clause_logits, labels.clause_bio.length); let cur = null;
        for (let i = 0; i < n; i++) {
          if (enc.seq[i] !== 1) { cur = null; continue; }
          const [a, b] = enc.offsets[i]; if (a === b) continue;
          const k = argmax(cl[i]), tag = labels.clause_bio[k], type = tag.slice(2), p = softmax(cl[i])[k];
          if (tag.startsWith('B-') || (tag.startsWith('I-') && (!cur || cur.type !== type))) { cur = { type, start: a, end: b, tokens: [i], p: [p] }; clauses.push(cur); }
          else if (tag.startsWith('I-') && cur) { cur.end = Math.max(cur.end, b); cur.tokens.push(i); cur.p.push(p); }
          else cur = null;
        }
        for (let i = clauses.length - 1; i > 0; i--) { const x = clauses[i - 1], y = clauses[i]; if (x.type === y.type && y.start <= x.end) { x.end = Math.max(x.end, y.end); x.tokens.push(...y.tokens); x.p.push(...y.p); clauses.splice(i, 1); } }
        const width = labels.attr_names.reduce((acc, k) => acc + labels.attrs[k].length, 0), at = rows(out.attr_token_logits, width);
        for (const c of clauses) {
          c.text = text.slice(c.start, c.end); c.confidence = Math.min(...c.p); c.attrs = {}; c.attrConfidence = 1;
          labels.attr_names.forEach((key, j) => { const o = labels.attr_offsets[j], values = labels.attrs[key];
            const mean = values.map((_, v) => c.tokens.reduce((acc, i) => acc + at[i][o + v], 0) / c.tokens.length); const p = softmax(mean), best = argmax(p);
            c.attrs[key] = values[best]; c.attrConfidence = Math.min(c.attrConfidence, p[best]); });
          delete c.tokens; delete c.p;
        }
      }
      const ii = argmax(intentP), ri = argmax(refP);
      return { intent: labels.intents[ii], intentConfidence: intentP[ii], ref: labels.refs[ri], refConfidence: refP[ri], spans, clauses, ms };
    }
    return { analyse, tokenizer };
  }

  // ---------- assembler: encoder analysis -> nabra-ir-1 (single clause; multi-clause requests stay with the rules) ----------
  const UNIT_OF = { UNIT_AYAH: 'ayah', UNIT_SURAH: 'surah', UNIT_PAGE: 'page', UNIT_RUB: 'rub', UNIT_HIZB: 'hizb', UNIT_JUZ: 'juz' };
  function assemble(analysis, text, scope, engine) {
    const ir = { schema: 'nabra-ir-1', intent: analysis.intent, rules: [], speed: null, automatic: false, bounds: null, missing: [], numbering: 'auto', confidence: analysis.intentConfidence };
    if (analysis.intent !== 'code_new') return ir;
    const spans = analysis.spans;
    const units = spans.filter(s => UNIT_OF[s.type]);
    const value = s => engine.readNumber(s.text, s.type === 'COUNT');
    const byRole = role => spans.filter(s => s.role === role && ['NUM', 'NUM_WORD', 'ORDINAL', 'LAST', 'COUNT', 'SURAH_NAME', 'SPEED_VALUE', 'DURATION'].includes(s.type));
    const nearestUnit = (span, exclude) => units.filter(u => u !== exclude).sort((a, b) => Math.abs(a.start - span.start) - Math.abs(b.start - span.start))[0] || null;
    const speed = spans.find(s => s.type === 'SPEED_VALUE'); if (speed) ir.speed = engine.readNumber(speed.text, false);
    const tFrom = byRole('target_from')[0], tTo = byRole('target_to')[0], cFrom = byRole('container_from')[0];
    const countSpan = spans.find(s => s.type === 'COUNT') || byRole('count')[0];
    const each = spans.some(s => s.type === 'EACH'), all = spans.some(s => s.type === 'ALL');
    if (!tFrom && !all && !units.length) { if (ir.speed === null) ir.missing.push('unit_number'); return ir; }
    // Container: a surah name or the unit next to the container number.
    let container = null, containerUnit = null;
    if (cFrom) {
      if (cFrom.type === 'SURAH_NAME') { const abs = engine.resolveSurahName(cFrom.text, scope); container = abs ? { unit: 'surah', from: null, surahAbs: abs } : { unit: 'surah', unresolved: cFrom.text }; containerUnit = units.find(u => u.type === 'UNIT_SURAH') || null; }
      else { containerUnit = nearestUnit(cFrom); container = containerUnit ? { unit: UNIT_OF[containerUnit.type], from: value(cFrom), surahAbs: null } : null; }
    }
    const targetUnitSpan = tFrom ? (units.filter(u => u !== containerUnit).sort((a, b) => Math.abs(a.start - tFrom.start) - Math.abs(b.start - tFrom.start))[0] || null) : units.find(u => u !== containerUnit) || null;
    const unit = targetUnitSpan ? UNIT_OF[targetUnitSpan.type] : (all || each ? 'ayah' : null);
    if (!unit) { ir.missing.push('unit_number'); return ir; }
    let from = tFrom ? value(tFrom) : null, surahAbs = null;
    if (tFrom && tFrom.type === 'SURAH_NAME') { surahAbs = engine.resolveSurahName(tFrom.text, scope); from = null; }
    const rule = { op: 'repeat', unit, from, to: tTo ? value(tTo) : null, surahAbs, all: !from && !surahAbs && (all || each), each: unit === 'ayah' && each,
      container: container && !container.unresolved ? container : null, clip: spans.some(s => s.type === 'CLIP') && !!container, count: countSpan ? value(countSpan) : null };
    if (container?.unresolved) ir.missing.push('surah_name');
    if (tFrom?.type === 'SURAH_NAME' && !surahAbs) ir.missing.push('surah_name');
    // Self-checks: anything the encoder is unsure of leaves the request to the rules (never guessed).
    if (spans.some(s => s.confidence < 0.5)) ir.missing.push('low_confidence');
    for (const s of [tFrom, tTo, cFrom]) if (s && s.type !== 'SURAH_NAME' && !Number.isFinite(value(s))) ir.missing.push('number');
    if (tTo) {
      const sep = spans.find(s => s.type === 'RANGE_SEP' && s.start >= tFrom?.end && s.end <= tTo.start);
      // A conjunction ('4 and 5') is a list, not a range: ask instead of writing 4..5.
      if (!sep || /^(?:و|and|et|ve|dan|اور|এবং|ও)$/iu.test(sep.text.trim())) ir.missing.push('range');
    }
    if (each && unit !== 'ayah') ir.missing.push('each_unit');
    if (rule.count === null) ir.missing.push('count');
    // One repeat clause only: several counts / targets mean a multi-clause request the rules must own.
    const counts = spans.filter(s => s.type === 'COUNT' || s.role === 'count');
    if (counts.length > 1 || byRole('target_from').length > 1 || byRole('container_from').length > 1) ir.missing.push('multi_clause');
    ir.rules.push(rule);
    // Bounds (start/end ayah of a surah).
    const bFrom = byRole('bounds_from')[0], bTo = byRole('bounds_to')[0];
    if (bFrom || bTo || spans.some(s => s.type === 'BOUNDS_ONLY')) {
      if (bFrom && bTo && container?.unit === 'surah') ir.bounds = { surah: container.surahAbs ? { abs: container.surahAbs } : { num: container.from }, from: value(bFrom), to: value(bTo) };
      else ir.missing.push('bounds');
    }
    // Pauses: one duration, attached to the repeat rule.
    const durs = spans.filter(s => s.type === 'DURATION' || s.role === 'pause_seconds');
    const marks = spans.filter(s => s.type === 'PAUSE_REPLY' || s.type === 'PAUSE_BETWEEN');
    if (durs.length > 1) ir.missing.push('pause');
    else if (durs.length === 1) {
      const seconds = engine.readNumber(durs[0].text, false);
      if (!Number.isFinite(seconds)) ir.missing.push('pause');
      else ir.rules.push({ op: marks.some(s => s.type === 'PAUSE_BETWEEN') && !marks.some(s => s.type === 'PAUSE_REPLY') ? 'pause_between' : 'pause_reply', of: 0, seconds });
    } else if (marks.length) ir.missing.push('pause');
    if (speed && !Number.isFinite(ir.speed)) ir.missing.push('speed');
    ir.automatic = spans.some(s => s.type === 'AUTOMATIC');
    return ir;
  }

  // Critical fields only (what the user would see change in the code).
  const critical = ir => JSON.stringify((ir?.rules || []).map(r => [r.op, r.unit, r.from ?? null, r.to ?? null, r.surahAbs ?? null, !!r.each, !!r.all, r.container ? [r.container.unit, r.container.from ?? null, r.container.surahAbs ?? null] : null, r.count ?? null, r.seconds ?? null]).concat([ir?.speed ?? null, ir?.bounds ? JSON.stringify(ir.bounds) : null]));

  // Decision rule (README): execute only when confident AND consistent with the rule extractor; otherwise the safe path.
  //  - rules understood it and the encoder agrees on critical fields      -> rules IR (agreement)
  //  - rules could not read it (null / clarify), encoder confident & complete -> encoder IR (the encoder's gain)
  //  - encoder and rules disagree on critical fields                       -> clarify (never guess between them)
  function decide({ rulesIR, encoderIR, analysis, threshold = 0.9 }) {
    const confident = analysis && analysis.intentConfidence >= threshold && analysis.spans.every(s => s.confidence >= 0.6 && (!s.role || s.roleConfidence >= 0.8));
    const encComplete = encoderIR && encoderIR.intent === 'code_new' && encoderIR.rules.length && !encoderIR.missing.length;
    const rulesCode = rulesIR && rulesIR.intent === 'code_new' && rulesIR.rules?.length && !rulesIR.missing?.length;
    if (rulesCode && encComplete) return critical(rulesIR) === critical(encoderIR) ? { use: 'rules', reason: 'agree' } : { use: 'clarify', reason: 'disagree' };
    if (rulesCode) return { use: 'rules', reason: 'rules_only' };
    if (encComplete && confident) return { use: 'encoder', reason: 'encoder_fills_gap' };
    if (analysis && confident && analysis.intent !== 'code_new') return { use: 'route', route: analysis.intent, reason: 'encoder_intent' };
    return { use: 'rules', reason: 'default' };
  }

  // ---------- v5 clause assembler: clauses + attributes + values -> DSL (evaluated in nabra-eval/runtime/eval_v3.cjs) ----------
  // Every value must read as a value; every number written in a clause must be used by it; a "range" clause needs two
  // numbers. Context the user does not repeat (exceptions / pauses without their own target) may inherit the base repeat:
  // the caller builds both readings and lets the parser decide (one valid -> it; both valid and different -> ask).
  const V5_VALUE = new Set(['NUM', 'NUM_WORD', 'ORDINAL', 'COUNT', 'SURAH_NAME', 'SPEED_VALUE', 'DURATION', 'LAST']);
  const V5_MINUTES = /(?:min|minute|minutes|دقيق|دقائق|دقايق|dakika|منٹ|মিনিট|menit)/i;
  function v5ReadValue(s, scope, global, engine) {
    if (s.type === 'SURAH_NAME') { const abs = engine.resolveSurahName(s.text, scope); if (!abs) return null; if (global) return abs; const row = scope.tables.surah.find(r => r[1] === abs); return row ? row[0] : null; }
    if (s.type === 'SPEED_VALUE') { const v = parseFloat(engine.normalize(s.text).replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(v) ? v : null; }
    if (s.type === 'DURATION') {
      const t = engine.normalize(s.text);
      if (/نصف|half|demi|yarım|yarim|آدھ|আধা|setengah/.test(t)) return { value: 30, unit: 's' };
      const v = engine.readNumber(s.text, false) ?? (/(?:^|\s)(?:ال)?(?:ثانيتين)/.test(t) ? 2 : /(?:^|\s)(?:ال)?ثانيه/.test(t) ? 1 : null)
        ?? (/(?:^|\s)دقيقتين/.test(t) ? 2 : null) ?? (/(?:^|\s)(?:a minute|one minute|دقيقه)/.test(t) ? 1 : null);
      return Number.isFinite(v) ? { value: v, unit: V5_MINUTES.test(t) ? 'min' : 's' } : null;
    }
    const v = engine.readNumber(s.text, s.type === 'COUNT');
    return Number.isFinite(v) ? v : null;
  }
  function assembleClauses(a, text, scope, engine, opts = { inherit: true }) {
    const missing = [], lines = [], head = [], clauses = (a.clauses || []).map(c => ({ ...c }));
    if (!clauses.length) return { code: '', missing: ['clauses'] };
    const global = clauses.some(c => c.type === 'NUMBERING_GLOBAL');
    // clauses without values cannot be checked by numbers: accept them only when the model is confident
    for (const c of clauses) if ((c.type === 'AUTOMATIC' || c.type === 'NUMBERING_GLOBAL') && Math.min(c.confidence ?? 1, c.attrConfidence ?? 1) < 0.9) missing.push('uncertain_' + c.type.toLowerCase());
    if (global) head.push('use global;');
    const inside = c => a.spans.filter(s => s.start >= c.start && s.end <= c.end);
    const dash = s => /^\s*([0-9٠-٩০-৯]+)\s*(?:[-–]|\.\.)\s*([0-9٠-٩০-৯]+)\s*$/.exec(s.text);
    const vals = (c, role) => {
      const out = [];
      for (const s of inside(c).filter(s => V5_VALUE.has(s.type))) {
        const d = dash(s);
        if (d && s.type === 'NUM') { if (role === s.role || (s.role.endsWith('_from') && role === s.role.replace('_from', '_to'))) out.push(engine.readNumber(role.endsWith('_to') ? d[2] : d[1])); continue; }
        if (s.role !== role) continue;
        // a duration is often tagged on the number only ("5" of "5 دقايق"): read the unit word that follows it
        const span = s.type === 'DURATION' ? { ...s, text: text.slice(s.start, Math.min(text.length, s.end + 14)).split(/[،,;؛.]/)[0] } : s;
        const v = v5ReadValue(span, scope, global, engine); if (v !== null && v !== undefined) out.push(v);
      }
      return out;
    };
    const autoClause = clauses.find(c => c.type === 'AUTOMATIC');
    if (autoClause) {
      const autoCount = vals(autoClause, 'count').at(-1) ?? clauses.flatMap(c => c.type === 'AUTOMATIC' ? vals(c, 'count') : []).at(-1);
      if (autoCount !== undefined && autoCount !== null && autoCount >= 1 && autoCount <= 10) head.push('automatic repeat ayah ' + autoCount + ' times');
      else missing.push('automatic_count');
    }
    const target = (c, nums) => {
      const t = c.attrs; if (!t || t.unit === 'none') return null;
      const from = nums?.from ?? vals(c, 'target_from')[0], to = nums?.to ?? vals(c, 'target_to')[0];
      if (from === null || to === null) missing.push('number');
      if (t.range === 'yes' && t.all !== 'yes' && (to === undefined || to === null || to === from)) missing.push('range');
      if (t.range === 'no' && to !== undefined && to !== null && to !== from) missing.push('range');
      if (t.all === 'yes' && from !== undefined && from !== null) missing.push('all_with_number');
      // a page/surah/rub... with no number and no explicit 'all' would silently mean every one of them: ask
      if (t.unit !== 'ayah' && t.all !== 'yes' && (from === undefined || from === null)) missing.push('unit_number');
      let s = (t.each === 'yes' ? 'each ' : '') + (t.all === 'yes' && t.each !== 'yes' ? 'all ' : t.relative === 'yes' ? 'relative ' : '') + t.unit;
      if (from !== undefined && from !== null && (t.all !== 'yes' || t.unit === 'ayah')) s += ' ' + from + (to !== undefined && to !== null && to !== from ? '..' + to : '');
      const cc = c.inherit || c, tc = c.inherit ? c.inherit.attrs.container : t.container;
      if (tc !== 'none') {
        if (tc === 'wird') s += ' in wird';
        else { const cf = vals(cc, 'container_from')[0], ct = vals(cc, 'container_to')[0]; if (cf === undefined || cf === null) missing.push('container'); s += ' in ' + tc + ' ' + cf + (ct !== undefined && ct !== null && ct !== cf ? '..' + ct : ''); }
      }
      if (t.clip === 'yes') s += ' clip';
      return s;
    };
    const digits = t => [...t.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0).replace(/[০-৯]/g, d => d.charCodeAt(0) - 0x9E6).matchAll(/\d+(?:[.,]\d+)?/g)].map(m => Number(m[0].replace(',', '.')));
    const usedAll = c => ['target_from', 'target_to', 'container_from', 'container_to', 'count', 'speed', 'bounds_from', 'bounds_to', 'bounds_from_surah', 'bounds_to_surah'].flatMap(r => vals(c, r)).concat(vals(c, 'pause_seconds').map(d => d.value));
    const base = clauses.find(c => (c.type === 'REPEAT' || c.type === 'REPEAT_EACH') && c.attrs.unit !== 'none');
    for (const c of clauses) {
      if (!['AUTOMATIC', 'NUMBERING_GLOBAL'].includes(c.type) && !inside(c).some(s => V5_VALUE.has(s.type)) && !digits(c.text).length) continue;
      if (opts.inherit && base && c !== base) {
        const ownTarget = vals(c, 'target_from').length > 0, ownContainer = c.attrs.container !== 'none';
        if ((c.type === 'PAUSE_REPLY' || c.type === 'PAUSE_BETWEEN') && !ownTarget && !ownContainer) c.useBase = true;
        if (c.type === 'REPEAT_OVERRIDE' && !ownContainer && base.attrs.container !== 'none') c.inherit = base;
      }
      { const used = new Set(usedAll(c).map(Number)); if (digits(c.text).some(n => !used.has(n))) missing.push('unused_number'); }
      if (c.type === 'SPEED') { const x = vals(c, 'speed')[0]; if (x == null) missing.push('speed'); else head.push('set speed = ' + x); continue; }
      if (c.type === 'BOUNDS') {
        for (const side of ['from', 'to']) {
          const v = vals(c, 'bounds_' + side)[0], s = vals(c, 'bounds_' + side + '_surah')[0] ?? vals(c, 'bounds_' + (side === 'to' ? 'from' : 'to') + '_surah')[0];
          if (v === undefined) continue;
          if (s !== undefined && s !== null) head.push((side === 'from' ? 'start' : 'end') + ' surah ' + s + ' ayah ' + v);
          else { const unit = inside(c).filter(x => /^UNIT_/.test(x.type)).sort((x, y) => Math.abs(x.start - c.start) - Math.abs(y.start - c.start))[0]; if (!unit) missing.push('bounds_unit'); else head.push((side === 'from' ? 'start' : 'end') + ' ' + unit.type.slice(5).toLowerCase() + ' ' + v); }
        }
        continue;
      }
      if (/^REPEAT/.test(c.type)) {
        const count = vals(c, 'count').at(-1);
        if (count === undefined || count === null) { missing.push('count'); continue; }
        const speed = vals(c, 'speed')[0], inlineSpeed = speed != null ? ' speed ' + speed : '';
        if (c.type === 'REPEAT_OVERRIDE' && vals(c, 'target_from').length > 1) { for (const f of vals(c, 'target_from')) lines.push('repeat ' + target(c, { from: f }) + inlineSpeed + ' = ' + count); continue; }
        const t = target(c); if (!t) { missing.push('target'); continue; }
        lines.push('repeat ' + t + inlineSpeed + ' = ' + count); continue;
      }
      if (c.type === 'PAUSE_REPLY' || c.type === 'PAUSE_BETWEEN') {
        const d = vals(c, 'pause_seconds')[0]; if (!d) { missing.push('pause'); continue; }
        const t = (c.useBase ? target(base) : target(c)) || 'each ayah';
        lines.push('pause ' + (c.type === 'PAUSE_REPLY' ? 'reply' : 'between') + ' ' + t + ' = ' + d.value + d.unit); continue;
      }
      if (c.type === 'SPEED_SCOPED') { const x = vals(c, 'speed')[0], t = target(c); if (x == null || !t) missing.push('speed'); else lines.push('set ' + t + ' speed = ' + x); }
    }
    const order = l => /^use global/.test(l) ? 0 : /^(start|end)/.test(l) ? 1 : 2;
    return { code: [...head].sort((x, y) => order(x) - order(y)).concat(lines).join('\n'), missing: [...new Set(missing)] };
  }
  // Both readings, parser decides: one valid -> it; both valid and different -> ask (null + reason).
  async function codeFromClauses(a, text, scope, engine, validate) {
    const plain = assembleClauses(a, text, scope, engine, { inherit: false }), inh = assembleClauses(a, text, scope, engine, { inherit: true });
    const ok = async x => !x.missing.length && !!x.code.trim() && (await validate(x.code)).valid;
    const [okP, okI] = [await ok(plain), await ok(inh)];
    if (okP && okI) return plain.code === inh.code ? { code: plain.code } : { code: null, reason: 'context_ambiguous' };
    if (okP) return { code: plain.code };
    if (okI) return { code: inh.code };
    return { code: null, reason: (inh.missing[0] || plain.missing[0] || 'parser') };
  }

  const api = { createTokenizer, createEncoder, assemble, decide, critical, assembleClauses, codeFromClauses, version: 'nabra-encoder-5' };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabNabraEncoder = api;
})();
