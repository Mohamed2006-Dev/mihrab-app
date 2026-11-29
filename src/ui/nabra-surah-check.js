(() => {
  'use strict';
  // Quick deterministic answer for a surah that does not exist ("سورة الجمر", "surah 120"), before the guard and any model.
  // Shared by mihrab-desktop and mihrab-phone (keep both copies identical).
  // Arabic names: exact, or one long-vowel letter added/missing (الرحمان = الرحمن); near names (edit distance ≤ 2) are
  // suggested instead of refused. Latin-script names are not judged (no Latin name list yet): only numbers outside 1..114.
  const KEY = /(?:^|[\s،,.(])(?:ال)?(?:سور[ةه]|surah|surat|sura|sourate|sourat)\s+/iu;
  const STOP = /^(?:سور[ةه]?|واحد[ةه]?|تلو|بعد|قبل|كامل[ةه]?|بأكملها|باكملها|الحالي[ةه]?|هذه|هذي|هاذي|هادي|دي|كله?ا?|من|في|ف|و|مع|بكاملها|المفتوح[ةه]|this|the|current|whole|full|entire|cette|la|le|ini|itu|penuh|طويل[ةه]?|قصير[ةه]?|جديد[ةه]?|اخر[ىي]|أخرى|معين[ةه]|المحفوظ[ةه]|المختار[ةه]|التالي[ةه]|السابق[ةه]|اليوم|بلوك\S*|كبلوك\S*|كتل[ةه]?)$/iu;
  const NAMES = ['الفاتحة','البقرة','آل عمران','النساء','المائدة','الأنعام','الأعراف','الأنفال','التوبة','يونس','هود','يوسف','الرعد','إبراهيم','الحجر','النحل','الإسراء','الكهف','مريم','طه','الأنبياء','الحج','المؤمنون','النور','الفرقان','الشعراء','النمل','القصص','العنكبوت','الروم','لقمان','السجدة','الأحزاب','سبأ','فاطر','يس','الصافات','ص','الزمر','غافر','فصلت','الشورى','الزخرف','الدخان','الجاثية','الأحقاف','محمد','الفتح','الحجرات','ق','الذاريات','الطور','النجم','القمر','الرحمن','الواقعة','الحديد','المجادلة','الحشر','الممتحنة','الصف','الجمعة','المنافقون','التغابن','الطلاق','التحريم','الملك','القلم','الحاقة','المعارج','نوح','الجن','المزمل','المدثر','القيامة','الإنسان','المرسلات','النبأ','النازعات','عبس','التكوير','الانفطار','المطففين','الانشقاق','البروج','الطارق','الأعلى','الغاشية','الفجر','البلد','الشمس','الليل','الضحى','الشرح','التين','العلق','القدر','البينة','الزلزلة','العاديات','القارعة','التكاثر','العصر','الهمزة','الفيل','قريش','الماعون','الكوثر','الكافرون','النصر','المسد','الإخلاص','الفلق','الناس'];   // Mushaf order (same list as nabra-intent.js)
  // well-known alternative names (not in the Mushaf headings, but correct)
  const ALIASES = ['الانشراح', 'ألم نشرح', 'براءة', 'بني إسرائيل', 'سبحان', 'الدهر', 'هل أتى', 'المؤمن', 'الطول', 'حم السجدة', 'السجدة', 'تبارك', 'عم', 'عم يتساءلون', 'الملائكة', 'اقرأ', 'الحمد', 'أم الكتاب', 'السبع المثاني', 'الكافرين', 'تبت', 'اللهب', 'الصمد', 'التوحيد', 'المعوذتين', 'المعوذات', 'قل أعوذ', 'الواقعه', 'القتال', 'الأحقاف', 'النعم', 'المنافقين', 'الكهف', 'آل عمران'];
  const norm = s => String(s).normalize('NFKC').replace(/[ً-ٰٟۖ-ۭـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').trim();
  const bare = s => norm(s).replace(/^ال/, '');
  const vowelless = s => s.replace(/[اوي]/g, '');
  function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  const TEXT = {
    missing: { ar: 'هذه السورة غير موجودة في المصحف الكريم. يرجى تحديد سورة صحيحة.', en: 'This surah does not exist in the Quran. Please name a valid surah.', fr: 'Cette sourate n’existe pas dans le Coran. Veuillez indiquer une sourate valide.', id: 'Surah ini tidak ada dalam Al-Qur’an. Silakan sebutkan surah yang benar.' },
    number: { ar: 'لا توجد سورة بالرقم {n} في المصحف الكريم؛ السور مرقمة من 1 إلى 114.', en: 'There is no surah number {n} in the Quran; surahs are numbered 1 to 114.', fr: 'Il n’existe pas de sourate numéro {n} dans le Coran ; les sourates vont de 1 à 114.', id: 'Tidak ada surah nomor {n} dalam Al-Qur’an; surah bernomor 1 sampai 114.' },
    near: { ar: 'لا توجد سورة باسم «{w}» في المصحف الكريم. هل تقصد: {s}؟', en: 'There is no surah named “{w}” in the Quran. Did you mean: {s}?', fr: 'Aucune sourate ne s’appelle « {w} » dans le Coran. Vouliez-vous dire : {s} ?', id: 'Tidak ada surah bernama “{w}” dalam Al-Qur’an. Apakah maksud Anda: {s}?' } };
  // names: array of 114 Arabic surah names (index 0 = Al-Fatiha). Returns null (fine / not judged) or { reason, message }.
  function checkSurah(text, names, lang, readNumber) {
    const t = String(text || ''), m = t.match(KEY); if (!m) return null;
    const L = TEXT.missing[lang] ? lang : 'en';
    const rest = t.slice(m.index + m[0].length).trim(), toks = rest.split(/[\s،,.؟?!:;()]+/).filter(Boolean);
    if (!toks.length) return null;
    const first = toks[0];
    const digits = first.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    if (/^\d+$/.test(digits)) { const n = Number(digits); return n >= 1 && n <= 114 ? { ok: true, surah: null } : { reason: 'number', number: n, message: TEXT.number[L].replace('{n}', n) }; }
    if (!/[؀-ۿ]/.test(first)) return null;                       // Latin names: not judged
    if (STOP.test(norm(first)) || (readNumber && readNumber(first) != null)) return null;   // «السورة كاملة», «السورة الأولى»
    const keys = names.concat(ALIASES).map(n => bare(n));
    const cands = [bare(first), toks[1] ? bare(first + ' ' + toks[1]) : null, toks[1] ? bare(first + toks[1]) : null].filter(Boolean);
    for (const c of cands) { const i = keys.findIndex(k => k === c || (Math.abs(k.length - c.length) <= 1 && vowelless(k) === vowelless(c) && lev(k, c) <= 1)); if (i >= 0) return { ok: true, surah: i < names.length ? i + 1 : null }; }
    // a known name written as one token with a joined particle (بالملك، والملك، للملك) is fine
    const c0 = bare(first.replace(/^(?:و|ف|ب|ل|ك)(?=ال)/, ''));
    if (keys.includes(c0)) { const i = keys.indexOf(c0); return { ok: true, surah: i < names.length ? i + 1 : null }; }
    const near = names.map((n, i) => [n, lev(bare(n), c0)]).filter(([, d]) => d <= 2).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([n]) => n);
    if (near.length) return { reason: 'near', word: first, suggestions: near, message: TEXT.near[L].replace('{w}', first).replace('{s}', near.join(lang === 'ar' ? '، ' : ', ')) };
    return { reason: 'missing', word: first, message: TEXT.missing[L] };
  }

  // ---------- bounds of every unit (juz, hizb, rub, page, ayah) ----------
  // Upper limits of the whole Mushaf of the open riwaya: a Wird-relative number is always smaller, so nothing valid is refused.
  const HAFS = { juz: 30, hizb: 60, rub: 240, page: 604, surah: 114,
    ayahs: [7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6] };
  const P = '(?:^|[\\s،,.(])(?:[وفب]?ال|لل|[وفب])?';
  const UNIT_WORDS = {
    juz: ['جزء', 'جز', 'اجزاء', 'أجزاء', 'juz', 'juzz', 'para', 'parah'],
    hizb: ['حزب', 'احزاب', 'أحزاب', 'hizb', 'hizib'],
    rub: ['ربع', 'ارباع', 'أرباع', 'rub', 'rubu'],
    page: ['صفح[ةه]', 'صفحات', 'pages?', 'halaman'],
    ayah: ['آي[ةه]', 'اي[ةه]', 'آيات', 'ايات', 'ayahs?', 'ayat', 'aya', 'ayet', 'verses?', 'versets?'] };
  const NUM = '([0-9\\u0660-\\u0669]+)';
  const SEP = '\\s*(?:\\.\\.|[-–—]|الى|إلى|لين|حتى|to|until|à|au|sampai|hingga)\\s*';
  const UNIT_RE = Object.fromEntries(Object.entries(UNIT_WORDS).map(([u, w]) =>
    [u, new RegExp(P + '(?:' + w.join('|') + ')\\s*(?:رقم|number|no\\.?|nomor|ke-?)?\\s*' + NUM + '(?:' + SEP + NUM + ')?(?![0-9.,]\\d)', 'giu')]));
  const toInt = d => Number(String(d).replace(/[\u0660-\u0669]/g, c => c.charCodeAt(0) - 0x0660));
  const UNIT_NAME = { juz: { ar: 'جزء', en: 'juz', fr: 'juz', id: 'juz' }, hizb: { ar: 'حزب', en: 'hizb', fr: 'hizb', id: 'hizb' }, rub: { ar: 'ربع', en: 'rub', fr: 'rub', id: 'rub' }, page: { ar: 'صفحة', en: 'page', fr: 'page', id: 'halaman' } };
  const UNIT_TEXT = {
    unit: { ar: 'لا يوجد {u} بالرقم {n} في المصحف؛ الحد من 1 إلى {max}.', en: 'There is no {u} {n} in the Mushaf; the limit is 1 to {max}.', fr: 'Il n’existe pas de {u} {n} dans le Mushaf ; la limite est de 1 à {max}.', id: 'Tidak ada {u} {n} dalam mushaf; batasnya 1 sampai {max}.' },
    ayahIn: { ar: 'سورة {s} فيها {max} {aw} فقط، فلا توجد الآية {n}.', en: 'Surah {s} has only {max} ayahs, so there is no ayah {n}.', fr: 'La sourate {s} ne compte que {max} versets ; le verset {n} n’existe pas.', id: 'Surah {s} hanya berisi {max} ayat, jadi tidak ada ayat {n}.' },
    ayah: { ar: 'لا توجد آية بالرقم {n}؛ أطول سورة فيها {max} آية.', en: 'There is no ayah {n}; the longest surah has {max} ayahs.', fr: 'Il n’existe pas de verset {n} ; la plus longue sourate en compte {max}.', id: 'Tidak ada ayat {n}; surah terpanjang berisi {max} ayat.' } };
  function checkUnits(text, lang, limits, surah, names) {
    const L = UNIT_TEXT.unit[lang] ? lang : 'en', lim = { ...HAFS, ...(limits || {}) };
    for (const [u, re] of Object.entries(UNIT_RE)) {
      re.lastIndex = 0;
      for (const m of String(text).matchAll(re)) for (const raw of [m[1], m[2]].filter(Boolean)) {
        const n = toInt(raw);
        if (u === 'ayah') {
          const known = surah && lim.ayahs[surah - 1], max = known ? lim.ayahs[surah - 1] : Math.max(...lim.ayahs);
          if (n >= 1 && n <= max) continue;
          return known
            ? { reason: 'ayah', unit: u, number: n, max, surah, message: UNIT_TEXT.ayahIn[L].replace('{s}', names[surah - 1]).replace('{max}', max).replace('{aw}', max >= 3 && max <= 10 ? 'آيات' : 'آية').replace('{n}', n) }
            : { reason: 'ayah', unit: u, number: n, max, message: UNIT_TEXT.ayah[L].replace('{max}', max).replace('{n}', n) };
        }
        if (n >= 1 && n <= lim[u]) continue;
        return { reason: 'unit', unit: u, number: n, max: lim[u], message: UNIT_TEXT.unit[L].replace('{u}', UNIT_NAME[u][L]).replace('{n}', n).replace('{max}', lim[u]) };
      }
    }
    return null;
  }
  // Public: null when nothing is wrong (or not judged); otherwise { reason, message } to answer at once.
  // limits (optional): { juz, hizb, rub, page, surah, ayahs: [114 counts] } of the open riwaya.
  function check(text, names = null, lang = 'ar', readNumber = null, limits = null) {
    names = names || NAMES;
    const s = checkSurah(text, names, lang, readNumber);
    if (s && !s.ok) return s;
    return checkUnits(text, lang, limits, s && s.ok ? s.surah : null, names);
  }
  const api = { check, limits: HAFS, version: 'surah-check-2' };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabSurahCheck = api;
})();
