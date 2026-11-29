(() => {
  'use strict';
  // Deterministic request path for Nabra: natural request -> typed IR -> live-Wird number resolution -> DSL -> real parser.
  // No language model is involved. Unclear or missing values become a short clarification, never a guessed value.
  // Shared by mihrab-desktop and mihrab-phone (keep both copies identical). Pure data + callbacks: no DOM, no network.
  const UNITS = ['ayah', 'surah', 'page', 'rub', 'hizb', 'juz'];
  const SIZE = { ayah: 0, page: 1, rub: 2, surah: 2, hizb: 3, juz: 4 };
  const SURAH_AR = ['الفاتحة','البقرة','آل عمران','النساء','المائدة','الأنعام','الأعراف','الأنفال','التوبة','يونس','هود','يوسف','الرعد','إبراهيم','الحجر','النحل','الإسراء','الكهف','مريم','طه','الأنبياء','الحج','المؤمنون','النور','الفرقان','الشعراء','النمل','القصص','العنكبوت','الروم','لقمان','السجدة','الأحزاب','سبأ','فاطر','يس','الصافات','ص','الزمر','غافر','فصلت','الشورى','الزخرف','الدخان','الجاثية','الأحقاف','محمد','الفتح','الحجرات','ق','الذاريات','الطور','النجم','القمر','الرحمن','الواقعة','الحديد','المجادلة','الحشر','الممتحنة','الصف','الجمعة','المنافقون','التغابن','الطلاق','التحريم','الملك','القلم','الحاقة','المعارج','نوح','الجن','المزمل','المدثر','القيامة','الإنسان','المرسلات','النبأ','النازعات','عبس','التكوير','الانفطار','المطففين','الانشقاق','البروج','الطارق','الأعلى','الغاشية','الفجر','البلد','الشمس','الليل','الضحى','الشرح','التين','العلق','القدر','البينة','الزلزلة','العاديات','القارعة','التكاثر','العصر','الهمزة','الفيل','قريش','الماعون','الكوثر','الكافرون','النصر','المسد','الإخلاص','الفلق','الناس'];

  // ---------- normalization ----------
  function normalize(text) {
    return String(text).normalize('NFKC')
      .replace(/[ً-ٰٟـ]/g, '')                 // Arabic diacritics + tatweel
      .replace(/[أإآٱ]/g, 'ا').replace(/ک/g, 'ك').replace(/[یىےۓ]/g, 'ي').replace(/[ہۃ]/g, 'ه').replace(/ة(?=\s|$|[^\p{L}])/gu, 'ه')
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0))
      .replace(/[০-৯]/g, d => String(d.charCodeAt(0) - 0x9E6))
      .replace(/[،؛]/g, ',').replace(/[’‘`´]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
  }
  const nameKey = s => normalize(s).replace(/^(al|an|ar|as|at|ad|az|ash|adh)[-\s']+/u, '').replace(/^ال/u, '').replace(/[-\s'.]/g, '').replace(/ah$/u, 'a');   // Qiyamah ~ Qiyama

  // ---------- lexicon (normalized forms) ----------
  const lexNorm = p => p.replace(/[أإآٱ]/g, 'ا').replace(/ک/g, 'ك').replace(/[یىےۓ]/g, 'ي').replace(/[ہۃة]/g, 'ه');
  const L = '(?<![\\p{L}\\p{N}])', R = '(?![\\p{L}])';
  const unitWords = {
    ayah: "ايات|ايه|اية|الايات|الايه|لايه|ayahs?|ayat|ayet\\p{L}*|verses?|versets?|آیات|آیت|ایت|আয়াত\\S*",
    surah: "سوره|السوره|سورت|سورہ|সুরা\\S*|suras?|surahs?|surat|sourates?|sure\\p{L}*|chapter|সূরা\\S*",
    page: "صفحات|صفحه|الصفحه|الصفحات|صفحہ|pages?|sayfa\\p{L}*|halaman|পৃষ্ঠা\\S*",
    rub: "ارباع|ربع|الربع|rub'?|roub'?|quarter|quart|seperempat|রুব\\S*",
    hizb: "احزاب|حزب|الحزب|hizb|hizib|হিযব\\S*",
    juz: "اجزاء|جزء|الجزء|پاره|پارہ|juz'?|jouz'?|cüz\\p{L}*|cuz\\p{L}*|para|জুয\\S*|পারা"
  };
  for (const k of Object.keys(unitWords)) unitWords[k] = lexNorm(unitWords[k]);
  const unitAlternation = Object.values(unitWords).join('|');
  const unitRe = new RegExp(L + '(?:[وفب]?لل|[وفبل])?(' + Object.entries(unitWords).map(([u, w]) => '(?<' + u + '>' + w + ')').join('|') + ')' + R, 'giu');
  const COUNT_NOUN = lexNorm("مرات|مره|times?|x|fois|kez|kere|defa|kat|بار|دفعه|دفعہ|বার|kali");
  const WORD_NUM = {
    1: 'واحده|واحد|one|une|un|bir|ایک|এক|satu|sekali', 2: 'اثنتين|اثنين|two|deux|iki|دو|দুই|dua', 3: 'ثلاث|ثلاثه|three|trois|üç|uc|تین|তিন|tiga',
    4: 'اربع|اربعه|four|quatre|dört|dort|چار|চার|empat', 5: 'خمس|خمسه|five|cinq|beş|bes|پانچ|পাঁচ|lima', 6: 'ست|سته|six|altı|alti|چھ|ছয়|enam',
    7: 'سبع|سبعه|seven|sept|yedi|سات|সাত|tujuh', 8: 'ثماني|ثمان|eight|huit|sekiz|آٹھ|আট|delapan', 9: 'تسع|تسعه|nine|neuf|dokuz|نو|নয়|sembilan', 10: 'عشر|عشره|ten|dix|on|دس|দশ|sepuluh'
  };
  const ORDINAL = { 1: 'الاول|الاولي|اول|first|premier|premiere|première|ilk|birinci|پہلا|پہلی|পহলা|প্রথম|pertama', 2: 'الثاني|الثانيه|التاني|التانيه|second|deuxieme|deuxième|ikinci|دوسرا|دوسری|দ্বিতীয়|kedua', 3: 'الثالث|الثالثه|التالت|التالته|third|troisieme|troisième|üçüncü|ucuncu|تیسرا|تیسری|তৃতীয়|ketiga', 4: 'الرابع|الرابعه|fourth|quatrieme|dördüncü|چوتھا|চতুর্থ|keempat', 5: 'الخامس|الخامسه|fifth|cinquieme|cinquième|beşinci|پانچواں|পঞ্চম|kelima',
    6: 'السادس|السادسه|sixth|sixieme|sixième|altıncı|altinci|چھٹا|چھٹی|ষষ্ঠ|keenam', 7: 'السابع|السابعه|seventh|septieme|septième|yedinci|ساتواں|ساتویں|সপ্তম|ketujuh',
    8: 'الثامن|الثامنه|eighth|huitieme|huitième|sekizinci|آٹھواں|آٹھویں|অষ্টম|kedelapan', 9: 'التاسع|التاسعه|ninth|neuvieme|neuvième|dokuzuncu|نواں|نویں|নবম|kesembilan',
    10: 'العاشر|العاشره|tenth|dixieme|dixième|onuncu|دسواں|دسویں|দশম|kesepuluh' };
  const RANGE_SEP = lexNorm("\\s*(?:\\.\\.\\.?|-|–|—|~|to|till|until|through|thru|ile|لحد|لغايه|لغايت|لين|ل(?=\\s*\\d)|الي|حتي|a|à|au|jusqu'?(?:a|à|au)|'?(?:den|dan|ten|tan)|سے|থেকে|sampai|hingga|s/d)\\s*");
  const WORDS = {
    repeat: "كرر|تكرر|نكرر|اكرر|كرري|كرروا|يعيد|تعيد|اعد|عيدلي|عيد لي|عيد|اعاده|تكرار|يكرر|ردد|repeat|repeats|repeating|loop|replay|répète|repete|répéter|repeter|rejoue|tekrarla\\p{L}*|tekrar|دہرائیں|دہراؤ|دوہرائیں|دہرا\\S*|পুনরাবৃত্তি|রিপিট|ulangi|ulang|ulangkan",
    each: "كل|لكل|each|every|chaque|tous les|her|ہر|প্রতিটি|প্রত্যেক|setiap|masing",
    block: "المقطع|مقطع|كمقطع|ككتله|كتله|متتاليه|متتاليتين|together|as a block|as one|block|passage|ensemble|bloc|blok|birlikte|ایک ساتھ|একসাথে|bersama|sekaligus",
    wird: "الورد|ورد|وردي|wird|vird|ورد|ওয়ার্দ|উইর্দ",
    all: "كل|كامل|كله|جميع|whole|entire|all|everything|tout|toute|entier|tüm|bütün|tamam\\p{L}*|پورا|পুরো|সব|seluruh|semua",
    only: "فقط|only|just|uniquement|seulement|sadece|yalnız|صرف|শুধু|hanya|saja",
    clip: "الجزء الذي|ما يقع|داخل حدود|only the part|the part (?:of it )?(?:that|inside)|inside only|uniquement la partie|la partie|içindeki kısm\\p{L}*|کا حصہ|অংশটুকু|bagian yang",
    automatic: "تلقائي\\S*|تلقائيا|اليا|الاليه|بشكل الي|automatic\\S*|automatique\\S*|otomatik\\S*|خودکار|স্বয়ংক্রিয়\\S*|otomatis",
    pause: "انتظر|توقف|وقفه|اسكت|صمت|pause|wait|stop for|attends|attendre|bekle\\p{L}*|duraklat\\p{L}*|رکیں|وقفہ|বিরতি|অপেক্ষা|jeda|tunggu",
    between: "بين الايات|بعد كل|بين كل|before moving|between (?:each|every|the) (?:ayah|verse)s?|after each|entre (?:chaque|les) versets?|après chaque|her ayet\\p{L}* (?:arasında|sonra)|ہر آیت کے بعد|প্রতিটি আয়াতের পর|setiap ayat",
    reply: "بين التكرارات|بين الاعادات|ترديد|للترديد|between (?:the )?(?:repetitions|repeats|replays)|entre les répétitions|tekrarlar arasında|تکرار کے درمیان|পুনরাবৃত্তির মাঝে|antar pengulangan",
    seconds: "ثوان|ثواني|ثانيه|ثانيتين|seconds?|secs?|s|secondes?|saniye|سیکنڈ|সেকেন্ড|detik",
    minutes: "دقائق|دقيقه|دقيقتين|minutes?|mins?|minutes|dakika|منٹ|মিনিট|menit",
    speed: "سرعه|السرعه|speed|vitesse|hız|hiz|رفتار|গতি|kecepatan",
    absolute: "مطلق|في المصحف|من المصحف|absolute|global|in the mushaf|du mushaf|absolu|mutlak|mushaf|مصحف|মুসহাফ",
    relative: "نسبي|من الورد|في الورد|relative|of the wird|in the wird|du wird|vird\\p{L}* içinde|ورد کا|উইর্দের|dalam wird",
    firstN: "اول|first|premiers?|premières?|ilk|پہلے|প্রথম|pertama",
    yes: "نعم|اي|ايوه|اجل|موافق|تمام|حسنا|طيب|اكتب|اكتبه|نفذ|yes|yeah|yep|ok|okay|sure|go ahead|do it|write it|oui|d'accord|vas-?y|evet|tamam|olur|ہاں|جی|ٹھیک|হ্যাঁ|ঠিক আছে|ya|iya|oke|baik",
    no: "لا|كلا|الغ|الغي|no|nope|cancel|non|annule|hayır|hayir|iptal|نہیں|منسوخ|না|বাতিল|tidak|batal|jangan",
    plan: "خطه|خطة|plan|planning|rencana|program|programme|منصوبہ|پلان|পরিকল্পনা|পরিকল্পনা",
    memorize: "حفظ|احفظ|للحفظ|memoriz\\p{L}*|memoris\\p{L}*|mémoris\\p{L}*|hifz|ezber\\p{L}*|حفظ|মুখস্থ|hafal\\p{L}*|menghafal",
    review: "مراجعه|المراجعه|للمراجعه|راجع|review|revision|revise|révision|reviser|réviser|tekrar\\s*(?:için|planı)|murojaah|muraja'?ah|دہرائی|ریویژن|রিভিশন|পুনরালোচনা|mengulang hafalan",
    light: "خفيف\\S*|light|léger|legere|hafif|ہلکا|হালকা|ringan",
    focused: "مكثف\\S*|مركز\\S*|focused|intensive|intense|intensif|yoğun|yogun|گہرا|নিবিড়|fokus"
  };
  for (const k of Object.keys(WORDS)) WORDS[k] = lexNorm(WORDS[k]);
  for (const t of [WORD_NUM, ORDINAL]) for (const k of Object.keys(t)) t[k] = lexNorm(t[k]);
  const has = (text, key) => new RegExp(L + '(?:[وفبل]|[وفبل]?ال)?(?:' + WORDS[key] + ')' + R, 'iu').test(text);
  // Every duration written in the request ("3 ثوان", "ثانيتين", "أربع ثواني", "2 seconds").
  function durations(n) {
    const unit = '(?:' + WORDS.seconds + '|' + WORDS.minutes + ')';
    const words = Object.values(WORD_NUM).join('|');
    const found = [...n.matchAll(new RegExp(L + '(?:[وفبل])?(\\d+(?:[.,]\\d+)?|' + words + ')\\s*' + unit + R, 'giu'))].map(m => m[1]);
    for (const m of n.matchAll(/(?<![\p{L}])(?:[وفبل])?(ثانيتين|دقيقتين)(?![\p{L}])/gu)) found.push(m[1]);
    return found;
  }

  // ---------- small parsers ----------
  function parseCount(text) {
    const n = normalize(text);
    let m = new RegExp(L + '(\\d+)\\s*(?:' + COUNT_NOUN + ')' + R, 'iu').exec(n);
    if (m) return { value: Number(m[1]), index: m.index, length: m[0].length };
    m = /(?<![\p{L}])(\d+)(?:বার)/u.exec(n);
    if (m) return { value: Number(m[1]), index: m.index, length: m[0].length };
    if ((m = new RegExp(L + '(مرتين|مرتان|twice|deux fois|iki kez|iki kere|دو بار|দুইবার|dua kali)' + R, 'iu').exec(n))) return { value: 2, index: m.index, length: m[0].length };
    if ((m = new RegExp(L + '(once|une fois|bir kez|bir kere|ایک بار|একবার|sekali)' + R, 'iu').exec(n))) return { value: 1, index: m.index, length: m[0].length };
    if ((m = new RegExp(L + '(thrice)' + R, 'iu').exec(n))) return { value: 3, index: m.index, length: m[0].length };
    for (const [value, words] of Object.entries(WORD_NUM)) {
      m = new RegExp(L + '(?:' + words + ')\\s*(?:' + COUNT_NOUN + ')' + R, 'iu').exec(n);
      if (m) return { value: Number(value), index: m.index, length: m[0].length };
      m = new RegExp(L + '(?:' + words + ')(?:বার)', 'iu').exec(n);
      if (m) return { value: Number(value), index: m.index, length: m[0].length };
    }
    m = new RegExp(L + '(?:' + COUNT_NOUN + ')\\s*(\\d+)' + R, 'iu').exec(n);   // "x3"
    if (m) return { value: Number(m[1]), index: m.index, length: m[0].length };
    m = /=\s*(\d+)(?!\s*[.\d]*\s*s\b)/u.exec(n);                                        // "= 3" in mixed text
    if (m) return { value: Number(m[1]), index: m.index, length: m[0].length };
    if ((m = new RegExp(L + '(مره واحده|مره فقط)' + R, 'iu').exec(n))) return { value: 1, index: m.index, length: m[0].length };
    // A count word with a number we cannot read ("عشرين مرة") must become a question, never a guessed count.
    return null;
  }
  function parseDuration(n) {
    const m = new RegExp(L + '(\\d+(?:[.,]\\d+)?)\\s*(' + WORDS.seconds + '|' + WORDS.minutes + ')' + R, 'iu').exec(n);
    if (!m) { if (/ثانيتين/.test(n)) return { seconds: 2 }; if (/دقيقتين/.test(n)) return { seconds: 120 }; return null; }
    const value = Number(m[1].replace(',', '.'));
    return { seconds: new RegExp('^(?:' + WORDS.minutes + ')$', 'iu').test(m[2]) ? value * 60 : value, index: m.index, length: m[0].length };
  }
  function parseSpeed(n) {
    const m = new RegExp(L + '(?:' + WORDS.speed + ')\\s*(?:=|:|الي|to|à|a|ke|কে)?\\s*(\\d+(?:[.,]\\d+)?)', 'iu').exec(n) || /(\d+(?:[.,]\d+)?)\s*x\s*(?:speed|سرعه|vitesse)/iu.exec(n);
    return m ? Number(m[1].replace(',', '.')) : null;
  }
  // Numbers attached to a unit mention: "page 5", "pages 1 to 3", "from 1 to 29", "3. sayfa", "الصفحة الأولى", "last rub", "first 3 pages".
  const FILLER = lexNorm("(?:(?:رقم|number|no\\.?|n°|numéro|numero|numara\\p{L}*|نمبر|নম্বর|nomor|ke-?)\\s*)?(?:(?:from|من|de|des|du|dari|থেকে|starting at)\\s+)?");
  const LAST = lexNorm('الاخير|الاخيره|last|dernier|derniere|dernière|sonuncu|son|آخری|শেষ|terakhir');
  function numbersAfter(n, end) {
    const tail = n.slice(end, end + 48);
    // "suresi 2-7. ayetler", "suresinin 2 ile 7. ayetleri": a range (with optional ordinal dot) before another unit word
    // belongs to that unit, never to this one.
    if (new RegExp('^\\s*' + FILLER + '\\d+(?:' + RANGE_SEP + '\\d+)?\\s*\\.?\\s*(?:[وفبل])?(?:' + unitAlternation + ')(?![\\p{L}])', 'iu').test(tail)) return null;
    let m = new RegExp('^\\s*' + FILLER + '(\\d+(?:\\s*(?:و|,|and)\\s*\\d+)+)(?![\\d.])(?!\\s*(?:' + COUNT_NOUN + ')(?![\\p{L}]))', 'iu').exec(tail);
    if (m) {
      const nums = m[1].split(/\s*(?:و|,|and)\s*/i).map(Number);
      const contiguous = nums.length >= 2 && nums.every((v, idx) => idx === 0 || v === nums[idx - 1] + 1);
      if (contiguous) return { from: nums[0], to: nums[nums.length - 1], consumed: m[0].length };
    }
    m = new RegExp('^\\s*' + FILLER + '(\\d+)(?:' + RANGE_SEP + '(?:(?:' + unitAlternation + ')\\s*)?(\\d+))?(?![\\d.])(?!\\s*(?:' + COUNT_NOUN + ')(?![\\p{L}]))', 'iu').exec(tail);
    // Numbers directly followed by another unit word belong to THAT unit ("Meâric suresi 2-7 ayetlerini").
    if (m && new RegExp('^\\s*(?:[وفبل])?(?:' + unitAlternation + ')(?![\\p{L}])', 'iu').test(tail.slice(m[0].length))) m = null;
    if (m) return { from: Number(m[1]), to: m[2] ? Number(m[2]) : null, consumed: m[0].length };
    if ((m = new RegExp('^\\s*(?:' + LAST + ')' + R, 'iu').exec(tail))) return { from: -1, to: null, consumed: m[0].length, ordinal: true };
    for (const [value, words] of Object.entries(ORDINAL)) {
      m = new RegExp('^\\s*(?:' + words + ')' + R, 'iu').exec(tail);
      if (!m) continue;
      // Ordinal range: "الربع الرابع إلى السادس", "the fourth to the sixth page".
      const rest = tail.slice(m[0].length);
      for (const [toValue, toWords] of Object.entries(ORDINAL)) {
        const r2 = new RegExp('^' + RANGE_SEP + '(?:(?:' + unitAlternation + ')\\s*)?(?:the\\s+|le\\s+|la\\s+)?(?:' + toWords + ')' + R, 'iu').exec(rest);
        if (r2 && Number(toValue) > Number(value)) return { from: Number(value), to: Number(toValue), consumed: m[0].length + r2[0].length, ordinal: true };
      }
      return { from: Number(value), to: null, consumed: m[0].length, ordinal: true };
    }
    return null;
  }
  function numbersBefore(n, start) {
    const head = n.slice(Math.max(0, start - 40), start);
    let m = /(\d+)\s*[-–]\s*(\d+)\s*\.?\s*$/u.exec(head);                   // "15-16. sayfaları", "2-7 ayetlerini"
    if (m) return { from: Number(m[1]), to: Number(m[2]) };
    m = /(\d+)\s*\.\s*$/u.exec(head);                                       // Turkish "3. sayfa"
    if (m) return { from: Number(m[1]), to: null };
    m = new RegExp('(?:' + WORDS.firstN + ')\\s*(\\d+)\\s*$', 'iu').exec(head);
    if (m) return { from: 1, to: Number(m[1]), firstN: true };
    // "أول تسع آيات", "first three pages": number word after the 'first' word.
    for (const [value, words] of Object.entries(WORD_NUM)) {
      if (Number(value) < 2) continue;
      if (new RegExp('(?:' + WORDS.firstN + ')\\s*(?:' + words + ')\\s*$', 'iu').test(head)) return { from: 1, to: Number(value), firstN: true };
    }
    if (new RegExp('(?:' + LAST + ')\\s*$', 'iu').test(head)) return { from: -1, to: null, ordinal: true };
    // Ordinal range before the unit: "the fourth to the sixth page".
    for (const [value, words] of Object.entries(ORDINAL))
      for (const [toValue, toWords] of Object.entries(ORDINAL))
        if (Number(toValue) > Number(value) && new RegExp('(?:' + words + ')' + RANGE_SEP + '(?:the\\s+|le\\s+|la\\s+)?(?:' + toWords + ')\\s*$', 'iu').test(head)) return { from: Number(value), to: Number(toValue), ordinal: true };
    for (const [value, words] of Object.entries(ORDINAL)) if (new RegExp('(?:' + words + ')\\s*$', 'iu').test(head)) return { from: Number(value), to: null, ordinal: true };
    return null;
  }
  const latin = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  // Short names (≤3 letters: نوح, الجن, التين, العصر, الفجر…) collide with ordinary words (Urdu «تین» = three,
  // prayer names), so they are accepted only right after a surah keyword, never from a free-text scan.
  // When several names match, the one written first wins, then the longer one.
  function surahByName(n, scope, { afterKeyword = false } = {}) {
    const names = scope?.surahNames || {};
    const candidates = [];
    for (const [abs, name] of Object.entries(names)) if (name) candidates.push([Number(abs), latin(nameKey(name))]);
    SURAH_AR.forEach((name, i) => candidates.push([i + 1, nameKey(name)]));
    const plain = latin(n), tokens = plain.split(/[\s,?!؟.]+/).map(t => latin(nameKey(t)));
    const compactTokens = tokens.map((t, i) => tokens.slice(i).join(''));
    let best = null;
    for (const [abs, key] of candidates) {
      if (key.length < 2 || (key.length <= 3 && !afterKeyword)) continue;
      const at = key.length <= 3
        ? tokens.findIndex((t, i) => i <= 1 && (t === key || (t.startsWith(key) && /^(?:suresi\p{L}*|un|ün|in|ın|ku|ko)$/u.test(t.slice(key.length)))))
        : compactTokens.findIndex(t => t.startsWith(key));
      if (at < 0) continue;
      if (!best || at < best.at || (at === best.at && key.length > best.key.length)) best = { abs, key, at };
    }
    return best ? best.abs : null;
  }

  // ---------- extraction ----------
  function mentions(n, scope) {
    const out = [];
    for (const m of n.matchAll(unitRe)) {
      const unit = UNITS.find(u => m.groups[u]);
      const end = m.index + m[0].length;
      let nums = numbersAfter(n, end), name = null;
      if (unit === 'surah' && (!nums || nums.ordinal)) {
        const abs = surahByName(n.slice(end, end + 40), scope, { afterKeyword: true });
        if (abs) { name = abs; nums = null; }
      }
      if (!nums) nums = numbersBefore(n, m.index);
      if (unit === 'surah' && !nums && !name) {   // name before the keyword: "Nuh suresini", "سورہ" after the name
        const before = n.slice(0, m.index).trim().split(/\s+/).slice(-2).join(' ');
        const abs = before && (surahByName(before.split(' ').slice(-1)[0], scope, { afterKeyword: true }) || surahByName(before, scope, { afterKeyword: true }));
        if (abs) name = abs;
      }
      out.push({ unit, index: m.index, end: end + (nums?.consumed || 0), from: nums?.from ?? null, to: nums?.to ?? null, firstN: !!nums?.firstN, surahAbs: name });
    }
    if (!out.some(x => x.unit === 'surah')) {
      const abs = surahByName(n, scope);
      if (abs) out.push({ unit: 'surah', index: n.length, end: n.length, from: null, to: null, surahAbs: abs, implicit: true });
    }
    return out.sort((a, b) => a.index - b.index);
  }
  // A bare range not attached to any unit ("Al-Mulk 1 to 10") belongs to an ayah mention that has no numbers.
  function looseRange(n, ms) {
    for (const m of n.matchAll(new RegExp('(?<![\\d.])(\\d+)' + RANGE_SEP + '(\\d+)(?![\\d.])', 'giu'))) {
      if (ms.some(x => m.index >= x.index && m.index < x.end)) continue;
      return { from: Number(m[1]), to: Number(m[2]) };
    }
    return null;
  }
  // Split "repeat the first rub three times, and repeat ayah 3 in surah 1 twice" into independent clauses.
  const CLAUSE_SPLIT = new RegExp(lexNorm('\\s*(?:[,;]|\\s(?:and then|and|then|et puis|puis|et|ve|sonra|اور|پھر|এবং|তারপর|dan|lalu|kemudian|ثم)\\s)\\s*|\\s+(?=و(?:يكرر|كرر|اعد|كذلك|ايضا|توقف|انتظر|اجعل|اضف))'), 'iu');
  function clauses(n) {
    // Split only when every part that names a unit also carries its own count or pause (else it is one request).
    // A non-global copy: testing with the shared global regex would move its lastIndex and break later matchAll calls.
    const unitTest = new RegExp(unitRe.source, 'iu');
    const parts = n.split(CLAUSE_SPLIT).map(p => p && p.trim()).filter(Boolean);
    const withUnit = parts.filter(p => unitTest.test(p));
    return withUnit.length >= 2 && withUnit.every(p => parseCount(p) || (has(p, 'pause') && parseDuration(p))) ? parts : [n];
  }

  // 'each/كل' counts only when it qualifies the ayah word ('كل آية', 'every verse') or the count ('each twice').
  // "One by one / separately / verse by verse" style adverbs, and 'each' placed after the count ("5 times each").
  const EACH_ADVERB = lexNorm('على حده|كل واحده على حده|واحده واحده|وحده وحده|الواحده تلو الاخري|منفرده|one by one|separately|individually|verse by verse|ayah by ayah|times each|each time|un par un|une par une|verset par verset|séparément|separement|individuellement|chacun des|chacune des|chacun|teker teker|ayrı ayrı|ayri ayri|tek tek|her biri|her birini|ایک ایک کر کے|الگ الگ|ہر ایک|আলাদা আলাদা|একে একে|প্রত্যেকটি|প্রতিটি|প্রত্যেক|satu per satu|satu-satu|per ayat|tiap-tiap|tiap|masing-masing|setiap ayat');
  function eachApplies(n) {
    if (has(n, 'block')) return false;
    if (new RegExp(L + '(?:' + EACH_ADVERB + ')' + R, 'iu').test(n)) return true;
    const each = '(?:' + WORDS.each + ')';
    return new RegExp(L + '(?:[وفبل])?' + each + '\\s+(?:\\p{L}+\\s+)?(?:' + unitAlternation + ')' + R, 'iu').test(n)
      || new RegExp(L + each + '(?:\\s+(?:one|of them|منها|واحده|biri|un|ek|satu))?\\s*(?:\\d+|' + Object.values(WORD_NUM).join('|') + '|مرتين|twice|thrice|once)', 'iu').test(n);
  }
  const FRAGMENT = lexNorm('كلمات|كلمه|الكلمات|الكلمه|كلمتين|حروف|حرف|words?|letters?|mots?|lettres?|kelime\\p{L}*|harf\\p{L}*|الفاظ|لفظ|শব্দ\\S*|অক্ষর\\S*|kata|huruf');
  function extract(text, scope) {
    const n = normalize(text);
    const isRepeat = has(n, 'repeat'), isPause = has(n, 'pause'), speed = parseSpeed(n);
    if (!isRepeat && !isPause && speed === null) return null;
    // Word or letter fragments of an ayah are not a playback unit: unsupported, never approximated.
    if (isRepeat && new RegExp(L + '(?:' + FRAGMENT + ')' + R, 'iu').test(n)) return { understood: false, reason: 'unsupported_fragment', n };
    const ir = { schema: 'nabra-ir-1', intent: 'code_new', rules: [], speed, speedTarget: null, automatic: has(n, 'automatic'), bounds: null, missing: [] };   // contract: nabra-eval/encoder/nabra-ir-1.schema.json
    ir.numbering = has(n, 'absolute') ? 'absolute' : has(n, 'relative') ? 'relative' : 'auto';
    const all = mentions(n, scope), count = parseCount(n);
    const wantsEach = eachApplies(n);
    // Scoped speed only: "اجعل سرعة الصفحة 2 تساوي 0.9" / "set page 2 speed to 0.9"
    if (speed !== null && !isRepeat && !isPause && all.length === 1 && (all[0].from !== null || all[0].surahAbs)) {
      ir.speedTarget = { unit: all[0].unit, from: all[0].from, to: all[0].to, surahAbs: all[0].surahAbs || null };
      if (unusedNumbers(n, ir).length) return { understood: false, reason: 'unused_number', n };
      return finish(ir);
    }
    // "Play only Al-Mulk from ayah 1 to 15 and repeat every ayah": playback bounds + each over the bounded range.
    const ayahAll = all.find(x => x.unit === 'ayah' && x.from !== null && x.to !== null);
    if (has(n, 'only') && ayahAll && wantsEach && all.some(x => x.unit === 'surah' && x !== ayahAll) && !all.some(x => x.unit !== 'ayah' && x.unit !== 'surah' && x.from !== null)) {
      const s = all.find(x => x.unit === 'surah');
      ir.bounds = { surah: s.surahAbs ? { abs: s.surahAbs } : { num: s.from }, from: ayahAll.from, to: ayahAll.to };
      ir.rules.push({ op: 'repeat', each: true, all: true, unit: 'ayah', count: count?.value ?? null });
      if (unusedNumbers(n, ir).length) return { understood: false, reason: 'unused_number', n };
      return finish(ir);
    }
    for (const part of clauses(n)) {
      const result = clause(part, scope, ir, isRepeat, isPause);
      if (result) return result;   // a clause that could not be understood
    }
    if (!ir.rules.length && speed === null) return { understood: false, reason: 'no_target', n };
    if (unusedNumbers(n, ir).length) return { understood: false, reason: 'unused_number', n };
    // A pause/duration the user asked for must appear in the code; several different durations (per-iteration gaps)
    // are not expressible in the language: ask instead of silently dropping the condition.
    const ds = durations(n), pauses = ir.rules.filter(r => r.op !== 'repeat').length;
    if (new Set(ds).size > 1 || ((ds.length || has(n, 'pause')) && !pauses)) return { understood: false, reason: 'unused_pause', n };
    return finish(ir);
  }

  function clause(n, scope, ir, textIsRepeat, textIsPause) {
    const ms = mentions(n, scope), count = parseCount(n), d = parseDuration(n);
    const isPause = has(n, 'pause') && !!d, isRepeat = (has(n, 'repeat') || (textIsRepeat && (count || ms.length))) && (count || !isPause || has(n, 'repeat'));
    const wantsEach = eachApplies(n);
    const wantsAll = has(n, 'wird') || (!ms.length && (has(n, 'all') || wantsEach));
    const clip = has(n, 'clip');
    const loose = looseRange(n, ms);
    const free = x => !x.used;
    // With an explicit clip, the target is the first mention and the container is the last numbered one.
    let target, container;
    if (clip && ms.length >= 2) {
      container = [...ms].reverse().find(x => x.from !== null && x.unit !== 'ayah');
      target = ms.find(x => x !== container && x.unit !== container?.unit) || ms.find(x => x !== container);
    } else {
      target = ms.find(x => x.unit === 'ayah' && x.from !== null) || ms.find(x => x.unit === 'ayah') || ms.find(x => x.from !== null || x.surahAbs) || ms[0];
    }
    if (target?.unit === 'ayah' && target.from === null && loose) { target.from = loose.from; target.to = loose.to; }
    const pickContainer = t => container || ms.find(x => x !== t && x.unit !== 'ayah' && (x.from !== null || x.surahAbs) && free(x));
    if (isRepeat && !(isPause && !count && !ms.length)) {
      if (!target && (wantsAll || ir.automatic)) target = { unit: 'ayah', from: null, all: true };
      if (!target) return textIsPause ? null : { understood: false, reason: 'no_target', n };
      // An ayah without a number means "all ayahs" only when the user said so (each/all/the Wird/automatic);
      // otherwise ask which ayah instead of silently repeating the whole Wird.
      if (target.unit === 'ayah' && target.from === null) {
        if (wantsAll || wantsEach || ir.automatic || target.all) target.all = true;
        else return { understood: false, reason: 'unit_number', unit: 'ayah', n };
      }
      if (target.unit !== 'ayah' && target.from === null && !target.surahAbs && !clip) {
        // "every page / كل صفحة / chaque page" = repeat all page (each matching unit separately).
        const quantified = target.index !== undefined && new RegExp('(?:' + WORDS.each + '|' + WORDS.all + ')\\s*$', 'iu').test(n.slice(Math.max(0, target.index - 16), target.index));
        if (wantsAll || quantified) { target.used = true; target = { unit: target.unit, all: true }; }
        else return { understood: false, reason: 'unit_number', unit: target.unit, n };
      }
      target.used = true;
      let c = target.unit === 'ayah' || clip ? pickContainer(target) : null;
      if (c) c.used = true;
      // Inherit surah container from an earlier rule when an override repeats a bare ayah ("لكن الآية 1 خمس مرات")
      if (!c && target.unit === 'ayah' && target.from !== null && ir.rules.length) {
        const prevSurah = ir.rules.find(r => r.container?.unit === 'surah')?.container;
        if (prevSurah) c = { ...prevSurah };
      }
      const isRelativeAyah = target.unit === 'ayah' && !!target.firstN && c && c.unit !== 'surah';
      const rule = { op: 'repeat', unit: target.unit, from: target.from ?? null, to: target.to ?? null, surahAbs: target.surahAbs || null, all: !!target.all,
        relative: isRelativeAyah, each: wantsEach && !ir.automatic, container: c ? { unit: c.unit, from: c.from, surahAbs: c.surahAbs || null } : null,
        clip: !!(clip && c), count: count?.value ?? null };
      if (rule.clip && rule.from === null) rule.from = 1;   // "the surah that starts page 5" = first one inside the container
      // Safety: a unit the user named without a number that ended up unused means part of the request was not understood.
      if (ms.some(x => !x.used && x !== target && x.from === null && !x.surahAbs && !x.implicit && x.unit !== target.unit)) return { understood: false, reason: 'unused_mention', n };
      ir.rules.push(rule);
      if (isPause) ir.rules.push({ op: has(n, 'between') && !has(n, 'reply') ? 'pause_between' : 'pause_reply', of: ir.rules.length - 1, seconds: d.seconds });
      return null;
    }
    if (has(n, 'pause')) {
      if (!d) return { understood: false, reason: 'pause_length', n };
      const t = ms.find(x => x.unit === 'ayah' && x.from !== null) || ms.find(x => x.unit === 'ayah') || target;
      if (!t && ir.rules.length) { ir.rules.push({ op: has(n, 'between') && !has(n, 'reply') ? 'pause_between' : 'pause_reply', of: ir.rules.length - 1, seconds: d.seconds }); return null; }
      if (t?.unit === 'ayah' && t.from === null && loose) { t.from = loose.from; t.to = loose.to; }
      const c = t ? pickContainer(t) : null;
      ir.rules.push({ op: has(n, 'reply') ? 'pause_reply' : 'pause_between', unit: t?.unit || 'ayah', from: t?.from ?? null, to: t?.to ?? null,
        each: (t?.unit || 'ayah') === 'ayah' && (wantsEach || has(n, 'between')), all: !t || t.from === null, container: c ? { unit: c.unit, from: c.from, surahAbs: c.surahAbs || null } : null, seconds: d.seconds });
    }
    return null;
  }
  // Safety: every number the user wrote must end up in the IR (target, range, container, count, pause, speed, bounds).
  // A number left over means part of the request was not understood (e.g. an unknown dialect range word) -> ask.
  function unusedNumbers(n, ir) {
    const left = [...n.matchAll(/(?<![\d.])\d+(?:[.,]\d+)?(?![\d])/g)].map(m => Number(m[0].replace(',', '.')));
    const take = v => { const i = left.indexOf(v); if (i >= 0) { left.splice(i, 1); return true; } return false; };
    for (const r of ir.rules) {
      for (const v of [r.from, r.to, r.container?.from, r.count]) if (Number.isFinite(v) && v > 0) take(v);
      if (Number.isFinite(r.seconds)) take(r.seconds) || take(r.seconds / 60);
    }
    if (Number.isFinite(ir.speed)) take(ir.speed);
    if (ir.speedTarget) for (const v of [ir.speedTarget.from, ir.speedTarget.to]) if (Number.isFinite(v) && v > 0) take(v);
    if (ir.bounds) for (const v of [ir.bounds.from, ir.bounds.to, ir.bounds.surah?.num]) if (Number.isFinite(v)) take(v);
    // The same unit number repeated ("... page 5, only the part inside page 5") is not an extra number.
    const used = new Set(ir.rules.flatMap(r => [r.from, r.to, r.container?.from]).filter(Number.isFinite));
    return left.filter(v => !(used.has(v) && new RegExp('(?:' + unitAlternation + ')\\s*' + v + '(?![\\d])', 'iu').test(n)));
  }
  function finish(ir) {
    for (const r of ir.rules) if (r.op === 'repeat' && r.count === null) ir.missing.push('count');
    return { understood: true, ir };
  }

  // ---------- resolution against the live Wird ----------
  function rowsOf(scope, unit) { return scope?.tables?.[unit] || []; }
  function resolveUnit(scope, unit, number, numbering) {
    // Returns {rel, via:'relative'|'absolute'} or {ambiguous:[rel,abs-mapped]} or null.
    const rows = rowsOf(scope, unit);
    if (number === -1) return rows.length ? { rel: rows[rows.length - 1][0], via: 'relative', abs: rows[rows.length - 1][1] } : null;   // "the last <unit>"
    const rel = rows.find(r => r[0] === number), abs = rows.find(r => r[1] === number);
    if (numbering === 'relative') return rel ? { rel: rel[0], via: 'relative' } : null;
    if (numbering === 'absolute') return abs ? { rel: abs[0], via: 'absolute', abs: abs[1] } : null;
    if (rel && abs && rel !== abs) return { ambiguous: true, relRow: rel, absRow: abs };
    if (abs && !rel) return { rel: abs[0], via: 'absolute', abs: abs[1] };
    if (rel) return { rel: rel[0], via: 'relative', abs: rel[1] };
    return null;
  }
  function surahRel(scope, ref, numbering) {
    if (ref.surahAbs) { const row = rowsOf(scope, 'surah').find(r => r[1] === ref.surahAbs); return row ? { rel: row[0], via: 'name', abs: row[1] } : { outside: true, abs: ref.surahAbs }; }
    return resolveUnit(scope, 'surah', ref.from, numbering);
  }
  const range = (a, b) => b !== null && b !== undefined && b !== a ? a + '..' + b : String(a);

  function build(ir, scope) {
    const lines = [], notes = [];
    if (ir.speed !== null && ir.speed !== undefined) {
      if (!(ir.speed >= 0.75 && ir.speed <= 1.5)) return { error: 'speed_range', value: ir.speed };
      if (ir.speedTarget) {
        const st = ir.speedTarget;
        const a = st.unit === 'surah' && st.surahAbs ? surahRel(scope, st, ir.numbering) : resolveUnit(scope, st.unit, st.from, ir.numbering);
        const b = st.to !== null && st.to !== undefined ? resolveUnit(scope, st.unit, st.to, ir.numbering) : a;
        if (!a || a.outside || !b || b.outside) return { error: 'outside', unit: st.unit, value: st.surahAbs || st.from };
        if (a.ambiguous) return { error: 'ambiguous', unit: st.unit, value: st.from, rows: [a.relRow, a.absRow] };
        lines.push('set ' + st.unit + ' ' + range(a.rel, b.rel) + ' speed = ' + ir.speed);
      } else {
        lines.push('set speed = ' + ir.speed);
      }
    }
    if (ir.bounds) {
      const s = surahRel(scope, ir.bounds.surah.abs ? { surahAbs: ir.bounds.surah.abs } : { from: ir.bounds.surah.num }, ir.numbering || 'auto');
      if (!s || s.outside) return { error: 'outside', unit: 'surah', value: ir.bounds.surah.abs || ir.bounds.surah.num };
      if (s.ambiguous) return { error: 'ambiguous', unit: 'surah', value: ir.bounds.surah.num, rows: [s.relRow, s.absRow] };
      lines.push('start surah ' + s.rel + ' ayah ' + ir.bounds.from, 'end surah ' + s.rel + ' ayah ' + ir.bounds.to);
    }
    let autoEmitted = false;
    if (ir.automatic) {
      const autoRule = ir.rules.find(r => r.op === 'repeat' && r.unit === 'ayah' && r.all && !r.each && Number.isInteger(r.count));
      if (autoRule) {
        if (!(autoRule.count >= 1 && autoRule.count <= 10)) return { error: 'count_range', value: autoRule.count };
        lines.push('automatic repeat ayah ' + autoRule.count + ' times');
        autoEmitted = true;
      }
    }
    const targets = [];
    for (const r of ir.rules) {
      if (autoEmitted && r.op === 'repeat' && r.unit === 'ayah' && r.all && !r.each) continue;
      if (r.op === 'repeat' && !(Number.isInteger(r.count) && r.count >= 1 && r.count <= 10)) return { error: r.count === null ? 'count_missing' : 'count_range', value: r.count };
      let target, container = '';
      const linked = r.op !== 'repeat' && Number.isInteger(r.of) ? targets[r.of] : null;
      if (linked) target = linked;
      else if (r.unit === 'ayah') {
        target = 'ayah' + (r.from !== null && r.from !== undefined ? ' ' + range(r.from, r.to) : '');
        if (r.container) {
          const c = r.container.unit === 'surah' ? surahRel(scope, r.container, ir.numbering) : resolveUnit(scope, r.container.unit, r.container.from, ir.numbering);
          if (!c || c.outside) return { error: 'outside', unit: r.container.unit, value: r.container.surahAbs || r.container.from };
          if (c.ambiguous) return { error: 'ambiguous', unit: r.container.unit, value: r.container.from, rows: [c.relRow, c.absRow] };
          if (c.via === 'absolute' || c.via === 'name') notes.push({ unit: r.container.unit, given: r.container.surahAbs || r.container.from, rel: c.rel, via: c.via });
          container = ' in ' + r.container.unit + ' ' + c.rel + (r.clip ? ' clip' : '');
        }
      } else if (r.all) target = r.unit;
      else {
        const one = n => r.unit === 'surah' && r.surahAbs ? surahRel(scope, r, ir.numbering) : resolveUnit(scope, r.unit, n, ir.numbering);
        const a = one(r.from), b = r.to !== null && r.to !== undefined ? one(r.to) : a;
        for (const x of [a, b]) {
          if (!x || x.outside) return { error: 'outside', unit: r.unit, value: r.surahAbs || r.from };
          if (x.ambiguous) return { error: 'ambiguous', unit: r.unit, value: r.from, rows: [x.relRow, x.absRow] };
        }
        if (a.via !== 'relative') notes.push({ unit: r.unit, given: r.surahAbs || r.from, rel: a.rel, via: a.via });
        target = r.unit + ' ' + range(a.rel, b.rel);
        if (r.container) {
          const c = resolveUnit(scope, r.container.unit, r.container.from, ir.numbering);
          if (!c || c.ambiguous) return { error: c ? 'ambiguous' : 'outside', unit: r.container.unit, value: r.container.from };
          container = ' in ' + r.container.unit + ' ' + c.rel + (r.clip ? ' clip' : '');
        }
      }
      const mods = (r.each ? 'each ' : '') + (r.all ? 'all ' : r.relative ? 'relative ' : '');
      if (r.op === 'repeat') { lines.push('repeat ' + mods + target + container + ' = ' + r.count); targets[ir.rules.indexOf(r)] = mods + target + container; }
      else {
        const s = Number(r.seconds); if (!(s >= 0 && s <= 3600)) return { error: 'pause_range', value: s };
        const head = r.op === 'pause_reply' ? 'pause reply ' : 'pause between ';
        lines.push(head + (linked ? linked : mods + target + container) + ' = ' + (Number.isInteger(s) ? s : s.toFixed(1)) + 's');
      }
    }
    if (!lines.length) return { error: 'empty' };
    return { code: lines.join('\n'), notes };
  }

  // ---------- plans ----------
  function planRequest(n) {
    if (!has(n, 'plan')) return null;
    const mode = has(n, 'memorize') ? 'memorization' : has(n, 'review') ? 'review' : null;
    const intensity = has(n, 'light') ? 'light' : has(n, 'focused') ? 'focused' : 'balanced';
    const args = { intensity };
    if (mode) args.mode = mode;
    const count = parseCount(n); if (count && count.value >= 1 && count.value <= 10) args.ayahRepeats = count.value;
    const speed = parseSpeed(n); if (speed !== null) args.speed = speed;
    return { kind: 'plan', args, missing: mode ? [] : ['mode'] };
  }

  // ---------- replies (fixed templates, 7 languages) ----------
  const T = {
    ar: { whichSurah: "الآية {ayah} موجودة في أكثر من سورة في وردك. اذكر السورة، مثل: «كرر الآية {ayah} من السورة الأولى 3 مرات».", fragment: 'أصغر وحدة تشغيل في محراب هي الآية الكاملة؛ لا يمكن تكرار كلمات أو أجزاء من آية. يمكنك تكرار الآية كاملة بذكر رقمها.', code: 'هذا كود مقترح للورد الحالي، وقد اجتاز فحص المحلل:', block: 'الآيات {range} تُكرَّر كمقطع واحد متتابع.', mapped: '{unit} {given} في المصحف هي {unit} {rel} في وردك.', named: 'سورة {name} هي السورة {rel} في وردك.',
      askCount: 'كم مرة تريد التكرار؟ (من 1 إلى 10)', countRange: 'عدد التكرار يجب أن يكون من 1 إلى 10؛ ذكرتَ {value}.', speedRange: 'السرعة المتاحة من 0.75 إلى 1.5؛ ذكرتَ {value}.',
      outside: '{unit} {value} ليست ضمن وردك الحالي.', ambiguous: 'الرقم {value} يحتمل {unit} {rel} من وردك أو {unit} {abs} في المصحف. أيهما تقصد؟',
      notUnderstood: 'لم أتمكن من تحديد المطلوب بدقة. اذكر الوحدة ورقمها وعدد التكرار، مثل: «كرر الصفحة 3 مرتين» أو «كرر الآيات 1 إلى 5 من سورة الملك 3 مرات».', unitNumber: 'أي {unit} تقصد؟ اذكر رقمها.',
      invalid: 'لم يجتز الكود المقترح فحص المحلل: {diagnostic}', planMode: 'هل الخطة للحفظ الجديد أم للمراجعة؟', plan: 'هذه خطة مبدئية قابلة للتعديل للورد الحالي، وليست تقييمًا للحفظ:', cancelled: 'حسنًا، ألغيتُ المقترح.',
      eachInstead: 'كل آية على حدة', blockInstead: 'كمقطع واحد', relPick: '{unit} {rel} من الوردي', absPick: '{unit} {abs} في المصحف', memorization: 'للحفظ', review: 'للمراجعة', pauseLength: 'كم ثانية تريد أن تكون الوقفة؟' },
    en: { whichSurah: "Ayah {ayah} exists in more than one surah of your Wird. Name the surah, e.g. “repeat ayah {ayah} of the first surah 3 times”.", fragment: 'The smallest playback unit in Mihrab is a whole ayah; words or parts of an ayah cannot be repeated. You can repeat the whole ayah by giving its number.', code: 'Here is proposed code for the current Wird; it passed the parser:', block: 'Ayahs {range} repeat as one continuous passage.', mapped: '{unit} {given} in the Mushaf is {unit} {rel} in your Wird.', named: 'Surah {name} is surah {rel} in your Wird.',
      askCount: 'How many times should it repeat? (1 to 10)', countRange: 'Repeat counts must be 1 to 10; you asked for {value}.', speedRange: 'Speed must be 0.75 to 1.5; you asked for {value}.',
      outside: '{unit} {value} is not inside your current Wird.', ambiguous: 'Number {value} could mean {unit} {rel} of your Wird or {unit} {abs} of the Mushaf. Which one?',
      notUnderstood: 'I could not determine the request precisely. Name the unit, its number and the count, e.g. “repeat page 3 twice” or “repeat ayahs 1 to 5 of Al-Mulk 3 times”.', unitNumber: 'Which {unit} do you mean? Please give its number.',
      invalid: 'The proposed code did not pass the parser: {diagnostic}', planMode: 'Is the plan for new memorization or for review?', plan: 'Here is an editable starting plan for the current Wird (not a memory assessment):', cancelled: 'OK, I dropped that proposal.',
      eachInstead: 'Each ayah separately', blockInstead: 'As one passage', relPick: '{unit} {rel} of my Wird', absPick: '{unit} {abs} of the Mushaf', memorization: 'Memorization', review: 'Review', pauseLength: 'How many seconds should the pause be?' },
    fr: { whichSurah: "Le verset {ayah} existe dans plus d’une sourate de votre wird. Précisez la sourate, par ex. « répète le verset {ayah} de la première sourate 3 fois ».", fragment: 'La plus petite unité de lecture dans Mihrab est le verset entier ; on ne peut pas répéter des mots ou une partie de verset. Vous pouvez répéter le verset entier en indiquant son numéro.', code: 'Voici un code proposé pour le Wird actuel ; il a passé l’analyseur :', block: 'Les versets {range} se répètent comme un seul passage continu.', mapped: '{unit} {given} du Mushaf correspond à {unit} {rel} de votre Wird.', named: 'La sourate {name} est la sourate {rel} de votre Wird.',
      askCount: 'Combien de fois répéter ? (de 1 à 10)', countRange: 'Le nombre de répétitions doit être de 1 à 10 ; vous avez demandé {value}.', speedRange: 'La vitesse doit être entre 0,75 et 1,5 ; vous avez demandé {value}.',
      outside: '{unit} {value} n’est pas dans votre Wird actuel.', ambiguous: 'Le nombre {value} peut désigner {unit} {rel} de votre Wird ou {unit} {abs} du Mushaf. Lequel ?',
      notUnderstood: 'Je n’ai pas pu déterminer la demande avec précision. Indiquez l’unité, son numéro et le nombre de répétitions, par ex. « répète la page 3 deux fois ».', unitNumber: 'Quelle {unit} voulez-vous ? Indiquez son numéro.',
      invalid: 'Le code proposé n’a pas passé l’analyseur : {diagnostic}', planMode: 'Le plan est-il pour la mémorisation ou la révision ?', plan: 'Voici un plan de départ modifiable pour le Wird actuel (ce n’est pas une évaluation) :', cancelled: 'D’accord, j’ai annulé la proposition.',
      eachInstead: 'Chaque verset séparément', blockInstead: 'Comme un seul passage', relPick: '{unit} {rel} de mon Wird', absPick: '{unit} {abs} du Mushaf', memorization: 'Mémorisation', review: 'Révision', pauseLength: 'Combien de secondes de pause ?' },
    tr: { whichSurah: "{ayah}. ayet virdinizde birden fazla surede var. Sureyi belirtin, örn. “ilk surenin {ayah}. ayetini 3 kez tekrarla”.", fragment: 'Mihrab’da en küçük oynatma birimi tam ayettir; kelimeler veya ayetin bir kısmı tekrarlanamaz. Numarasını yazarak ayetin tamamını tekrarlayabilirsiniz.', code: 'Mevcut vird için önerilen kod; ayrıştırıcıdan geçti:', block: '{range} ayetleri tek bir kesintisiz bölüm olarak tekrarlanır.', mapped: 'Mushaftaki {unit} {given}, virdinizde {unit} {rel} oluyor.', named: '{name} suresi virdinizdeki {rel}. suredir.',
      askCount: 'Kaç kez tekrarlansın? (1–10)', countRange: 'Tekrar sayısı 1–10 olmalı; siz {value} dediniz.', speedRange: 'Hız 0,75–1,5 olmalı; siz {value} dediniz.',
      outside: '{unit} {value} mevcut virdinizde değil.', ambiguous: '{value} sayısı virdinizdeki {unit} {rel} ya da Mushaftaki {unit} {abs} olabilir. Hangisi?',
      notUnderstood: 'İsteği tam belirleyemedim. Birimi, numarasını ve tekrar sayısını yazın; örn. “3. sayfayı 2 kez tekrarla”.', unitNumber: 'Hangi {unit}? Lütfen numarasını yazın.',
      invalid: 'Önerilen kod ayrıştırıcıdan geçmedi: {diagnostic}', planMode: 'Plan yeni ezber için mi, tekrar (revizyon) için mi?', plan: 'Mevcut vird için düzenlenebilir bir başlangıç planı (ezber değerlendirmesi değildir):', cancelled: 'Tamam, öneriyi iptal ettim.',
      eachInstead: 'Her ayet ayrı ayrı', blockInstead: 'Tek bölüm olarak', relPick: 'Virdimdeki {unit} {rel}', absPick: 'Mushaftaki {unit} {abs}', memorization: 'Ezber', review: 'Tekrar', pauseLength: 'Duraklama kaç saniye olsun?' },
    ur: { whichSurah: "آیت {ayah} آپ کے ورد میں ایک سے زیادہ سورتوں میں ہے۔ سورت بتائیں، مثلاً: «پہلی سورت کی آیت {ayah} تین بار دہرائیں»۔", fragment: 'محراب میں سب سے چھوٹی اکائی پوری آیت ہے؛ الفاظ یا آیت کا حصہ دہرایا نہیں جا سکتا۔ نمبر بتا کر پوری آیت دہرا سکتے ہیں۔', code: 'موجودہ ورد کے لیے مجوزہ کوڈ، جو پارسر سے پاس ہو گیا:', block: 'آیات {range} ایک مسلسل حصے کے طور پر دہرائی جائیں گی۔', mapped: 'مصحف میں {unit} {given} آپ کے ورد میں {unit} {rel} ہے۔', named: 'سورہ {name} آپ کے ورد میں سورہ {rel} ہے۔',
      askCount: 'کتنی بار دہرانا ہے؟ (1 سے 10)', countRange: 'تکرار 1 سے 10 تک ہونی چاہیے؛ آپ نے {value} کہا۔', speedRange: 'رفتار 0.75 سے 1.5 تک ہونی چاہیے؛ آپ نے {value} کہا۔',
      outside: '{unit} {value} آپ کے موجودہ ورد میں نہیں۔', ambiguous: 'نمبر {value} آپ کے ورد کا {unit} {rel} یا مصحف کا {unit} {abs} ہو سکتا ہے۔ کون سا؟',
      notUnderstood: 'درخواست واضح طور پر متعین نہیں ہو سکی۔ اکائی، اس کا نمبر اور تکرار بتائیں، جیسے «صفحہ 3 دو بار دہرائیں»۔', unitNumber: 'کون سا {unit}؟ اس کا نمبر بتائیں۔',
      invalid: 'مجوزہ کوڈ پارسر سے پاس نہیں ہوا: {diagnostic}', planMode: 'منصوبہ نئے حفظ کے لیے ہے یا دہرائی کے لیے؟', plan: 'موجودہ ورد کے لیے قابلِ ترمیم ابتدائی منصوبہ (حفظ کا جائزہ نہیں):', cancelled: 'ٹھیک ہے، تجویز منسوخ کر دی۔',
      eachInstead: 'ہر آیت الگ', blockInstead: 'ایک حصے کے طور پر', relPick: 'میرے ورد کا {unit} {rel}', absPick: 'مصحف کا {unit} {abs}', memorization: 'حفظ', review: 'دہرائی', pauseLength: 'وقفہ کتنے سیکنڈ کا ہو؟' },
    bn: { whichSurah: "আয়াত {ayah} আপনার উইরদের একাধিক সূরায় আছে। সূরাটি উল্লেখ করুন, যেমন: “প্রথম সূরার আয়াত {ayah} ৩ বার পুনরাবৃত্তি করো”।", fragment: 'মিহরাবে সবচেয়ে ছোট একক হলো পূর্ণ আয়াত; শব্দ বা আয়াতের অংশ পুনরাবৃত্তি করা যায় না। নম্বর দিয়ে পুরো আয়াত পুনরাবৃত্তি করতে পারেন।', code: 'বর্তমান উইর্দের জন্য প্রস্তাবিত কোড; এটি পার্সার পাস করেছে:', block: 'আয়াত {range} একটি ধারাবাহিক অংশ হিসেবে পুনরাবৃত্তি হবে।', mapped: 'মুসহাফের {unit} {given} আপনার উইর্দে {unit} {rel}।', named: 'সূরা {name} আপনার উইর্দে সূরা {rel}।',
      askCount: 'কতবার পুনরাবৃত্তি হবে? (১ থেকে ১০)', countRange: 'পুনরাবৃত্তি ১ থেকে ১০ হতে হবে; আপনি {value} বলেছেন।', speedRange: 'গতি ০.৭৫ থেকে ১.৫ হতে হবে; আপনি {value} বলেছেন।',
      outside: '{unit} {value} আপনার বর্তমান উইর্দে নেই।', ambiguous: '{value} সংখ্যাটি আপনার উইর্দের {unit} {rel} বা মুসহাফের {unit} {abs} হতে পারে। কোনটি?',
      notUnderstood: 'অনুরোধটি নির্দিষ্টভাবে বুঝতে পারিনি। একক, তার নম্বর ও পুনরাবৃত্তির সংখ্যা লিখুন, যেমন «পৃষ্ঠা ৩ দুইবার পুনরাবৃত্তি করো»।', unitNumber: 'কোন {unit}? নম্বরটি লিখুন।',
      invalid: 'প্রস্তাবিত কোড পার্সার পাস করেনি: {diagnostic}', planMode: 'পরিকল্পনাটি নতুন মুখস্থের জন্য, নাকি রিভিশনের জন্য?', plan: 'বর্তমান উইর্দের জন্য সম্পাদনযোগ্য প্রাথমিক পরিকল্পনা (মুখস্থের মূল্যায়ন নয়):', cancelled: 'ঠিক আছে, প্রস্তাবটি বাতিল করেছি।',
      eachInstead: 'প্রতিটি আয়াত আলাদা', blockInstead: 'একটি অংশ হিসেবে', relPick: 'আমার উইর্দের {unit} {rel}', absPick: 'মুসহাফের {unit} {abs}', memorization: 'মুখস্থ', review: 'রিভিশন', pauseLength: 'বিরতি কত সেকেন্ড হবে?' },
    id: { whichSurah: "Ayat {ayah} ada di lebih dari satu surah dalam wirid Anda. Sebutkan surahnya, misalnya “ulangi ayat {ayah} dari surah pertama 3 kali”.", fragment: 'Unit terkecil di Mihrab adalah satu ayat utuh; kata atau bagian ayat tidak dapat diulang. Anda bisa mengulang ayat utuh dengan menyebut nomornya.', code: 'Berikut kode usulan untuk wird saat ini; sudah lolos parser:', block: 'Ayat {range} diulang sebagai satu bagian berurutan.', mapped: '{unit} {given} di mushaf adalah {unit} {rel} di wird Anda.', named: 'Surah {name} adalah surah ke-{rel} di wird Anda.',
      askCount: 'Berapa kali diulang? (1 sampai 10)', countRange: 'Jumlah ulangan harus 1 sampai 10; Anda meminta {value}.', speedRange: 'Kecepatan harus 0,75 sampai 1,5; Anda meminta {value}.',
      outside: '{unit} {value} tidak ada di wird Anda saat ini.', ambiguous: 'Angka {value} bisa berarti {unit} {rel} di wird Anda atau {unit} {abs} di mushaf. Yang mana?',
      notUnderstood: 'Saya belum bisa menentukan permintaan dengan tepat. Sebutkan unit, nomornya, dan jumlah ulangan, mis. “ulangi halaman 3 dua kali”.', unitNumber: '{unit} yang mana? Sebutkan nomornya.',
      invalid: 'Kode usulan tidak lolos parser: {diagnostic}', planMode: 'Rencana untuk hafalan baru atau murajaah?', plan: 'Rencana awal yang bisa diubah untuk wird saat ini (bukan penilaian hafalan):', cancelled: 'Baik, usulan dibatalkan.',
      eachInstead: 'Setiap ayat terpisah', blockInstead: 'Sebagai satu bagian', relPick: '{unit} {rel} di wird saya', absPick: '{unit} {abs} di mushaf', memorization: 'Hafalan', review: 'Murajaah', pauseLength: 'Berapa detik jedanya?' }
  };
  const UNIT_NAMES = { ar: { ayah: 'الآية', surah: 'السورة', page: 'الصفحة', rub: 'الربع', hizb: 'الحزب', juz: 'الجزء' }, en: { ayah: 'ayah', surah: 'surah', page: 'page', rub: 'rub', hizb: 'hizb', juz: 'juz' },
    fr: { ayah: 'verset', surah: 'sourate', page: 'page', rub: 'roub', hizb: 'hizb', juz: 'jouz' }, tr: { ayah: 'ayet', surah: 'sure', page: 'sayfa', rub: 'rub', hizb: 'hizb', juz: 'cüz' },
    ur: { ayah: 'آیت', surah: 'سورہ', page: 'صفحہ', rub: 'ربع', hizb: 'حزب', juz: 'جزء' }, bn: { ayah: 'আয়াত', surah: 'সূরা', page: 'পৃষ্ঠা', rub: 'রুব', hizb: 'হিযব', juz: 'জুয' }, id: { ayah: 'ayat', surah: 'surah', page: 'halaman', rub: 'rub', hizb: 'hizb', juz: 'juz' } };
  function say(lang, key, values = {}) {
    const table = T[lang] || T.en;
    return table[key].replace(/\{(\w+)\}/g, (m, k) => values[k] ?? m);
  }
  function detectLanguage(text, fallback) {
    const s = String(text);
    if (/[ঀ-৿]/.test(s)) return 'bn';
    if (/[ٹڈڑںےۓہھکگی]/.test(s)) return 'ur';
    if (/[؀-ۿ]/.test(s)) return 'ar';
    const n = normalize(s);
    if (/[çğışöü]/.test(n) || /\b(tekrarla|sayfa|kez|kere|ayet|sure\p{L}*|vird)\b/.test(n)) return 'tr';
    if (/\b(ulangi|halaman|kali|setiap|ayat|dalam|sampai)\b/.test(n)) return 'id';
    if (/[éèêàùâîôç]/.test(n) || /\b(répète|repete|fois|verset|sourate|chaque|la page)\b/.test(n)) return 'fr';
    if (/[a-z]/.test(n)) return 'en';
    return fallback || 'ar';
  }

  // ---------- public entry ----------
  // ctx: { scope, validate(code) => Promise<{valid, diagnostic?}>, pending, uiLanguage }
  // Returns null (not a deterministic request: hand over to the language model) or a reply object.
  async function respond(text, ctx) {
    const scope = ctx.scope, n = normalize(text), lang = detectLanguage(text, ctx.uiLanguage);
    const unitName = u => (UNIT_NAMES[lang] || UNIT_NAMES.en)[u] || u;
    if (!scope?.available) return null;
    const pending = ctx.pending && ctx.pending.scopeId === scope.id ? ctx.pending : null;
    const short = n.replace(/[.!?؟,،\s]+$/u, '');
    // Follow-ups to a pending proposal or question from this same Wird session.
    if (pending) {
      if (short.length <= 24 && new RegExp('^(?:' + WORDS.no + ')' + R, 'iu').test(short)) return { kind: 'cancelled', lang, message: say(lang, 'cancelled'), pending: null };
      if (pending.type === 'confirm' && short.length <= 30 && new RegExp('^(?:' + WORDS.yes + ')' + R, 'iu').test(short)) return finalize(pending.ir, lang, ctx, unitName);
      if (pending.type === 'count') {
        const c = parseCount(text) || (/^\d+$/.test(short) ? { value: Number(short) } : null) || (Object.entries(WORD_NUM).find(([, w]) => new RegExp('^(?:' + w + ')$', 'iu').test(short)) ? { value: Number(Object.entries(WORD_NUM).find(([, w]) => new RegExp('^(?:' + w + ')$', 'iu').test(short))[0]) } : null);
        if (c) { const ir = structuredClone(pending.ir); ir.rules.forEach(r => { if (r.op === 'repeat' && r.count === null) r.count = c.value; }); ir.missing = []; return finalize(ir, lang, ctx, unitName); }
      }
      if (pending.type === 'numbering') {
        const choice = has(n, 'absolute') ? 'absolute' : has(n, 'relative') ? 'relative' : null;
        if (choice) { const ir = structuredClone(pending.ir); ir.numbering = choice; return finalize(ir, lang, ctx, unitName); }
      }
      if (pending.type === 'plan_mode') {
        const mode = has(n, 'memorize') ? 'memorization' : has(n, 'review') ? 'review' : null;
        if (mode) return { kind: 'plan', lang, args: { ...pending.args, mode }, header: say(lang, 'plan'), pending: null };
      }
    }
    const plan = planRequest(n);
    if (plan) {
      if (plan.missing.length) return { kind: 'clarify', lang, message: say(lang, 'planMode'), pending: { type: 'plan_mode', scopeId: scope.id, args: plan.args },
        suggestions: [{ label: say(lang, 'memorization'), prompt: say(lang, 'memorization') }, { label: say(lang, 'review'), prompt: say(lang, 'review') }] };
      return { kind: 'plan', lang, args: plan.args, header: say(lang, 'plan'), pending: null };
    }
    const x = extract(text, scope);
    if (!x) return null;
    if (!x.understood) {
      if (x.reason === 'unit_number') return { kind: 'clarify', lang, message: say(lang, 'unitNumber', { unit: unitName(x.unit) }), pending: null };
      if (x.reason === 'unsupported_fragment') return { kind: 'clarify', lang, message: say(lang, 'fragment'), pending: null };
      if (x.reason === 'pause_length') return { kind: 'clarify', lang, message: say(lang, 'pauseLength'), pending: null };
      return { kind: 'clarify', lang, message: say(lang, 'notUnderstood'), pending: null };
    }
    return finalize(x.ir, lang, ctx, unitName);
  }

  async function finalize(ir, lang, ctx, unitName) {
    const scope = ctx.scope;
    if (ir.missing?.includes('count')) return { kind: 'clarify', lang, message: say(lang, 'askCount'), pending: { type: 'count', scopeId: scope.id, ir } };
    const built = build(ir, scope);
    if (built.error) {
      const e = built;
      if (e.error === 'count_range') return { kind: 'clarify', lang, message: say(lang, 'countRange', { value: e.value }), pending: { type: 'count', scopeId: scope.id, ir: { ...ir, rules: ir.rules.map(r => r.op === 'repeat' ? { ...r, count: null } : r) } } };
      if (e.error === 'count_missing') return { kind: 'clarify', lang, message: say(lang, 'askCount'), pending: { type: 'count', scopeId: scope.id, ir } };
      if (e.error === 'speed_range') return { kind: 'clarify', lang, message: say(lang, 'speedRange', { value: e.value }), pending: null };
      if (e.error === 'outside') return { kind: 'clarify', lang, message: say(lang, 'outside', { unit: unitName(e.unit), value: e.value }), pending: null };
      if (e.error === 'ambiguous') {
        const [rel, abs] = e.rows;
        return { kind: 'clarify', lang, message: say(lang, 'ambiguous', { value: e.value, unit: unitName(e.unit), rel: rel[0], abs: abs[1] }), pending: { type: 'numbering', scopeId: scope.id, ir },
          suggestions: [{ label: say(lang, 'relPick', { unit: unitName(e.unit), rel: rel[0] }), prompt: say(lang, 'relPick', { unit: unitName(e.unit), rel: rel[0] }) + ' (relative)' },
            { label: say(lang, 'absPick', { unit: unitName(e.unit), abs: abs[1] }), prompt: say(lang, 'absPick', { unit: unitName(e.unit), abs: abs[1] }) + ' (absolute)' }] };
      }
      return { kind: 'clarify', lang, message: say(lang, 'notUnderstood'), pending: null };
    }
    const check = await ctx.validate(built.code);
    // The parser refuses ambiguous ayah numbers (same number in several surahs of the scope): ask, never guess.
    if (!check.valid && /\[Ambiguity Error\b/.test(check.diagnostic || '')) return { kind: 'clarify', lang, message: say(lang, 'whichSurah', { ayah: (/Ayah (\S+)/.exec(check.diagnostic) || [])[1] || '' }), pending: null };
    if (!check.valid) return { kind: 'invalid', lang, code: built.code, message: say(lang, 'invalid', { diagnostic: check.diagnostic || '' }), pending: null, ir };
    const lines = [say(lang, 'code')];
    for (const note of built.notes) {
      if (note.via === 'name') { const name = ['ar', 'ur'].includes(lang) && SURAH_AR[note.given - 1] ? SURAH_AR[note.given - 1] : (scope.surahNames || {})[note.given] || SURAH_AR[note.given - 1] || note.given; lines.push(say(lang, 'named', { name, rel: note.rel })); }
      else lines.push(say(lang, 'mapped', { unit: unitName(note.unit), given: note.given, rel: note.rel }));
    }
    const blockRule = ir.rules.find(r => r.op === 'repeat' && r.unit === 'ayah' && !r.each && !r.all && r.to !== null && r.to !== undefined && r.to !== r.from);
    const suggestions = [];
    if (blockRule) {
      lines.push(say(lang, 'block', { range: blockRule.from + '–' + blockRule.to }));
      suggestions.push({ label: say(lang, 'eachInstead'), alternative: (() => { const alt = structuredClone(ir); alt.rules.forEach(r => { if (r === undefined) return; if (r.op === 'repeat' && r.unit === 'ayah' && r.from === blockRule.from && r.to === blockRule.to) r.each = true; }); return alt; })() });
    }
    return { kind: 'code', lang, code: built.code, message: lines.join('\n\n'), ir, suggestions, pending: null };
  }

  // Re-run a structured alternative (e.g. "each ayah separately") through the same generator and parser check.
  async function fromIR(ir, ctx, lang = 'ar') {
    const unitName = u => (UNIT_NAMES[lang] || UNIT_NAMES.en)[u] || u;
    return finalize(structuredClone(ir), lang, ctx, unitName);
  }
  // Rule-extractor view of a request as nabra-ir-1 (null when it is not a code or plan request).
  // The future encoder + assembler must produce the same object, so both can be compared field by field.
  function toIR(text, scope) {
    const plan = planRequest(normalize(text));
    if (plan) return { schema: 'nabra-ir-1', intent: 'plan', rules: [], plan: { mode: plan.args.mode || null, intensity: plan.args.intensity }, missing: plan.missing };
    const x = extract(text, scope);
    if (!x) return null;
    if (!x.understood) return { schema: 'nabra-ir-1', intent: 'code_new', rules: [], missing: [x.reason === 'unit_number' ? 'unit_number' : x.reason === 'pause_length' ? 'pause_length' : 'count'] };
    return x.ir;
  }
  // Helpers for the encoder assembler: the encoder finds WHERE values are, these read WHAT they are.
  function readNumber(text, isCount = false) {
    const n = normalize(text);
    if (isCount) { const c = parseCount(n) || parseCount(n + ' times'); if (c) return c.value; }
    const d = n.match(/\d+(?:[.,]\d+)?/); if (d) return Number(d[0].replace(',', '.'));
    if (new RegExp('^(?:' + LAST + ')$', 'iu').test(n.trim())) return -1;
    for (const [value, words] of Object.entries(ORDINAL)) if (new RegExp(L + '(?:' + words + ')' + R, 'iu').test(n)) return Number(value);
    for (const [value, words] of Object.entries(WORD_NUM)) if (new RegExp(L + '(?:' + words + ')' + R, 'iu').test(n)) return Number(value);
    if (/مرتين|twice|deux fois|iki/.test(n)) return 2;
    return null;
  }
  function resolveSurahName(text, scope) { return surahByName(normalize(text), scope, { afterKeyword: true }); }
  const api = { respond, fromIR, toIR, extract, readNumber, resolveSurahName, unusedNumbers: (text, ir) => unusedNumbers(normalize(text), ir), durations: text => durations(normalize(text)), build, normalize, detectLanguage, finalize, say, version: 'nabra-intent-1', irSchema: 'nabra-ir-1' };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabNabraIntent = api;
})();
