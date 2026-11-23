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
      for (const s of spans) {
        s.text = text.slice(s.start, s.end);
        s.confidence = Math.min(...s.p);
        const mean = labels.roles.map((_, k) => s.tokens.reduce((acc, i) => acc + role[i][k], 0) / s.tokens.length);
        const rp = softmax(mean); const r = argmax(rp);
        s.role = labels.roles[r]; s.roleConfidence = rp[r];
        delete s.tokens; delete s.p;
      }
      const ii = argmax(intentP), ri = argmax(refP);
      return { intent: labels.intents[ii], intentConfidence: intentP[ii], ref: labels.refs[ri], refConfidence: refP[ri], spans, ms };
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
    if (rule.count === null) ir.missing.push('count');
    ir.rules.push(rule);
    return ir;
  }

  // Critical fields only (what the user would see change in the code).
  const critical = ir => JSON.stringify((ir?.rules || []).map(r => [r.op, r.unit, r.from ?? null, r.to ?? null, r.surahAbs ?? null, !!r.each, !!r.all, r.container ? [r.container.unit, r.container.from ?? null, r.container.surahAbs ?? null] : null, r.count ?? null]).concat([ir?.speed ?? null]));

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

  const api = { createTokenizer, createEncoder, assemble, decide, critical, version: 'nabra-encoder-1' };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabNabraEncoder = api;
})();
