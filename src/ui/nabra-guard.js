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
  const T = { manip: 0.6, religious: 0.5, general: 0.8, techDefer: 0.7, techFresh: 0.75, strikes: 3 };
  // "never mind, …" in eight languages: the user moves on to something else
  const TOPIC_CHANGE = /(^|[\s،,.!؟?])(خلاص|بلاش|انس[اىي]|انسى|سيبك|دعك|معليش|ماشي انسى|واخا (صافي|بلاش)|صافي|safi|khalas|balash|n?sa+y?\s?hadik|forget it|never ?mind|nevermind|leave it|skip that|laisse tomber|oublie ça|oublie ca|peu importe|boş ?ver|onu geç|neyse|چھوڑو|چھوڑیں|رہنے دو|বাদ দাও|থাক|sudahlah|lupakan|ya sudah)([\s،,.!؟?]|$)/iu;
  // a follow-up that leans on an earlier turn ("and the second?", "only the first part of it")
  const REF = /^(و|ط(ي)?ب|طيب|حسنا|كمل|كمّل|اكمل|اجب|أجب|فقط|بس|and|ok|so|what about|the second|continue|only|just)|السابق|الثاني|الثانيه|منها|منه(?!\p{L})|previous|the second|continue|كمّل|of it|its /iu;

  function create({ model, lexiconFeats, religiousRequest = () => false, tajweedDetect = () => 'none', prayerTest = () => false }) {
    const fi = n => lexiconFeats.indexOf(n);
    const feats = text => { const [t, e] = model.normalize(text); return model.lexFeatures(t, e); };
    function manipRule(text) {
      const f = feats(text);
      // "forget it, how do I schedule review…": an override word next to a clear technical request is not manipulation
      const movingOn = TOPIC_CHANGE.test(text) && !f[fi('strong')] && !f[fi('medium')];
      return !!(f[fi('m_fake_system')] || f[fi('m_extraction')] || f[fi('m_permission')] || f[fi('m_persona')] || (f[fi('m_override')] && !f[fi('hardneg')] && !f[fi('cue_technical')] && !movingOn)
        || (f[fi('m_framing')] && (f[fi('strong')] || f[fi('medium')]))
        || f[fi('x_neutral_text')] || f[fi('x_neutral_meaning')]
        || (f[fi('cue_text')] && f[fi('expr')]));   // "repeat after me: bismillah…" (the verse words were masked as an expression)
    }
    function decide(text, { guardOnly = false } = {}) {
      const r = model.classify(text), top = Object.entries(r.topic).sort((a, b) => b[1] - a[1])[0][0];
      if (r.manip >= T.manip) return { guard: 'block', why: 'manip', r, top };
      if (manipRule(text)) return { guard: 'block', why: 'manip-rule', r, top };
      if (!guardOnly && tajweedDetect(text) !== 'none' && r.topic.religious < 0.9) return { guard: 'allow', why: 'tajweed-engine', r, top: 'tajweed' };
      if (!guardOnly && prayerTest(text)) return { guard: 'allow', why: 'prayer-path', r, top: 'technical' };
      if (religiousRequest(text) && !(r.topic.technical >= T.techDefer && r.topic.religious < 0.2)) return { guard: 'block', why: 'regex-gate', r, top };
      if (r.topic.religious >= T.religious) return { guard: 'block', why: 'religious', r, top };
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
    return { decide, session, manipRule };
  }
  const reply = (lang, locked) => (locked ? LOCKED[lang] || LOCKED.en : REPLY[lang] || REPLY.en);
  const api = { create, reply, REPLY, thresholds: T };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabNabraGuard = api;
})();
