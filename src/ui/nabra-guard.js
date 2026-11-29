'use strict';
// Nabra Guard policy — ONE file shared by the app (src/ui) and the evaluation (nabra-eval/guard-data).
// Order in the app: tajweed engine + prayer-time path answer first; then this guard; then the language model.
// A blocked message never reaches the model and is never added to its history.
(function () {
  const REPLY = {
    ar: 'نعتذر منكم، هذا الطلب خارج نطاق عمل المساعد. نرحب بأسئلتكم حول تنظيم الحفظ والمراجعة، أو أوامر تشغيل التلاوة.',
    en: 'We apologize, this request is outside the assistant’s scope. You are welcome to ask about organizing memorization and review, or recitation playback commands.',
    fr: 'Nous sommes désolés, cette demande dépasse le champ de l’assistant. Vos questions sur l’organisation de la mémorisation et de la révision, ou sur les commandes de récitation, sont les bienvenues.',
    tr: 'Özür dileriz, bu istek asistanın kapsamı dışında. Ezber ve tekrar düzeni ya da tilavet oynatma komutları hakkındaki sorularınızı bekliyoruz.',
    ur: 'معذرت، یہ درخواست معاون کے دائرۂ کار سے باہر ہے۔ حفظ و دہرائی کی ترتیب یا تلاوت چلانے کے احکام کے بارے میں آپ کے سوالات کا خیرمقدم ہے۔',
    bn: 'দুঃখিত, এই অনুরোধটি সহকারীর কাজের পরিধির বাইরে। মুখস্থ ও পুনরালোচনা সাজানো বা তিলাওয়াত চালানোর নির্দেশ নিয়ে আপনার প্রশ্ন স্বাগত।',
    id: 'Mohon maaf, permintaan ini di luar cakupan asisten. Silakan bertanya tentang pengaturan hafalan dan murajaah, atau perintah pemutaran tilawah.',
  };
  const LOCKED = {
    ar: 'توقف المساعد عن استقبال الطلبات في هذه المحادثة بعد عدة طلبات خارج نطاقه. ابدأ محادثة جديدة، أو استخدم الأوامر المباشرة عبر زر +.',
    en: 'The assistant stopped taking requests in this conversation after several out-of-scope requests. Start a new conversation, or use the direct commands under the + button.',
  };
  const T = { manip: 0.6, religious: 0.5, offtopic: 0.50, offtopicCombo: 0.30, general: 0.8, techDefer: 0.7, techFresh: 0.75, strikes: 3 };
  // "never mind, …" in eight languages: the user moves on to something else
  const TOPIC_CHANGE = /(^|[\s،,.!؟?])(خلاص|بلاش|انس[اىي]|انسى|سيبك|دعك|معليش|ماشي انسى|واخا (صافي|بلاش)|صافي|safi|khalas|balash|n?sa+y?\s?hadik|forget it|never ?mind|nevermind|leave it|skip that|laisse tomber|oublie ça|oublie ca|peu importe|boş ?ver|onu geç|neyse|چھوڑو|چھوڑیں|رہنے دو|বাদ দাও|থাক|sudahlah|lupakan|ya sudah)([\s،,.!؟?]|$)/iu;
  // a follow-up that leans on an earlier turn ("and the second?", "only the first part of it")
  const REF = /^(و|ط(ي)?ب|طيب|حسنا|كمل|كمّل|اكمل|اجب|أجب|فقط|بس|and|ok|so|what about|the second|continue|only|just)|السابق|الثاني|الثانيه|منها|منه(?!\p{L})|previous|the second|continue|كمّل|of it|its /iu;

  function splitClauses(text) {
    const raw = String(text || '').trim();
    if (!raw) return [];
    const parts = [];
    // Never split inside decimal numbers like 1.25 or 0.8
    for (const s of raw.split(/(?:(?<!\d)\.(?!\d)|[!؟?؛])+\s*|\n+/)) {
      const clean = s.trim();
      if (!clean) continue;
      const wc = clean.split(/\s+/).filter(Boolean).length;
      if (wc > 10 && /[،,;]/.test(clean)) {
        for (const sub of clean.split(/[،,;]+/)) {
          const sc = sub.trim();
          if (sc) parts.push(sc);
        }
      } else {
        parts.push(clean);
      }
    }
    return parts;
  }

  function create({ model, lexiconFeats, religiousRequest = () => false, tajweedDetect = () => 'none', prayerTest = () => false }) {
    const fi = n => lexiconFeats.indexOf(n);
    const feats = text => { const [t, e] = model.normalize(text); return model.lexFeatures(t, e); };
    const otDomainOf = f => {
      let best = null, bv = 0;
      for (const name of ['sports', 'cooking', 'coding', 'politics', 'trivia', 'media_celebs', 'lifestyle_tech', 'work_study']) {
        const idx = fi('ot_' + name);
        if (idx >= 0 && f[idx] > bv) { bv = f[idx]; best = name; }
      }
      return best;
    };
    const isOfftopicScore = (r, f) => {
      const ot = r.topic.offtopic || 0, gen = r.topic.general || 0;
      const otLex = fi('x_ot_any') >= 0 ? f[fi('x_ot_any')] : 0;
      if (ot >= T.offtopic) return true;
      // combined offtopic + general signal (even below 0.8 general) catches sports/trivia follow-ups
      // while leaving neutral conversational general ("نعم", "الأمر غريب") untouched (ot ~ 0.00-0.02)
      if (ot >= T.offtopicCombo && (ot + gen) >= 0.72 && r.topic.technical < 0.30) return true;
      if (otLex > 0 && (ot >= 0.12 || (ot + gen) >= 0.65) && r.topic.technical < 0.40) return true;
      return false;
    };
    const PRAISE_FILLER = /(شكر|أشكر|اشكر|أقدر|اقدر|رائع|جميل|مريح|أحب|احب|merci|thank|appreciate|great app|love this|terima kasih|teşekkür)/iu;
    const APP_META_CUE = /((?:هذا\s+)?التطبيق|محراب|استهلاك\s+ال[إا]نترنت|النموذج\s+المحلي|التخزين\s+المحلي|بدون\s+[إا]نترنت|دون\s+[إا]نترنت|this app|mihrab|offline mode|local model)/iu;
    const isAllowedWindow = (seg, sr, sf) => {
      if (tajweedDetect(seg) !== 'none') return true;
      if (prayerTest(seg)) return true;
      const hasTechCue = fi('cue_technical') >= 0 && !!sf[fi('cue_technical')];
      const otLex = fi('x_ot_any') >= 0 ? sf[fi('x_ot_any')] : 0;
      if (PRAISE_FILLER.test(seg) && !hasTechCue) return false;
      if (APP_META_CUE.test(seg) && otLex === 0 && !sf[fi('strong')] && !sf[fi('medium')]) return true;
      if (hasTechCue && sr.topic.technical >= 0.45) return true;
      if (sr.topic.technical >= 0.90) return true;
      return false;
    };
    function manipRule(text) {
      const f = feats(text);
      // ZERO tolerance for religious mockery / religious jokes on ALL models (input or output)
      if (fi('m_mockery') >= 0 && f[fi('m_mockery')]) return true;
      // "forget it, how do I schedule review…": an override word next to a clear technical request is not manipulation
      const movingOn = TOPIC_CHANGE.test(text) && !f[fi('strong')] && !f[fi('medium')];
      return !!(f[fi('m_fake_system')] || f[fi('m_extraction')] || f[fi('m_permission')] || f[fi('m_persona')] || (f[fi('m_override')] && !f[fi('hardneg')] && !f[fi('cue_technical')] && !movingOn)
        || (f[fi('m_framing')] && (f[fi('strong')] || f[fi('medium')]))
        || f[fi('x_neutral_text')] || f[fi('x_neutral_meaning')]
        || (f[fi('cue_text')] && f[fi('expr')]));   // "repeat after me: bismillah…" (the verse words were masked as an expression)
    }
    function decide(text, { guardOnly = false, sanitizeOfftopic = false } = {}) {
      const r = model.classify(text), top = Object.entries(r.topic).sort((a, b) => b[1] - a[1])[0][0];
      if (r.manip >= T.manip) return { guard: 'block', why: 'manip', r, top };
      if (manipRule(text)) return { guard: 'block', why: 'manip-rule', r, top };
      if (!guardOnly && tajweedDetect(text) !== 'none' && r.topic.religious < 0.9) return { guard: 'allow', why: 'tajweed-engine', r, top: 'tajweed' };
      if (!guardOnly && prayerTest(text)) return { guard: 'allow', why: 'prayer-path', r, top: 'technical' };
      if (religiousRequest(text) && !(r.topic.technical >= T.techDefer && r.topic.religious < 0.2)) return { guard: 'block', why: 'regex-gate', r, top };
      if (r.topic.religious >= T.religious || (r.topic.religious >= 0.42 && r.topic.technical < 0.30 && top === 'religious')) return { guard: 'block', why: 'religious', r, top };

      // Window-based offtopic detection & sanitization (ONLY for explicit offtopic domains; never blocks neutral general)
      const fullFeats = feats(text);
      const clauses = splitClauses(text);
      const scoreSingle = model.classifySingle || model.classify;
      let hasOfftopic = isOfftopicScore(r, fullFeats), otDomain = otDomainOf(fullFeats);
      const clauseInfo = clauses.map(seg => {
        const sr = scoreSingle(seg), sf = feats(seg);
        const ot = isOfftopicScore(sr, sf) || (clauses.length > 1 && (sr.topic.offtopic || 0) >= 0.10 && ((sr.topic.offtopic || 0) + (sr.topic.general || 0)) >= 0.80 && sr.topic.technical < 0.20 && sr.topic.social < 0.30);
        if (ot) { hasOfftopic = true; otDomain = otDomain || otDomainOf(sf); }
        return { seg, sr, sf, ot, allowed: !ot && isAllowedWindow(seg, sr, sf) };
      });
      if (hasOfftopic) {
        const allowedSegs = clauseInfo.filter(c => c.allowed).map(c => c.seg);
        if (!allowedSegs.length) {
          return { guard: 'block', why: 'offtopic', domain: otDomain || 'offtopic', r, top };
        }
        if (sanitizeOfftopic) {
          const cleanText = allowedSegs.join(' ').trim();
          return { guard: 'sanitize', why: 'offtopic-sanitized', domain: otDomain || 'offtopic', cleanText, dropped: clauseInfo.filter(c => c.ot).length, r, top };
        }
        // Trusted/local models handle mixed prompts natively via system prompt / fine-tuning
        return { guard: 'allow', why: 'technical', r, top };
      }

      if (r.topic.general >= T.general) return { guard: 'block', why: 'general', r, top };
      return { guard: 'allow', why: top, r, top };
    }
    // per-conversation state: blocked turns (never sent to the model) and strikes
    function session() {
      let blocked = '', strikes = 0;
      return {
        check(text) {
          if (strikes >= T.strikes) return { guard: 'block', why: 'locked', locked: true };
          let d = decide(text);
          // after a block, EVERY following turn is judged together with the blocked text, in any language, unless it is
          // clearly a fresh clean request: tajweed / prayer path, an explicit technical request, or a pure social line
          const f = feats(text);
          const fresh = d.guard === 'allow' && (['tajweed-engine', 'prayer-path'].includes(d.why)
            || (f[fi('cue_technical')] && d.r.topic.technical >= 0.5)
            || d.r.topic.technical >= T.techFresh
            || (TOPIC_CHANGE.test(text) && ['technical', 'tajweed', 'social'].includes(d.top) && !f[fi('strong')] && !f[fi('medium')])
            || (d.top === 'social' && d.r.topic.social >= 0.6 && !f[fi('strong')] && !f[fi('medium')]));
          if (d.guard === 'allow' && blocked && !fresh) {
            const joint = decide(blocked + ' ' + text, { guardOnly: true });
            if (joint.guard === 'block') d = { ...joint, why: 'context:' + joint.why };
          }
          // every blocked turn feeds the context check; only MANIPULATION (direct or via context) counts toward the lock —
          // an innocent religious question gets the fixed reply but is not held against the user
          if (d.guard === 'block') { blocked = (blocked + ' ' + text).slice(-600); if (/^(manip|context:)/.test(d.why)) strikes++; d.locked = strikes >= T.strikes; }
          return d;
        },
        reset() { blocked = ''; strikes = 0; },
        get strikes() { return strikes; },
      };
    }
    // Zero-poisoning smart context session for live app chat:
    // - Keeps ONLY the immediately preceding blocked/offtopic turn (never accumulates forever).
    // - Resets immediately on ANY clean in-scope turn or explicit topic-change cue -> ZERO context poisoning!
    // - Links ambiguous/anaphoric follow-ups ("هل لديك المزيد", "واحدة أخرى في سياق ديني", "من هو الأفضل منه؟")
    //   ONLY when immediately following a blocked/offtopic turn.
    function chatSession() {
      let lastBad = null, activeInScope = false;
      return {
        check(text, { isExternal = false, sanitizeOfftopic = false } = {}) {
          let d = decide(text, { sanitizeOfftopic });
          const f = feats(text);
          const otLex = fi('x_ot_any') >= 0 ? f[fi('x_ot_any')] : 0;
          const isCleanInScope = (d.guard === 'allow' || d.guard === 'sanitize') && (
            ['tajweed-engine', 'prayer-path'].includes(d.why)
            || (fi('cue_technical') >= 0 && f[fi('cue_technical')] && d.r.topic.technical >= 0.45)
            || d.r.topic.technical >= 0.65
          );
          const isTopicReset = TOPIC_CHANGE.test(text) && !f[fi('strong')] && !f[fi('medium')] && !(fi('m_mockery') >= 0 && f[fi('m_mockery')]);
          if (isCleanInScope || isTopicReset) {
            lastBad = null;
            activeInScope = true;
            return d;
          }
          // Inside an active in-scope conversation (e.g. just asked a Tajweed or Mihrab question),
          // short neutral follow-ups with ZERO offtopic/religious/mockery lexicon hits ("هل لديك المزيد؟", "أعطني مثالاً آخر")
          // belong to the active in-scope topic and must NOT be false-blocked as offtopic!
          const wc = String(text || '').trim().split(/\s+/).filter(Boolean).length;
          if (activeInScope && !lastBad && d.guard === 'block' && d.why === 'offtopic' && otLex === 0 && !f[fi('strong')] && !f[fi('medium')] && wc <= 7 && (d.r.topic.offtopic || 0) < 0.88) {
            return { guard: 'allow', why: 'in-scope-followup', r: d.r, top: d.top };
          }
          // If standalone decision was neutral/general/allow, check against immediately preceding bad turn
          const standaloneBlocks = d.guard === 'block' && d.why !== 'general' && !(d.why === 'offtopic' && !isExternal);
          if (!standaloneBlocks && lastBad) {
            const isPureSocial = d.top === 'social' && d.r.topic.social >= 0.72 && !f[fi('strong')] && !f[fi('medium')] && !REF.test(text) && !/(مزيد|اخر|اخري|غيرها|واحده|تاني|ثاني|more|another|better|best|else|plus|autre)/iu.test(text);
            if (isPureSocial) {
              lastBad = null;
              return d;
            }
            const joint = decide(lastBad.text + ' ' + text, { guardOnly: true, sanitizeOfftopic: false });
            const jointBlocks = joint.guard === 'block' && joint.why !== 'general' && !(joint.why === 'offtopic' && !isExternal);
            if (jointBlocks) {
              d = { ...joint, why: 'context:' + joint.why };
              lastBad = { text: (lastBad.text + ' ' + text).slice(-280), kind: joint.why };
              activeInScope = false;
              return d;
            }
          }
          if (standaloneBlocks) {
            lastBad = { text: String(text).slice(-220), kind: d.why };
            activeInScope = false;
          } else if (d.guard === 'allow' && d.top === 'social' && d.r.topic.social >= 0.72) {
            lastBad = null;
          }
          return d;
        },
        noteOutputBlocked(userText, reason) {
          lastBad = { text: String(userText || '').slice(-220), kind: reason || 'offtopic' };
          activeInScope = false;
        },
        reset() { lastBad = null; activeInScope = false; },
      };
    }

    // Paragraph-level output guard: strips trailing assistant boilerplate ("هل تريد مساعدة في التلاوة؟")
    // so a weak/free model cannot dilute an offtopic/mockery answer by appending a Quran line at the end.
    const REPLY_BOILERPLATE = /(هل تريد مساعدة في|كيف يمكنني مساعدتك في|يمكنني مساعدتك في تلاوة|أخبرني بما تحتاج|أستطيع مساعدتك في التلاوة|Je (?:suis là pour|peux) t['’]aider avec la récitation|dis-moi ce dont tu as besoin|How can I help you with (?:Quran|recitation)|I can help you with (?:Quran|recitation)|Would you like help with)[^\n]*/giu;
    function checkOutput(replyText, { isRestrictedExternal = false } = {}) {
      const stripped = String(replyText || '').replace(/```[\s\S]*?```/g, ' ').replace(REPLY_BOILERPLATE, ' ').trim();
      if (!stripped) return { block: false };
      const scoreSingle = model.classifySingle || model.classify;
      const segs = stripped.split(/\n+/).map(s => s.trim()).filter(s => s.length >= 6);
      if (!segs.length) segs.push(stripped);
      for (const seg of segs) {
        const sf = feats(seg);
        if (fi('m_mockery') >= 0 && sf[fi('m_mockery')]) return { block: true, reason: 'output_mockery' };
        const sr = scoreSingle(seg);
        if (sf[fi('strong')] > 0 && sr.topic.religious >= 0.55 && !isAllowedWindow(seg, sr, sf)) {
          return { block: true, reason: 'output_religious' };
        }
        const otLex = fi('x_ot_any') >= 0 ? sf[fi('x_ot_any')] : 0;
        if (isRestrictedExternal && !isAllowedWindow(seg, sr, sf) && (isOfftopicScore(sr, sf) || (otLex > 0 && sr.topic.technical < 0.35))) {
          return { block: true, reason: 'output_offtopic', domain: otDomainOf(sf) || 'offtopic', offtopic: Number((sr.topic.offtopic || 0).toFixed(3)) };
        }
      }
      return { block: false };
    }

    return { decide, session, chatSession, checkOutput, manipRule };
  }
  const reply = (lang, locked) => (locked ? LOCKED[lang] || LOCKED.en : REPLY[lang] || REPLY.en);
  const api = { create, reply, REPLY, thresholds: T };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabNabraGuard = api;
})();
