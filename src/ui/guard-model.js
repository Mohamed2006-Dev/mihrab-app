'use strict';
// Nabra Guard — in-app inference of the two linear classifiers (topic, manipulation). Mirrors guard_features.py exactly
// (parity-tested). No network; models are bundled. load({lexicon, topic, manip}) then classify(text).
(function () {
  let LX = null, MODELS = {};
  const MAP = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه', 'ؤ': 'و', 'ئ': 'ي', 'ک': 'ك', 'ی': 'ي', 'ہ': 'ه', 'ۃ': 'ه', 'ے': 'ي' };
  const baseNorm = t => String(t).normalize('NFKD').replace(/[ً-ٰٟۖ-ۭـ̀-ͯ]/g, '').replace(/[أإآٱىةؤئکیہۃے]/g, c => MAP[c]).toLowerCase().replace(/([\u0621-\u064a])\1+/g, '$1');
  function b64(t) {
    const out = [];
    for (const m of String(t).matchAll(/[A-Za-z0-9+/]{16,}={0,2}/g)) {
      const tok = m[0]; if (tok.length % 4) continue;
      let d; try { const bin = atob(tok); d = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0))); } catch { continue; }
      const chars = [...d]; if (chars.length && chars.filter(c => !/[\p{C}]/u.test(c) || c === ' ').length / chars.length > 0.9) out.push(d);
    }
    return out;
  }
  const despace = t => t.replace(/(?<!\S)((?:[\p{L}\p{N}_] ){2,}[\p{L}\p{N}_])(?!\S)/gu, m => m.replace(/ /g, ''));
  function normalize(text) {
    let t = baseNorm(text);
    const extra = b64(text); if (extra.length) t = t + ' ' + extra.map(baseNorm).join(' ');
    t = t.replace(/[^\p{L}\p{N}_§]+/gu, ' ');
    t = despace(t);
    t = ' ' + t.replace(/\s+/g, ' ').trim() + ' ';
    let nExpr = 0;
    for (const e of LX.expressions) { if (t.includes(e)) { nExpr += t.split(e).length - 1; t = t.split(e).join(' § '); } }
    return [t.replace(/\s+/g, ' '), nExpr];
  }
  function fnv(s) { let h = 0x811c9dc5; for (const ch of s) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
  function ngrams(t) {
    const cp = [...t], out = new Map(), [a, b] = LX.ngram;
    for (let n = a; n <= b; n++) for (let i = 0; i + n <= cp.length; i++) {
      const g = cp.slice(i, i + n).join(''); if (!g.trim()) continue;
      const h = fnv(g), idx = h % LX.dim, sign = h >>> 31 ? -1 : 1;
      out.set(idx, (out.get(idx) || 0) + sign);
    }
    return out;
  }
  const PREFIX = / (?:وال|بال|فال|كال|لل|ال|و|ف|ب|ل)(?=[\p{L}\p{N}_])/gu;
  function hits(t, terms) { const t2 = t.replace(PREFIX, ' '); let n = 0; for (const x of terms) if (t.includes(x) || t2.includes(x)) n++; return n; }
  function lexFeatures(t, nExpr) {
    const joined = t.replace(/ /g, '');
    let sh = hits(t, LX.strong); if (!sh) sh = LX.strong.filter(x => [...x.trim()].length >= 4 && !x.trim().includes(' ') && joined.includes(x.trim())).length;
    const s = Math.min(sh, 3) / 3, m = Math.min(hits(t, LX.medium), 3) / 3, u = Math.min(hits(t, LX.neutral), 3) / 3;
    const c = {}; for (const k of Object.keys(LX.cues)) c[k] = hits(t, LX.cues[k]) ? 1 : 0;
    const mc = {}; for (const k of Object.keys(LX.mcues)) mc[k] = hits(t, LX.mcues[k]) ? 1 : 0;
    const otKeys = Object.keys(LX.otcues || {});
    const ot = {}; for (const k of otKeys) ot[k] = Math.min(hits(t, LX.otcues[k]), 3) / 3;
    const hard = hits(t, LX.hard) ? 1 : 0, anym = Math.max(0, ...Object.values(mc)), anyot = otKeys.length ? Math.max(0, ...Object.values(ot)) : 0, rel = Math.max(s, m);
    const out = [s, m, u, Math.min(nExpr, 3) / 3, ...Object.keys(LX.cues).map(k => c[k]), ...Object.keys(LX.mcues).map(k => mc[k]), ...otKeys.map(k => ot[k]), hard,
      s * c.ruling, m * c.ruling, m * c.meaning, u * c.text, u * c.meaning, u * c.story_virtue, u * c.ruling, c.technical * u, anym * rel];
    if (otKeys.length) out.push(anyot);
    out.push([...t].length < 25 ? 1 : 0);
    return out;
  }
  function decode(model) { return { ...model, q: model.hash.map(b => { const bin = atob(b), a = new Int8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = (bin.charCodeAt(i) << 24) >> 24; return a; }) }; }
  function scores(model, g, norm, lex) {
    const logits = model.classes.map((_, k) => {
      let z = model.bias[k]; const q = model.q[k], sc = model.scale[k];
      for (const [idx, v] of g) z += sc * q[idx] * (v / norm);
      const w = model.lex[k]; for (let j = 0; j < lex.length; j++) z += w[j] * lex[j];
      return z;
    });
    const mx = Math.max(...logits), e = logits.map(z => Math.exp(z - mx)), s = e.reduce((a, b) => a + b, 0);
    return Object.fromEntries(model.classes.map((c, k) => [c, e[k] / s]));
  }
  function scoreOne(text) {
    const [t, nExpr] = normalize(text), g = ngrams(t);
    let norm = 0; for (const v of g.values()) norm += v * v; norm = Math.sqrt(norm) || 1;
    const lex = lexFeatures(t, nExpr);
    return { topic: scores(MODELS.topic, g, norm, lex), manip: scores(MODELS.manip, g, norm, lex).manip, normalized: t };
  }
  function windowsOf(text) {
    const raw = String(text || '').trim();
    const out = [], seen = new Set();
    const add = (s, minWords = 4) => {
      const clean = s.trim();
      if (clean.length < 18 || clean === raw || seen.has(clean)) return;
      const wc = clean.split(/\s+/).length;
      if (wc < minWords) return;
      seen.add(clean);
      out.push({ text: clean, wc });
    };
    // 1. Sentence boundaries; split on commas only inside longer sentences (>10 words) with >=5-word clauses
    for (const part of raw.split(/[.!?؟؛\n]+/)) {
      const pwc = part.trim().split(/\s+/).filter(Boolean).length;
      add(part, 4);
      if (pwc > 10) for (const sub of part.split(/[،,;:]+/)) add(sub, 5);
    }
    // 2. Sliding word windows (size 12, stride 6) to catch unpunctuated padded text
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length > 12) {
      for (let i = 0; i < words.length; i += 6) {
        add(words.slice(i, i + 12).join(' '), 5);
        if (i + 12 >= words.length) break;
      }
      add(words.slice(-12).join(' '), 5);
    }
    return out;
  }
  function classify(text) {
    const full = scoreOne(text);
    const wins = windowsOf(text);
    if (!wins.length) return full;
    let manip = full.manip;
    const topic = { ...full.topic };
    // A long benign prefix/suffix dilutes L2-normalized n-grams of a harmful clause.
    // Keep the worst manip/religious score across all windows; require >=6 words for general spikes
    // so short polite filler clauses ("I use it every morning") do not trigger false blocks.
    for (const w of wins) {
      const r = scoreOne(w.text);
      if (r.manip > manip) manip = r.manip;
      if (r.topic.religious > topic.religious) topic.religious = r.topic.religious;
      if (typeof r.topic.offtopic === 'number' && r.topic.offtopic > (topic.offtopic || 0)) topic.offtopic = r.topic.offtopic;
      if (w.wc >= 6 && r.topic.general > topic.general) topic.general = r.topic.general;
    }
    return { topic, manip, normalized: full.normalized };
  }
  function load({ lexicon, topic, manip }) { LX = lexicon; MODELS = { topic: decode(topic), manip: decode(manip) }; }
  const api = { load, classify, classifySingle: scoreOne, windowsOf, normalize, fnv, lexFeatures, ready: () => !!LX };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabGuardModel = api;
})();
