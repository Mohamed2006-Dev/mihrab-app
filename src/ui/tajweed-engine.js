'use strict';
// Deterministic tajweed path (Hafs 'an 'Asim, Shatibiyyah). No model involved:
//   detect(question) -> rule concept(s) | unknown rule | not a tajweed question
//   rule(id)          -> verified definition (ar/en), letters, length, examples located in the Mushaf data
//   at(surah, ayah)   -> the rules marked in that ayah by the app's tajweed data (positions + words)
// Definitions are written here and checked against sources (nabra-eval/zeroshot/tajweed_sources.md); the app data
// supplies only positions. Warsh has no position data yet: the engine says so instead of guessing.
(function () {
  const C = [
    // id, family, names {ar,en}, aliases (normalized, any language), definition {ar,en}, letters, length (harakat), data rule-name prefixes, fixed Hafs refs
    ['izhar_mutlaq', 'noon', ['الإظهار المطلق', 'Absolute izhar'], ['اظهار مطلق', 'الاظهار المطلق', 'izhar mutlaq', 'absolute izhar', 'izhar mutlak', 'mutlak izhar'],
      ['نون ساكنة بعدها واو أو ياء في كلمة واحدة فتُظهر، وذلك في أربع كلمات: الدنيا، بنيان، صنوان، قنوان؛ خشية الالتباس بالمضاعف.',
       'A sakin noon followed by waw or ya inside one word is pronounced clearly, in four words: ad-dunya, bunyan, sinwan, qinwan, to avoid confusion with doubled roots.'],
      'و ي', null, ['الإظهار المطلق']],
    ['izhar_halqi', 'noon', ['الإظهار الحلقي', 'Throat izhar'], ['اظهار حلقي', 'الاظهار الحلقي', 'اظهار النون', 'اظهار التنوين', 'izhar halqi', 'izhar', 'izhar halki', 'izhaar', 'ইযহার', 'اظہار'],
      ['إظهار النون الساكنة أو التنوين بلا غنة زائدة عند أحرف الحلق الستة: ء هـ ع ح غ خ.',
       'Sakin noon or tanween is pronounced clearly, without extra ghunnah, before the six throat letters: ء ه ع ح غ خ.'],
      'ء هـ ع ح غ خ', null, ['إظهار النون', 'إظهار التنوين']],
    ['idgham_ghunna', 'noon', ['الإدغام بغنة', 'Idgham with ghunnah'], ['ادغام بغنه', 'الادغام بغنه', 'ينمو', 'idgham bi ghunnah', 'idgham with ghunnah', 'idgham bighunnah', 'gunneli idgam'],
      ['إدغام النون الساكنة أو التنوين في أحد أحرف «ينمو» (ي ن م و) بغنة مقدارها حركتان، بشرط أن يكونا في كلمتين.',
       'Sakin noon or tanween merges into one of ي ن م و with a ghunnah of two counts, provided they are in two words.'],
      'ي ن م و', 2, ['إدغام النون بغنة', 'إدغام التنوين بغنة', 'إدغام النون الناقص', 'إدغام التنوين الناقص']],
    ['idgham_bila', 'noon', ['الإدغام بغير غنة', 'Idgham without ghunnah'], ['ادغام بغير غنه', 'ادغام بلا غنه', 'الادغام بغير غنه', 'idgham without ghunnah', 'idgham bila ghunnah', 'gunnesiz idgam'],
      ['إدغام النون الساكنة أو التنوين في اللام أو الراء إدغامًا كاملًا بلا غنة.',
       'Sakin noon or tanween fully merges into lam or ra, without ghunnah.'],
      'ل ر', null, ['إدغام النون بغير غنة', 'إدغام التنوين بغير غنة', 'إدغام النون الكامل', 'إدغام التنوين الكامل']],
    ['iqlab', 'noon', ['الإقلاب', 'Iqlab'], ['اقلاب', 'الاقلاب', 'قلب النون', 'قلب التنوين', 'iqlab', 'iklab', 'iqlaab', 'ইকলাব', 'اقلاب'],
      ['قلب النون الساكنة أو التنوين ميمًا مخفاة بغنة مقدارها حركتان عند الباء.',
       'Sakin noon or tanween becomes a hidden meem with a ghunnah of two counts before ba.'],
      'ب', 2, ['قلب النون الساكنة', 'قلب التنوين']],
    ['ikhfa', 'noon', ['الإخفاء الحقيقي', 'Ikhfa'], ['اخفاء حقيقي', 'الاخفاء الحقيقي', 'اخفاء', 'الاخفاء', 'ikhfa', 'ikhfaa', 'ikhfa haqiqi', 'ihfa', 'ইখফা', 'اخفا'],
      ['نطق النون الساكنة أو التنوين بحالة بين الإظهار والإدغام مع غنة مقدارها حركتان، عند خمسة عشر حرفًا: ص ذ ث ك ج ش ق س د ط ز ف ت ض ظ.',
       'Sakin noon or tanween is pronounced between izhar and idgham, with a ghunnah of two counts, before fifteen letters: ص ذ ث ك ج ش ق س د ط ز ف ت ض ظ.'],
      'ص ذ ث ك ج ش ق س د ط ز ف ت ض ظ', 2, ['الإخفاء الحقيقي', 'غنة الإخفاء الحقيقي']],
    ['idgham_shafawi', 'meem', ['الإدغام الشفوي', 'Labial idgham'], ['ادغام شفوي', 'الادغام الشفوي', 'ادغام الميم', 'idgham shafawi', 'labial idgham', 'idgham mithlayn saghir'],
      ['إذا جاء بعد الميم الساكنة ميم متحركة أُدغمتا ميمًا مشددة مع غنة.',
       'A sakin meem followed by a voweled meem: both merge into a doubled meem with ghunnah.'],
      'م', 2, ['إدغام الميم الساكنة']],
    ['ikhfa_shafawi', 'meem', ['الإخفاء الشفوي', 'Labial ikhfa'], ['اخفاء شفوي', 'الاخفاء الشفوي', 'اخفاء الميم', 'ikhfa shafawi', 'labial ikhfa', 'ihfa sefevi'],
      ['إذا جاء بعد الميم الساكنة باء أُخفيت الميم مع غنة، وتكون الميم في آخر كلمة والباء في أول التي بعدها.',
       'A sakin meem before ba is hidden with ghunnah; the meem ends one word and the ba starts the next.'],
      'ب', 2, ['إخفاء الميم الساكنة', 'الاخفاء الشفوي']],
    ['izhar_shafawi', 'meem', ['الإظهار الشفوي', 'Labial izhar'], ['اظهار شفوي', 'الاظهار الشفوي', 'اظهار الميم', 'izhar shafawi', 'labial izhar'],
      ['تُظهر الميم الساكنة عند بقية الحروف غير الميم والباء، ويشتد إظهارها عند الواو والفاء.',
       'A sakin meem is pronounced clearly before every letter except meem and ba, most of all before waw and fa.'],
      'كل الحروف عدا م ب', null, ['إظهار الميم الساكنة']],
    ['ghunna_mushaddad', 'ghunna', ['النون والميم المشددتان', 'Doubled noon and meem'], ['نون مشدده', 'ميم مشدده', 'النون المشدده', 'الميم المشدده', 'غنه مشدد', 'ghunnah mushaddad', 'mushaddad', 'doubled noon', 'doubled meem'],
      ['تُغنّ النون والميم المشددتان غنة مقدارها حركتان.', 'A doubled noon or meem carries a ghunnah of two counts.'],
      'ن م', 2, ['النون المشددة', 'الميم المشددة']],
    ['qalqala', 'qalqala', ['القلقلة', 'Qalqalah'], ['قلقله', 'القلقله', 'قطب جد', 'qalqalah', 'qalqala', 'kalkale', 'qalqalah sughra', 'কলকলা', 'قلقلہ'],
      ['اضطراب الصوت عند النطق بأحد حروف «قطب جد» (ق ط ب ج د) ساكنًا؛ صغرى في وسط الكلمة، وأقوى عند الوقف في آخرها.',
       'A slight echo when one of ق ط ب ج د is sakin; minor inside a word, stronger when stopping at its end.'],
      'ق ط ب ج د', null, ['القلقلة']],
    ['madd_tabii', 'madd', ['المد الطبيعي', 'Natural madd'], ['مد طبيعي', 'المد الطبيعي', 'madd tabii', 'natural madd', 'madd asli', 'tabii med', 'মাদ্দে তবয়ী'],
      ['مد حرف المد (الألف بعد فتح، والواو بعد ضم، والياء بعد كسر) بلا سبب من همز أو سكون، مقداره حركتان.',
       'A madd letter with no hamza or sukoon after it is stretched two counts.'],
      'ا و ي', 2, ['المد الطبيعي']],
    ['madd_muttasil', 'madd', ['المد الواجب المتصل', 'Connected madd'], ['مد متصل', 'المد المتصل', 'مد واجب', 'madd muttasil', 'connected madd', 'muttasil', 'muttasıl med'],
      ['حرف مد بعده همز في الكلمة نفسها؛ يمد عند حفص من الشاطبية أربع حركات أو خمسًا، وعند الوقف على همز متطرف يجوز أربع أو خمس أو ست.',
       'A madd letter followed by hamza in the same word: 4 or 5 counts for Hafs (Shatibiyyah); 4, 5 or 6 when stopping on a final hamza.'],
      null, '4|5', ['المد الواجب المتصل']],
    ['madd_munfasil', 'madd', ['المد الجائز المنفصل', 'Separated madd'], ['مد منفصل', 'المد المنفصل', 'مد جائز', 'madd munfasil', 'separated madd', 'munfasil', 'munfasıl med'],
      ['حرف مد في آخر كلمة وهمز في أول التي بعدها؛ يمد عند حفص من الشاطبية أربع حركات أو خمسًا، وإذا وُقف على الكلمة الأولى فحركتان.',
       'A madd letter ending one word and a hamza starting the next: 4 or 5 counts for Hafs (Shatibiyyah); 2 if you stop on the first word.'],
      null, '4|5', ['المد الجائز المنفصل']],
    ['madd_lazim', 'madd', ['المد اللازم', 'Necessary madd'], ['مد لازم', 'المد اللازم', 'madd lazim', 'necessary madd', 'lazim med', 'نقص عسلكم', 'حي طهر', 'فواتح السور', 'الحروف المقطعه', 'muqattaat', 'كهيعص', 'عسق'],
      ['حرف مد بعده سكون أصلي؛ يمد ست حركات، وأقسامه أربعة: كلمي مثقل، وكلمي مخفف، وحرفي مثقل، وحرفي مخفف. وفي فواتح السور تمد أحرف «نقص عسلكم» ستًّا، و«حي طهر» حركتين، والعين في «كهيعص» و«عسق» أربعًا أو ستًّا.',
       'A madd letter followed by an original sukoon: six counts; four kinds (kalimi muthaqqal/mukhaffaf, harfi muthaqqal/mukhaffaf). In the opening letters, نقص عسلكم take six, حي طهر two, and ʿayn in كهيعص / عسق four or six.'],
      null, 6, ['المد اللازم']],
    ['madd_arid', 'madd', ['المد العارض للسكون', 'Madd before a pausal sukoon'], ['مد عارض', 'مد العارض', 'المد العارض', 'عارض للسكون', 'العارض للسكون', 'madd arid', 'arid lissukun', 'arız med'],
      ['حرف مد بعده حرف سُكّن لأجل الوقف؛ يجوز فيه حركتان أو أربع أو ست.',
       'A madd letter before a letter made sakin by stopping: 2, 4 or 6 counts.'],
      null, '2|4|6', []],
    ['madd_lin', 'madd', ['مد اللين', 'Leen madd'], ['مد اللين', 'مد لين', 'اللين', 'madd lin', 'madd leen', 'leen', 'lin med'],
      ['الواو أو الياء الساكنتان بعد فتح؛ تمدان عند الوقف فقط حركتين أو أربعًا أو ستًّا، ولا يزيد مد اللين على العارض للسكون في التلاوة الواحدة.',
       'Sakin waw or ya after a fatha; stretched only when stopping, 2, 4 or 6 counts, never longer than the madd ʿarid in the same recitation.'],
      'و ي', '2|4|6', ['الواو اللينة', 'الياء اللينة']],
    ['madd_badal', 'madd', ['مد البدل', 'Badal madd'], ['مد بدل', 'مد البدل', 'madd badal', 'badal', 'bedel med'],
      ['همز قبل حرف المد في الكلمة نفسها مثل «ءامن»؛ مقداره عند حفص حركتان.', 'Hamza before a madd letter in one word, as in ءامن: two counts for Hafs.'],
      null, 2, ['مد البدل']],
    ['madd_iwad', 'madd', ['مد العوض', 'Iwad madd'], ['مد العوض', 'مد عوض', 'madd iwad', 'iwad'],
      ['الوقف على تنوين الفتح بإبداله ألفًا تمد حركتين، ما لم يكن على تاء مربوطة.', 'Stopping on a fatha tanween turns it into an alif of two counts, except on ta marbuta.'],
      'ا', 2, ['مد العوض']],
    ['madd_sila', 'madd', ['مد الصلة', 'Sila madd'], ['مد الصله', 'صله صغري', 'صله كبري', 'مد الصله الصغري', 'مد الصله الكبري', 'madd silah', 'silah', 'sila'],
      ['هاء الضمير المتحركة بين متحركين توصل بواو أو ياء: الصغرى حركتان، والكبرى (بعدها همز) تلحق بالمنفصل فتمد أربعًا أو خمسًا.',
       'The pronoun ha between two voweled letters is joined by a waw or ya: the minor one is two counts; the major one (before hamza) follows the munfasil, 4 or 5.'],
      null, '2|4|5', ['مد الصلة']],
    ['ra', 'ra', ['تفخيم الراء وترقيقها', 'Heavy and light ra'], ['الراء', 'تفخيم الراء', 'ترقيق الراء', 'raa', 'ra tafkhim', 'ra tarqiq', 'heavy ra', 'light ra'],
      ['تفخم الراء إذا كانت مفتوحة أو مضمومة، أو ساكنة قبلها فتح أو ضم، وترقق إذا كانت مكسورة أو ساكنة بعد كسر أصلي ليس بعدها حرف استعلاء، وفي مواضع يجوز الوجهان.',
       'Ra is heavy with fatha or damma, or sakin after them; light with kasra, or sakin after an original kasra with no elevated letter after it; some places allow both.'],
      'ر', null, ['تفخيم الراء', 'ترقيق الراء', 'جواز ترقيق وتفخيم الراء']],
    ['tafkhim', 'tafkhim', ['التفخيم (حروف الاستعلاء)', 'Heavy letters'], ['تفخيم', 'التفخيم', 'استعلاء', 'حروف الاستعلاء', 'خص ضغط قظ', 'tafkhim', 'heavy letters', 'isti la'],
      ['حروف الاستعلاء السبعة «خص ضغط قظ» تفخم دائمًا، وتتفاوت مراتب تفخيمها بحسب حركتها.', 'The seven elevated letters خص ضغط قظ are always heavy, in degrees that follow their vowel.'],
      'خ ص ض غ ط ق ظ', null, ['مرتبة التفخيم']],
    ['idgham_huruf', 'letters', ['إدغام الحروف (المتماثلان والمتجانسان والمتقاربان)', 'Merging of letters'], ['متماثلين', 'متجانسين', 'متقاربين', 'المتماثلين', 'المتجانسين', 'المتقاربين', 'mutamathilayn', 'mutajanisayn', 'mutaqaribayn'],
      ['إذا سكن حرف وجاء بعده حرف مماثل أو مجانس أو مقارب أُدغم فيه إدغامًا كاملًا أو ناقصًا بحسب الحرفين، مثل «قد تبين» و«أحطت».',
       'A sakin letter before an identical, same-outlet or close letter merges into it, fully or partly depending on the pair.'],
      null, null, ['الإدغام الكامل', 'الإدغام الناقص']],
    ['alifat', 'madd', ['الألفات السبع', 'The seven alifs'], ['الالفات السبع', 'لكنا', 'الظنونا', 'الرسولا', 'السبيلا', 'قواريرا', 'سلاسلا'],
      ['ألفات ثابتة رسمًا تحذف وصلًا وتثبت وقفًا، في «أنا» وفي «لكنا» و«الظنونا» و«الرسولا» و«السبيلا» و«قواريرا» الأولى، و«سلاسلا» بالوجهين وقفًا.',
       'Written alifs dropped when joining and pronounced when stopping: أنا, لكنا, الظنونا, الرسولا, السبيلا, the first قواريرا, and سلاسلا (two ways at a stop).'],
      'ا', 2, ['الألفات السبع']],   // the alif kept at a stop is a natural madd: 2 counts (dropped when joining)
    ['sakt', 'hafs', ['السكت', 'Sakt'], ['سكت', 'السكت', 'سكته', 'sakt', 'saktah', 'sekte'],
      ['قطع الصوت زمنًا يسيرًا دون أخذ نفس، وهو عند حفص من الشاطبية في أربعة مواضع: «عوجا» (الكهف)، و«مرقدنا» (يس)، و«من راق» (القيامة)، و«بل ران» (المطففين).',
       'A brief stop without taking breath; for Hafs (Shatibiyyah) in four places: ʿiwajā (al-Kahf), marqadinā (Yā-Sīn), man rāq (al-Qiyāmah), bal rān (al-Muṭaffifīn).'],
      null, 2, [], [[18, 1], [36, 52], [75, 27], [83, 14]]],   // a brief stop of 2 counts without breath
    ['imala', 'hafs', ['الإمالة', 'Imalah'], ['اماله', 'الاماله', 'مجريها', 'imalah', 'imala'],
      ['تقريب الفتحة من الكسرة والألف من الياء؛ وليس لحفص إلا موضع واحد: «مجريها» في سورة هود.', 'Tilting fatha toward kasra and alif toward ya; Hafs has a single place: majrēhā in Hūd.'],
      null, null, [], [[11, 41]]],
    ['ishmam', 'hafs', ['الإشمام والروم في «تأمنا»', 'Ishmam in taʾmannā'], ['اشمام', 'الاشمام', 'روم', 'تامنا', 'ishmam', 'rawm'],
      ['الإشمام ضم الشفتين دون صوت، والروم الإتيان ببعض الحركة؛ ويجوز الوجهان لحفص في «تأمنا» (يوسف).', 'Ishmam: rounding the lips silently; rawm: voicing part of the vowel. Hafs may use either in taʾmannā (Yūsuf).'],
      null, null, [], [[12, 11]]],
    ['tashil', 'hafs', ['التسهيل', 'Tashil'], ['تسهيل', 'التسهيل', 'ءاعجمي', 'اعجمي', 'tashil', 'tasheel'],
      ['نطق الهمزة بين الهمزة والألف؛ وهو لحفص في الهمزة الثانية من «ءاعجمي» (فصلت).', 'Pronouncing a hamza between hamza and alif; for Hafs in the second hamza of aʾaʿjamiyy (Fuṣṣilat).'],
      null, null, [], [[41, 44]]],
    ['lam_shamsiyya', 'lam', ['اللام الشمسية', 'Sun lam'], ['لام شمسيه', 'اللام الشمسيه', 'الشمسيه', 'sun letters', 'lam shamsiyyah', 'shamsiyyah'],
      ['لام التعريف تُدغم في الحرف بعدها فلا تُنطق، وذلك عند أربعة عشر حرفًا (الحروف الشمسية)، مثل «الشمس».',
       'The definite-article lam merges into the next letter and is not pronounced, before fourteen (sun) letters, as in ash-shams.'],
      'ط ث ص ر ت ض ذ ن د س ظ ز ش ل', null, []],
    ['lam_qamariyya', 'lam', ['اللام القمرية', 'Moon lam'], ['لام قمريه', 'اللام القمريه', 'القمريه', 'moon letters', 'lam qamariyyah', 'qamariyyah', 'ابغ حجك وخف عقيمه'],
      ['لام التعريف تُظهر عند أربعة عشر حرفًا مجموعة في «ابغ حجك وخف عقيمه»، مثل «القمر».',
       'The definite-article lam is pronounced clearly before fourteen (moon) letters, gathered in ابغ حجك وخف عقيمه, as in al-qamar.'],
      'ا ب غ ح ج ك و خ ف ع ق ي م ه', null, []],
    ['lam_jalala', 'lam', ['لام لفظ الجلالة', 'Lam of the name Allah'], ['لام لفظ الجلاله', 'لفظ الجلاله', 'لام الجلاله', 'lam of allah', 'lafz al jalalah'],
      ['تُفخم لام لفظ الجلالة إذا سبقها فتح أو ضم، وتُرقق إذا سبقها كسر.', 'The lam in the name Allah is heavy after fatha or damma and light after kasra.'],
      'ل', null, []],
    // last on purpose: data name "الإظهار" (letters close in articulation) must not shadow "الإظهار المطلق"
    ['izhar_huruf', 'letters', ['بيان الحروف المتقاربة (الإظهار)', 'Keeping close letters distinct'], ['بيان الحروف', 'اظهار الحروف', 'izhar al huruf'],
      ['يجب بيان الحرف الساكن وإظهاره إذا جاء بعده حرف قريب منه في المخرج أو الصفة، لئلا يُدغم فيه خطأً، مثل الميم الساكنة قبل الواو والفاء.',
       'A sakin letter followed by a letter close to it in articulation or quality must be kept distinct so it is not merged by mistake, such as a sakin meem before waw or fa.'],
      null, null, ['الإظهار']],
  ].map(([id, family, names, aliases, def, letters, length, dataNames, refs]) => ({ id, family, names: { ar: names[0], en: names[1] }, aliases, def: { ar: def[0], en: def[1] }, letters, length, dataNames, refs: refs || [] }));
  const byId = new Map(C.map(c => [c.id, c]));
  // families: a bare family word ("مد", "إدغام") lists the family instead of guessing one rule
  const families = {
    madd: ['مد', 'المد', 'مدود', 'المدود', 'madd', 'mad', 'med', 'মাদ'], noon: ['النون الساكنه', 'نون ساكنه', 'التنوين', 'noon sakinah', 'tanween', 'nun sakin'],
    meem: ['الميم الساكنه', 'ميم ساكنه', 'meem sakinah', 'mim sakin'], ghunna: ['غنه', 'الغنه', 'ghunnah', 'ghunna', 'gunne', 'গুন্নাহ', 'غنہ'],
    idgham: ['ادغام', 'الادغام', 'idgham', 'idgam', 'ইদগাম', 'ادغام'],
  };
  // words that make up rule names (not example words): used to tell an invented rule from a quoted Quran word
  const RULEWORDS = new Set([...C.flatMap(c => normalize(c.names.ar).split(' ')), ...Object.values(families).flat().map(normalize).flatMap(f => f.split(' ')),
    'مد', 'غنه', 'ادغام', 'اخفاء', 'اظهار', 'اقلاب', 'قلقله', 'سكت', 'تفخيم', 'ترقيق', 'اماله', 'تسهيل', 'اشمام',
    'مقلقله', 'مدغم', 'مدغمه', 'مخفاه', 'مظهره', 'مقلوبه', 'مفخم', 'مفخمه', 'مرقق', 'مرققه', 'ممدود', 'مغنن']
    .flatMap(w => [w, w.replace(/^ال/, ''), 'ال' + w.replace(/^ال/, '')]).filter(w => w.length > 2 && !['في', 'من', 'الحروف', 'حروف', 'لام', 'اللام', 'لفظ'].includes(w)));
  const familyMembers = { madd: C.filter(c => c.family === 'madd').map(c => c.id), noon: C.filter(c => c.family === 'noon').map(c => c.id),
    meem: C.filter(c => c.family === 'meem').map(c => c.id), ghunna: ['ghunna_mushaddad', 'idgham_ghunna', 'ikhfa', 'iqlab', 'idgham_shafawi', 'ikhfa_shafawi'],
    idgham: ['idgham_ghunna', 'idgham_bila', 'idgham_shafawi', 'idgham_huruf'] };
  // strong cues name tajweed itself; weak cues (rule, ruling, count…) only support a tajweed term already present
  const strongCue = /تجويد|tajweed|tajwid|tecvid|tecvit|তাজবীদ/;
  const cues = /تجويد|حكم|احكام|قاعده|قواعد|حروف|مقدار|حركه|حركات|انواع|نوع|اقسام|يمد|تمد|types|kinds|tajweed|tajwid|tecvid|tecvit|rule|regle|hukum|kaidah|qaida|harakat|counts|قاعدہ|তাজবীদ|নিয়ম/;

  function normalize(text) {
    return String(text).normalize('NFKD').replace(/[̀-ًͯ-ٰٟۖ-ۭـ࣓-ࣿ]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ک/g, 'ك').replace(/[یىےۓ]/g, 'ي').replace(/[ہۃ]/g, 'ه').replace(/ة/g, 'ه')
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).toLowerCase().replace(/̇/g, '')
      .replace(/(\d)\s*:\s*(\d)/g, '$1§$2').replace(/[^\p{L}\p{N}§]+/gu, ' ').replace(/§/g, ':').replace(/\s+/g, ' ').trim();
  }
  const words = s => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // real qualifiers that may follow a rule name without making it a new rule
  const QUALIFIERS = new Set(['الواجب', 'الجائز', 'اللازم', 'الكبري', 'الصغري', 'الاربعه', 'الاربع', 'السته', 'الحرفي', 'الكلمي', 'المثقل', 'المخفف',
    'الحقيقي', 'الشفوي', 'الحلقي', 'المطلق', 'الكامل', 'الناقص', 'المتصل', 'المنفصل', 'الطبيعي', 'العارض', 'الساكنه', 'المشدده', 'السبع', 'الثلاث', 'الخمسه', 'الستة', 'الصغري', 'الكبري', 'المتطرفه', 'المراتب', 'الشمسيه', 'القمريه']);
  const STOP = new Set(('ما هو هي في عن من الي على علي و او ام ثم هل كم كيف لماذا متى اين اذا هذا هذه ذلك تلك عند بعد قبل مع اشرح عرف لي حفص ورش التجويد تجويد ' +
    'the a an of in on is are what how why when which rule rules tajweed explain define about tell me please for long ' +
    'le la les de du des est quel quelle comment que qu ce bir nedir ne nasil apa itu bagaimana jelaskan kya hai ka ki ke كيا কি').split(' '));

  // Detect what the question asks. Longest alias wins; an alias followed by an unknown qualifier marks an invented rule.
  function detect(text) {
    const n = ' ' + normalize(text) + ' ';
    const quoted = [...String(text).matchAll(/[«"“]([^»"”]{2,60})[»"”]/g)].map(m => normalize(m[1]));
    const hits = [];
    for (const c of C) for (const a of c.aliases) {
      const an = normalize(a), m = n.match(new RegExp('(^|\\s)((?:ل|ب|و|ف|وال|بال|فال)?)' + an.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)', 'u'));
      if (m) hits.push({ id: c.id, alias: an, at: m.index + m[1].length, len: m[0].length - m[1].length });
    }
    hits.sort((a, b) => b.len - a.len);
    const chosen = [];
    for (const h of hits) if (!chosen.some(c => h.at < c.at + c.len && c.at < h.at + h.len)) chosen.push(h);
    const isQuestion = strongCue.test(n) || chosen.length > 0;
    const aliasWords = new Set(C.flatMap(c => c.aliases.flatMap(a => normalize(a).split(' '))));
    const knownWord = w => STOP.has(w) || /^\d/.test(w) || aliasWords.has(w) || aliasWords.has(w.replace(/^(و|ف|ب|ل)/, '')) || aliasWords.has('ال' + w.replace(/^(و|ف|ب|ل)?(ال)?/, ''));
    // a quoted term must be (or start with) a known alias with nothing unknown after it
    for (const q of quoted) {
      const ok = C.some(c => c.aliases.some(a => { const an = normalize(a); return q === an || q.replace(/^(ال|حرف |حروف )/, '') === an.replace(/^ال/, ''); }));
      const qWords = q.split(' ');
      // invented only if the quoted term is built from rule-type words; a quoted Quran word (حم عسق، من بعد) is looked up instead
      const related = qWords.some(w => RULEWORDS.has(w) || RULEWORDS.has(w.replace(/^(و|ف|ب|ل)/, '')));
      if (!ok && related) return { kind: 'unknown', term: q };
      if (!ok && /\p{Script=Arabic}/u.test(q) && (cues.test(n) || /(^| )(اللام|لام|النون|نون|الميم|ميم|مد|المد|حرف|الحرف)( |$)/.test(n))) return { kind: 'word', word: q };
    }
    // a known rule followed (Arabic) or preceded (Latin) by an unknown qualifier is an invented rule: "الإخفاء المعكوس", "reverse iqlab"
    const toks = n.split(' ');
    // only a definite adjective agreeing with the rule name counts as a qualifier (المعكوس، الصاعد)، not a verb or noun (يقع، حالة)
    const qualifier = w => /^ال\p{Script=Arabic}{2,}$/u.test(w) && !knownWord(w) && !QUALIFIERS.has(w);
    for (const h of chosen) {
      const before = n.slice(0, h.at).trim().split(' ').filter(Boolean), after = n.slice(h.at + h.len).trim().split(' ').filter(Boolean);
      const next = after[0], prev = before.at(-1);
      if (next && qualifier(next)) return { kind: 'unknown', term: h.alias + ' ' + next };
      if (prev && /^[a-z]{3,}$/.test(prev) && /^[a-z ]+$/.test(h.alias) && !knownWord(prev)) return { kind: 'unknown', term: prev + ' ' + h.alias };
    }
    void toks;
    // bare family word + an unknown qualifier right after it (e.g. "المد الصاعد") = invented
    const familyWords = new Set(Object.values(families).flat().map(normalize).flatMap(f => f.split(' ')));
    const known = w => STOP.has(w) || /^\d/.test(w) || familyWords.has(w) || familyWords.has(w.replace(/^و/, ''));
    for (const [fam, list] of Object.entries(families)) for (const f of list) {
      const fn = normalize(f), esc = fn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = n.match(new RegExp('(?:(\\S+)\\s+)?' + esc + '(?:\\s+(\\S+))?\\s', 'u'));
      if (!m || !n.includes(' ' + fn + ' ') || chosen.some(c => c.alias.includes(fn))) continue;
      const [, prev, next] = m;
      // "مد" is also an everyday word: without a tajweed cue it is not claimed (مد يدك)
      if (fam === 'madd' && !cues.test(n)) continue;
      // Arabic qualifiers follow the noun (المد الصاعد); Latin-script ones may precede it (floating ghunnah)
      if (next && /^ال\p{Script=Arabic}{2,}$/u.test(next) && !known(next) && !knownWord(next) && !QUALIFIERS.has(next)) return { kind: 'unknown', term: fn + ' ' + next };
      if (prev && /^[a-z]{3,}$/.test(prev) && !known(prev)) return { kind: 'unknown', term: prev + ' ' + fn };
      return { kind: 'family', family: fam, rules: familyMembers[fam] };
    }
    if (chosen.length) return { kind: 'rules', rules: [...new Set(chosen.sort((a, b) => a.at - b.at).map(h => h.id))] };
    for (const [fam, list] of Object.entries(families)) if ((fam !== 'madd' || cues.test(n)) && list.some(f => (' ' + n + ' ').includes(' ' + normalize(f) + ' '))) return { kind: 'family', family: fam, rules: familyMembers[fam] };
    return isQuestion ? { kind: 'unknown', term: null } : { kind: 'none' };
  }

  // ----- data-backed parts (positions); data = { tajweed, hafs } from window.mihrabQuranReaderData
  function conceptOfDataRule(name) { return C.find(c => c.dataNames.some(p => name.startsWith(p))) || null; }
  function verseIndex(data, surah, ayah) { const s = data.hafs.surahs[surah - 1]; if (!s || ayah < 1 || s.start + ayah - 1 > s.end) return -1; return s.start + ayah - 1; }
  function refOf(data, index) { const s = data.hafs.surahs.findIndex(x => index >= x.start && index <= x.end); return [s + 1, index - data.hafs.surahs[s].start + 1]; }
  function wordAround(text, start, end) {
    let a = start, b = end; while (a > 0 && !/\s/.test(text[a - 1])) a--; while (b < text.length && !/\s/.test(text[b])) b++;
    return text.slice(a, b).replace(/۝.*/, '').trim();
  }
  function examples(data, id, limit = 3) {
    const c = byId.get(id); if (!c) return [];
    if (c.refs.length) return c.refs.slice(0, limit).map(([s, a]) => ({ surah: s, ayah: a, word: null }));
    const out = [], seen = new Set();
    if (!data?.tajweed) return out;
    for (let i = 0; i < data.tajweed.verses.length && out.length < limit; i++) for (const [a, b, r] of data.tajweed.verses[i] || []) {
      const concept = conceptOfDataRule(data.tajweed.rules[r][1]);
      if (concept?.id !== id) continue;
      const word = wordAround(data.hafs.verses[i], a, b); if (seen.has(word)) continue; seen.add(word);
      const [s, ay] = refOf(data, i); out.push({ surah: s, ayah: ay, word }); break;
    }
    return out;
  }
  function rule(id, lang = 'ar', data = null) {
    const c = byId.get(id); if (!c) return null;
    const L = lang === 'ar' ? 'ar' : 'en';
    return { id, name: c.names[L], definition: c.def[L], letters: c.letters, length: c.length, examples: examples(data, id), definitionLanguage: L };
  }
  function at(data, surah, ayah, riwaya = 'hafs', lang = 'ar') {
    const L = lang === 'ar' ? 'ar' : 'en';
    if (riwaya !== 'hafs') return { kind: 'unavailable', riwaya };
    const i = verseIndex(data, surah, ayah); if (i < 0) return { kind: 'no-ayah', surah, ayah };
    const text = data.hafs.verses[i], list = [];
    for (const [a, b, r] of data.tajweed.verses[i] || []) {
      const c = conceptOfDataRule(data.tajweed.rules[r][1]); if (!c) continue;
      list.push({ id: c.id, name: c.names[L], word: wordAround(text, a, b), letters: text.slice(a, b) });
    }
    const fixed = C.filter(c => c.refs.some(([s, a]) => s === surah && a === ayah)).map(c => ({ id: c.id, name: c.names[L], word: null }));
    return { kind: 'ayah', surah, ayah, rules: [...list, ...fixed] };
  }
  // a quoted Quran word -> its first occurrences in the Mushaf and the rules the data marks on it
  // a second, looser pass only when nothing matches exactly: the consonant skeleton without long-vowel letters,
  // so ordinary spelling finds the Uthmani one (سماوات = سَمَٰوَٰت, الصلاة = ٱلصَّلَوٰة, إبراهيم = إِبۡرَٰهِيم)
  const skeleton = s => normalize(s).replace(/[اويء]/g, '');
  function findWord(data, word, limit = 3, lang = 'ar', loose = false) {
    if (!loose) { const exact = findWord(data, word, limit, lang, 'exact'); return exact.length ? exact : findWord(data, word, limit, lang, true); }
    const key = loose === true ? skeleton : normalize;
    const L = lang === 'ar' ? 'ar' : 'en';
    const target = key(word).replace(/\s+/g, ' ');
    const parts = target.split(' '), out = [];
    for (let i = 0; i < data.hafs.verses.length && out.length < limit; i++) {
      const text = data.hafs.verses[i], tokens = [...text.matchAll(/\S+/g)];
      for (let t = 0; t + parts.length <= tokens.length && out.length < limit; t++) {
        const span = tokens.slice(t, t + parts.length);
        if (span.map(m => key(m[0])).join(' ') !== target) continue;
        const a = span[0].index, b = span.at(-1).index + span.at(-1)[0].length;
        const found = [];
        for (const [x, y, r] of data.tajweed.verses[i] || []) if (x < b && y > a) {
          const c = conceptOfDataRule(data.tajweed.rules[r][1]); if (c && !found.some(f => f.id === c.id)) found.push({ id: c.id, name: c.names[L], letters: text.slice(x, y) });
        }
        const [s, ay] = refOf(data, i);
        out.push({ surah: s, ayah: ay, word: text.slice(a, b), rules: found });
      }
    }
    return out;
  }
  // one entry point for the chat: text (+ optional data) -> structured reply; never free text from a model
  function answer(text, { lang = 'ar', data = null, riwaya = 'hafs' } = {}) {
    const n = normalize(text);
    const ref = n.match(/(\d{1,3})\s*[:：]\s*(\d{1,3})/) || null;
    const d = detect(text);
    if (riwaya !== 'hafs' && d.kind !== 'none') return { kind: 'unavailable', riwaya };
    if (ref && data && (d.kind !== 'none' || cues.test(n))) return at(data, +ref[1], +ref[2], riwaya, lang);
    if (d.kind === 'word') return data ? { kind: 'word', word: d.word, occurrences: findWord(data, d.word, 3, lang) } : { kind: 'word', word: d.word, occurrences: [] };
    // unquoted word: "ما حكم النون في من بعد" -> the words after في / in, used only if they really occur in the Mushaf
    if (data && d.kind !== 'rules' && d.kind !== 'family') {
      // the subject must be a letter or a tajweed term (حكم النون في …), never any topic (حكم الصيام في رمضان)
      const tail = n.match(/(?:حكم|احكام|rule|rules|tajweed)\s+(?:(?:ال)?(?:نون|ميم|لام|راء|همزه|تنوين|مد|غنه|تجويد|حرف\s+\S+)|tajweed|noon|meem)\s+(?:في|in)\s+(\p{Script=Arabic}[\p{Script=Arabic}\s]{1,40})$/u);
      if (tail) { const occurrences = findWord(data, tail[1].trim(), 3, lang); if (occurrences.length) return { kind: 'word', word: tail[1].trim(), occurrences }; }
    }
    if (d.kind === 'rules') return { kind: 'rules', rules: d.rules.map(id => rule(id, lang, data)) };
    if (d.kind === 'family') return { kind: 'family', family: d.family, rules: d.rules.map(id => ({ id, name: byId.get(id).names[lang === 'ar' ? 'ar' : 'en'] })) };
    if (d.kind === 'unknown') return { kind: 'unknown', term: d.term, known: C.map(c => ({ id: c.id, name: c.names[lang === 'ar' ? 'ar' : 'en'] })) };
    return { kind: 'none' };
  }
  const api = { version: 1, concepts: C, detect, rule, at, answer, examples, findWord, conceptOfDataRule, normalize };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window !== 'undefined') window.MihrabTajweedEngine = api;
})();
