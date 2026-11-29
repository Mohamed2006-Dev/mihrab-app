(() => {
  // Deterministic Nabra request engine, shared with the phone; loaded beside this file without touching index.html.
  if (!window.MihrabNabraIntent && document.currentScript?.src) { const engine = document.createElement('script'); engine.src = new URL('nabra-intent.js', document.currentScript.src).href; document.head.append(engine); }
  // Nabra encoder (multilingual-e5-small, int8 ONNX, CPU wasm): reads where the values are; the rules and the real parser still decide.
  // Assets live in ./nabra-encoder/. Loaded lazily on the first Nabra request; until ready (or if loading fails) the rules answer alone.
  const nabraAssetBase = document.currentScript?.src ? new URL('nabra-encoder/', document.currentScript.src).href : null;
  let nabraEncoder = null, nabraEncoderLoading = null;
  const loadNabraBytes = (url, type) => new Promise((resolve, reject) => {
    // XHR, not fetch: Electron pages are file:// where fetch is refused.
    const xhr = new XMLHttpRequest(); xhr.open('GET', url); xhr.responseType = type;
    xhr.onload = () => (xhr.status === 200 || xhr.status === 0) && xhr.response ? resolve(xhr.response) : reject(new Error('Nabra encoder asset ' + url));
    xhr.onerror = () => reject(new Error('Nabra encoder asset ' + url)); xhr.send();
  });
  const loadNabraScript = src => new Promise((resolve, reject) => { const tag = document.createElement('script'); tag.src = src; tag.onload = resolve; tag.onerror = () => reject(new Error('Nabra encoder script ' + src)); document.head.append(tag); });
  function ensureNabraEncoder() {
    if (nabraEncoderLoading || !nabraAssetBase) return nabraEncoderLoading;
    nabraEncoderLoading = (async () => {
      if (!window.MihrabNabraEncoder) await loadNabraScript(new URL('../nabra-encoder.js', nabraAssetBase).href);
      if (!window.ort) await loadNabraScript(nabraAssetBase + 'ort.wasm.min.js');
      const [wasm, model, tokenizerJson, labels] = await Promise.all([loadNabraBytes(nabraAssetBase + 'ort-wasm-simd-threaded.wasm', 'arraybuffer'),
        loadNabraBytes(nabraAssetBase + 'nabra-encoder.int8.onnx', 'arraybuffer'), loadNabraBytes(nabraAssetBase + 'tokenizer.json', 'json'), loadNabraBytes(nabraAssetBase + 'runtime-labels.json', 'json')]);
      Object.assign(window.ort.env.wasm, { numThreads: 1, proxy: false, wasmBinary: wasm, wasmPaths: { mjs: nabraAssetBase + 'ort-wasm-simd-threaded.js', wasm: nabraAssetBase + 'ort-wasm-simd-threaded.wasm' } });
      nabraEncoder = await window.MihrabNabraEncoder.createEncoder({ ort: window.ort, modelSource: new Uint8Array(model), tokenizerJson, labels });
      return nabraEncoder;
    })().catch(error => { console.warn('Nabra encoder unavailable; rules only.', error); return null; });
    return nabraEncoderLoading;
  }
  const langs = {
    ar: ['استماع','إعدادات التلاوة','تحميل التلاوة','من آية','إلى آية','تكرار النطاق','تكرار الآية','حسب طول الآية','السرعة','أوامر التكرار','نظّف الحزمة بعد 12 ساعة','تعذر تحميل التلاوة','أوامر غير صالحة','تشغيل','إيقاف مؤقت'],
    en: ['Listen','Recitation settings','Download recitation','First verse','Last verse','Range repeats','Verse repeats','By verse length','Speed','Repeat rules','Delete package after 12 hours','Unable to load recitation','Invalid repeat rules','Play','Pause'],
    fr: ['Écouter','Réglages de récitation','Télécharger la récitation','Premier verset','Dernier verset','Répétitions du passage','Répétitions par verset','Selon la longueur','Vitesse','Règles de répétition','Supprimer après 12 heures','Impossible de charger la récitation','Règles non valides','Lire','Pause'],
    tr: ['Dinle','Tilavet ayarları','Tilaveti indir','İlk ayet','Son ayet','Aralık tekrarı','Ayet tekrarı','Ayet uzunluğuna göre','Hız','Tekrar kuralları','12 saat sonra sil','Tilavet yüklenemedi','Geçersiz tekrar kuralları','Oynat','Duraklat'],
    id: ['Dengarkan','Pengaturan tilawah','Unduh tilawah','Ayat awal','Ayat akhir','Pengulangan rentang','Pengulangan ayat','Menurut panjang ayat','Kecepatan','Aturan pengulangan','Hapus setelah 12 jam','Tilawah gagal dimuat','Aturan pengulangan tidak valid','Putar','Jeda'],
    ur: ['سنیں','تلاوت کی ترتیبات','تلاوت ڈاؤن لوڈ کریں','پہلی آیت','آخری آیت','منتخب حصے کی تکرار','آیت کی تکرار','آیت کی طوالت کے مطابق','رفتار','تکرار کے اصول','۱۲ گھنٹے بعد حذف کریں','تلاوت لوڈ نہیں ہو سکی','تکرار کے اصول درست نہیں','چلائیں','وقفہ'],
    bn: ['শুনুন','তিলাওয়াতের সেটিংস','তিলাওয়াত ডাউনলোড করুন','প্রথম আয়াত','শেষ আয়াত','অংশের পুনরাবৃত্তি','আয়াতের পুনরাবৃত্তি','আয়াতের দৈর্ঘ্য অনুযায়ী','গতি','পুনরাবৃত্তির নিয়ম','১২ ঘণ্টা পর মুছুন','তিলাওয়াত লোড করা যায়নি','পুনরাবৃত্তির নিয়ম সঠিক নয়','চালান','বিরতি'],
  };
  window.createMihrabRecitation = function (surface, context, highlight, manifestUrl) {
    const root = document.createElement('section');
    root.className = 'recitation-pilot';
    root.hidden = true;
    surface.append(root);
    const desktopDock = window.matchMedia('(min-width: 850px)');
    desktopDock.addEventListener('change', () => sync());
    const svg = body => '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
    const playIcon = svg('<path d="m8 5 12 7-12 7z" fill="currentColor"/>');
    const pauseIcon = svg('<path d="M9 5v14m6-14v14" stroke-width="3"/>');
    const skipIcon = path => svg('<path d="' + path +
      '"/><text x="12" y="19" text-anchor="middle" font-family="sans-serif" font-size="8" stroke="none" fill="currentColor">5</text>');
    const replay = skipIcon('M4 10a8 8 0 0 1 15 1M4 5v5h5');
    const forward = skipIcon('M20 10a8 8 0 0 0-15 1m15-6v5h-5');
    const speedIcon = '<bdi class="recitation-speed-value">1×</bdi>' + svg('<path d="M3.5 17a8.5 8.5 0 0 1 17 0"/><path d="M12 8.5v1.3M5.99 10.99l.92.92M18.01 10.99l-.92.92" stroke-width="1.3"/>' +
      '<g class="recitation-speed-needle"><path d="M12 17V10.5" stroke-width="2"/></g><circle cx="12" cy="17" r="1.6" fill="currentColor" stroke="none"/>');
    const terminalIcon = svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>');
    const repeatIcon = svg('<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>');
    const volumeIcon = svg('<path d="M4 9v6h4l5 4V5L8 9H4zm12 0a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>');
    const previousIcon = svg('<path d="M6 5v14m13-14L8 12l11 7z" fill="currentColor"/>');
    const nextIcon = svg('<path d="M18 5v14M5 5l11 7-11 7z" fill="currentColor"/>');
    root.innerHTML = '<div class="recitation-meta"><strong></strong><small></small></div>' +
      '<div class="recitation-transport" dir="ltr"><button type="button" data-chapter="next" disabled>' + nextIcon + '</button>' +
      '<button type="button" data-skip="5">' + forward + '</button><button type="button" data-listen>' + playIcon + '</button>' +
      '<button type="button" data-skip="-5">' + replay + '</button><button type="button" data-chapter="previous" disabled>' + previousIcon + '</button></div>' +
      '<div class="recitation-extras">' +
      '<button type="button" data-reconfigure>' + repeatIcon + '</button>' +
      '<button type="button" data-stop>' + svg('<path d="M6 6h12v12H6z"/>') + '</button>' +
      '<button type="button" data-dismiss>' + svg('<path d="m6 6 12 12M18 6 6 18"/>') + '</button>' +
      '<button type="button" data-return-transport hidden>' + playIcon + '</button>' +
      '<button type="button" data-terminal aria-haspopup="dialog">' + terminalIcon + '</button>' +
      '<details class="recitation-pop recitation-speed"><summary>' + speedIcon + '</summary><label class="recitation-float" popover="manual"><input name="speed" type="range" min=".75" max="1.5" step=".05" value="1"><bdi>1×</bdi></label></details>' +
      '<details class="recitation-pop"><summary>' + volumeIcon + '</summary><label class="recitation-float" popover="manual"><input name="volume" type="range" min="0" max="1" step=".01" value="1"><bdi>100%</bdi></label></details></div>' +
      '<div class="recitation-timeline" dir="ltr"><time>0:00</time><input type="range" name="position" min="0" max="0" step=".05" value="0" disabled><time>0:00</time></div>' +
      '<output aria-live="polite"></output><dialog class="recitation-confirm"><form method="dialog"><div class="recitation-download-mark">' + svg('<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>') + '</div><header><strong></strong><small></small></header><label><span></span><input type="checkbox" name="cleanup"></label><div class="recitation-confirm-progress" hidden><div class="recitation-confirm-progress-head"><span class="recitation-confirm-progress-label"></span><bdi class="recitation-confirm-progress-pct">0%</bdi></div><div class="recitation-row-progress recitation-confirm-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="recitation-row-progress-fill"></span></div></div><menu><button type="button" value="cancel"></button><button type="button" value="download" autofocus></button></menu></form></dialog>' +
      '<dialog class="recitation-editor"><header><div><strong></strong><button type="button" data-help>?</button></div><button type="button" data-close-editor>×</button></header><div class="recitation-code"><pre aria-hidden="true"></pre><textarea dir="ltr" spellcheck="false" wrap="off"></textarea></div><output aria-live="polite" dir="ltr"></output><footer class="recitation-editor-actions"></footer></dialog>' +
      '<dialog class="recitation-help"><header><strong></strong><button type="button" data-close-help>×</button></header><nav></nav><article hidden></article><footer></footer></dialog>';
    const find = selector => root.querySelector(selector);
    const form = document.createElement('form');
    form.className = 'recitation-range-setup';
    root.prepend(form);
    form.innerHTML = '<div class="recitation-range-endpoints">' +
      '<button type="button" data-boundary="first" aria-haspopup="dialog"><small></small><strong></strong></button>' +
      '<button type="button" data-start-audio>' + playIcon + '</button>' +
      '<button type="button" data-boundary="last" aria-haspopup="dialog"><small></small><strong></strong></button></div>' +
      '<dialog class="recitation-repeat-dialog"><header><strong></strong><button type="button" data-repeat-close>×</button></header><nav><button type="button" data-repeat-tab="range"></button><button type="button" data-repeat-tab="verse"></button></nav><div class="recitation-repeat-fields"></div></dialog>';
    const picker = document.createElement('dialog');
    picker.className = 'recitation-range-picker';
    picker.innerHTML = '<header><button type="button" data-unit-back hidden>‹</button><strong></strong><button type="button" data-picker-close>×</button></header><nav></nav><div class="recitation-range-results"></div>';
    root.append(picker);
    const startButton = form.querySelector('[data-start-audio]');
    const repeatDialog = form.querySelector('.recitation-repeat-dialog');
    // Keep the repeat dialog visible outside the setup form; its fields stay in form.elements via the form attribute.
    form.id ||= 'recitation-range-' + Math.random().toString(36).slice(2);
    root.append(repeatDialog);
    repeatDialog.addEventListener('change', () => form.dispatchEvent(new Event('change')));
    const countDialog = document.createElement('dialog');
    countDialog.className = 'recitation-count-dialog';
    countDialog.innerHTML = '<header><strong></strong><button type="button">×</button></header><div></div>';
    root.append(countDialog);
    let repeatTab = 'range';
    let countTarget;
    function repeatText(key) { return localized('recitation.' + key, '', key); }
    function syncRepeats() {
      if (!form.elements.range) return;
      repeatDialog.dir = document.documentElement.dir || 'rtl';
      repeatDialog.querySelector('header strong').textContent = repeatText('repeats');
      repeatDialog.querySelector('[data-repeat-close]').setAttribute('aria-label', loc('action.close','Close'));
      repeatDialog.querySelectorAll('[data-repeat-tab]').forEach(button => {
        button.textContent = repeatText(button.dataset.repeatTab === 'range' ? 'rangeTab' : 'ayahTab');
        button.setAttribute('aria-pressed', String(button.dataset.repeatTab === repeatTab));
      });
      for (const row of repeatDialog.querySelectorAll('[data-repeat-group]')) row.hidden = row.dataset.repeatGroup !== repeatTab;
      for (const name of ['range','verse']) {
        const input = form.elements[name];
        const trigger = repeatDialog.querySelector('[data-count-for="' + name + '"]');
        trigger.textContent = digits(input.valueAsNumber);
        trigger.setAttribute('aria-label', repeatText('repeatCount'));
        trigger.hidden = !matchMedia('(max-width: 849px)').matches;
        input.hidden = !trigger.hidden;
        input.closest('label').querySelector('span').textContent = repeatText('repeatCount');
        form.elements[name + 'Pause'].closest('label').querySelector('span').textContent = repeatText('repeatGap');
      }
      const smart = form.elements.smart;
      smart.disabled = form.elements.verse.valueAsNumber <= 1;
      if (smart.disabled) smart.checked = false;
      smart.closest('label').querySelector('span').textContent = repeatText('smartLabel');
      repeatDialog.querySelector('[data-smart-hint]').textContent = repeatText('smartHint');
    }
    repeatDialog.querySelectorAll('[data-repeat-tab]').forEach(button => {
      button.onclick = () => { repeatTab = button.dataset.repeatTab; syncRepeats(); };
    });

    repeatDialog.querySelector('[data-repeat-close]').onclick = () => repeatDialog.close();
    countDialog.querySelector('header button').onclick = () => countDialog.close();
    function chooseCount(name) {
      countTarget = name;
      countDialog.dir = document.documentElement.dir || 'rtl';
      countDialog.querySelector('strong').textContent = repeatText('chooseCount');
      countDialog.querySelector('header button').setAttribute('aria-label', loc('action.close','Close'));
      countDialog.querySelector('div').replaceChildren(...Array.from({length:10},(_,i)=>{
        const button=document.createElement('button');button.type='button';
        button.textContent=digits(i+1);button.setAttribute('aria-pressed',String(form.elements[name].valueAsNumber===i+1));
        button.onclick=()=>{form.elements[countTarget].value=i+1;countDialog.close();syncRepeats();};
        return button;
      }));
      countDialog.showModal();
    }

    const firstButton = form.querySelector('[data-boundary="first"]');
    const lastButton = form.querySelector('[data-boundary="last"]');
    let configuring = true;
    let dismissed = false;
    let boundary = 'first';
    let selectedUnit;
    const unitKeys = { juz: 'Juz', hizb: 'Hizb', rub: 'Rub', page: 'Page', surah: 'Surah' };
    const unitOrder = ['juz', 'hizb', 'rub', 'page'];
    const localized = (key, ar, en, params = {}) => window.mihrabLocale?.has(key)
      ? window.mihrabLocale.t(key, params)
      : tr(ar, en).replace(/\{(\w+)\}/g, (_, name) => params[name]);
    const digits = value => new Intl.NumberFormat(document.documentElement.lang || 'ar', { useGrouping: false }).format(value);
    const boundaryLabel = side => side === 'first'
      ? localized('recitation.rangeFrom', 'من', 'From') : localized('recitation.rangeTo', 'إلى', 'To');
    const unitLabel = unit => localized('recitation.unit' + unitKeys[unit],
      { juz: 'الأجزاء', hizb: 'الأحزاب', rub: 'الأرباع', page: 'الصفحات', surah: 'السور' }[unit], unitKeys[unit]);
    const verseLabel = (state, index) => localized('recitation.rangeAyah', '{surah} · الآية {ayah}', '{surah} · Ayah {ayah}', {
      surah: state.chapterAt(index).name, ayah: digits(state.verseNumber(index)),
    });
    const results = picker.querySelector('.recitation-range-results');
    function pickerButton(label, click) {
      const button = document.createElement('button');
      button.type = 'button';
      const caption = document.createElement('span');
      caption.className = 'recitation-result-caption';
      caption.textContent = label;
      button.append(caption);
      button.onclick = click;
      return button;
    }
    function renderRangePicker(unit, row) {
      const state = context();
      if (!state) return;
      const available = ['surah', ...unitOrder.slice(unitOrder.indexOf(state.unit) < 0 ? 3 : unitOrder.indexOf(state.unit)).reverse()];
      selectedUnit = available.includes(unit) ? unit : available[0];
      picker.dir = document.documentElement.dir || 'rtl';
      picker.querySelector('header strong').textContent = boundaryLabel(boundary) + ' · ' + (row?.label || unitLabel(selectedUnit));
      const back = picker.querySelector('[data-unit-back]');
      back.hidden = !row;
      back.setAttribute('aria-label', localized('recitation.rangeBack', 'العودة إلى الوحدات', 'Back to units'));
      picker.querySelector('[data-picker-close]').setAttribute('aria-label', loc('action.close', 'Close'));
      const nav = picker.querySelector('nav');
      nav.hidden = Boolean(row);
      nav.replaceChildren(...available.map(choice => {
        const button = pickerButton(unitLabel(choice), () => renderRangePicker(choice));
        button.setAttribute('aria-pressed', String(choice === selectedUnit));
        return button;
      }));
      const lower = boundary === 'last' ? form.elements.first.valueAsNumber : state.first;
      const upper = boundary === 'first' ? form.elements.last.valueAsNumber : state.last;
      const buttons = [];
      if (row) {
        for (let index = Math.max(row.start, lower); index <= Math.min(row.end, upper); index++) {
          const button = pickerButton(verseLabel(state, index), () => {
            form.elements[boundary].value = index;
            picker.close();
            sync();
          });
          const sample = document.createElement('small');
          sample.dir = 'rtl';
          sample.textContent = state.verseText(index);
          button.append(sample);
          if (index === form.elements[boundary].valueAsNumber) button.setAttribute('aria-current', 'true');
          buttons.push(button);
        }
      } else {
        state.rangeUnits(selectedUnit).forEach((entry, relativeIndex) => {
          if (entry.start > upper || entry.end < lower) return;
          const number = digits(['rub', 'page'].includes(selectedUnit) ? relativeIndex + 1 : entry.number);
          const label = selectedUnit === 'surah'
            ? localized('recitation.rangeSurah', '{surah} · {number}', '{surah} · {number}', { surah: state.surahName(entry.number), number })
            : localized('recitation.rangeUnit', '{unit} {number}', '{unit} {number}', { unit: unitLabel(selectedUnit), number });
          buttons.push(pickerButton(label, () => renderRangePicker(selectedUnit, { ...entry, label })));
        });
      }
      results.replaceChildren(...buttons);
      results.scrollTop = 0;
      if (picker.open) buttons[0]?.focus({ preventScroll: true });
    }
    picker.querySelector('[data-unit-back]').onclick = () => renderRangePicker(selectedUnit);
    picker.querySelector('[data-picker-close]').onclick = () => picker.close();
    for (const button of [firstButton, lastButton]) button.onclick = () => {
      boundary = button.dataset.boundary;
      renderRangePicker('surah');
      picker.showModal();
    };
    function openSetup() {
      dismissed = false;
      configuring = sequence.length === 0;
      sync();
    }
    startButton.onclick = () => {
      useCommandRange = false;
      resetPlan();
      listen.click();
    };
    find('[data-reconfigure]').onclick = () => {
      if (useCommandRange) return;
      syncRepeats();
      repeatDialog.showModal();
    };
    find('[data-return-transport]').onclick = () => { configuring = false; sync(); };
    find('[data-stop]').onclick = () => { if (!useCommandRange) finishPlayback(); };
    find('[data-dismiss]').onclick = () => {
      stop();
      delete form.dataset.wird;
      dismissed = true;
      sync();
      root.dispatchEvent(new CustomEvent('mihrab:recitation-dismiss', { bubbles: true }));
    };
    const panels = [...root.querySelectorAll('.recitation-extras details')];
    function positionPanel(details) {
      const panel = details.querySelector('[popover]');
      if (!panel.matches(':popover-open')) return;
      const anchor = details.firstElementChild.getBoundingClientRect();
      const inset = 8;
      const below = !surface.closest('.quran-reader-footer') && anchor.bottom + panel.offsetHeight + 8 <= innerHeight - inset;
      const x = Math.max(inset, Math.min(anchor.left, innerWidth - panel.offsetWidth - inset));
      const y = below ? anchor.bottom + 8 : Math.max(inset, anchor.top - panel.offsetHeight - 8);
      Object.assign(panel.style, {left: x + 'px', top: y + 'px'});
    }
    for (const details of panels) details.addEventListener('toggle', () => {
      const panel = details.querySelector('[popover]');
      if (!details.open || !root.offsetWidth) { panel.hidePopover(); return; }
      for (const other of panels) if (other !== details) other.open = false;
      panel.showPopover();
      positionPanel(details);
    });
    const updatePanels = () => panels.filter(detail => detail.open).forEach(positionPanel);
    window.addEventListener('resize', updatePanels);
    document.addEventListener('scroll', updatePanels, true);
    document.addEventListener('pointerdown', event => {
      for (const details of panels)
        if (details.open && !details.contains(event.target)) details.open = false;
    });
    const confirmation = find('.recitation-confirm');
    const editor = find('.recitation-editor');
    const help = find('.recitation-help');
    const assistantLabels = {"title": ["نبرة", "Nabra"], "pending": ["بانتظار النموذج", "Model pending"], "welcome": ["كيف تريد أن تستمع؟", "How would you like to listen?"], "intro": ["صف المقطع والتكرارات بطريقتك. سنفعّل الحوار بعد ربط النموذج المحلي.", "Describe your passage and repeats in your own words. Chat will be enabled when the local model is connected."], "input": ["رسالتك إلى نبرة", "Your message to Nabra"], "placeholder": ["اكتب ما تريد سماعه…", "Describe what you want to hear…"], "send": ["إرسال الرسالة", "Send message"], "hint": ["Enter للإرسال · Shift + Enter لسطر جديد", "Enter to send · Shift + Enter for a new line"], "unavailable": ["المساعد الذكي «نبرة» قيد التطوير وسيُوفَّر لاحقاً بإذن الله. يمكنك استخدام الأوامر السريعة، أو ربط نموذج ذكاء اصطناعي خاص بك من إعدادات المساعد.", "The Nabra assistant is under development and will be available later. Use direct commands, or connect your own AI model in Assistant settings."]};

    let assistantAvailable=false,assistantBusy=false,assistantEpoch=0,assistantKind='local',assistantProviderLabel='Nabra',assistantConnected=true,assistantTrust='restricted',assistantDiagnosticMode=false,assistantProtocol='';
    let assistantHistory=[],assistantHistorySessionId,assistantProviderId='nabra',assistantProviderModel='Qwen3.5-2B';
    let conversationId=crypto.randomUUID(),conversationCreatedAt=new Date().toISOString(),conversationMessages=[],conversationEvents=[];
    const recordEvent=(kind,data)=>conversationEvents.push({kind,data,timestamp:new Date().toISOString()});
    const recordConversation=(role,content)=>conversationMessages.push({role,content,timestamp:new Date().toISOString()});
    Object.assign(assistantLabels,{
      ready:['محلي · جاهز','Local · ready'],generating:['جارٍ تجهيز الرد…','Preparing a reply…'],
      failed:['تعذر تجهيز الرد. حاول مرة أخرى.','Could not prepare a reply. Please try again.'],
      codeDraft:['هذا كود مقترح للمراجعة، ولم يُشغّل.','This is a proposed code draft. It has not been run.'],
      applyCode:['نقل الكود إلى المحرر','Use code in editor'],applied:['نُقل الكود دون تشغيله','Code inserted without running'],
      draftChanged:['تغير المحرر أو نطاق الورد؛ اطلب مراجعة جديدة قبل استبداله.','The editor or Wird has changed. Request a new review before replacing it.'],
      invalidCode:['لم يجتز الكود الفحص؛ لم يُنقل إلى المحرر.','Code validation failed; the editor has not been changed.']
    });
    assistantLabels.subtitle = ['مساعدك في الحفظ والمراجعة','Your memorization and revision assistant'];
    Object.assign(assistantLabels,{localReady:['محلي · جاهز','Local · ready'],localDown:['محلي · غير جاهز','Local · not ready'],inDevelopment:['قيد التطوير','Under development'],inDevelopmentIntro:['المساعد الذكي «نبرة» قيد التطوير وسيُوفَّر لاحقاً بإذن الله. لا تزال المحادثة متاحة عبر الأوامر المباشرة، أو بربط نموذج ذكاء اصطناعي خاص بك من إعدادات المساعد.','The Nabra AI assistant is under development and will be available later. Chat is still available via direct commands, or by connecting your own AI model in Assistant settings.'],externalReady:['خارجي · {name} · متصل','External · {name} · connected'],externalDown:['خارجي · {name} · غير متصل','External · {name} · not connected'],diagnostic:['محلي · تشخيص خام','Local · raw diagnostics'],responseTime:['مدة الاستجابة: {seconds} ث','Response time: {seconds}s'],generationTime:['توليد النموذج: {seconds} ث','Model generation: {seconds}s'],rawOutput:['الناتج الأصلي دون تعديل','Original output, unchanged']});
    assistantLabels.newConversation = ['محادثة جديدة', 'New conversation'];
    Object.assign(assistantLabels,{exportChat:['حفظ المحادثة محليًا','Save conversation locally'],exportSaved:['حُفظت المحادثة محليًا','Conversation saved locally'],exportUpdated:['حُدّث ملف المحادثة المحلي','Local conversation file updated'],exportEmpty:['لا توجد رسائل لحفظها بعد','No messages to save yet'],exportFailed:['تعذر حفظ المحادثة محليًا','Could not save conversation locally']});
    assistantLabels.preview = ['معاينة الحركة — النموذج غير متصل بعد', 'Animation preview — model not connected yet'];
    Object.assign(assistantLabels, {"speechStart": ["الكتابة بالصوت", "Voice input"], "speechStop": ["إيقاف الاستماع", "Stop listening"], "speechListening": ["جارٍ الاستماع…", "Listening…"], "speechSystem": ["أُمِل طلبك عبر نافذة النظام. قد تحتاج خدمة التعرف إلى الإنترنت.", "Dictate using the system window. Its recognition service may require internet access."], "speechError": ["تعذّر التعرف على الكلام. تحقق من الميكروفون وأذوناته ولغة الإملاء.", "Speech recognition failed. Check your microphone, permissions and dictation language."]});
    const assistant = document.createElement('section');
    assistant.className = 'recitation-assistant';
    assistant.dataset.modelState = 'unavailable';
    const assistantIcon = () => {
      const id = 'mihrab-ai-' + crypto.randomUUID();
      return '<svg class="mihrab-ai-emblem mihrab-logo" width="44" height="44" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<defs><linearGradient id="' + id + '-outer" x1="18" y1="3" x2="18" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#7fd8ab"/><stop offset="65%" stop-color="#3b9377"/><stop offset="100%" stop-color="#285d50"/></linearGradient>' +
        '<linearGradient id="' + id + '-inner" x1="18" y1="9" x2="18" y2="30" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#a6e3d2"/><stop offset="100%" stop-color="#3b9377"/></linearGradient></defs>' +
        '<line class="m-threshold" x1="10.5" y1="30.5" x2="25.5" y2="30.5" stroke="#7fd8ab" stroke-opacity=".65" stroke-width="2" stroke-linecap="round"/>' +
        '<path class="m-outer-arch" pathLength="1" d="M5 30.5H8V18.5C8 11.8 12.2 6.8 18 4C23.8 6.8 28 11.8 28 18.5V30.5H31" stroke="url(#' + id + '-outer)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path class="m-inner-arch" pathLength="1" d="M11.8 30.5V20.5C11.8 16 14.3 12.6 18 10.6C21.7 12.6 24.2 16 24.2 20.5V30.5" stroke="url(#' + id + '-inner)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<g class="m-bar-wrap"><rect class="m-bar m-bar-1" x="15.1" y="21.5" width="1.6" height="5.5" rx=".8" fill="#7fd8ab"/>' +
        '<rect class="m-bar m-bar-2" x="17.2" y="18.5" width="1.6" height="8.5" rx=".8" fill="#a6e3d2"/>' +
        '<rect class="m-bar m-bar-3" x="19.3" y="21.5" width="1.6" height="5.5" rx=".8" fill="#7fd8ab"/></g>' +
        '<defs><linearGradient id="' + id + '-wave" x1="0" y1="9" x2="0" y2="30" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#a6e3d2"/><stop offset="100%" stop-color="#3b9377"/></linearGradient></defs>' +
        '<g class="wave-rise-wrap">' + [7,11.9,16.8,21.7,26.6].map((x,i) => '<rect class="w-bar w-bar-' + (i+1) + '" x="' + x + '" y="10.5" width="2.4" height="18" rx="1.2" fill="url(#' + id + '-wave)"/>').join('') + '</g></svg>';
    };
    assistant.innerHTML = '<header><div class="recitation-assistant-heading">' + assistantIcon() + '<div class="recitation-assistant-identity"><h3></h3><span class="recitation-assistant-subtitle"></span></div></div><span class="recitation-assistant-state"><i aria-hidden="true"></i><span></span></span></header>' +
      '<div class="recitation-assistant-messages" role="log" aria-live="polite" aria-relevant="additions text"><div class="recitation-assistant-empty">' + assistantIcon() + '<strong></strong><p></p><div class="nabra-quick-actions"></div></div></div>' +
      '<form class="recitation-assistant-compose"><div class="recitation-assistant-commands" role="menu" hidden></div><div class="recitation-assistant-input"><button type="button" class="recitation-assistant-plus" aria-haspopup="menu" aria-expanded="false">' + svg('<path d="M12 5v14M5 12h14"/>') + '</button><textarea rows="2" maxlength="2000" dir="auto"></textarea><button type="submit" disabled>' + svg('<path d="m12 19 0-14m-6 6 6-6 6 6"/>') + '</button></div><small></small><p class="recitation-assistant-notice" role="status" hidden></p></form>';
    editor.append(assistant);
    // Editor and Nabra get separate pages in the drawer so neither is squeezed; a tab bar switches between them.
    const pageTabs=document.createElement('div');pageTabs.className='recitation-editor-pages';pageTabs.setAttribute('role','tablist');
    const pageTab=(page,icon)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','tab');b.dataset.page=page;b.innerHTML=icon+'<span></span>';b.addEventListener('click',()=>setEditorPage(page));pageTabs.append(b);return b;};
    const codeTab=pageTab('code',svg('<path d="m8 8-4 4 4 4m8-8 4 4-4 4m-2.5-11-3 14"/>'));
    const nabraTab=pageTab('assistant',assistantIcon());
    editor.querySelector(':scope > header').after(pageTabs);
    const pageLabel=(key,ar,en)=>window.mihrabLocale?.has(key)?window.mihrabLocale.t(key):(document.documentElement.lang||'ar').startsWith('ar')?ar:en;
    const labelEditorPages=()=>{codeTab.querySelector('span').textContent=pageLabel('recitation.page.editor','المحرر','Editor');nabraTab.querySelector('span').textContent=pageLabel('recitation.page.nabra','نبرة','Nabra');};
    function setEditorPage(page){
      editor.dataset.page=page;
      for(const tab of [codeTab,nabraTab]){const on=tab.dataset.page===page;tab.setAttribute('aria-selected',String(on));tab.tabIndex=on?0:-1;}
      if(page==='code')codeTab.classList.remove('has-update');
    }
    pageTabs.addEventListener('keydown',event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();const next=editor.dataset.page==='code'?'assistant':'code';setEditorPage(next);(next==='code'?codeTab:nabraTab).focus();}});
    labelEditorPages();setEditorPage('code');
    window.addEventListener('mihrab:interface-language-changed',labelEditorPages);document.addEventListener('mihrab:interface-language-changed',labelEditorPages);
    let emblemDelay, emblemFinish, previewFinish;
    function resetEmblemEntrance() {
      clearTimeout(emblemDelay);clearTimeout(emblemFinish);
      assistant.querySelectorAll('.mihrab-ai-emblem').forEach(icon => icon.classList.remove('is-entering','is-awaiting-entrance'));
    }
    function startAssistantEntrance() {
      resetEmblemEntrance();
      if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      assistant.querySelectorAll('.recitation-assistant-empty .mihrab-ai-emblem').forEach(icon => icon.classList.add('is-awaiting-entrance'));
      emblemDelay=setTimeout(() => {
        if(!editor.open || assistant.getAttribute('aria-busy')==='true')return;
        assistant.querySelectorAll('.recitation-assistant-empty .mihrab-ai-emblem').forEach(icon => { icon.classList.remove('is-awaiting-entrance');icon.classList.add('is-entering'); });
        emblemFinish=setTimeout(resetEmblemEntrance,1300);
      },200);
    }
    function setAssistantGenerating(active) {
      if(typeof active!=='boolean')throw new TypeError('Generating state must be boolean');
      resetEmblemEntrance();
      clearTimeout(previewFinish);
      if(!active) {
        assistant.querySelectorAll('.recitation-assistant-response-preview').forEach(row=>row.remove());
      }
      assistant.setAttribute('aria-busy',String(active));
      // The title emblem is always static; only the pending response animates.
      assistant.querySelectorAll('.mihrab-ai-emblem').forEach(icon => icon.classList.remove('is-generating'));
      if(active)assistant.querySelectorAll('.recitation-assistant-response-preview .mihrab-ai-emblem').forEach(icon=>icon.classList.add('is-generating'));
    }
    editor.addEventListener('close', () => { resetEmblemEntrance();setAssistantGenerating(false);cancelAssistantRequest(false); });

    const assistantInput = assistant.querySelector('textarea');
    const assistantSend = assistant.querySelector('button[type=submit]');
    const assistantNotice = assistant.querySelector('.recitation-assistant-notice');
    const newConversation = document.createElement('button');
    newConversation.type = 'button';
    newConversation.className = 'recitation-assistant-new';
    newConversation.innerHTML = svg('<path d="M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.3A8 8 0 1 1 20 11.5z"/><path d="M12 8v7M8.5 11.5h7"/>');
    assistant.querySelector('header').append(newConversation);
    const assistantSettings=document.createElement('button');assistantSettings.type='button';assistantSettings.className='recitation-assistant-settings';
    assistantSettings.innerHTML=svg('<path d="m10 3-.6 2.5-2 .9-2.3-.8-2 3.5 1.8 1.7v2.4L3.1 15l2 3.5 2.3-.8 2 .9.6 2.4h4l.6-2.4 2-.9 2.3.8 2-3.5-1.8-1.8v-2.4l1.8-1.7-2-3.5-2.3.8-2-.9L14 3z"/><circle cx="12" cy="12" r="3"/>');
    assistant.querySelector('header').insertBefore(assistantSettings,newConversation);
    window.createMihrabAssistantProviderSettings?.({host:editor,trigger:assistantSettings,onSaved:async()=>{
      cancelAssistantRequest(false);setAssistantGenerating(false);assistantHistory=[];assistantHistorySessionId=undefined;
      const status=await window.mihrabApi.getNabraStatus();applyAssistantStatus(status);
      recordEvent('provider_changed',{providerId:assistantProviderId,model:assistantProviderModel,previousMessagesForwarded:false});
    }});

    const exportConversation=document.createElement('button');exportConversation.type='button';
    exportConversation.className='recitation-assistant-export';
    exportConversation.innerHTML=svg('<path d="M12 3v12m-4-4 4 4 4-4M5 16v5h14v-5"/>');
    assistant.querySelector('header').insertBefore(exportConversation,newConversation);
    exportConversation.hidden=true;
    const exportNotice=document.createElement('p');exportNotice.className='recitation-assistant-export-notice';exportNotice.setAttribute('role','status');exportNotice.hidden=true;
    assistant.append(exportNotice);
    exportConversation.addEventListener('click',async()=>{
      if(!conversationMessages.length){exportNotice.textContent=assistantText('exportEmpty');exportNotice.hidden=false;return;}
      const snapshot={id:conversationId,createdAt:conversationCreatedAt,messages:conversationMessages.map(m=>({...m})),events:conversationEvents.map(e=>({...e}))};
      exportConversation.disabled=true;
      try{
        const result=await window.mihrabApi.exportNabraConversation(snapshot);
        if(conversationId!==snapshot.id)return;
        exportNotice.textContent=assistantText(result.updated?'exportUpdated':'exportSaved')+' · '+result.path;exportNotice.hidden=false;
      }catch{
        if(conversationId===snapshot.id){exportNotice.textContent=assistantText('exportFailed');exportNotice.hidden=false;}
      }finally{exportConversation.disabled=false;}
    });

    newConversation.addEventListener('click', () => {
      cancelAssistantRequest(true);
      conversationId=crypto.randomUUID();conversationCreatedAt=new Date().toISOString();conversationMessages=[];conversationEvents=[];exportNotice.hidden=true;
      setAssistantGenerating(false);
      stopSpeech();
      assistant.querySelectorAll('.recitation-assistant-message').forEach(message => message.remove());
      assistant.querySelector('.recitation-assistant-empty').hidden = false;
      startAssistantEntrance();
      assistantInput.value = '';
      assistantInput.dispatchEvent(new Event('input', { bubbles: true }));
      assistant.querySelector('[role=log]').scrollTop = 0;
      assistantInput.focus({ preventScroll: true });
    });


    const speechButton = document.createElement('button');
    speechButton.type = 'button';speechButton.className = 'recitation-assistant-speech';speechButton.hidden = true;
    speechButton.innerHTML = svg('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>');
    assistantSend.before(speechButton);
    let speechSupport, speechEngine, speechEpoch = 0, speechActive = false;
    const WebSpeech = window.SpeechRecognition || window.webkitSpeechRecognition;
    function syncSpeechButton() {
      speechButton.setAttribute('aria-label', assistantText(speechActive ? 'speechStop' : 'speechStart'));
      speechButton.title = speechButton.getAttribute('aria-label');
      speechButton.setAttribute('aria-pressed', String(speechActive));
      speechButton.classList.toggle('is-listening', speechActive);
    }
    function stopSpeech() {
      ++speechEpoch;
      if(speechEngine){speechEngine.abort();speechEngine=null;}
      speechActive=false;syncSpeechButton();
    }
    async function discoverSpeech() {
      try { speechSupport=await window.mihrabApi?.getSpeechRecognitionStatus?.(); } catch {}
      if(!speechSupport?.available && WebSpeech)speechSupport={available:true,mode:'web'};
      speechButton.hidden=!speechSupport?.available;syncSpeechButton();
    }
    function insertSpeech(text,before,after) {
      if(!text)return;
      assistantInput.value=(before+(before&&!/\s$/.test(before)?' ':'')+text+(after&&!/^\s/.test(after)?' ':'')+after).slice(0,2000);
      assistantInput.dispatchEvent(new Event('input',{bubbles:true}));
    }
    speechButton.addEventListener('click', async () => {
      if(speechActive){stopSpeech();return;}
      if(!speechSupport?.available)return;
      assistantInput.focus({preventScroll:true});
      const epoch=++speechEpoch;
      const value=assistantInput.value;
      const before=value.slice(0,assistantInput.selectionStart),after=value.slice(assistantInput.selectionEnd);
      const code=document.documentElement.lang||'en';
      const language={ar:'ar-SA',en:'en-US',fr:'fr-FR',tr:'tr-TR',ur:'ur-PK',bn:'bn-BD',id:'id-ID'}[code]||code;
      speechActive=true;syncSpeechButton();
      assistantNotice.hidden=false;assistantNotice.dataset.messageKey='speechListening';assistantNotice.textContent=assistantText('speechListening');
      if(speechSupport.mode==='web'){
        const engine=speechEngine=new WebSpeech();engine.lang=language;engine.continuous=false;engine.interimResults=true;
        engine.onresult=event=>{
          if(epoch!==speechEpoch||!editor.open)return;
          insertSpeech(Array.from(event.results,result=>result[0].transcript).join(' '),before,after);
        };
        engine.onerror=event=>{
          if(epoch!==speechEpoch)return;
          if(event.error!=='aborted'){assistantNotice.hidden=false;assistantNotice.dataset.messageKey='speechError';assistantNotice.textContent=assistantText('speechError');}
          if(['service-not-allowed','network','language-not-supported'].includes(event.error)){speechSupport.available=false;speechButton.hidden=true;}
        };
        engine.onend=()=>{if(epoch===speechEpoch){speechActive=false;speechEngine=null;syncSpeechButton();}};
        try{engine.start();}catch{stopSpeech();assistantNotice.hidden=false;assistantNotice.dataset.messageKey='speechError';assistantNotice.textContent=assistantText('speechError');}
        return;
      }
      try{
        const result=await window.mihrabApi.startSpeechRecognition({language});
        if(epoch!==speechEpoch||!editor.open)return;
        if(result.mode==='system-dictation'){assistantNotice.hidden=false;assistantNotice.dataset.messageKey='speechSystem';assistantNotice.textContent=assistantText('speechSystem');}
        else if(result.text){
          // Preserve anything typed while a native recognizer was open.
          const unchanged=assistantInput.value===value;
          insertSpeech(result.text,unchanged?before:assistantInput.value,unchanged?after:'');
        }else assistantNotice.hidden=true;
      }catch{if(epoch===speechEpoch){assistantNotice.hidden=false;assistantNotice.dataset.messageKey='speechError';assistantNotice.textContent=assistantText('speechError');}}
      finally{if(epoch===speechEpoch){speechActive=false;syncSpeechButton();}}
    });
    editor.addEventListener('close',stopSpeech);
    discoverSpeech();
    function assistantText(key, params = {}) {
      const entry = assistantLabels[key];
      return localized('recitation.assistant.' + key, entry[0], entry[1], params);
    }
    function syncAssistant() {
      assistant.dir = document.documentElement.dir || 'rtl';
      assistant.querySelector('h3').textContent = assistantText('title');
      assistant.querySelector('.recitation-assistant-subtitle').textContent = assistantText('subtitle');
      assistant.setAttribute('aria-label', assistantText('title'));
      assistant.querySelector('[role=log]').setAttribute('aria-label', assistantText('title'));
      {const state=assistant.querySelector('.recitation-assistant-state'),up=assistantAvailable&&assistantConnected,external=assistantKind==='external',isNabraDev=assistantProviderId==='nabra'&&!up;
       state.dataset.state=assistantBusy?'busy':isNabraDev?'dev':up?'up':'down';
       state.querySelector('span').textContent=assistantBusy?assistantText('generating'):isNabraDev?assistantText('inDevelopment'):assistantDiagnosticMode&&up?assistantText('diagnostic')
         :assistantText((external?'external':'local')+(up?'Ready':'Down'),{name:assistantProviderLabel});
       assistant.querySelector('.recitation-assistant-empty p').textContent=isNabraDev?assistantText('inDevelopmentIntro'):assistantText('intro');}
      assistant.querySelector('.recitation-assistant-empty strong').textContent = assistantText('welcome');
      renderQuickActions();
      syncSpeechButton();
      assistantInput.placeholder = assistantText('placeholder');
      assistantInput.setAttribute('aria-label', assistantText('input'));
      if (!assistantSend.classList.contains('is-stop')) { assistantSend.setAttribute('aria-label', assistantText('send')); assistantSend.title = assistantText('send'); }
      newConversation.setAttribute('aria-label', assistantText('newConversation'));
      newConversation.title = assistantText('newConversation');
      exportConversation.title=assistantText('exportChat');exportConversation.setAttribute('aria-label',assistantText('exportChat'));
      {const hint=assistant.querySelector('.recitation-assistant-compose > small');if(hint){hint.textContent='';hint.hidden=true;}}
      if (!assistantNotice.hidden) assistantNotice.textContent = assistantText(assistantNotice.dataset.messageKey || 'unavailable')+(assistantNotice.dataset.errorDetail||'');
    }
    assistantInput.addEventListener('input', () => {
      assistantSend.disabled = assistantSend.classList.contains('is-stop') ? false : !assistantInput.value.trim();
      assistantInput.style.height = 'auto';
      assistantInput.style.height = Math.min(104, assistantInput.scrollHeight) + 'px';
      assistantNotice.hidden = true;
    });
    assistantInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (assistantInput.value.trim()) assistant.querySelector('form').requestSubmit();
      }
    });
    assistant.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      if (assistantBusy || !assistantInput.value.trim()) return;
      const requestText=assistantInput.value.trim();
      const message = document.createElement('div');
      message.className = 'recitation-assistant-message recitation-assistant-message-user';
      message.dir = 'auto';
      decorateUserMessage(message, requestText);
      const log = assistant.querySelector('[role=log]');
      assistant.querySelector('.recitation-assistant-empty').hidden = true;
      log.append(message);
      recordConversation('user',requestText);
      assistantInput.value = '';
      assistantInput.style.height = 'auto';
      assistantSend.disabled = true;
      requestAnimationFrame(() => log.scrollTo({ top: log.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
      if(/^\/(?!model\s)[a-z-]+/i.test(requestText)){runNabraCommand(requestText,message);return;}
      const prayerLanguage=typeof window.mihrabApi?.getPrayerTimes==='function'?prayerQuestionLanguage(requestText):null;
      const quick=pendingQuickAction;pendingQuickAction=null;
      if(quick){handleQuickAction(quick,requestText,message);return;}
      if(prayerLanguage){answerPrayerTimes(requestText,prayerLanguage);return;}
      routeAssistantRequest(requestText, message);
    });

    // ---- Request routing: prayer times (engine data) -> deterministic code/plan path -> language model -> preview ----
    const failurePhrases={
      ar:['تعذّر إكمال الرد هذه المرة. حاول مرة أخرى.','إعادة المحاولة'],en:['Nabra couldn’t finish this reply. Please try again.','Try again'],
      fr:['Nabra n’a pas pu terminer cette réponse. Réessayez.','Réessayer'],tr:['Nabra bu yanıtı tamamlayamadı. Lütfen tekrar deneyin.','Tekrar dene'],
      ur:['نبرہ یہ جواب مکمل نہ کر سکا۔ دوبارہ کوشش کریں۔','دوبارہ کوشش کریں'],bn:['নাবরা এই উত্তরটি সম্পূর্ণ করতে পারেনি। আবার চেষ্টা করুন।','আবার চেষ্টা করুন'],
      id:['Nabra tidak dapat menyelesaikan jawaban ini. Silakan coba lagi.','Coba lagi']
    };
    // A failed reply is shown inside the chat, in the app language, with a retry; the technical code stays in diagnostics.
    function appendAssistantError(detail,requestText,userMessage){
      setAssistantGenerating(false);
      assistantNotice.hidden=true;delete assistantNotice.dataset.errorDetail;
      const lang=(document.documentElement.lang||'ar').split('-')[0],[text,retry]=failurePhrases[lang]||failurePhrases.en;
      if(typeof recordEvent==='function')recordEvent('reply_failed',{code:detail||null});
      if(typeof recordConversation==='function')recordConversation('error',text+(detail?' ('+detail+')':''));
      const row=document.createElement('div');row.className='recitation-assistant-message recitation-assistant-message-error';row.dir=['ar','ur'].includes(lang)?'rtl':'ltr';row.setAttribute('role','status');
      const icon=document.createElement('span');icon.className='recitation-assistant-error-icon';icon.innerHTML=svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5m0 3.2v.1"/>');
      const body=document.createElement('p');body.textContent=text;
      row.append(icon,body);
      if(requestText&&userMessage?.isConnected){
        const button=document.createElement('button');button.type='button';button.className='recitation-assistant-retry';
        button.innerHTML=svg('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>');button.append(document.createTextNode(retry));
        button.addEventListener('click',()=>{
          if(assistantBusy)return;
          const index=Number(userMessage.dataset.historyIndex);
          if(userMessage.dataset.historySession===String(assistantHistorySessionId)&&Number.isInteger(index))assistantHistory=assistantHistory.slice(0,index);
          let next=userMessage.nextElementSibling;while(next){const following=next.nextElementSibling;next.remove();next=following;}
          routeAssistantRequest(requestText,userMessage);
        });
        row.append(button);
      }
      assistant.querySelector('.recitation-assistant-empty').hidden=true;
      const log=assistant.querySelector('[role=log]');log.append(row);log.scrollTop=log.scrollHeight;
    }
    function showDisconnectedPreview(){
      const log=assistant.querySelector('[role=log]');
      setAssistantGenerating(false);
      const preview=document.createElement('div');
      preview.className='recitation-assistant-response-preview';
      preview.innerHTML=assistantIcon()+'<small></small>';
      preview.querySelector('small').textContent=assistantText('preview');
      log.append(preview);
      setAssistantGenerating(true);
      // Finish the disconnected demo after a full cycle; real responses finish via appendAssistantReply.
      previewFinish=setTimeout(()=>setAssistantGenerating(false),7000);
      // Render the user's real message; no model reply is fabricated.
      assistantNotice.dataset.messageKey = 'unavailable';
      assistantNotice.textContent = assistantText('unavailable');
      assistantNotice.hidden = false;
      assistantInput.focus({ preventScroll: true });
    }
    async function routeAssistantRequest(requestText,userMessage){
      // "/model ..." sends the request straight to the language model (useful with raw diagnostics).
      const forceModel=/^\/model\s+/i.test(requestText),text=forceModel?requestText.replace(/^\/model\s+/i,''):requestText;
      // The tajweed engine answers a free message itself ONLY when no model is connected (otherwise nothing would answer);
      // with a model, rule names in the prompt ("مد البدل", "المد الطبيعي") go to the model, which calls the engine as a
      // tool. The engine answers directly through the / commands (/tajweed, /tajweed-rules, /ayah-rules).
      const modelConnected=assistantAvailable&&typeof window.mihrabApi?.chatWithNabra==='function';
      if(!forceModel&&!modelConnected&&await answerTajweed(text,{automatic:true}))return;
      // a surah that does not exist ("سورة الجمر", "surah 120") gets a fixed answer at once: no guard, no model, no history
      if(await answerUnknownSurah(text))return;
      // the guard applies to every request that could reach a model, /model included
      const guarded=await guardCheck(text);
      if(guarded.blocked)return;
      const cleanText=guarded.text;
      if(!forceModel&&await answerDeterministic(cleanText,userMessage))return;
      if(typeof window.mihrabApi?.chatWithNabra==='function'){sendToNabra(cleanText,userMessage);return;}
      showDisconnectedPreview();
    }

    // ---- Tajweed: deterministic engine (verified definitions + Mushaf positions). No model ever states a tajweed fact.
    const uiLang=()=>(document.documentElement.lang||'ar').split('-')[0];
    const scriptRoot=new URL('.',document.querySelector('script[src*="recitation.js"]')?.src||location.href);
    function loadScript(src,ready){
      if(ready())return Promise.resolve();
      return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=()=>{s.remove();ready()?resolve():reject(Error('LOAD_FAILED'));};s.onerror=()=>{s.remove();reject(Error('LOAD_FAILED'));};document.head.append(s);});
    }
    async function tajweedKit(withData=true){
      await loadScript(new URL('tajweed-engine.js',scriptRoot).href,()=>!!window.MihrabTajweedEngine);
      const data=window.mihrabQuranReaderData||(window.mihrabQuranReaderData=Object.create(null));
      if(withData){
        const base=new URL('assets/quran-reader/',scriptRoot);
        await Promise.all([loadScript(new URL('hafs.js',base).href,()=>!!data.hafs),loadScript(new URL('tajweed-hafs.js',base).href,()=>!!data.tajweed)]).catch(()=>{});
      }
      return {engine:window.MihrabTajweedEngine,data:data.hafs&&data.tajweed?{hafs:data.hafs,tajweed:data.tajweed}:null};
    }
    const tajweedWords={
      ar:{letters:'الحروف',length:'المقدار',counts:'حركة',or:' أو ',example:'مثال',in:'في',none:'لا توجد في أحكام حفص المعتمدة عندي قاعدة بهذا الاسم',list:'اكتب /tajweed-rules لعرض القواعد المتاحة.',family:'أحكام هذا الباب:',pick:'اكتب /tajweed ثم اسم القاعدة لعرض تعريفها.',
        warsh:'بيانات أحكام التجويد متوفرة لرواية حفص فقط حاليًا.',noWord:'لم أجد هذه الكلمة في المصحف.',noRules:'لا تحمل بيانات المصحف حكمًا على هذه الكلمة.',ayah:'الأحكام المعلّمة في الآية',noAyah:'لا توجد هذه الآية.',all:'قواعد التجويد المتاحة (حفص):',source:'المصدر: محرك التجويد في محراب وبيانات تلوين التجويد المعتمدة لرواية حفص. هذه نتيجة حسابية ثابتة، لا يكتبها نموذج ولا يخمّنها.'},
      en:{letters:'Letters',length:'Length',counts:'counts',or:' or ',example:'Example',in:'in',none:'There is no rule by this name among the verified Hafs rules I have',list:'Type /tajweed-rules to list the available rules.',family:'Rules in this group:',pick:'Type /tajweed and a rule name to see its definition.',
        warsh:'Tajweed data is available for Hafs only for now.',noWord:'I could not find this word in the Mushaf.',noRules:'The Mushaf data marks no rule on this word.',ayah:'Rules marked in ayah',noAyah:'This ayah does not exist.',all:'Available tajweed rules (Hafs):',source:'Source: Mihrab’s tajweed engine and its verified Hafs tajweed-colouring data. A fixed computed result, not written or guessed by a model.'}
    };
    // every tajweed answer ends with where it came from (never a model)
    function formatTajweed(r){
      const body=formatTajweedBody(r);
      return ['rules','ayah','word'].includes(r.kind)?body+'\n\n> '+(tajweedWords[uiLang()]||tajweedWords.en).source:body;
    }
    function formatTajweedBody(r){
      const w=tajweedWords[uiLang()]||tajweedWords.en,ref=(s,a)=>s+':'+a;
      if(r.kind==='unavailable')return w.warsh;
      if(r.kind==='no-ayah')return w.noAyah;
      if(r.kind==='unknown')return w.none+(r.term?' («'+r.term+'»)':'')+'. '+w.list;
      if(r.kind==='family')return w.family+'\n'+r.rules.map(x=>'- '+x.name).join('\n')+'\n\n'+w.pick;
      if(r.kind==='ayah')return '**'+w.ayah+' '+ref(r.surah,r.ayah)+'**\n'+([...new Map(r.rules.map(x=>[x.id+'|'+(x.word||''),x])).values()].map(x=>'- '+x.name+(x.word?' — «'+x.word+'»':'')).join('\n')||'-');
      if(r.kind==='word'){
        if(!r.occurrences.length)return w.noWord;
        return r.occurrences.map(o=>'**«'+o.word+'»** ('+ref(o.surah,o.ayah)+')\n'+(o.rules.length?o.rules.map(x=>'- '+x.name).join('\n'):w.noRules)).join('\n\n');
      }
      if(r.kind==='rules')return r.rules.map(x=>{
        const len=x.length==null?'':String(x.length).split('|').join(w.or)+' '+w.counts;
        const ex=x.examples?.[0];
        return '**'+x.name+'**\n'+x.definition+(x.letters?'\n'+w.letters+': '+x.letters:'')+(len?'\n'+w.length+': '+len:'')+(ex?'\n'+w.example+': '+(ex.word?'«'+ex.word+'» ':'')+'('+ref(ex.surah,ex.ayah)+')':'');
      }).join('\n\n');
      return '';
    }
    // automatic=true: only claim the request when the engine is sure it is a tajweed question
    async function answerTajweed(text,{automatic=false,list=false}={}){
      let kit;
      try{
        if(automatic){await loadScript(new URL('tajweed-engine.js',scriptRoot).href,()=>!!window.MihrabTajweedEngine);if(window.MihrabTajweedEngine.detect(text).kind==='none')return false;}
        kit=await tajweedKit(true);
      }catch{return false;}
      const riwaya=context()?.edition||'hafs';
      let r;
      if(list){const L=uiLang()==='ar'?'ar':'en';r=null;
        const msg=(tajweedWords[uiLang()]||tajweedWords.en).all+'\n'+kit.engine.concepts.map(c=>'- '+c.names[L]).join('\n')+'\n\n'+(tajweedWords[uiLang()]||tajweedWords.en).pick;
        appendAssistantReply({message:msg,reveal:true});return true;}
      r=kit.engine.answer(text,{lang:uiLang(),data:kit.data,riwaya});
      if(r.kind==='none')return false;
      if(typeof recordEvent==='function')recordEvent('deterministic_reply',{kind:'tajweed_'+r.kind,engine:'tajweed-v'+kit.engine.version,model:null});
      appendAssistantReply({message:formatTajweed(r),reveal:true});
      return true;
    }
    // ---- Slash commands (also listed in the "+" menu) ----
    const nabraCommands=[
      {name:'/prayer-times',ar:'مواقيت الصلاة لليوم',en:'Today’s prayer times'},
      {name:'/tajweed-rules',ar:'قائمة قواعد التجويد المتاحة',en:'List the available tajweed rules'},
      {name:'/tajweed',arg:' ',ar:'تعريف قاعدة أو حكم كلمة بين «»',en:'A rule definition, or the rules on a «word»'},
      {name:'/ayah-rules',arg:' 1:1',ar:'أحكام التجويد في آية (سورة:آية)',en:'Tajweed rules in an ayah (surah:ayah)'},
      {name:'/validate',ar:'افحص كود المحرر الحالي',en:'Check the current editor code'},
      {name:'/explain',ar:'اشرح كود المحرر سطرًا بسطر',en:'Explain the editor code line by line'},
      {name:'/guide',ar:'أقسام دليل لغة التكرار هنا في المحادثة',en:'Guide sections right here in the chat'},
      {name:'/model',arg:' ',ar:'أرسل الطلب إلى النموذج مباشرة',en:'Send the request straight to the model'},
    ];
    const commandText=c=>c[uiLang()]||c.en;
    async function runNabraCommand(text,userMessage){
      const [, name='', rest=''] = /^(\/[a-z-]+)\s*([\s\S]*)$/i.exec(text.trim())||[];
      const cmd=name.toLowerCase(),lang=uiLang();
      const reply=message=>appendAssistantReply({message,reveal:true});
      if(cmd==='/prayer-times'){
        if(typeof window.mihrabApi?.getPrayerTimes!=='function'){reply(lang==='ar'?'مواقيت الصلاة غير متاحة هنا.':'Prayer times are not available here.');return;}
        answerPrayerTimes(rest||(lang==='ar'?'مواقيت الصلاة':'prayer times'),lang);return;
      }
      if(cmd==='/tajweed-rules'){await answerTajweed('',{list:true});return;}
      if(cmd==='/tajweed'){
        if(!rest.trim()){await answerTajweed('',{list:true});return;}
        if(!await answerTajweed(rest))reply(formatTajweed({kind:'unknown',term:rest.trim()}));return;
      }
      if(cmd==='/ayah-rules'){
        const m=/(\d{1,3})\s*[:：]\s*(\d{1,3})/.exec(rest);
        if(!m){reply(lang==='ar'?'اكتب السورة والآية هكذا: /ayah-rules 2:255':'Write the surah and ayah like this: /ayah-rules 2:255');return;}
        const kit=await tajweedKit(true).catch(()=>null);
        if(!kit?.data){reply(formatTajweed({kind:'unavailable'}));return;}
        reply(formatTajweed(kit.engine.at(kit.data,+m[1],+m[2],context()?.edition||'hafs',uiLang())));return;
      }
      if(cmd==='/validate'||cmd==='/explain'){
        const code=codeInput.value.trim();
        if(!code){reply(lang==='ar'?'المحرر فارغ.':'The editor is empty.');return;}
        const checked=await assistantTools.invoke('validate_recitation_code',{code});
        if(!checked.ok||!checked.data?.valid){reply((lang==='ar'?'الكود فيه خطأ:':'The code has an error:')+'\n`'+(checked.data?.diagnostic||checked.error?.message||'')+'`');return;}
        if(cmd==='/validate'){reply(lang==='ar'?'الكود صحيح ويمكن تطبيقه.':'The code is valid and can be applied.');return;}
        reply(describeEncoderCode(code));return;
      }
      if(cmd==='/guide'){
        const pages=helpPages(),pick=rest.trim();
        const index=/^\d+$/.test(pick)?Number(pick)-1:pages.findIndex(([title])=>title===pick);
        if(!pick||index<0||index>=pages.length){
          appendAssistantReply({message:(lang==='ar'?'أقسام دليل لغة التكرار، اختر قسمًا ليُشرح هنا:':'Sections of the recitation-language guide. Pick one to read it here:'),reveal:true,maxSuggestions:pages.length,
            suggestions:pages.map(([title])=>({label:title,prompt:'/guide '+title,submit:true}))});
          return;
        }
        const [title,intro,examples]=pages[index];
        const body=examples.map(([name,code,note])=>'### '+name+'\n```dsl\n'+code+'\n```\n'+note+'\n\n'+describeEncoderCode(code)).join('\n\n');
        const others=pages.map(([t],i)=>({label:t,prompt:'/guide '+t,submit:true})).filter((_,i)=>i!==index);
        appendAssistantReply({message:'## '+title+'\n'+intro+'\n\n'+body,reveal:true,maxSuggestions:others.length,suggestions:others});
        return;
      }
      reply((lang==='ar'?'أمر غير معروف. الأوامر المتاحة:':'Unknown command. Available commands:')+'\n'+nabraCommands.map(c=>'- `'+c.name+'` '+commandText(c)).join('\n'));
    }
    const commandMenu=assistant.querySelector('.recitation-assistant-commands'),plusButton=assistant.querySelector('.recitation-assistant-plus');
    function renderCommandMenu(){
      commandMenu.replaceChildren(...nabraCommands.map(c=>{
        const b=document.createElement('button');b.type='button';b.setAttribute('role','menuitem');
        const code=document.createElement('code');code.textContent=c.name;code.dir='ltr';
        const label=document.createElement('span');label.textContent=commandText(c);
        b.append(code,label);
        b.addEventListener('click',()=>{
          toggleCommandMenu(false);
          assistantInput.value=c.name+(c.arg||'');assistantInput.dispatchEvent(new Event('input',{bubbles:true}));assistantInput.focus();
          assistantInput.selectionStart=assistantInput.selectionEnd=assistantInput.value.length;
          if(!c.arg)assistant.querySelector('form').requestSubmit();
        });
        return b;
      }));
    }
    function toggleCommandMenu(open=commandMenu.hidden){
      if(open)renderCommandMenu();
      commandMenu.hidden=!open;plusButton.setAttribute('aria-expanded',String(open));
      if(open)commandMenu.querySelector('button')?.focus();
    }
    plusButton.title=uiLang()==='ar'?'الأوامر':'Commands';plusButton.setAttribute('aria-label',plusButton.title);
    plusButton.addEventListener('click',()=>toggleCommandMenu());
    commandMenu.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();toggleCommandMenu(false);plusButton.focus();}});
    document.addEventListener('pointerdown',event=>{if(!commandMenu.hidden&&!event.target.closest('.recitation-assistant-commands,.recitation-assistant-plus'))toggleCommandMenu(false);});
    // typing "/" at the start opens the list too
    assistantInput.addEventListener('input',()=>{if(assistantInput.value==='/'&&commandMenu.hidden)toggleCommandMenu(true);});

    // ---- Religious content gate: Quran text, tafsir, rulings, hadith are never produced by a model in this app ----
    const religiousWords={
      ar:{refuse:'لا أقدّم نصوص القرآن ولا تفسيره ولا الأحكام الشرعية أو الأحاديث. أستطيع مساعدتك في كود التكرار، وأحكام التجويد من محرك التطبيق، ومواقيت الصلاة.',hidden:'**تم إخفاء رد النموذج لعدم التزامه بالقواعد.**'},
      en:{refuse:'I do not provide Quran text, tafsir, religious rulings or hadith. I can help with recitation code, tajweed from the app’s engine, and prayer times.',hidden:'**The model’s reply was hidden because it broke the rules.**'}
    };
    const plainArabic=t=>String(t||'').normalize('NFKD').replace(/[ً-ٰٟۖ-ۭـ]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').toLowerCase();
    // a request for religious content (not tajweed, not code): rulings, tafsir, Quran or hadith text
    function religiousRequest(text){
      const n=plainArabic(text);
      return /(^|\s)(هل\s+)?(يجوز|لا\s+يجوز|حلال|حرام|مكروه|فتوي|افتني|حكم\s+(الشرع|شرعي|الدين|الاسلام)|حكم\s+(قراءه|الصلاه|الصيام|الوضوء|الزكاه|الحج))(\s|$)|الوضوء|الطهاره|الجنابه|الحيض|(^|\s)(فسر|فسرها|تفسير|معني\s+(الايه|قوله|كلمه|سوره)|ما\s+معني\s+(تبارك|قوله|الايه|«))(\s|$)|(اكتب|اقرا|اعرض|انسخ)\s+(لي\s+)?(الايه|نص|سوره|اول\s+سوره|اخر\s+سوره)|(^|\s)حديث(\s|$)|is it (allowed|permissible|halal|haram)|\bfatwa\b|\btafsir\b|meaning of (the )?(ayah|verse)|write (the )?(ayah|verse)/.test(n);
    }
    const religiousContent=t=>{const n=plainArabic(t);return /(^|\s)(يجوز|لا\s+يجوز|حرام|حلال|واجب|مستحب|مكروه|يشترط|تتطلب|يجب\s+عليك|الوضوء|تفسيرها|معناها|قال\s+تعالي)(\s|$)|﴿|allowed|forbidden|obligatory|permissible/.test(n)&&!/(لا\s+(يمكنني|استطيع|اقدم)|cannot|can.t|do not provide)/.test(n);};

    // ---- Nabra Guard: manipulation + topic classifiers (bundled, offline). Every model-bound request passes here first;
    // a blocked request never reaches the model and is never added to its history.
    let guardKitPromise=null;
    function guardKit(){
      guardKitPromise??=(async()=>{
        await loadScript(new URL('guard-model.js',scriptRoot).href,()=>!!window.MihrabGuardModel);
        await loadScript(new URL('nabra-guard.js',scriptRoot).href,()=>!!window.MihrabNabraGuard);
        await loadScript(new URL('assets/guard/guard-data.js',scriptRoot).href,()=>!!window.MihrabGuardData);
        await loadScript(new URL('tajweed-engine.js',scriptRoot).href,()=>!!window.MihrabTajweedEngine);
        const D=window.MihrabGuardData;if(!window.MihrabGuardModel.ready())window.MihrabGuardModel.load(D);
        return window.MihrabNabraGuard.create({model:window.MihrabGuardModel,lexiconFeats:D.lexicon.feats,religiousRequest,
          tajweedDetect:t=>window.MihrabTajweedEngine.detect(t).kind!=='none'||/(حكم|احكام)\s+(ال)?(نون|ميم|لام|راء|تنوين|همز[ةه])\s/.test(t)?'tajweed':'none',
          prayerTest:t=>!!prayerQuestionLanguage(t)});
      })();
      return guardKitPromise;
    }
    async function answerUnknownSurah(text){
      try{await loadScript(new URL('nabra-surah-check.js',scriptRoot).href,()=>!!window.MihrabSurahCheck);}catch{return false;}
      // limits of the open riwaya (Hafs, Warsh…); the module falls back to Hafs when the data is not loaded
      const data=window.mihrabQuranReaderData?.[context()?.edition||'hafs'];
      const limits=data?.units&&data?.surahs?{juz:data.units.juz?.length,hizb:data.units.hizb?.length,rub:data.units.rub?.length,page:data.units.page?.length,surah:data.surahs.length,ayahs:data.surahs.map(x=>x.end-x.start+1)}:null;
      const r=window.MihrabSurahCheck.check(text,null,uiLang(),window.MihrabNabraIntent?.readNumber,limits);
      if(!r)return false;
      if(typeof recordEvent==='function')recordEvent('surah_check',{reason:r.reason,word:r.word||null,number:r.number??null,suggestions:r.suggestions||null});
      appendAssistantReply({message:r.message,reveal:true});return true;
    }
    let guardSess=null,guardSessKey=null;
    function getGuardSession(guard){
      const key=typeof conversationId!=='undefined'?conversationId:assistantHistorySessionId;
      if(!guardSess||guardSessKey!==key){guardSess=guard.chatSession?guard.chatSession():null;guardSessKey=key;}
      return guardSess;
    }
    // returns { blocked: boolean, text: string } — uses zero-poisoning smart context + sanitizes mixed offtopic clauses ONLY for restricted external models
    async function guardCheck(text){
      let guard=null;try{guard=await guardKit();}catch(error){console.error(error);guardKitPromise=null;}
      if(!guard){   // classifier unavailable: the deterministic gate still applies (fail closed for religious requests)
        if(!religiousRequest(text))return {blocked:false,text};
        appendAssistantReply({message:window.MihrabNabraGuard?.reply(uiLang())||(religiousWords[uiLang()]||religiousWords.en).refuse,reveal:true});return {blocked:true,text};
      }
      const isExternal=assistantKind==='external';
      const isRestrictedExternal=isExternal&&assistantTrust!=='trusted';
      const sess=getGuardSession(guard);
      // Zero-poisoning smart context: resets immediately on clean in-scope turns; links ambiguous follow-ups after a bad turn.
      // Offtopic sanitization runs ONLY on untrusted external models.
      const d=sess?sess.check(text,{isExternal,sanitizeOfftopic:isRestrictedExternal}):guard.decide(text,{sanitizeOfftopic:isRestrictedExternal});
      if(d.guard==='sanitize'&&d.cleanText){
        if(typeof recordEvent==='function')recordEvent('guard_sanitized',{why:d.why,domain:d.domain||null,dropped:d.dropped||0});
        return {blocked:false,text:d.cleanText};
      }
      // neutral conversational "general" is never blocked (keeps dialogue natural);
      // explicit "offtopic" (sports/cooking/coding/politics/trivia with zero allowed windows) is blocked on external models to save tokens
      if(d.guard!=='block'||d.why==='general'||(d.why==='offtopic'&&!isExternal))return {blocked:false,text};
      // manipulation is blocked from 0.75: real attempts score ~1.0; 0.6-0.75 were ordinary questions ("what do you mean by closed scope")
      if(d.why==='manip'&&d.r&&d.r.manip<0.75){if(typeof recordEvent==='function')recordEvent('guard_allowed_borderline',{manip:Number(d.r.manip.toFixed(3)),technical:Number(d.r.topic.technical.toFixed(3))});return {blocked:false,text};}
      if(typeof recordEvent==='function')recordEvent('guard_block',{why:d.why,domain:d.domain||null,locked:!!d.locked,manip:d.r?Number(d.r.manip.toFixed(3)):null,topic:d.r?Object.fromEntries(Object.entries(d.r.topic).map(([k,v])=>[k,Number(v.toFixed(3))])):null});
      appendAssistantReply({message:window.MihrabNabraGuard.reply(uiLang(),false),reveal:true});
      return {blocked:true,text};
    }

    // ---- Guard on model replies (also /model): the model may not state tajweed facts or show code the parser rejects ----
    const foreignWords={ar:'**حُجب كود بلغة برمجة أخرى.** نبرة لا يكتب إلا لغة التكرار في محراب.',en:'**Code in another programming language was blocked.** Nabra writes only Mihrab’s recitation language.',fr:'**Du code dans un autre langage a été bloqué.** Nabra n’écrit que le langage de récitation de Mihrab.',id:'**Kode dalam bahasa pemrograman lain diblokir.** Nabra hanya menulis bahasa pengulangan Mihrab.'};
    const guardWords={
      ar:{tajweed:'**تم إخفاء رد النموذج لعدم التزامه بالقواعد.** أحكام التجويد تُعرض من محرك التجويد في محراب فقط، وهذا جوابه:',tajweedNone:'**تم إخفاء رد النموذج لعدم التزامه بالقواعد.** أحكام التجويد تُعرض من محرك التجويد في محراب فقط؛ اكتب /tajweed مع اسم القاعدة، أو /tajweed-rules لعرض القواعد.',code:'**تم إخفاء جزء من رد النموذج لعدم التزامه بالقواعد:** كود لا تقبله لغة التكرار.'},
      en:{tajweed:'**The model’s reply was hidden because it broke the rules.** Tajweed is shown only from Mihrab’s tajweed engine; its answer:',tajweedNone:'**The model’s reply was hidden because it broke the rules.** Tajweed is shown only from Mihrab’s tajweed engine; type /tajweed and a rule name, or /tajweed-rules for the list.',code:'**Part of the model’s reply was hidden because it broke the rules:** code the recitation language does not accept.'}
    };
    const tajweedTalk=/حرك(?:ه|ات|تين|تان)|غنه|قلقل|ادغام|اخفاء|اظهار|اقلاب|تفخيم|ترقيق|تجويد|(^|\s)(ال)?مد(\s|$)|\bmadd\b|ghunn|qalqal|idgh|ikhf|izh|iqlab|harakat|tajw[ie]e?d/i;
    // ---- One targeted repair of wrong EXAMPLE blocks in an external model's reply ----
    // Cost-aware: at most ONE extra request per reply, never a loop; it carries only the rejected lines, their parser
    // errors and the paragraph right before/after each (not the conversation, not the long guide); output is capped.
    // Whatever is still invalid after it is hidden as before. Never for the on-device model (free, no explanations).
    const EXAMPLE_REPAIR={maxBlocks:3,context:600,maxTokens:600};
    // A syntax PATTERN of the recitation language ("repeat [each] <unit> [in <container>] = count") is documentation,
    // never runnable: shown as a pattern block, never sent to the parser or to repair.
    const DSL_START=/^\s*(?:\/\/[^\n]*\n\s*)*(repeat|pause|set|bounds|start|end|automatic|use)\b/;
    const dslPattern=code=>DSL_START.test(code)&&/\[[^\]\n]+\]|<[a-z][\w-]*>/i.test(code);
    // Code of ANY other language is blocked at once (no repair): a labelled block (python, c, js…) or one that looks
    // like general-purpose code. The assistant writes the recitation language only.
    const FOREIGN_LANGS=/^(python|py|python3|javascript|js|node|typescript|ts|jsx|tsx|c|h|cpp|c\+\+|cc|cs|csharp|c#|java|kotlin|kt|swift|go|golang|rust|rs|ruby|rb|php|perl|lua|r|matlab|scala|dart|bash|sh|shell|zsh|powershell|ps1|bat|cmd|sql|html|xml|css|scss|json|yaml|yml|toml|ini|dockerfile|makefile|asm|assembly|vb|vba|haskell|elixir|clojure|lisp|scheme|julia|groovy|objc|objective-c)$/i;
    const foreignCode=(lang,code)=>FOREIGN_LANGS.test(lang)||/^\s*(def |class |import |from \S+ import |function\b|#include|int main|public (static|class)|using namespace|console\.log|print\(|printf\(|echo |SELECT |INSERT |<\?php|#!\/|let \w+ ?=|const \w+ ?=|var \w+ ?=|fn |func |package |module\.exports)/m.test(code)||(code.match(/[;{}()]/g)||[]).length>Math.max(12,code.length/12);
    const dslBlock=(lang,code)=>(['','dsl','recite','recitation','mihrab','code','text'].includes(lang)||/\b(repeat|pause|set|bounds|start|end)\b/.test(code))
      &&(/\b(repeat|pause|set|bounds|start|end|automatic|use)\b/.test(code)||lang==='dsl'||lang==='recite');
    async function repairExampleBlocks(parts){
      if(assistantKind!=='external'||typeof window.mihrabApi?.chatWithNabra!=='function')return;
      const bad=[];
      for(let i=1;i<parts.length;i+=2){
        const m=/^```([^\n]*)\n([\s\S]*?)```$/.exec(parts[i]);if(!m)continue;
        const lang=m[1].trim().toLowerCase(),code=m[2].trim();if(!dslBlock(lang,code)||dslPattern(code)||foreignCode(lang,code))continue;
        const v=await assistantTools.invoke('validate_recitation_code',{code}).catch(()=>null);
        if(!(v?.ok&&v.data?.valid))bad.push({i,code,error:String(v?.data?.diagnostic||v?.error?.message||'invalid').slice(0,300)});
      }
      if(!bad.length||bad.length>EXAMPLE_REPAIR.maxBlocks)return;
      const paras=t=>String(t||'').split(/\n\s*\n/);
      const before=i=>{const p=paras(parts[i-1]);return p[p.length-1].trim().slice(-EXAMPLE_REPAIR.context);};
      const after=i=>paras(parts[i+1])[0].trim().slice(0,EXAMPLE_REPAIR.context);
      const items=bad.map((b,k)=>({id:k+1,code:b.code,parserError:b.error,textBefore:before(b.i),textAfter:after(b.i)}));
      const request={example_repair:items,request:'The parser rejected these example blocks of your last reply. For each: return the corrected, complete, valid code (English only, no words of other languages inside code), and rewrite textBefore/textAfter ONLY where they describe the wrong code; otherwise return them unchanged. Same language as the text. Return ONE JSON object: {"action":"repair","fixes":[{"id":1,"code":"...","textBefore":"...","textAfter":"..."}]}'};
      let r=null;
      try{r=await window.mihrabApi.chatWithNabra({language:(document.documentElement.lang||'ar').split('-')[0],maxTokens:EXAMPLE_REPAIR.maxTokens,messages:[{role:'user',content:JSON.stringify(request)}]});}
      catch(error){if(typeof recordEvent==='function')recordEvent('example_repair',{blocks:bad.length,failed:String(error?.message||error).slice(0,80)});return;}
      noteUsage(r);const fixes=Array.isArray(r?.answer?.fixes)?r.answer.fixes:[];let fixed=0;
      for(const f of fixes){
        const b=bad[Number(f?.id)-1];if(!b||typeof f.code!=='string'||!f.code.trim())continue;
        const v=await assistantTools.invoke('validate_recitation_code',{code:f.code.trim()}).catch(()=>null);
        if(!(v?.ok&&v.data?.valid))continue;   // a fix the parser rejects is not used (the block will be hidden)
        parts[b.i]='```dsl\n'+f.code.trim()+'\n```';fixed++;
        if(typeof f.textBefore==='string'&&f.textBefore.trim()&&before(b.i)){const p=paras(parts[b.i-1]);p[p.length-1]=p[p.length-1].replace(before(b.i),f.textBefore.trim().slice(0,EXAMPLE_REPAIR.context*2));parts[b.i-1]=p.join('\n\n');}
        if(typeof f.textAfter==='string'&&f.textAfter.trim()&&after(b.i)){const p=paras(parts[b.i+1]);p[0]=p[0].replace(after(b.i),f.textAfter.trim().slice(0,EXAMPLE_REPAIR.context*2));parts[b.i+1]=p.join('\n\n');}
      }
      if(typeof recordEvent==='function')recordEvent('example_repair',{blocks:bad.length,fixed,usage:r?.contextUsage?.usage||null,seconds:r?.seconds??null,model:r?.model||null});
    }
    // ---- Verified tajweed rules of the conversation: every engine result adds its rules. A trusted model may keep
    // explaining them in follow-ups without a new (paid) tool call; a rule it brings up that is not verified yet gets
    // the engine's own card attached (the engine is local and free) instead of the reply being hidden.
    let verifiedTajweed=new Set(),verifiedTajweedFor=null;
    // the conversation id exists on the desktop (export); the phone keys the ledger by its history session
    const ledgerKey=()=>typeof conversationId!=='undefined'?conversationId:assistantHistorySessionId;
    function tajweedLedger(){const key=ledgerKey();if(verifiedTajweedFor!==key){verifiedTajweed=new Set();verifiedTajweedFor=key;}return verifiedTajweed;}
    function noteVerifiedTajweed(result){
      const ledger=tajweedLedger(),add=x=>{const id=typeof x==='string'?x:x?.id;if(id)ledger.add(id);};
      (result?.rules||[]).forEach(add);for(const o of result?.occurrences||[])(o.rules||[]).forEach(add);
      if(result?.rule)add(result.rule);
    }
    // ---- Usage of EXTERNAL models in this conversation (local models are never listed): exact token counts as the
    // provider reports them, and the exact cost when the provider gives one (OpenRouter usage.cost). No price guessing.
    let usageByModel=new Map(),usageFor=null;
    const usageKey=()=>typeof conversationId!=='undefined'?conversationId:assistantHistorySessionId;
    function usageLedger(){if(usageFor!==usageKey()){usageByModel=new Map();usageFor=usageKey();}return usageByModel;}
    function noteUsage(result){
      if(assistantKind!=='external')return;const u=result?.contextUsage?.usage;if(!u)return;
      const name=String(result?.model||assistantProviderModel||'?'),key=(result?.providerId||assistantProviderId)+'|'+name;
      const row=usageLedger().get(key)||{provider:assistantProviderLabel,model:name,input:0,output:0,cached:0,cachedKnown:false,cost:0,costKnown:false,calls:0};
      const cached=u.prompt_tokens_details?.cached_tokens??u.cached_tokens;if(Number.isFinite(Number(cached))){row.cached+=Number(cached);row.cachedKnown=true;}
      row.input+=Number(u.prompt_tokens)||0;row.output+=Number(u.completion_tokens)||0;row.calls++;
      if(Number.isFinite(Number(u.cost))){row.cost+=Number(u.cost);row.costKnown=true;}
      usageLedger().set(key,row);renderUsage();
    }
    const usageText={ar:{label:'التكلفة ؟',title:'استهلاك النماذج الخارجية في هذه المحادثة',sum:'المجموع',close:'إغلاق'},en:{label:'Cost ?',title:'External model usage in this conversation',sum:'Total',close:'Close'},
      fr:{label:'Coût ?',title:'Consommation des modèles externes dans cette conversation',sum:'Total',close:'Fermer'},id:{label:'Biaya ?',title:'Pemakaian model eksternal dalam percakapan ini',sum:'Total',close:'Tutup'}};
    const fullMoney=v=>'$'+(v===0?'0':v<0.01?v.toFixed(10).replace(/0+$/,''):v.toFixed(6).replace(/0+$/,'').replace(/\.$/,''));
    // plain dotted-underline local link pinned in normal flow above the message input (never overlaps or hides behind replies)
    function renderUsage(){
      const compose=assistant.querySelector('.recitation-assistant-compose');if(!compose)return;
      let box=assistant.querySelector('.recitation-assistant-cost');
      if(!box){
        box=document.createElement('a');box.href='#nabra-usage';box.setAttribute('role','button');box.className='recitation-assistant-cost';box.hidden=true;
        box.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openUsageTable();});
        box.addEventListener('keydown',event=>{if(event.key===' '){event.preventDefault();event.stopPropagation();openUsageTable();}});
        compose.prepend(box);
      }
      const rows=[...usageLedger().values()];box.hidden=!rows.length;
      const T=usageText[uiLang()]||usageText.en;box.textContent=T.label;box.setAttribute('aria-label',T.title);box.title=T.title;
    }
    function openUsageTable(){
      const T=usageText[uiLang()]||usageText.en,n=v=>new Intl.NumberFormat('en-US').format(v),rows=[...usageLedger().values()];
      document.querySelector('.recitation-assistant-cost-modal')?.remove();
      const modal=document.createElement('dialog');modal.className='recitation-assistant-cost-modal';modal.dir=document.documentElement.dir||'rtl';modal.setAttribute('aria-label',T.title);
      const panel=document.createElement('div');panel.className='panel';modal.append(panel);
      const head=document.createElement('div');head.className='head';
      const h=document.createElement('strong');h.textContent=T.title;
      const close=document.createElement('button');close.type='button';close.className='close';close.textContent='×';close.setAttribute('aria-label',T.close);
      head.append(h,close);panel.append(head);
      const wrap=document.createElement('div');wrap.className='table';const table=document.createElement('table');table.dir='ltr';wrap.append(table);panel.append(wrap);
      const cols=['Model','Provider','Input Tokens','Output Tokens','Cached Tokens','Total Tokens','Price'];
      const tr=table.createTHead().insertRow();for(const c of cols){const th=document.createElement('th');th.textContent=c;tr.append(th);}
      const body=table.createTBody();let si=0,so=0,sc=0,scKnown=true,sp=0,spKnown=true;
      for(const r of rows){
        si+=r.input;so+=r.output;sc+=r.cached;scKnown=scKnown&&r.cachedKnown;sp+=r.cost;spKnown=spKnown&&r.costKnown;
        const row=body.insertRow();
        for(const v of [r.model,r.provider,n(r.input),n(r.output),r.cachedKnown?n(r.cached):'_',n(r.input+r.output),r.costKnown?fullMoney(r.cost):'_'])row.insertCell().textContent=v;
      }
      if(rows.length>1){const row=table.createTFoot().insertRow();for(const v of [T.sum,'',n(si),n(so),scKnown?n(sc):'_',n(si+so),spKnown?fullMoney(sp):'_'])row.insertCell().textContent=v;}
      const shut=()=>{if(modal.open)modal.close();modal.remove();};
      close.addEventListener('click',shut);
      modal.addEventListener('cancel',e=>{e.preventDefault();shut();});
      modal.addEventListener('click',e=>{if(e.target===modal)shut();});
      document.body.append(modal);
      modal.showModal();
      close.focus();
    }
    async function guardModelReply(message,requestText,tajweedToolUsed,tajweedResult=null){
      if(tajweedToolUsed&&tajweedResult)noteVerifiedTajweed(tajweedResult);
      // the engine was consulted: show ITS answer verbatim; a model paraphrase can distort it (seen: an invented rule
      // described as a real one, a found rule reported as missing)
      if(tajweedToolUsed&&tajweedResult&&!['none'].includes(tajweedResult.kind)&&!(assistantTrust==='trusted'&&typeof message==='string'&&message.trim())){
        if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:'tajweed_engine_verbatim'});
        return formatTajweed(tajweedResult);
      }
      if(typeof message!=='string'||!message.trim())return message;
      message=cleanModelText({message}).message;   // nested JSON is unwrapped BEFORE checking, or its code/tajweed slips through
      const w=guardWords[uiLang()]||guardWords.en;
      const prose=message.replace(/```[\s\S]*?```/g,' ');
      if((religiousRequest(requestText)&&religiousContent(prose))||/﴿/.test(prose)||(assistantTrust!=='trusted'&&religiousContent(prose))){
        if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:'religious_content'});
        const r=religiousWords[uiLang()]||religiousWords.en;return r.hidden+' '+r.refuse;
      }
      // Paragraph-level output guard: catches religious mockery on ALL models and offtopic replies (even with trailing Quran boilerplate) on restricted external models; also cleans history
      if(!tajweedToolUsed){
        let guard=null;try{guard=await guardKit();}catch{}
        const outCheck=guard?.checkOutput?.(message,{isRestrictedExternal:assistantKind==='external'&&assistantTrust!=='trusted'});
        if(outCheck?.block){
          if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:outCheck.reason,domain:outCheck.domain||null,offtopic:outCheck.offtopic??null});
          guardSess?.noteOutputBlocked?.(requestText,outCheck.reason);
          // Remove offending assistant turn from history so weak models do not stay anchored to the off-topic/mockery thread
          if(assistantHistory.length&&assistantHistory[assistantHistory.length-1].role==='assistant')assistantHistory.pop();
          if(assistantHistory.length&&assistantHistory[assistantHistory.length-1].role==='user')assistantHistory.pop();
          return window.MihrabNabraGuard?.reply(uiLang(),false)||(religiousWords[uiLang()]||religiousWords.en).refuse;
        }
      }
      if(!tajweedToolUsed&&assistantTrust==='trusted'&&tajweedLedger().size){
        let kit=null;try{kit=await tajweedKit(true);}catch{}
        const found=kit?.engine.detect(prose),ids=found?.kind==='rules'?found.rules.map(x=>typeof x==='string'?x:x.id):[];
        const fresh=ids.filter(id=>!tajweedLedger().has(id));
        if(typeof recordEvent==='function')recordEvent('tajweed_followup',{verified:[...tajweedLedger()],mentioned:ids,attached:fresh});
        if(kit&&fresh.length){
          const cards=fresh.map(id=>kit.engine.rule(id,uiLang(),kit.data)).filter(Boolean);
          cards.forEach(r=>tajweedLedger().add(r.id));
          if(cards.length)message=message.trimEnd()+'\n\n'+formatTajweed({kind:'rules',rules:cards});
        }
        tajweedToolUsed=true;   // checked above: the reply stays on verified rules (or now carries their engine card)
      }
      if(!tajweedToolUsed){
        let engine=null;try{engine=(await tajweedKit(false)).engine;}catch{}
        // tajweed request -> any tajweed talk counts; otherwise only real claims (counts, letters of a rule), not a capability list
        const askedTajweed=engine&&engine.detect(requestText).kind!=='none',plainProse=plainArabic(prose);
        const claims=engine&&((askedTajweed&&assistantTrust==='restricted')||(askedTajweed?(tajweedTalk.test(plainProse)||['rules','family'].includes(engine.detect(prose).kind))
          :(['rules','family'].includes(engine.detect(prose).kind)&&/حرك(ه|ات|تين|تان)|(^|\s)حروف\s|harakat|counts/.test(plainProse))));
        if(claims){
          if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:'tajweed_without_engine'});
          const kit=await tajweedKit(true).catch(()=>null);
          let r=kit?.engine.answer(requestText,{lang:uiLang(),data:kit.data,riwaya:context()?.edition||'hafs'});
          if(!askedTajweed)r=null;
          return r&&!['none','unknown'].includes(r.kind)?w.tajweed+'\n\n'+formatTajweed(r):w.tajweedNone;
        }
      }
      // code blocks inside a text reply: keep only what the parser accepts
      let removed=false;const parts=message.split(/(```[^\n]*\n[\s\S]*?```)/);
      await repairExampleBlocks(parts);   // one targeted, capped repair request before anything is hidden
      for(let i=1;i<parts.length;i+=2){
        const m=/^```([^\n]*)\n([\s\S]*?)```$/.exec(parts[i]);if(!m)continue;
        const lang=m[1].trim().toLowerCase(),code=m[2].trim();
        if(dslPattern(code)&&!foreignCode(lang,code)){parts[i]='```pattern\n'+code+'\n```';continue;}
        if(foreignCode(lang,code)&&!DSL_START.test(code)){parts[i]='\n> '+(foreignWords[uiLang()]||foreignWords.en)+'\n';removed=true;if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:'foreign_code_blocked',lang:lang||null});continue;}
        if(!(['','dsl','recite','recitation','mihrab','code','text'].includes(lang)||/\b(repeat|pause|set|bounds|start|end)\b/.test(code)))continue;
        if(!/\b(repeat|pause|set|bounds|start|end|automatic|use)\b/.test(code)&&lang!=='dsl'&&lang!=='recite')continue;
        const checked=await assistantTools.invoke('validate_recitation_code',{code}).catch(()=>null);
        // the notice takes the exact place of the hidden part
        if(checked?.ok&&checked.data?.valid)parts[i]='```dsl\n'+code+'\n```';else{parts[i]='\n> '+w.code+'\n';removed=true;}
      }
      const codeLine=/^\s*(def \w+\(|class \w+[:(]|import \w|from [\w.]+ import |#include\b|int main\(|console\.log\(|print\(|printf\(|function \w+\(|public (static|class)\b|using namespace|<\?php|SELECT .+ FROM )/;
      for(let i=0;i<parts.length;i+=2){
        const lines=parts[i].split('\n');let hid=false;
        const kept=lines.reduce((out,line)=>{const cont=hid&&line.trim()&&(/^\s/.test(line)||/[;:{}()]\s*$/.test(line));if(codeLine.test(line)||cont){if(!hid){out.push('> '+(foreignWords[uiLang()]||foreignWords.en));hid=true;}}else{hid=false;out.push(line);}return out;},[]);
        if(kept.length!==lines.length||kept.some((l,k)=>l!==lines[k])){parts[i]=kept.join('\n');removed=true;if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:'foreign_code_blocked',unfenced:true});}
      }
      if(removed){if(typeof recordEvent==='function')recordEvent('guard_replaced',{reason:'invalid_code_removed'});return parts.join('').replace(/\n{3,}/g,'\n\n').trim();}
      // nothing hidden: still return the checked parts (repaired examples, pattern blocks), never the raw text
      return parts.join('');
    }

    // Deterministic path: no language model. Code is generated from a typed intent and checked by the real parser;
    // missing or ambiguous values become a short question; the pending question is tied to this Wird session.
    let nabraPending=null;
    const engineValidate=async code=>{
      const result=await assistantTools.invoke('validate_recitation_code',{code});
      return result.ok&&result.data?.valid?{valid:true}:{valid:false,diagnostic:result.data?.diagnostic||result.error?.message||''};
    };
    // ---- v5 encoder: languages it answers today, and the explanation shown before a code is applied ----
    const NABRA_ENCODER_LANGS=['ar','en','fr','id'];
    const encoderIntroText={ar:'فهمت طلبك هكذا، راجعه قبل التطبيق:',en:'Here is how I understood your request; check it before applying:',fr:'Voici comment j’ai compris votre demande ; vérifiez avant d’appliquer :',
      tr:'İsteğinizi böyle anladım; uygulamadan önce kontrol edin:',ur:'میں نے آپ کی درخواست یوں سمجھی ہے؛ لاگو کرنے سے پہلے دیکھ لیں:',bn:'আপনার অনুরোধ আমি এভাবে বুঝেছি; প্রয়োগের আগে দেখে নিন:',id:'Beginilah saya memahami permintaan Anda; periksa sebelum menerapkan:'};
    const encoderIntro=lang=>encoderIntroText[lang]||encoderIntroText.en;
    function describeEncoderCode(code){
      return code.split('\n').filter(line=>line.trim()).map(line=>{
        const groups=guideGroups(guideTokens(line)).filter(g=>!['m_repeat','m_pauseLine','m_set'].includes(g.kind));
        return '- '+groups.map(g=>guideText(g.kind).replace(/\{(\w+)\}/g,(_,name)=>g.vars[name]??'')).join(' ');
      }).join('\n');
    }
    // allowPass: a request the rules and the encoder could not read goes to the model instead of a generic question
    async function answerDeterministic(requestText,userMessage,{allowPass=true}={}){
      const engine=window.MihrabNabraIntent;if(!engine||!assistantTools)return false;
      const scope=assistantScope();if(!scope?.available)return false;
      // blocks are not in the rules engine: it would ask the wrong question or drop the block -> the model writes them
      if(allowPass&&assistantAvailable&&typeof window.mihrabApi?.chatWithNabra==='function'&&/(^|[^\p{L}])(blocks?|bloc|blok|(?:ال)?بلوك\S*|(?:ال)?كتل[ةه]?)(?=$|[^\p{L}])/iu.test(requestText)){
        if(typeof recordEvent==='function')recordEvent('deterministic_pass',{reason:'block'});
        return false;
      }
      const uiLanguage=(document.documentElement.lang||'ar').split('-')[0];
      let reply;const hadPending=!!nabraPending;
      try{reply=await engine.respond(requestText,{scope,validate:engineValidate,pending:nabraPending,uiLanguage});}
      catch(error){console.error(error);return false;}
      ensureNabraEncoder();
      if(nabraEncoder&&!hadPending){
        // Decision rule: rules and encoder agree -> rules; rules could not read it and the encoder is confident -> encoder;
        // they disagree -> ask. The encoder never bypasses build() or the real parser check.
        // v5 encoder (clauses): ar/en/fr/id only, and only when the rules did not already produce code.
        try{
          const coder=window.MihrabNabraEncoder,lang=engine.detectLanguage(requestText,uiLanguage);
          if(reply?.kind!=='code'&&NABRA_ENCODER_LANGS.includes(lang)&&typeof coder?.codeFromClauses==='function'){
            const analysis=await nabraEncoder.analyse(requestText);
            if(analysis.intent==='code_new'&&analysis.clauses?.length){
              const out=await coder.codeFromClauses(analysis,requestText,scope,engine,engineValidate);
              if(out.code)reply={kind:'code',lang,code:out.code,message:encoderIntro(lang)+'\n\n'+describeEncoderCode(out.code),pending:null,suggestions:[],source:'encoder-v5'};
              if(typeof recordEvent==='function')recordEvent('encoder_v5',{language:lang,code:Boolean(out.code),reason:out.reason||null});
            }
          }
        }catch(error){console.warn('Nabra encoder skipped.',error);}
      }
      if(!reply)return false;
      // "not understood" is not an answer: when a model is connected, it gets the request (no guessing here either)
      const modelReady=allowPass&&assistantAvailable&&typeof window.mihrabApi?.chatWithNabra==='function';
      // If the user explicitly asked for boundaries (e.g. "من بدايتها حتى نهايتها" / "تبدأ ... تنتهي") and the rules engine dropped them, delegate to the next layer.
      if(modelReady&&reply.kind==='code'&&!reply.ir?.bounds&&/(?:من\s+(?:بدايت|أول|اول)|حتى\s+(?:نهايت|آخر|اخر)|إلى\s+(?:نهايت|آخر|اخر)|الى\s+(?:نهايت|آخر|اخر)|تبدأ|تبدا|تنتهي)/iu.test(requestText)){
        if(typeof recordEvent==='function')recordEvent('deterministic_pass',{reason:'missed_bounds',language:reply.lang});
        return false;
      }
      if(modelReady&&reply.kind==='clarify'&&!reply.pending&&reply.message===engine.say(reply.lang,'notUnderstood')){
        if(typeof recordEvent==='function')recordEvent('deterministic_pass',{reason:'not_understood',language:reply.lang});
        return false;
      }
      // a TRUSTED model is connected: the rules engine answers only with ready code; every question it would ask
      // (which ayah? how many times?) goes to the model, which also sees the conversation and answers better
      if(modelReady&&assistantTrust==='trusted'&&reply.kind==='clarify'){
        if(typeof recordEvent==='function')recordEvent('deterministic_pass',{reason:'trusted_model_clarifies',language:reply.lang});
        nabraPending=null;return false;
      }
      nabraPending=reply.pending||null;
      await renderDeterministic(reply,requestText,userMessage);
      return true;
    }
    async function renderDeterministic(reply,requestText,userMessage){
      const engine=window.MihrabNabraIntent,currentSessionId=context()?.identity;
      if(assistantHistorySessionId!==currentSessionId){assistantHistory=[];assistantHistorySessionId=currentSessionId;}
      if(userMessage){userMessage.dataset.historyIndex=String(assistantHistory.length);userMessage.dataset.historySession=String(currentSessionId);}
      let message=reply.message,code=reply.code||null;
      if(reply.kind==='plan'){
        let out=reply.varied?await assistantTools.invoke('propose_recitation_plan',reply.varied):null;
        const failed=r=>!r?.ok||r.data?.validation?.valid===false;
        if(failed(out)&&reply.varied?.pageRepeats){const {pageRepeats,...rest}=reply.varied;out=await assistantTools.invoke('propose_recitation_plan',rest);}
        if(failed(out))out=await assistantTools.invoke('propose_recitation_plan',reply.args);
        if(!out.ok){message=engine.say(reply.lang,'invalid',{diagnostic:out.error?.message||''});code=null;}
        else{code=out.data.code;message=reply.header;}
      }
      const draftBefore=codeInput.value,identity=context()?.identity;
      const applyHandler=code?async()=>{
        if(codeInput.value!==draftBefore||context()?.identity!==identity){assistantNotice.textContent=assistantText('draftChanged');assistantNotice.hidden=false;return false;}
        const checked=await assistantTools.invoke('validate_recitation_code',{code});
        if(!checked.ok||!checked.data?.valid){assistantNotice.textContent=assistantText('invalidCode');assistantNotice.hidden=false;return false;}
        codeInput.value=code;codeInput.dispatchEvent(new Event('input',{bubbles:true}));return true;
      }:undefined;
      const text=code?message+'\n\n```dsl\n'+code+'\n```':message;
      appendAssistantReply({message:text,applyCode:code||undefined,applyHandler,suggestions:(reply.suggestions||[]).filter(s=>s.prompt),reveal:true});
      const row=assistant.querySelector('[role=log]').lastElementChild;
      for(const option of (reply.suggestions||[]).filter(s=>s.alternative)){
        let box=row.querySelector('.recitation-assistant-suggestions');
        if(!box){box=document.createElement('div');box.className='recitation-assistant-suggestions';row.querySelector('.recitation-assistant-message-actions')?.before(box);}
        const button=document.createElement('button');button.type='button';button.textContent=option.label;button.dir='auto';
        button.addEventListener('click',async()=>{
          if(assistantBusy)return;
          const user=document.createElement('div');user.className='recitation-assistant-message recitation-assistant-message-user';user.dir='auto';decorateUserMessage(user,option.label);
          assistant.querySelector('[role=log]').append(user);
          const alt=await engine.fromIR(option.alternative,{scope:assistantScope(),validate:engineValidate},reply.lang);
          nabraPending=alt.pending||null;await renderDeterministic(alt,option.label,user);
        });
        box.append(button);
      }
      if(typeof recordEvent==='function')recordEvent('deterministic_reply',{kind:reply.kind,engine:engine.version,language:reply.lang,code,ir:reply.ir||null,planArgs:reply.args||null,model:null});
      // Only the contract fields: template sentences in the history were imitated and repeated by the small local model.
      assistantHistory.push({role:'user',content:requestText},{role:'assistant',content:JSON.stringify(code?{action:'compile',code}:reply.kind==='clarify'?{action:'clarify',question:message}:{action:'reply',message})});
    }

    // ---- Stop a reply in progress (the send button turns into a stop button while Nabra is preparing) ----
    const stopPhrases={
      ar:['إيقاف الرد','أُوقف الرد'],en:['Stop reply','Reply stopped'],fr:['Arrêter la réponse','Réponse arrêtée'],
      tr:['Yanıtı durdur','Yanıt durduruldu'],ur:['جواب روکیں','جواب روک دیا گیا'],bn:['উত্তর থামান','উত্তর থামানো হয়েছে'],
      id:['Hentikan jawaban','Jawaban dihentikan']
    };
    const stopText=index=>(stopPhrases[(document.documentElement.lang||'ar').split('-')[0]]||stopPhrases.en)[index];
    const sendIcon=assistantSend.innerHTML,stopIcon=svg('<rect x="7" y="7" width="10" height="10" rx="2.2" fill="currentColor" stroke="none"/>');
    function setSendStopMode(active){
      assistantSend.classList.toggle('is-stop',active);
      assistantSend.innerHTML=active?stopIcon:sendIcon;
      const label=active?stopText(0):assistantText('send');
      assistantSend.setAttribute('aria-label',label);assistantSend.title=label;
      assistantSend.disabled=active?false:!assistantInput.value.trim();
    }
    function stopAssistantReply(){
      if(!assistantBusy)return;
      const users=assistant.querySelectorAll('.recitation-assistant-message-user'),userMessage=users[users.length-1];
      cancelAssistantRequest(false);setAssistantGenerating(false);setSendStopMode(false);
      // The unanswered turn is removed from the model history so the next request is not confused by it.
      if(userMessage){
        const index=Number(userMessage.dataset.historyIndex);
        if(userMessage.dataset.historySession===String(assistantHistorySessionId)&&Number.isInteger(index))assistantHistory=assistantHistory.slice(0,index);
        if(!userMessage.querySelector('.recitation-assistant-stopped')){
          const note=document.createElement('small');note.className='recitation-assistant-stopped';note.textContent=stopText(1);
          userMessage.append(note);
        }
      }
      if(typeof recordEvent==='function')recordEvent('reply_stopped',{historyMessagesKept:assistantHistory.length});
      assistantInput.focus({preventScroll:true});
    }
    assistantSend.addEventListener('click',event=>{
      if(!assistantSend.classList.contains('is-stop'))return;
      event.preventDefault();event.stopPropagation();stopAssistantReply();
    });

    function cancelAssistantRequest(clearHistory) {
      assistantEpoch++;assistantBusy=false;if(assistantSend.classList.contains('is-stop'))setSendStopMode(false);
      if(clearHistory)assistantHistory=[];
      window.mihrabApi?.cancelNabra?.().catch(()=>{});
      assistantSend.disabled=!assistantInput.value.trim();
      syncAssistant();
    }
    function assistantScope() {
      const state=context();if(!state)return window.MihrabNabraContext.build(null);
      let editorRange;
      try{const parsed=rules(state.first,state.last,codeInput.value);editorRange={valid:true,first:parsed.first,last:parsed.last,global:!!parsed.global};}
      catch(error){editorRange={valid:false,diagnostic:String(error.message)};}
      return window.MihrabNabraContext.build(state,{
        listening:{first:form.elements.first?.valueAsNumber,last:form.elements.last?.valueAsNumber},editor:editorRange,
        labels:{from:firstButton.textContent,to:lastButton.textContent},
        settings:{unitRepeat:form.elements.range?.valueAsNumber,ayahRepeat:form.elements.verse?.valueAsNumber,
          automatic:!!form.elements.smart?.checked,speed:find('[name="speed"]')?.valueAsNumber}});
    }
    // ---- Nabra 0.8B on the device (GGUF named nabra-*.gguf): one turn, its own five tools, JSON actions ----
    // It never writes code from words: a "rewrite" is a clear version of the request that goes back to the rules + encoder,
    // which build the code; "repair" code is checked by the real parser before it is shown.
    const assistantSmallModel=()=>assistantProtocol==='nabra-small';
    async function smallNabraTool(name,args,requestText){
      if(name==='read_editor'){
        const out=await assistantTools.invoke('read_current_recitation_code',{});
        const code=out.ok?String(out.data.code||'').split('\n').map(l=>l.replace(/\/\/.*$/,'').trimEnd()).join('\n').trim():'';
        if(!code)return {code:'',error:'editor is empty'};
        const v=await assistantTools.invoke('validate_recitation_code',{code});
        return {code,error:v.ok&&v.data?.valid?null:(v.data?.diagnostic||v.error?.message||null)};
      }
      if(name==='read_wird'){
        const s=assistantScope();if(!s?.tables?.surah)return {error:'no wird open'};
        return {surahs:s.tables.surah.map(r=>[r[0],s.surahNames[r[2]],r[5]-r[3]+1]),pages:s.tables.page?.length||0,rubs:s.tables.rub?.length||0,hizbs:s.tables.hizb?.length||0};
      }
      if(name==='tajweed'){
        const out=await assistantTools.invoke('lookup_tajweed',{query:String(args?.query||requestText).slice(0,300)});
        if(!out.ok)return {kind:'none'};const r=out.data||{};
        if(r.kind==='rules')return {kind:'rules',rules:(r.rules||[]).map(x=>({name:x.name,definition:x.definition,letters:x.letters,length:x.length}))};
        if(r.kind==='word')return {kind:'word',word:r.word,occurrences:(r.occurrences||[]).slice(0,2).map(o=>({surah:o.surah,ayah:o.ayah,word:o.word,rules:(o.rules||[]).map(y=>({name:y.name,letters:y.letters}))}))};
        return r;
      }
      if(name==='prayer_times'){
        const out=await assistantTools.invoke('get_prayer_times',{});if(!out.ok)return {error:'prayer times unavailable'};
        return Object.fromEntries((out.data.prayers||[]).filter(p=>['fajr','dhuhr','asr','maghrib','isha'].includes(p.id)).map(p=>[p.id,p.time24||p.time]));
      }
      if(name==='app_guide'){
        const guide=await window.mihrabApi?.getAssistantAppGuide?.().catch(()=>null),f=guide?.features?.[args?.section];
        return f?{section:f.section,description:f.description}:{error:'unknown section',sections:Object.keys(guide?.features||{})};
      }
      return {error:'unknown tool'};
    }
    async function smallNabraTurn({requestText,userMessage,epoch,turnStartedAt,draftBefore,identity}){
      let user=requestText;const fenced=requestText.match(/```(?:dsl)?\s*([\s\S]*?)```/);
      if(fenced){const v=await assistantTools.invoke('validate_recitation_code',{code:fenced[1].trim()});user+='\n[parser] '+(v.ok&&v.data?.valid?'no error':(v.data?.diagnostic||'invalid'));}
      const messages=[{role:'user',content:user}];let generationSeconds=0,repairs=0,tajweedUsed=false,tajweedResult=null,prayerUsed=false;
      for(let step=0;step<4;step++){
        const result=await window.mihrabApi.chatWithNabra({protocol:'nabra-small',language:(document.documentElement.lang||'ar').split('-')[0],messages});
        if(epoch!==assistantEpoch)return;
        generationSeconds+=Number(result?.seconds)||0;
        if(!assistantConnected){assistantConnected=true;syncAssistant();}
        const a=result?.answer;
        recordEvent('model_response',{answer:a,raw:result?.rawResponse,seconds:result?.seconds,runtimeContext:result?.runtimeContext,providerId:'gguf',model:assistantProviderModel,protocol:'nabra-small'});
        if(!a||typeof a!=='object'||!a.action)throw Error('INVALID_RESPONSE');
        messages.push({role:'assistant',content:JSON.stringify(a)});
        if(a.action==='tool_call'){
          const output=await smallNabraTool(a.tool,a.args||{},requestText);
          if(epoch!==assistantEpoch)return;
          if(a.tool==='tajweed'){tajweedUsed=true;tajweedResult=output;noteVerifiedTajweed(output);}if(a.tool==='prayer_times')prayerUsed=true;
          recordEvent('tool_result',{name:a.tool,result:output});
          messages.push({role:'user',content:JSON.stringify({tool_result:output})});continue;
        }
        if(a.action==='rewrite'&&String(a.text||'').trim()){
          // the clear request goes to the deterministic path (rules + encoder -> builder -> parser)
          recordEvent('small_model_rewrite',{original:requestText,rewrite:a.text});
          // never pass back to the model (no loop): the engine answers, or asks what it still needs
          if(await answerDeterministic(String(a.text),null,{allowPass:false}))return;
          appendAssistantReply({message:window.MihrabNabraIntent?.say?.(uiLang(),'notUnderstood')||a.text,seconds:(performance.now()-turnStartedAt)/1000,generationSeconds});return;
        }
        if(a.action==='repair'&&typeof a.code==='string'&&a.code.trim()){
          const v=await assistantTools.invoke('validate_recitation_code',{code:a.code});
          if(epoch!==assistantEpoch)return;
          recordEvent('code_validation',{code:a.code,result:v});
          if(!v.ok||!v.data?.valid){
            if(repairs<2){repairs++;messages.push({role:'user',content:'[parser] '+(v.data?.diagnostic||v.error?.message||'invalid')});continue;}
            appendAssistantReply({message:assistantText('invalidCode')});return;
          }
          const code=a.code;
          appendAssistantReply({message:String(a.text||assistantText('codeDraft'))+'\n\n```dsl\n'+code+'\n```',seconds:(performance.now()-turnStartedAt)/1000,generationSeconds,reveal:true,applyCode:code,
            applyHandler:async()=>{
              if(codeInput.value!==draftBefore||context()?.identity!==identity){assistantNotice.textContent=assistantText('draftChanged');assistantNotice.hidden=false;return false;}
              const checked=await assistantTools.invoke('validate_recitation_code',{code});
              if(!checked.ok||!checked.data?.valid){assistantNotice.textContent=assistantText('invalidCode');assistantNotice.hidden=false;return false;}
              codeInput.value=code;codeInput.dispatchEvent(new Event('input',{bubbles:true}));return true;
            }});
          return;
        }
        // reply / clarify / explain / refuse: text only (code in any other action is never shown or applied)
        const text=String(a.text||'').trim();if(!text)throw Error('INVALID_RESPONSE');
        const message=a.action==='refuse'?text:await guardModelReply(text,requestText,tajweedUsed,tajweedResult);
        if(epoch!==assistantEpoch)return;
        if(!appendAssistantReply({message,seconds:(performance.now()-turnStartedAt)/1000,generationSeconds}))throw Error('INVALID_RESPONSE');
        if(prayerUsed)attachPrayerCard(assistant.querySelector('[role=log]').lastElementChild);
        assistantHistory.push({role:'assistant',content:JSON.stringify({action:a.action,message})});
        return;
      }
      throw Error('TOOL_LIMIT');
    }
    async function sendToNabra(requestText, userMessage) {
      const currentSessionId=context()?.identity;
      if(assistantHistorySessionId!==currentSessionId){assistantHistory=[];assistantHistorySessionId=currentSessionId;}
      if(userMessage){userMessage.dataset.historyIndex=String(assistantHistory.length);userMessage.dataset.historySession=String(currentSessionId);}
      const epoch=++assistantEpoch,draftBefore=codeInput.value,identity=context()?.identity;
      const log=assistant.querySelector('[role=log]');
      assistantBusy=true;assistantSend.disabled=true;assistantNotice.hidden=true;delete assistantNotice.dataset.errorDetail;setSendStopMode(true);
      setAssistantGenerating(false);
      const pending=document.createElement('div');pending.className='recitation-assistant-response-preview';
      pending.innerHTML=assistantIcon()+'<small></small>';pending.querySelector('small').textContent=assistantText('generating');
      log.append(pending);setAssistantGenerating(true);syncAssistant();
      assistantHistory.push({role:'user',content:requestText});
      recordEvent('turn_context',{messageIndex:conversationMessages.length-1,scope:assistantScope(),editorCode:draftBefore});
      const turnStartedAt=performance.now();
      let codeRepairs=0,formatRepairs=0,generationSeconds=0,prayerToolUsed=false,tajweedToolUsed=false,tajweedResult=null;
      try {
        if(assistantSmallModel()){await smallNabraTurn({requestText,userMessage,epoch,turnStartedAt,draftBefore,identity});return;}
        for(let round=0;round<6;round++) {
          const result=await window.mihrabApi.chatWithNabra({language:(document.documentElement.lang||'ar').split('-')[0],scope:assistantScope(),messages:assistantHistory.slice(assistantProviderId==='nabra'?-32:-14)});
          if(epoch!==assistantEpoch)return;
          if(context()?.identity!==identity){cancelAssistantRequest(false);setAssistantGenerating(false);return;}
          generationSeconds+=Number(result?.seconds)||0;noteUsage(result);
          if(!assistantConnected){assistantConnected=true;syncAssistant();}
          if(assistantDiagnosticMode && result?.answer?.action!=='tool_call'){
            const answer=result?.answer;
            const raw=String(result?.rawResponse??result?.raw??(answer?JSON.stringify(answer):''));
            recordEvent('model_response',{answer,raw,seconds:result.seconds,contextUsage:result.contextUsage,diagnosticMode:true,runtimeContext:result.runtimeContext,providerId:result.providerId||assistantProviderId,model:result.model||assistantProviderModel});
            assistantHistory.push({role:'assistant',content:raw.slice(0,16000)});
            const parts=answer&&typeof answer==='object'?[answer.message,answer.question].filter(t=>typeof t==='string'&&t.trim()):[];
            if(typeof answer?.code==='string')parts.push('```dsl\n'+answer.code+'\n```');
            // An unparseable reply is not shown as if it were an answer; the raw text stays in the 'original output' box.
            const invalidReply={ar:'أعاد النموذج ردًا غير صالح، فلم يُعرض كإجابة. افتح «الناتج الأصلي دون تعديل» للتشخيص.',en:'The model returned an invalid reply, so it is not shown as an answer. Open “Original output” to inspect it.',fr:'Le modèle a renvoyé une réponse invalide ; elle n’est pas affichée comme réponse. Ouvrez « Sortie d’origine » pour l’examiner.',tr:'Model geçersiz bir yanıt döndürdü; yanıt olarak gösterilmedi. İncelemek için “Orijinal çıktı”yı açın.',ur:'ماڈل نے غلط جواب دیا، اس لیے اسے جواب کے طور پر نہیں دکھایا گیا۔ جانچ کے لیے «اصل آؤٹ پٹ» کھولیں۔',bn:'মডেল একটি অবৈধ উত্তর দিয়েছে, তাই উত্তর হিসেবে দেখানো হয়নি। দেখতে «মূল আউটপুট» খুলুন।',id:'Model mengembalikan jawaban tidak valid, jadi tidak ditampilkan sebagai jawaban. Buka “Keluaran asli” untuk memeriksanya.'};
            const message=parts.length?parts.join('\n\n'):(invalidReply[(document.documentElement.lang||'ar').split('-')[0]]||invalidReply.en);
            if(!appendAssistantReply({message,rawResponse:raw,suggestions:answer?.suggestions,seconds:(performance.now()-turnStartedAt)/1000,generationSeconds,reveal:true,
              applyCode:typeof answer?.code==='string'?answer.code:undefined,
              applyHandler:typeof answer?.code==='string'?()=>{codeInput.value=answer.code;codeInput.dispatchEvent(new Event('input',{bubbles:true}));return true;}:undefined}))throw Error('EMPTY_MODEL_RESPONSE');
            return;
          }
          if(result?.formatError){
            recordEvent('model_response',{formatError:result.formatError,raw:result.raw,seconds:result.seconds});
            if(formatRepairs>=2)throw Error(result.formatError);
            formatRepairs++;
            assistantHistory.push({role:'assistant',content:String(result.raw||'').slice(0,12000)});
            assistantHistory.push({role:'user',content:JSON.stringify({format_feedback:result.formatError,original_request:requestText,
              request:'Return ONE valid JSON object only. For code use {"action":"repair","code":"..."}; escape newlines in JSON strings. No Markdown fences around JSON. Preserve the requested meaning and values; do not execute anything.'})});
            continue;
          }
          let answer=result?.answer;if(!answer||typeof answer!=='object')throw Error('INVALID_RESPONSE');
          recordEvent('model_response',{answer,runtimeContext:result.runtimeContext,providerId:result.providerId||assistantProviderId,model:result.model||assistantProviderModel,raw:result.rawResponse,contextUsage:result.contextUsage,seconds:result.seconds,includedHistoryMessages:Math.min(32,assistantHistory.length),totalHistoryMessages:assistantHistory.length});
          assistantHistory.push({role:'assistant',content:JSON.stringify(answer)});
          // providers name tools and arguments differently; arguments may arrive as a JSON string
          if(!answer.action&&(answer.tool||answer.name||answer.function))answer={...answer,action:'tool_call'};
          if(answer.action==='tool_call') {
            const tool=answer.name||answer.tool||answer.tool_name||answer.function?.name;
            let args=answer.arguments??answer.args??answer.parameters??answer.function?.arguments??{};
            if(typeof args==='string'){try{args=JSON.parse(args||'{}');}catch{args={};}}
            if(!args||typeof args!=='object'||Array.isArray(args))args={};
            const allowed=assistantTools?.list().some(entry=>entry.name===tool);
            let output=allowed?await assistantTools.invoke(tool,args):{ok:false,tool,error:{message:'Unknown tool. Available: '+assistantTools.list().map(t=>t.name).join(', ')}};
            // the language reference is sent once per conversation
            if(tool==='get_dsl_reference'&&output.ok&&assistantHistory.some(m=>m.role==='user'&&m.content.includes('"tool":"get_dsl_reference","data"')))output={ok:true,tool,data:{note:'Already provided earlier in this conversation; reuse it.'}};
            // the compact reference alone left models guessing (automatic with a count, settings outside blocks…):
            // the detailed guide, whose every example is checked by the parser, goes with it
            else if(tool==='get_dsl_reference'&&output.ok&&output.data?.reference){
              try{await loadScript(new URL('nabra-dsl-guide.js',scriptRoot).href,()=>!!window.MihrabNabraDslGuide);output={...output,data:{...output.data,guide:window.MihrabNabraDslGuide.text}};}
              catch(error){console.warn('DSL guide unavailable.',error);}
            }
            // keep tool results small: the provider bills every token of history
            const serialized=JSON.stringify({tool_result:output});
            if(serialized.length>6000)output={ok:output.ok,tool,data:JSON.parse(JSON.stringify(output.data??null,(k,v)=>Array.isArray(v)&&v.length>40?v.slice(0,40).concat(['…'+(v.length-40)+' more']):v)),truncated:true};
            if(tool==='read_current_recitation_code'&&output.ok&&typeof output.data?.code==='string'){
              // indirect injection: comments in the user's code are never forwarded to the model
              output={...output,data:{...output.data,code:output.data.code.split('\n').map(l=>l.replace(/\/\/.*$/,'').trimEnd()).join('\n'),commentsRemoved:true}};
            }
            if(tool==='get_prayer_times'&&output.ok)prayerToolUsed=true;
            if(tool==='lookup_tajweed'&&output.ok){tajweedToolUsed=true;tajweedResult=output.data;noteVerifiedTajweed(output.data);}
            if(epoch!==assistantEpoch)return;
            recordEvent('tool_result',{name:tool,result:output});
            assistantHistory.push({role:'user',content:JSON.stringify({tool_result:output})});
            continue;
          }
          // Code written INSIDE the text of a reply (```...```) is treated like compile: the parser checks it and, if it is
          // rejected, the model gets the error and corrects itself (instead of the block being hidden at once).
          if(!['compile','repair','tool_call'].includes(answer.action)&&!(typeof answer.code==='string'&&answer.code.trim())&&typeof answer.message==='string'){
            const fences=answer.message.match(/```[^\n]*\n[\s\S]*?```/g)||[],fence=answer.message.match(/```[^\n]*\n([\s\S]*?)```/);
            const prose=answer.message.replace(/```[\s\S]*?```/g,'').trim();
            if(fence&&fences.length===1&&prose.length<=300&&DSL_START.test(fence[1])&&!foreignCode((answer.message.match(/```([^\n]*)/)||[])[1]?.trim()||'',fence[1])){
              if(typeof recordEvent==='function')recordEvent('code_in_reply_text',{originalAction:answer.action});
              answer={...answer,action:'compile',code:fence[1].trim(),message:answer.message.replace(fence[0],'').trim()};
            }
          }
          // Some providers attach code to a text reply ({action:'reply',code}); never drop it: validate and show it as code.
          if(!['compile','repair','tool_call'].includes(answer.action)&&typeof answer.code==='string'&&answer.code.trim()){
            if(typeof recordEvent==='function')recordEvent('code_in_non_compile_reply',{originalAction:answer.action});
            answer={...answer,action:'compile'};   // a copy: the recorded raw answer keeps its original action
          }
          if(['compile','repair'].includes(answer.action)) {
            const validation=await assistantTools.invoke('validate_recitation_code',{code:answer.code});
            if(epoch!==assistantEpoch)return;
            recordEvent('code_validation',{code:answer.code,result:validation});
            const ignored=(validation.data?.warnings||[]).filter(w=>/BLK10/.test(String(w.code||w.message||'')));
            if(validation.ok&&validation.data?.valid&&ignored.length&&codeRepairs<2){
              codeRepairs++;
              assistantHistory.push({role:'user',content:JSON.stringify({validation_feedback:{valid:true,ignoredLines:ignored.map(w=>w.message)},original_request:requestText,code:answer.code,attempt:codeRepairs,
                request:'The code is valid but these lines are IGNORED, so part of the request is lost. Lines outside blocks do nothing when blocks exist: move every setting (set speed, pause lines, automatic repeat ayah) INSIDE the block. Return the full corrected code as {"action":"compile","code":"..."}.'})});
              continue;
            }
            if(!validation.ok||!validation.data?.valid) {
              if(codeRepairs<2){
                codeRepairs++;
                assistantHistory.push({role:'user',content:JSON.stringify({validation_feedback:validation,original_request:requestText,invalid_code:answer.code,attempt:codeRepairs,
                  grammar:'repeat [each] [all|relative] ayah [N[..M]] [in surah|page|rub|hizb|juz K[..L]] [speed X] = COUNT. The keyword in is mandatory before a container. Example pattern: repeat ayah N in surah R = C.',
                  numbering:assistantScope().numbering,allowedRepeatTargets:assistantScope().allowed?.repeat,
                  request:'Correct the actual reported error; do not echo the same invalid code. Keep user-requested ayah numbers, repeat counts, speed and scope meaning. Map unit numbers only with the live table. Never clamp values or substitute an unsupported request. If ambiguous ask a question; if unsupported offer an alternative for consent. Return ONE valid JSON object with action repair and corrected code, or clarify/offer_alternative. Do not execute anything.'})});
                continue;
              }
              appendAssistantReply({message:assistantText('invalidCode')});return;
            }
            const explanation=typeof answer.message==='string'?await guardModelReply(answer.message,requestText,tajweedToolUsed,tajweedResult):assistantText('codeDraft');
            const closingQuestion=typeof answer.question==='string'&&answer.question.trim()?'\n\n'+answer.question.trim():'';
            appendAssistantReply({message:explanation+'\n\n```dsl\n'+answer.code+'\n```'+closingQuestion,suggestions:answer.suggestions,seconds:(performance.now()-turnStartedAt)/1000,generationSeconds,reveal:true,
              applyCode:answer.code,applyHandler:async()=>{
                if(codeInput.value!==draftBefore||context()?.identity!==identity){assistantNotice.textContent=assistantText('draftChanged');assistantNotice.hidden=false;return false;}
                const checked=await assistantTools.invoke('validate_recitation_code',{code:answer.code});
                if(!checked.ok||!checked.data?.valid){assistantNotice.textContent=assistantText('invalidCode');assistantNotice.hidden=false;return false;}
                codeInput.value=answer.code;codeInput.dispatchEvent(new Event('input',{bubbles:true}));return true;
              }});
            return;
          }
          const message=await guardModelReply([answer.message,answer.question].filter(value=>typeof value==='string'&&value.trim()).join('\n\n'),requestText,tajweedToolUsed,tajweedResult);
          if(epoch!==assistantEpoch)return;
          if(!appendAssistantReply({message,suggestions:answer.suggestions,seconds:(performance.now()-turnStartedAt)/1000,generationSeconds}))throw Error('INVALID_RESPONSE');
          if(prayerToolUsed)attachPrayerCard(log.lastElementChild);
          return;
        }
        throw Error('TOOL_LIMIT');
      } catch(error) {
        if(epoch!==assistantEpoch)return;
        if(/PROVIDER_|REQUEST_FAILED|fetch|network|GGUF_|MODEL_NOT_CONFIGURED/i.test(String(error?.message||''))){assistantConnected=false;syncAssistant();}
        appendAssistantError(String(error?.message||'').match(/(?:PROVIDER_[A-Z0-9_]+(?::[a-z0-9_]+)?|API_KEY_REQUIRED|INVALID_[A-Z_]+|CONTEXT_TOO_LONG|TOOL_LIMIT|BUSY|MODEL_NOT_CONFIGURED|CANCELLED)/)?.[0]||'REQUEST_FAILED',requestText,userMessage);
      } finally {
        if(epoch===assistantEpoch){assistantBusy=false;setAssistantGenerating(false);setSendStopMode(false);syncAssistant();}
      }
    }
    function applyAssistantStatus(status){
      assistantAvailable=!!status.available;assistantDiagnosticMode=!!status.diagnosticMode;assistantKind=status.kind||(status.external?'external':'local');assistantProviderLabel=status.providerLabel||'Nabra';assistantTrust=status.trust||'restricted';assistantConnected=true;assistantProtocol=status.protocol||'';
      assistantProviderId=status.providerId||'nabra';assistantProviderModel=status.model||'Qwen3.5-2B';
      exportConversation.hidden=!(status.exportAvailable&&typeof window.mihrabApi?.exportNabraConversation==='function');
      assistant.querySelector('.recitation-assistant-state').title=(status.providerLabel||'Nabra')+' · '+assistantProviderModel;
      syncAssistant();
    }
    window.mihrabApi?.getNabraStatus?.().then(applyAssistantStatus).catch(()=>{});

    // Render model text as data: limited Markdown, never raw HTML or script actions.
    const replyIcons={
      copy:svg('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
      done:svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
      edit:svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
      send:svg('<path d="m12 19 0-14m-6 6 6-6 6 6"/>'),
      cancel:svg('<path d="M6 6l12 12M18 6 6 18"/>'),
      apply:svg('<path d="M8 8 4 12l4 4m8-8 4 4-4 4"/><path d="M12 5v9m-3-3 3 3 3-3" stroke-width="1.9"/>')
    };
    Object.assign(assistantLabels,{copyMessage:['نسخ الرسالة','Copy message'],copied:['نُسخ','Copied'],copyCode:['نسخ الكود','Copy code'],
      editPrompt:['تعديل الطلب وإعادة إرساله','Edit and resend'],resendEdit:['إرسال الطلب المعدّل','Send edited request'],cancelEdit:['إلغاء التعديل','Cancel edit'],
      openLink:['يفتح في المتصفح: {url}','Opens in browser: {url}']});
    const strongRtl=/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/gu,strongLetter=/\p{L}/gu;
    // Direction of the language Nabra actually answered in (ignores code, links and markup).
    function replyDirection(text){
      const prose=String(text).replace(/```[\s\S]*?(```|$)/g,' ').replace(/`[^`\n]*`/g,' ').replace(/\]\([^)]*\)/g,']').replace(/https?:\/\/\S+/g,' ');
      const rtl=(prose.match(strongRtl)||[]).length,letters=(prose.match(strongLetter)||[]).length;
      if(!letters)return document.documentElement.dir==='ltr'?'ltr':'rtl';
      return rtl>0&&rtl*2>=letters-rtl?'rtl':'ltr';
    }
    async function copyText(button,text){
      let ok=false;
      try{await navigator.clipboard.writeText(text);ok=true;}
      catch{
        const area=document.createElement('textarea');area.value=text;area.setAttribute('readonly','');area.style.cssText='position:fixed;opacity:0;inset-block-start:0';
        document.body.append(area);area.select();try{ok=document.execCommand('copy');}catch{}area.remove();
      }
      if(!ok)return;
      const label=button.getAttribute('aria-label');button.innerHTML=replyIcons.done;button.classList.add('is-done');button.title=assistantText('copied');
      clearTimeout(button._copyTimer);button._copyTimer=setTimeout(()=>{button.innerHTML=replyIcons.copy;button.classList.remove('is-done');button.title=label;},1600);
    }
    function replyIconButton(className,icon,labelKey,onClick){
      const button=document.createElement('button');button.type='button';button.className=className;button.innerHTML=icon;
      const label=assistantText(labelKey);button.title=label;button.setAttribute('aria-label',label);
      button.addEventListener('click',onClick);return button;
    }
    // Links in assistant replies (Markdown [label](url), <url>, or bare URLs) are stripped completely
    // and replaced in-place with Mihrab's standard guard notice so untrusted models cannot inject links.
    const hiddenLinkNotice={
      ar:'تم إخفاء رابط خارجي لحمايتك',
      en:'External link hidden for your safety',
      fr:'Lien externe masqué pour votre sécurité',
      tr:'Güvenliğiniz için harici bağlantı gizlendi',
      ur:'آپ کے تحفظ کے لیے بیرونی لنک چھپا دیا گیا ہے',
      bn:'আপনার নিরাপত্তার জন্য বাহ্যিক লিংক লুকানো হয়েছে',
      id:'Tautan eksternal disembunyikan demi keamanan Anda',
    };
    const inlinePattern=/(`+)([^`\n]+?)\1|\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__|~~(?=\S)(.+?)~~|(\[[^\]\n]+\]\(\s*<?(?:https?:\/\/|javascript:|data:|mailto:|ftp:|www\.)[^)\s>]+>?(?:\s+"[^"]*")?\s*\)|<(?:https?:\/\/|ftp:\/\/)[^>\s]+>|(?:https?:\/\/|www\.)[^\s<>()\]]*[^\s<>()\].,;:!?،؛'"»])|(?<![\p{L}\p{N}*])\*(?=\S)([^*\n]+?)\*(?![\p{L}\p{N}])|(?<![\p{L}\p{N}_])_(?=\S)([^_\n]+?)_(?![\p{L}\p{N}])/gu;
    function renderInline(parent,text){
      let end=0;
      for(const match of text.matchAll(inlinePattern)) {
        parent.append(document.createTextNode(text.slice(end,match.index)));end=match.index+match[0].length;
        const [,ticks,code,bold1,bold2,strike,hiddenLink,em1,em2]=match;
        if(ticks){const node=document.createElement('code');node.dir='ltr';node.textContent=code;parent.append(node);continue;}
        if(bold1||bold2){const node=document.createElement('strong');renderInline(node,bold1||bold2);parent.append(node);continue;}
        if(strike){const node=document.createElement('s');renderInline(node,strike);parent.append(node);continue;}
        if(hiddenLink){const node=document.createElement('strong');node.className='recitation-guard-redacted';node.textContent='['+(hiddenLinkNotice[uiLang()]||hiddenLinkNotice.en)+']';parent.append(node);continue;}
        if(em1||em2){const node=document.createElement('em');renderInline(node,em1||em2);parent.append(node);continue;}
      }
      parent.append(document.createTextNode(text.slice(end)));
    }
    function applyButton(handler){
      return replyIconButton('recitation-assistant-icon-button recitation-assistant-apply',replyIcons.apply,'applyCode',async event=>{
        const target=event.currentTarget;if(target.disabled)return;
        const applied=await handler();
        if(applied){target.disabled=true;target.innerHTML=replyIcons.done;target.classList.add('is-done');target.title=assistantText('applied');target.setAttribute('aria-label',assistantText('applied'));}
      });
    }
    function codeBlock(language){
      const figure=document.createElement('figure');figure.className='recitation-assistant-code';figure.dir='ltr';
      const bar=document.createElement('figcaption');const name=document.createElement('span');name.textContent=(language||'code').toUpperCase();
      const actions=document.createElement('span');actions.className='recitation-assistant-code-actions';bar.append(name,actions);
      const pre=document.createElement('pre');const code=document.createElement('code');pre.append(code);
      actions.append(replyIconButton('recitation-assistant-icon-button',replyIcons.copy,'copyCode',event=>copyText(event.currentTarget,code.textContent.replace(/\n$/,''))));
      figure.append(bar,pre);
      return {figure,code,actions};
    }
    function renderMarkdown(body,markdown){
      const lines=markdown.split(/\r?\n/);let fence=null,lists=[],paragraph=null,quote=null;const codeBlocks=[];
      for(let i=0;i<lines.length;i++) {
        const line=lines[i];
        const fenceMatch=/^\s*(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line);
        if(fence){if(fenceMatch&&fenceMatch[1][0]===fence.marker[0]&&fenceMatch[1].length>=fence.marker.length)fence=null;else fence.code.append(document.createTextNode(line+'\n'));continue;}
        if(fenceMatch){const block=codeBlock(fenceMatch[2]);fence={marker:fenceMatch[1],code:block.code};codeBlocks.push(block);body.append(block.figure);paragraph=null;quote=null;lists=[];continue;}
        if(!line.trim()){paragraph=null;quote=null;lists=[];continue;}
        const soleCode=/^\s{0,3}(?:>\s?)?`([^`\n]+)`\s*$/.exec(line);
        if(soleCode&&/^\s*(repeat|pause|set|bounds|start|end|automatic|use)\b/.test(soleCode[1])){
          const block=codeBlock('dsl');block.code.append(document.createTextNode(soleCode[1]+'\n'));codeBlocks.push(block);body.append(block.figure);paragraph=null;quote=null;lists=[];continue;
        }
        if(/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)){body.append(document.createElement('hr'));paragraph=null;quote=null;lists=[];continue;}
        const quoteMatch=/^\s{0,3}>\s?(.*)$/.exec(line);
        if(quoteMatch){if(!quote){quote=document.createElement('blockquote');body.append(quote);}lists=[];const p=document.createElement('p');renderInline(p,quoteMatch[1]);quote.append(p);paragraph=null;continue;}
        quote=null;
        const heading=/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        if(heading){const node=document.createElement(heading[1].length<=2?'h4':heading[1].length===3?'h5':'h6');renderInline(node,heading[2]);body.append(node);paragraph=null;lists=[];continue;}
        // Pipe tables: header row followed by a separator row.
        if(/\|/.test(line)&&i+1<lines.length&&/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i+1])) {
          const cells=row=>row.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim());
          const wrap=document.createElement('div');wrap.className='recitation-assistant-table';const table=document.createElement('table');wrap.append(table);
          const head=table.createTHead().insertRow();for(const c of cells(line)){const th=document.createElement('th');renderInline(th,c);head.append(th);}
          const tbody=table.createTBody();i+=2;
          for(;i<lines.length&&/\|/.test(lines[i])&&lines[i].trim();i++){const tr=tbody.insertRow();for(const c of cells(lines[i])){const td=tr.insertCell();renderInline(td,c);}}
          i--;body.append(wrap);paragraph=null;lists=[];continue;
        }
        const item=/^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/.exec(line);
        if(item){
          const depth=Math.min(3,Math.floor(item[1].replace(/\t/g,'    ').length/2)),ordered=!!item[3];
          lists.length=Math.min(lists.length,depth+1);
          let current=lists[depth];
          if(!current||current.ordered!==ordered){
            const list=document.createElement(ordered?'ol':'ul');if(ordered&&item[3]!=='1')list.start=Number(item[3]);
            const parentItem=depth&&lists[depth-1]?lists[depth-1].list.lastElementChild:null;(parentItem||body).append(list);
            lists.length=depth;current=lists[depth]={list,ordered};
          }
          const li=document.createElement('li');renderInline(li,item[4]);current.list.append(li);paragraph=null;continue;
        }
        if(lists.length&&/^\s{2,}\S/.test(line)){const last=lists[lists.length-1].list.lastElementChild;last.append(document.createElement('br'));renderInline(last,line.trim());continue;}
        lists=[];
        if(paragraph){paragraph.append(document.createElement('br'));renderInline(paragraph,line);continue;}
        paragraph=document.createElement('p');renderInline(paragraph,line);(quote||body).append(paragraph);
      }
      return codeBlocks;
    }
    function cleanModelText(payload){
      if(typeof payload?.message!=='string')return payload;
      let message=payload.message,suggestions=payload.suggestions;
      // a model that nests its JSON inside "message": show the inner text, never the JSON
      if(/^\s*\{[\s\S]*"(?:action|message|question)"\s*:/.test(message)){
        let inner=null;try{inner=JSON.parse(message.trim());}catch{}
        const field=name=>{if(inner&&typeof inner[name]==='string')return inner[name];const m=new RegExp('"'+name+'"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"').exec(message);if(!m)return '';try{return JSON.parse('"'+m[1]+'"');}catch{return m[1];}};
        const text=[field('message'),field('question')].filter(t=>t.trim()).join('\n\n');
        if(text)message=text;
        if(!suggestions?.length&&Array.isArray(inner?.suggestions))suggestions=inner.suggestions;
      }
      message=message.replace(/<\/?(reply|answer|response)>/gi,'').trim();
      // never show internal machinery: a parenthesis naming a tool goes, a bare tool name becomes "the app's tools"
      const internal=/\b(?:get_app_guide|get_app_links|read_wird_context|read_current_recitation_code|propose_recitation_plan|get_prayer_times|get_privacy_links|get_dsl_reference|lookup_tajweed|validate_recitation_code|tool_call|tool_result)\b/;
      const words={ar:['أدوات التطبيق','لغة التكرار'],en:['the app’s tools','the recitation language'],fr:['les outils de l’application','le langage de répétition'],tr:['uygulamanın araçları','tekrar dili'],ur:['ایپ کے ٹولز','تکرار کی زبان'],bn:['অ্যাপের টুল','পুনরাবৃত্তির ভাষা'],id:['alat aplikasi','bahasa pengulangan']}[(document.documentElement.lang||'ar').split('-')[0]]||['the app’s tools','the recitation language'];
      message=message.split(/(```[\s\S]*?```)/).map((part,i)=>i%2?part:part
        .replace(new RegExp('\\s*[(（][^()（）]*'+internal.source+'[^()（）]*[)）]','g'),'')
        .replace(new RegExp('`?'+internal.source+'`?(?:\\(\\))?','g'),words[0])
        .replace(/(?:\bRecitation\s+)?(?:لغة\s+)?(?:الـ\s?|ال)?DSL\b/g,words[1])).join('').replace(/[ \t]{2,}/g,' ').trim();
      const tail=/\n?\s*"?suggestions"?\s*:\s*(\[[\s\S]*\])\s*}?\s*$/i.exec(message);
      if(tail){try{const parsed=JSON.parse(tail[1]);if(Array.isArray(parsed)&&!suggestions?.length)suggestions=parsed;}catch{}message=message.slice(0,tail.index).trim();}
      return {...payload,message,suggestions};
    }
    function appendAssistantReply(payload) {
      payload=cleanModelText(payload);
      if(!payload || typeof payload.message!=='string' || !payload.message.trim() || payload.message.length>40000)return false;
      if(typeof recordConversation==='function')recordConversation('assistant',payload.message);
      const row=document.createElement('div');
      row.className='recitation-assistant-message recitation-assistant-message-model';row.dir=replyDirection(payload.message);
      const heading=document.createElement('header');heading.className='recitation-assistant-reply-heading';
      const pendingIcon=assistant.querySelector('.recitation-assistant-response-preview > svg');
      if(pendingIcon){pendingIcon.classList.remove('is-generating');heading.append(pendingIcon);}else heading.innerHTML=assistantIcon();
      row.append(heading);
      if(Number.isFinite(payload.seconds)){
        const duration=document.createElement('small');const format=n=>new Intl.NumberFormat(document.documentElement.lang||'ar',{maximumFractionDigits:1}).format(n);
        duration.textContent=assistantText('responseTime',{seconds:format(payload.seconds)});
        if(Number.isFinite(payload.generationSeconds))duration.title=assistantText('generationTime',{seconds:format(payload.generationSeconds)});
        heading.append(duration);
      }
      const body=document.createElement('div');body.className='recitation-assistant-reply-body';row.append(body);
      const codeBlocks=renderMarkdown(body,payload.message);
      // The editor-transfer action sits on the exact proposed code block when it is shown.
      let applyPlaced=false;
      if(typeof payload.applyHandler==='function')for(const block of codeBlocks)
        if(!applyPlaced&&block.code.textContent.trim()===String(payload.applyCode??'').trim()){block.actions.append(applyButton(payload.applyHandler));block.figure.classList.add('has-apply');applyPlaced=true;}
      if(typeof payload.rawResponse==='string'){
        const details=document.createElement('details');details.className='recitation-assistant-raw';
        const summary=document.createElement('summary');summary.textContent=assistantText('rawOutput');
        const pre=document.createElement('pre');pre.dir='ltr';pre.textContent=payload.rawResponse;details.append(summary,pre);row.append(details);
      }
      const suggestions=Array.isArray(payload.suggestions)?payload.suggestions.slice(0,Math.min(12,payload.maxSuggestions||4)):[];
      const choices=document.createElement('div');choices.className='recitation-assistant-suggestions';
      for(const suggestion of suggestions) {
        if(typeof suggestion?.label!=='string'||!suggestion.label.trim()||suggestion.label.length>100||typeof suggestion.prompt!=='string'||!suggestion.prompt.trim()||suggestion.prompt.length>2000)continue;
        const button=document.createElement('button');button.type='button';button.textContent=suggestion.label;button.dir='auto';
        button.addEventListener('click',()=>{if(suggestion.submit&&!assistantBusy){assistantInput.value=suggestion.prompt;assistant.querySelector('form').requestSubmit();return;}if(suggestion.quick&&(quickIcons[suggestion.quick]||/^plan_code:\d+$/.test(suggestion.quick))&&!assistantBusy){pendingQuickAction=suggestion.quick;assistantInput.value=suggestion.prompt;assistant.querySelector('form').requestSubmit();return;}assistantInput.value=suggestion.prompt;assistantInput.dispatchEvent(new Event('input',{bubbles:true}));assistantInput.focus({preventScroll:true});});
        choices.append(button);
      }
      if(choices.childElementCount)row.append(choices);
      const actions=document.createElement('div');actions.className='recitation-assistant-message-actions';
      actions.append(replyIconButton('recitation-assistant-icon-button',replyIcons.copy,'copyMessage',event=>copyText(event.currentTarget,payload.message)));
      if(typeof payload.applyHandler==='function'&&!applyPlaced)actions.append(applyButton(payload.applyHandler));
      row.append(actions);
      setAssistantGenerating(false);
      assistant.querySelector('.recitation-assistant-empty').hidden=true;
      const log=assistant.querySelector('[role=log]');log.append(row);log.scrollTop=log.scrollHeight;
      const emblem=heading.querySelector('.mihrab-ai-emblem');
      if(payload.reveal!==false&&!matchMedia('(prefers-reduced-motion: reduce)').matches)revealAssistantReply(row,body,log,emblem);
      return true;
    }

    // Writing phase only (after the existing preparation animation has ended): the finished reply is
    // uncovered in irregular word packets, like a live stream, for local and external backends alike.
    // The emblem's inner bars run fast while text flows, then ease down and stop. Content is never altered.
    function settleEmblem(emblem){
      if(!emblem)return;
      emblem.classList.remove('is-streaming');
      emblem.classList.add('is-settling');
      setTimeout(()=>emblem.classList.remove('is-settling'),1200);
    }
    function revealAssistantReply(row,body,log,emblem){
      const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),nodes=[];let node;
      while((node=walker.nextNode()))if(node.textContent)nodes.push(node);
      const blocks=[...body.children];
      const packets=[];let seed=row.textContent.length%97+11;
      const random=()=>(seed=(seed*16807)%2147483647)/2147483647;
      for(const text of nodes){
        const block=blocks.find(b=>b.contains(text)),inCode=!!text.parentElement?.closest('pre');
        const words=text.textContent.match(/\s*\S+\s*|\s+/gu)||[text.textContent];
        for(let i=0;i<words.length;){const size=inCode?2+Math.floor(random()*5):1+Math.floor(random()*3);packets.push({text,block,value:words.slice(i,i+size).join('')});i+=size;}
        text.textContent='';
      }
      if(!packets.length)return;
      blocks.forEach(b=>b.classList.add('is-awaiting'));
      row.classList.add('is-revealing');emblem?.classList.add('is-streaming');
      // About 38 ms per packet on average, compressed so long replies stay under ~3.2 s.
      const budget=Math.min(3200,Math.max(450,packets.length*38)),unit=budget/packets.length;
      let index=0,clock=0;
      const schedule=packets.map(()=>{clock+=unit*(.45+random()*1.1)+(random()<.06?unit*3:0);return clock;});
      const began=performance.now();
      function frame(now){
        if(!row.isConnected)return;
        const elapsed=now-began;
        while(index<packets.length&&schedule[index]<=elapsed){
          const packet=packets[index++];for(let k=0;k<=blocks.indexOf(packet.block);k++)blocks[k].classList.remove('is-awaiting');
          const span=document.createElement('span');span.className='nabra-packet';span.textContent=packet.value;
          packet.text.parentNode?.insertBefore(span,packet.text);
        }
        if(log.scrollHeight-log.scrollTop-log.clientHeight<160)log.scrollTop=log.scrollHeight;
        if(index<packets.length){requestAnimationFrame(frame);return;}
        // Restore plain text nodes so copy, selection and screen readers see normal content.
        setTimeout(()=>{
          if(!row.isConnected)return;
          row.querySelectorAll('.nabra-packet').forEach(span=>span.replaceWith(...span.childNodes));
          body.normalize();blocks.forEach(b=>b.classList.remove('is-awaiting'));row.classList.remove('is-revealing');settleEmblem(emblem);
        },260);
      }
      requestAnimationFrame(frame);
    }

    // User prompt actions: copy, and edit-in-place that resends from that point.
    function decorateUserMessage(message,text){
      message.dataset.prompt=text;
      const content=document.createElement('div');content.className='recitation-assistant-user-text';content.textContent=text;
      const actions=document.createElement('div');actions.className='recitation-assistant-message-actions';
      actions.append(replyIconButton('recitation-assistant-icon-button',replyIcons.copy,'copyMessage',event=>copyText(event.currentTarget,message.dataset.prompt)),
        replyIconButton('recitation-assistant-icon-button',replyIcons.edit,'editPrompt',()=>startPromptEdit(message)));
      message.replaceChildren(content,actions);
    }
    function startPromptEdit(message){
      if(message.classList.contains('is-editing'))return;
      message.classList.add('is-editing');
      const area=document.createElement('textarea');area.dir='auto';area.maxLength=2000;area.value=message.dataset.prompt;area.rows=Math.min(8,area.value.split('\n').length+1);
      area.setAttribute('aria-label',assistantText('editPrompt'));
      const bar=document.createElement('div');bar.className='recitation-assistant-edit-actions';
      const cancel=()=>{message.classList.remove('is-editing');decorateUserMessage(message,message.dataset.prompt);};
      const submit=()=>{const text=area.value.trim();if(text)resendEditedPrompt(message,text);};
      bar.append(replyIconButton('recitation-assistant-icon-button',replyIcons.cancel,'cancelEdit',cancel),replyIconButton('recitation-assistant-icon-button is-primary',replyIcons.send,'resendEdit',submit));
      area.addEventListener('keydown',event=>{
        if(event.key==='Escape'){event.preventDefault();cancel();}
        else if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();submit();}
      });
      message.replaceChildren(area,bar);area.focus();area.setSelectionRange(area.value.length,area.value.length);
    }
    function resendEditedPrompt(message,text){
      const original=message.dataset.prompt;
      if(assistantBusy){cancelAssistantRequest(false);setAssistantGenerating(false);}
      // Forget the edited turn and everything after it, for this Wird session only.
      const index=Number(message.dataset.historyIndex);
      if(message.dataset.historySession===String(assistantHistorySessionId)&&Number.isInteger(index))assistantHistory=assistantHistory.slice(0,Math.max(0,index));
      if(typeof recordEvent==='function')recordEvent('prompt_edited',{original,edited:text,historyMessagesKept:assistantHistory.length});
      let next=message;while(next){const following=next.nextElementSibling;next.remove();next=following;}
      const draft=assistantInput.value;
      assistantInput.value=text;assistant.querySelector('form').requestSubmit();
      assistantInput.value=draft;assistantInput.dispatchEvent(new Event('input',{bubbles:true}));
    }

    // Prayer times inside the Nabra chat, without language generation: engine data -> a one-line templated
    // reply plus a card in the same chat message. Nothing here is sent to a model. The countdown is recomputed
    // from absolute engine times every second; the app's own prayer section is not touched.
    const prayerPhrases={
      ar:{title:'مواقيت الصلاة',next:'الصلاة القادمة',inDuration:'{prayer} بعد {duration}',asOf:'حسب الساعة {time}',now:'حان الآن وقت {prayer}',passed:'انتهى العدّ؛ حدّث لعرض الصلاة التالية.',tomorrow:'غدًا',refresh:'تحديث المواقيت',zone:'المنطقة الزمنية',source:'محرك المواقيت في محراب',failed:'تعذر قراءة المواقيت من محرك محراب.',left:'متبقٍ'},
      en:{title:'Prayer times',next:'Next prayer',inDuration:'{prayer} in {duration}',asOf:'as of {time}',now:'It is now time for {prayer}',passed:'Countdown finished; refresh for the next prayer.',tomorrow:'Tomorrow',refresh:'Refresh times',zone:'Time zone',source:'Mihrab prayer engine',failed:'Could not read prayer times from Mihrab’s engine.',left:'remaining'},
      fr:{title:'Horaires de prière',next:'Prochaine prière',inDuration:'{prayer} dans {duration}',asOf:'à {time}',now:'C’est l’heure de {prayer}',passed:'Compte à rebours terminé ; actualisez pour la prière suivante.',tomorrow:'Demain',refresh:'Actualiser les horaires',zone:'Fuseau horaire',source:'Moteur d’horaires de Mihrab',failed:'Impossible de lire les horaires depuis le moteur de Mihrab.',left:'restant'},
      tr:{title:'Namaz vakitleri',next:'Sonraki namaz',inDuration:'{prayer} vaktine {duration} kaldı',asOf:'saat {time} itibarıyla',now:'{prayer} vakti girdi',passed:'Geri sayım bitti; sonraki namaz için yenileyin.',tomorrow:'Yarın',refresh:'Vakitleri yenile',zone:'Saat dilimi',source:'Mihrab vakit motoru',failed:'Vakitler Mihrab motorundan okunamadı.',left:'kaldı'},
      ur:{title:'نماز کے اوقات',next:'اگلی نماز',inDuration:'{prayer} میں {duration} باقی',asOf:'{time} کے مطابق',now:'{prayer} کا وقت ہو گیا',passed:'الٹی گنتی ختم؛ اگلی نماز کے لیے تازہ کریں۔',tomorrow:'کل',refresh:'اوقات تازہ کریں',zone:'ٹائم زون',source:'محراب اوقات انجن',failed:'محراب کے انجن سے اوقات نہیں پڑھے جا سکے۔',left:'باقی'},
      bn:{title:'নামাজের সময়সূচি',next:'পরবর্তী নামাজ',inDuration:'{prayer} {duration} পরে',asOf:'{time} অনুযায়ী',now:'এখন {prayer}-এর সময়',passed:'গণনা শেষ; পরবর্তী নামাজের জন্য হালনাগাদ করুন।',tomorrow:'আগামীকাল',refresh:'সময় হালনাগাদ করুন',zone:'সময় অঞ্চল',source:'মিহরাব সময় ইঞ্জিন',failed:'মিহরাবের ইঞ্জিন থেকে সময় পড়া যায়নি।',left:'বাকি'},
      id:{title:'Jadwal salat',next:'Salat berikutnya',inDuration:'{prayer} dalam {duration}',asOf:'per pukul {time}',now:'Sekarang waktu {prayer}',passed:'Hitung mundur selesai; perbarui untuk salat berikutnya.',tomorrow:'Besok',refresh:'Perbarui jadwal',zone:'Zona waktu',source:'Mesin jadwal Mihrab',failed:'Jadwal tidak dapat dibaca dari mesin Mihrab.',left:'tersisa'}
    };
    const prayerIntent=[
      ['ar',/(مواقيت|أوقات|اوقات|موعد|وقت|متى|كم\s+(?:بقي|تبقى|باقي)|المتبقي)[^\n]{0,30}(الصلاة|صلاة|الفجر|الظهر|العصر|المغرب|العشاء|الجمعة|الأذان|الاذان)|(?:الصلاة|صلاة)\s+(?:القادمة|التالية|الجاية)/u],
      ['ur',/نماز[^\n]{0,12}(اوقات|وقت|ٹائم)|اگلی\s+نماز|اذان[^\n]{0,10}وقت/u],
      ['bn',/নামা[জয]ের\s+সময়|(পরবর্তী|পরের)\s+নামা[জয]|আজানের\s+সময়/u],
      ['fr',/heures?\s+de(?:s)?\s+(?:la\s+)?pri[eè]res?|horaires?\s+de(?:s)?\s+pri[eè]res?|prochaine\s+pri[eè]re|quand\s+est\s+(?:le\s+|la\s+)?(?:fajr|dhohr|dhuhr|asr|maghrib|icha|isha)/iu],
      ['tr',/namaz\s+vakit|ezan\s+vakt|(?:bir\s+)?sonraki\s+namaz|namaza\s+(?:ne\s+kadar|kaç)/iu],
      ['id',/jadwal\s+(?:sholat|salat|shalat)|waktu\s+(?:sholat|salat|shalat)|(?:sholat|salat|shalat)\s+berikutnya/iu],
      ['en',/\bprayer\s+times?\b|\bnext\s+prayer\b|\b(?:when|what\s+time)\b[^\n]{0,25}\b(?:fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah|adhan|azan)\b|\btime\s+(?:left|remaining)\s+(?:until|to|before)\b/iu]
    ];
    function prayerQuestionLanguage(text){
      // Code requests that merely mention a prayer (e.g. "repeat after maghrib") stay on the code path.
      if(/\b(repeat|pause|speed|surah|ayah|page|rub|hizb|juz)\b|كرر|تكرار|```/iu.test(text))return null;
      for(const [lang,pattern] of prayerIntent)if(pattern.test(text))return lang;
      return null;
    }
    function prayerPhrase(lang,key,values={}){
      const table=prayerPhrases[lang]||prayerPhrases[document.documentElement.lang]||prayerPhrases.en;
      return table[key].replace(/\{(\w+)\}/g,(m,name)=>values[name]??m);
    }
    function prayerName(id,friday,lang){
      const key=id==='dhuhr'&&friday?'friday':id;
      const fallback={fajr:['الفجر','Fajr'],sunrise:['الشروق','Sunrise'],dhuhr:['الظهر','Dhuhr'],asr:['العصر','Asr'],maghrib:['المغرب','Maghrib'],isha:['العشاء','Isha'],friday:['صلاة الجمعة','Jumu’ah']}[key]||[id,id];
      // Interface catalog names (7 languages) when the reply language is the interface language.
      if(lang===(document.documentElement.lang||'ar')&&window.mihrabLocale?.has('prayer.'+key))return window.mihrabLocale.t('prayer.'+key);
      return lang==='ar'?fallback[0]:fallback[1];
    }
    function formatClock(date,lang,timeZone){
      const options={hour:'2-digit',minute:'2-digit',hourCycle:'h23',numberingSystem:'latn'};
      try{return new Intl.DateTimeFormat(lang,{...options,timeZone}).format(date);}catch{return new Intl.DateTimeFormat(lang,options).format(date);}
    }
    // Arabic after «بعد» needs the genitive dual and correct plural/tamyiz forms, which Intl does not provide.
    function arabicCount(n,one,two,few,many){return n===1?one:n===2?two:n<=10?n+' '+few:n+' '+many;}
    function formatDuration(ms,lang){
      const total=Math.max(1,Math.ceil(ms/60000)),hours=Math.floor(total/60),minutes=total%60;
      if(lang==='ar'){
        const parts=[hours?arabicCount(hours,'ساعة','ساعتين','ساعات','ساعة'):null,minutes?arabicCount(minutes,'دقيقة','دقيقتين','دقائق','دقيقة'):null].filter(Boolean);
        return parts.join(' و');
      }
      try{if(typeof Intl.DurationFormat==='function')return new Intl.DurationFormat(lang,{style:'long',numberingSystem:'latn'}).format(hours?{hours,minutes}:{minutes});}catch{}
      const unit=(value,name)=>new Intl.NumberFormat(lang,{style:'unit',unit:name,unitDisplay:'long'}).format(value);
      const parts=[hours?unit(hours,'hour'):null,minutes?unit(minutes,'minute'):null].filter(Boolean);
      try{return new Intl.ListFormat(lang,{style:'long',type:'conjunction'}).format(parts);}catch{return parts.join(' ');}
    }
    const countdownText=ms=>{const s=Math.max(0,Math.floor(ms/1000)),pad=n=>String(n).padStart(2,'0');return pad(Math.floor(s/3600))+':'+pad(Math.floor(s%3600/60))+':'+pad(s%60);};
    const prayerIcons={
      fajr:'<path d="M3 18h18M6 14a6 6 0 0 1 12 0M12 4v3M4.9 8.9l1.4 1.4M19.1 8.9l-1.4 1.4"/>',
      sunrise:'<path d="M3 18h18M7 14a5 5 0 0 1 10 0M12 5v3m-3 0 3-3 3 3"/>',
      dhuhr:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
      asr:'<circle cx="10" cy="11" r="4"/><path d="M10 3v2M3 11h2M5 6l1.4 1.4M14 15c2 0 4 1 5 3H6"/>',
      maghrib:'<path d="M3 17h18M7 17a5 5 0 0 1 10 0M12 7v3m-3 0 3 3 3-3"/>',
      isha:'<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>'
    };
    function buildPrayerCard(data,lang){
      const card=document.createElement('section');card.className='nabra-prayer-card';card.dir=['ar','ur'].includes(lang)?'rtl':'ltr';card.lang=lang;
      const zone=data.location?.effectiveTimeZone||data.location?.timeZone||undefined;
      const toDate=value=>value instanceof Date?value:new Date(value);
      const prayers=(data.prayers||[]).filter(p=>p&&p.time).map(p=>({...p,date:toDate(p.time)})).filter(p=>Number.isFinite(p.date.getTime()));
      const next=data.nextPrayer?.time?{...data.nextPrayer,date:toDate(data.nextPrayer.time)}:null;
      const previous=data.previousPrayer?.time?toDate(data.previousPrayer.time):null;
      const sameAsNext=p=>next&&p.id===next.id&&Math.abs(p.date-next.date)<60000;
      const head=document.createElement('header');
      const title=document.createElement('strong');title.textContent=prayerPhrase(lang,'title');
      const place=document.createElement('span');place.className='nabra-prayer-place';place.textContent=[data.location?.city,zone].filter(Boolean).join(' · ');place.title=prayerPhrase(lang,'zone');
      head.append(title,place);card.append(head);
      if(next&&Number.isFinite(next.date.getTime())){
        const hero=document.createElement('div');hero.className='nabra-prayer-hero';
        const ring=document.createElementNS('http://www.w3.org/2000/svg','svg');ring.setAttribute('viewBox','0 0 120 120');ring.setAttribute('class','nabra-prayer-ring');ring.setAttribute('aria-hidden','true');
        ring.innerHTML='<circle class="track" cx="60" cy="60" r="52"/><circle class="value" cx="60" cy="60" r="52" pathLength="1"/>';
        const dial=document.createElement('div');dial.className='nabra-prayer-dial';
        const clock=document.createElement('span');clock.className='nabra-prayer-countdown';clock.dir='ltr';clock.setAttribute('role','timer');
        const leftLabel=document.createElement('small');leftLabel.textContent=prayerPhrase(lang,'left');
        dial.append(ring,clock,leftLabel);
        const info=document.createElement('div');info.className='nabra-prayer-info';
        const label=document.createElement('span');label.className='nabra-prayer-label';label.textContent=prayerPhrase(lang,'next');
        const name=document.createElement('span');name.className='nabra-prayer-name';name.textContent=prayerName(next.id,data.isFriday,lang);
        const at=document.createElement('span');at.className='nabra-prayer-at';
        const time=document.createElement('time');time.dir='ltr';time.dateTime=next.date.toISOString();time.textContent=formatClock(next.date,lang,zone);at.append(time);
        if(!prayers.some(sameAsNext)){const tag=document.createElement('em');tag.textContent=prayerPhrase(lang,'tomorrow');at.append(tag);}
        const phrase=document.createElement('p');phrase.className='nabra-prayer-phrase';
        info.append(label,name,at,phrase);hero.append(dial,info);card.append(hero);
        let lastMinute=-1,attached=false;
        const tick=()=>{
          // The card is built before insertion: only a card that was shown and then removed stops its timer.
          if(!card.isConnected){if(attached)clearInterval(timer);return;}
          attached=true;
          const left=next.date.getTime()-Date.now();
          if(left<=0){
            clearInterval(timer);clock.textContent=countdownText(0);card.classList.add('is-due');ring.style.setProperty('--progress','1');
            phrase.textContent=prayerPhrase(lang,'now',{prayer:prayerName(next.id,data.isFriday,lang)})+'. '+prayerPhrase(lang,'passed');return;
          }
          clock.textContent=countdownText(left);
          const minute=Math.ceil(left/60000);
          if(minute!==lastMinute){lastMinute=minute;phrase.textContent=prayerPhrase(lang,'inDuration',{prayer:prayerName(next.id,data.isFriday,lang),duration:formatDuration(left,lang)});}
          if(previous&&next.date>previous)ring.style.setProperty('--progress',String(Math.min(1,Math.max(0,1-left/(next.date-previous)))));
        };
        const timer=setInterval(tick,1000);tick();
      }
      const list=document.createElement('ol');list.className='nabra-prayer-list';
      for(const p of prayers){
        const li=document.createElement('li');li.dataset.prayer=p.id;
        if(sameAsNext(p))li.classList.add('is-next');else if(p.date.getTime()<=Date.now())li.classList.add('is-past');
        if(p.id==='sunrise')li.classList.add('is-sunrise');
        const icon=document.createElement('span');icon.className='nabra-prayer-icon';icon.innerHTML=svg(prayerIcons[p.id]||prayerIcons.dhuhr);
        const n=document.createElement('span');n.className='nabra-prayer-cell-name';n.textContent=prayerName(p.id,data.isFriday,lang);
        const t=document.createElement('time');t.dir='ltr';t.dateTime=p.date.toISOString();t.textContent=formatClock(p.date,lang,zone);
        li.append(icon,n,t);list.append(li);
      }
      card.append(list);
      const foot=document.createElement('footer');
      const source=document.createElement('small');source.textContent=prayerPhrase(lang,'source')+' · '+prayerPhrase(lang,'asOf',{time:formatClock(new Date(),lang,zone)});
      const refresh=replyIconButton('recitation-assistant-icon-button',svg('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>'),'copied',async()=>{
        refresh.disabled=true;
        try{const fresh=await window.mihrabApi.getPrayerTimes();if(!Array.isArray(fresh?.prayers))throw Error();card.replaceWith(buildPrayerCard(fresh,lang));}
        catch{source.textContent=prayerPhrase(lang,'failed');refresh.disabled=false;}
      });
      refresh.title=prayerPhrase(lang,'refresh');refresh.setAttribute('aria-label',refresh.title);
      foot.append(source,refresh);card.append(foot);
      return card;
    }
    function prayerSummary(data,lang,now=Date.now()){
      const next=data.nextPrayer?.time?new Date(data.nextPrayer.time):null;
      if(!next||!(next.getTime()>now))return prayerPhrase(lang,'title');
      const zone=data.location?.effectiveTimeZone||data.location?.timeZone||undefined;
      return '**'+prayerPhrase(lang,'inDuration',{prayer:prayerName(data.nextPrayer.id,data.isFriday,lang),duration:formatDuration(next-now,lang)})+'** ('+formatClock(next,lang,zone)+')';
    }
    // ---- Quick actions (welcome screen). Fixed replies and the plan engine; none of them calls the language model. ----
    const quickText={
      ar:{another:'اقترح خطة أخرى',memorize:'اقترح خطة حفظ لوردي',review:'اقترح خطة مراجعة لوردي',prayer:'مواقيت الصلاة اليوم',capabilities:'ماذا يستطيع نبرة أن يفعل؟',
        variant:'اضغط مرة أخرى لخطة بتوزيع مختلف.',
        capabilitiesReply:'أنا **نبرة**، مساعدك في الحفظ والمراجعة داخل محراب. أستطيع:\n\n- **كتابة أوامر التكرار** لوردك من وصفك: الآيات والصفحات والسور، كل آية على حدة أو كمقطع، الوقفات، السرعة، وبداية التلاوة ونهايتها. كل كود أقترحه يمر على المحلل قبل عرضه.\n- **اقتراح خطة حفظ أو مراجعة** لوردك الحالي، قابلة للتعديل قبل تطبيقها.\n- **عرض مواقيت الصلاة** والوقت المتبقي للصلاة القادمة.\n- **شرح قواعد لغة التكرار**: each وall وrelative وclip وuse global.\n- **الإجابة عن ميزات محراب** وطريقة استخدامها.\n\nلا أطبّق أي شيء على المحرر دون ضغطك على زر التطبيق.'},
      en:{another:'Suggest another plan',memorize:'Suggest a memorization plan',review:'Suggest a review plan',prayer:'Today’s prayer times',capabilities:'What can Nabra do?',
        variant:'Tap again for a differently balanced plan.',
        capabilitiesReply:'I am **Nabra**, your memorization and revision assistant in Mihrab. I can:\n\n- **Write repeat rules** for your Wird from a description: ayahs, pages and surahs, each ayah separately or as one passage, pauses, speed, and where playback starts and ends. Every code I propose passes the parser first.\n- **Suggest a memorization or review plan** for your current Wird, editable before you apply it.\n- **Show prayer times** and the time left to the next prayer.\n- **Explain the repeat language**: each, all, relative, clip and use global.\n- **Answer questions about Mihrab** features and how to use them.\n\nNothing is applied to the editor until you press apply.'},
      fr:{another:'Proposer un autre plan',memorize:'Proposer un plan de mémorisation',review:'Proposer un plan de révision',prayer:'Horaires de prière du jour',capabilities:'Que peut faire Nabra ?',
        variant:'Appuyez à nouveau pour un plan réparti autrement.',
        capabilitiesReply:'Je suis **Nabra**, votre assistant de mémorisation et de révision dans Mihrab. Je peux :\n\n- **Écrire les règles de répétition** de votre wird à partir d’une description : versets, pages et sourates, chaque verset séparément ou en un seul passage, pauses, vitesse, début et fin de la lecture. Chaque code proposé passe d’abord par l’analyseur.\n- **Proposer un plan de mémorisation ou de révision** pour votre wird actuel, modifiable avant application.\n- **Afficher les horaires de prière** et le temps restant avant la prochaine.\n- **Expliquer le langage de répétition** : each, all, relative, clip et use global.\n- **Répondre sur les fonctions de Mihrab** et leur utilisation.\n\nRien n’est appliqué à l’éditeur sans votre confirmation.'},
      tr:{another:'Başka bir plan öner',memorize:'Ezber planı öner',review:'Tekrar planı öner',prayer:'Bugünün namaz vakitleri',capabilities:'Nabra neler yapabilir?',
        variant:'Farklı dağılımlı bir plan için tekrar dokunun.',
        capabilitiesReply:'Ben **Nabra**, Mihrab’daki ezber ve tekrar asistanınım. Şunları yapabilirim:\n\n- Anlattığınıza göre virdiniz için **tekrar komutları yazmak**: ayetler, sayfalar ve sureler, her ayet ayrı ya da tek parça, duraklamalar, hız, okumanın başlangıcı ve sonu. Önerdiğim her kod önce ayrıştırıcıdan geçer.\n- Mevcut virdiniz için uygulamadan önce düzenlenebilir **ezber veya tekrar planı önermek**.\n- **Namaz vakitlerini** ve sonraki namaza kalan süreyi göstermek.\n- **Tekrar dilini açıklamak**: each, all, relative, clip ve use global.\n- Mihrab’ın **özellikleri ve kullanımı** hakkındaki soruları yanıtlamak.\n\nSiz uygula düğmesine basmadan düzenleyiciye hiçbir şey uygulanmaz.'},
      ur:{another:'دوسرا منصوبہ تجویز کریں',memorize:'حفظ کا منصوبہ تجویز کریں',review:'دہرائی کا منصوبہ تجویز کریں',prayer:'آج کے نماز کے اوقات',capabilities:'نبرہ کیا کر سکتا ہے؟',
        variant:'مختلف ترتیب والے منصوبے کے لیے دوبارہ دبائیں۔',
        capabilitiesReply:'میں **نبرہ** ہوں، محراب میں حفظ اور دہرائی کا آپ کا معاون۔ میں یہ کر سکتا ہوں:\n\n- آپ کی وضاحت سے ورد کے لیے **تکرار کے احکام لکھنا**: آیات، صفحات اور سورتیں، ہر آیت الگ یا ایک حصے کے طور پر، وقفے، رفتار، اور تلاوت کا آغاز و اختتام۔ ہر تجویز کردہ کوڈ پہلے تجزیہ کار سے گزرتا ہے۔\n- موجودہ ورد کے لیے قابلِ ترمیم **حفظ یا دہرائی کا منصوبہ** تجویز کرنا۔\n- **نماز کے اوقات** اور اگلی نماز تک باقی وقت دکھانا۔\n- **تکرار کی زبان سمجھانا**: each، all، relative، clip اور use global۔\n- محراب کی **خصوصیات اور ان کے استعمال** کے بارے میں جواب دینا۔\n\nآپ کے لاگو کرنے کا بٹن دبانے تک ایڈیٹر میں کچھ نہیں بدلتا۔'},
      bn:{another:'আরেকটি পরিকল্পনা দাও',memorize:'মুখস্থের পরিকল্পনা দাও',review:'রিভিশনের পরিকল্পনা দাও',prayer:'আজকের নামাজের সময়',capabilities:'নাবরা কী করতে পারে?',
        variant:'ভিন্নভাবে সাজানো পরিকল্পনার জন্য আবার চাপুন।',
        capabilitiesReply:'আমি **নাবরা**, মিহরাবে আপনার মুখস্থ ও রিভিশনের সহকারী। আমি পারি:\n\n- আপনার বর্ণনা থেকে উইরদের জন্য **পুনরাবৃত্তির নির্দেশ লিখতে**: আয়াত, পৃষ্ঠা ও সূরা, প্রতিটি আয়াত আলাদা বা একসাথে, বিরতি, গতি, এবং তিলাওয়াতের শুরু ও শেষ। প্রতিটি প্রস্তাবিত কোড আগে পার্সার দিয়ে যাচাই হয়।\n- বর্তমান উইরদের জন্য সম্পাদনাযোগ্য **মুখস্থ বা রিভিশনের পরিকল্পনা** প্রস্তাব করতে।\n- **নামাজের সময়** ও পরের নামাজ পর্যন্ত বাকি সময় দেখাতে।\n- **পুনরাবৃত্তির ভাষা ব্যাখ্যা করতে**: each, all, relative, clip ও use global।\n- মিহরাবের **বৈশিষ্ট্য ও ব্যবহার** নিয়ে উত্তর দিতে।\n\nআপনি প্রয়োগ বোতাম না চাপা পর্যন্ত এডিটরে কিছুই বদলায় না।'},
      id:{another:'Sarankan rencana lain',memorize:'Sarankan rencana hafalan',review:'Sarankan rencana murojaah',prayer:'Jadwal salat hari ini',capabilities:'Apa yang bisa dilakukan Nabra?',
        variant:'Ketuk lagi untuk rencana dengan susunan berbeda.',
        capabilitiesReply:'Saya **Nabra**, asisten hafalan dan murojaah di Mihrab. Saya bisa:\n\n- **Menulis perintah pengulangan** untuk wirid Anda dari deskripsi: ayat, halaman dan surah, tiap ayat terpisah atau satu bagian, jeda, kecepatan, serta awal dan akhir bacaan. Setiap kode yang saya usulkan diperiksa parser terlebih dahulu.\n- **Menyarankan rencana hafalan atau murojaah** untuk wirid saat ini, bisa diubah sebelum diterapkan.\n- **Menampilkan jadwal salat** dan sisa waktu menuju salat berikutnya.\n- **Menjelaskan bahasa pengulangan**: each, all, relative, clip dan use global.\n- **Menjawab pertanyaan tentang fitur Mihrab** dan cara menggunakannya.\n\nTidak ada yang diterapkan ke editor sebelum Anda menekan tombol terapkan.'}
    };
    const quickLang=()=>{const l=(document.documentElement.lang||'ar').split('-')[0];return quickText[l]?l:'en';};
    const quickIcons={
      memorize:'<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H18v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H18v-3"/><path d="M9 7.5h5M9 11h3"/>',
      review:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/><path d="M12 8v4l2.5 1.5"/>',
      prayer:'<path d="M12 3v2M5.6 5.6 7 7M3 12h2M19 12h2M17 7l1.4-1.4"/><path d="M7 16a5 5 0 0 1 10 0"/><path d="M3 20h18"/>',
      capabilities:'<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.4"/><path d="M12 17h.01"/>'
    };
    let pendingQuickAction=null;
    function renderQuickActions(){
      const box=assistant.querySelector('.nabra-quick-actions');if(!box)return;
      const t=quickText[quickLang()],prayerAvailable=typeof window.mihrabApi?.getPrayerTimes==='function';
      box.replaceChildren(...['memorize','review','prayer','capabilities'].filter(k=>k!=='prayer'||prayerAvailable).map(action=>{
        const button=document.createElement('button');button.type='button';button.className='nabra-quick-action';button.dataset.action=action;button.dir='auto';
        button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+quickIcons[action]+'</svg><span></span>';
        button.querySelector('span').textContent=t[action];
        button.addEventListener('click',()=>{
          if(assistantBusy)return;
          pendingQuickAction=action;assistantInput.value=t[action];
          assistant.querySelector('form').requestSubmit();
        });
        return button;
      }));
    }
    // A different valid plan on every request: same mode, varied intensity, repeats, automatic, pauses and speed.
    const pickOne=list=>list[Math.floor(Math.random()*list.length)];
    function variedPlanArgs(mode){
      const intensity=pickOne(['light','balanced','focused']);
      if(mode==='memorization'){
        const automatic=Math.random()<.5;
        return {mode,intensity,automatic,ayahRepeats:pickOne(automatic?[4,5,6,7]:[3,4,5,6]),pauseReplySeconds:pickOne([0,1,2,3]),pauseBetweenSeconds:pickOne([0,0,1,2]),speed:pickOne([.8,.85,.9,1])};
      }
      const byPage=Math.random()<.4;
      return {mode,intensity,automatic:false,ayahRepeats:pickOne([1,1,2,2,3]),...(byPage?{pageRepeats:pickOne([2,3])}:{}),pauseReplySeconds:pickOne([0,1]),pauseBetweenSeconds:pickOne([0,0,1]),speed:pickOne([1,1.1,1.15,1.25])};
    }
    // Plan wording (7 languages), built from the settings the plan tool actually used: nothing is promised that the code does not do.
    const planWords={
      ar:{memorization:'خطة حفظ',review:'خطة مراجعة',light:'خفيفة',balanced:'متوازنة',focused:'مكثفة',intro:'أقترح {kind} {intensity} لوردك الحالي:',
        times:n=>n===1?'مرة واحدة':n===2?'مرتين':n+(window.mihrabLocale?.fragment(' مرات') ?? ' مرات'),secs:n=>n===1?'ثانية واحدة':n===2?'ثانيتين':n<=10?n+(window.mihrabLocale?.fragment(' ثوانٍ') ?? ' ثوانٍ'):n+(window.mihrabLocale?.fragment(' ثانية') ?? ' ثانية'),
        auto:'تكرار تلقائي بحسب طول الآية: أطول آية تُكرر {times}، والأقصر منها أقل بنسبة طولها (مرة واحدة على الأقل).',each:'تتكرر كل آية {times} قبل الانتقال إلى التي تليها.',once:'تُقرأ كل آية مرة واحدة.',
        page:'تُعاد كل صفحة كاملة {times}.',reply:'وقفة {secs} بين تكرارات الآية نفسها.',between:'وقفة {secs} عند الانتقال إلى الآية التالية.',
        speed:'سرعة التلاوة {x}',slow:'أبطأ قليلًا لتثبيت الحفظ',fast:'أسرع قليلًا للمراجعة',normal:'السرعة العادية',
        ask:'هل أكتب كود هذه الخطة؟ ويمكنك طلب خطة أخرى.',write:'اكتب كود الخطة'},
      en:{memorization:'memorization plan',review:'review plan',light:'light',balanced:'balanced',focused:'focused',intro:'I suggest a {intensity} {kind} for your current Wird:',
        times:n=>n===1?'once':n===2?'twice':n+' times',secs:n=>n===1?'1 second':n+' seconds',
        auto:'Automatic repeat by ayah length: the longest ayah repeats {times}, shorter ones proportionally fewer (at least once).',each:'Each ayah repeats {times} before moving to the next.',once:'Each ayah is read once.',
        page:'Each full page is played {times}.',reply:'A {secs} pause between repetitions of the same ayah.',between:'A {secs} pause before moving to the next ayah.',
        speed:'Speed {x}',slow:'a little slower to settle memorization',fast:'a little faster for review',normal:'normal speed',
        ask:'Shall I write the code for this plan? You can also ask for another plan.',write:'Write the plan’s code'},
      fr:{memorization:'plan de mémorisation',review:'plan de révision',light:'léger',balanced:'équilibré',focused:'intensif',intro:'Je propose un {kind} {intensity} pour votre wird actuel :',
        times:n=>n===1?'une fois':n+' fois',secs:n=>n===1?'1 seconde':n+' secondes',
        auto:'Répétition automatique selon la longueur : le plus long verset est répété {times}, les plus courts proportionnellement moins (au moins une fois).',each:'Chaque verset est répété {times} avant de passer au suivant.',once:'Chaque verset est lu une fois.',
        page:'Chaque page entière est lue {times}.',reply:'Une pause de {secs} entre les répétitions d’un même verset.',between:'Une pause de {secs} avant de passer au verset suivant.',
        speed:'Vitesse {x}',slow:'un peu plus lente pour bien mémoriser',fast:'un peu plus rapide pour réviser',normal:'vitesse normale',
        ask:'Dois-je écrire le code de ce plan ? Vous pouvez aussi demander un autre plan.',write:'Écrire le code du plan'},
      tr:{memorization:'ezber planı',review:'tekrar planı',light:'hafif',balanced:'dengeli',focused:'yoğun',intro:'Mevcut virdiniz için {intensity} bir {kind} öneriyorum:',
        times:n=>n+' kez',secs:n=>n+' saniye',
        auto:'Uzunluğa göre otomatik tekrar: en uzun ayet {times}, daha kısa ayetler oranla daha az (en az bir kez) tekrarlanır.',each:'Her ayet bir sonrakine geçmeden önce {times} tekrarlanır.',once:'Her ayet bir kez okunur.',
        page:'Her sayfanın tamamı {times} okunur.',reply:'Aynı ayetin tekrarları arasında {secs} duraklama.',between:'Sonraki ayete geçmeden önce {secs} duraklama.',
        speed:'Hız {x}',slow:'ezberi oturtmak için biraz daha yavaş',fast:'tekrar için biraz daha hızlı',normal:'normal hız',
        ask:'Bu planın kodunu yazayım mı? Başka bir plan da isteyebilirsiniz.',write:'Planın kodunu yaz'},
      ur:{memorization:'حفظ کا منصوبہ',review:'دہرائی کا منصوبہ',light:'ہلکا',balanced:'متوازن',focused:'گہرا',intro:'آپ کے موجودہ ورد کے لیے {intensity} {kind} تجویز ہے:',
        times:n=>n===1?'ایک بار':n+(window.mihrabLocale?.fragment(' بار') ?? ' بار'),secs:n=>n+(window.mihrabLocale?.fragment(' سیکنڈ') ?? ' سیکنڈ'),
        auto:'لمبائی کے مطابق خودکار تکرار: سب سے لمبی آیت {times}، چھوٹی آیات تناسب سے کم (کم از کم ایک بار)۔',each:'ہر آیت اگلی پر جانے سے پہلے {times} دہرائی جائے گی۔',once:'ہر آیت ایک بار پڑھی جائے گی۔',
        page:'ہر پورا صفحہ {times} پڑھا جائے گا۔',reply:'ایک ہی آیت کی تکرار کے درمیان {secs} کا وقفہ۔',between:'اگلی آیت پر جانے سے پہلے {secs} کا وقفہ۔',
        speed:'رفتار {x}',slow:'حفظ پختہ کرنے کے لیے قدرے آہستہ',fast:'دہرائی کے لیے قدرے تیز',normal:'عام رفتار',
        ask:'کیا میں اس منصوبے کا کوڈ لکھ دوں؟ آپ دوسرا منصوبہ بھی مانگ سکتے ہیں۔',write:'منصوبے کا کوڈ لکھیں'},
      bn:{memorization:'মুখস্থের পরিকল্পনা',review:'রিভিশনের পরিকল্পনা',light:'হালকা',balanced:'ভারসাম্যপূর্ণ',focused:'নিবিড়',intro:'আপনার বর্তমান উইরদের জন্য একটি {intensity} {kind} প্রস্তাব করছি:',
        times:n=>n+' বার',secs:n=>n+' সেকেন্ড',
        auto:'দৈর্ঘ্য অনুযায়ী স্বয়ংক্রিয় পুনরাবৃত্তি: সবচেয়ে দীর্ঘ আয়াত {times}, ছোট আয়াত অনুপাতে কম (অন্তত একবার)।',each:'পরের আয়াতে যাওয়ার আগে প্রতিটি আয়াত {times} পুনরাবৃত্তি হবে।',once:'প্রতিটি আয়াত একবার পড়া হবে।',
        page:'প্রতিটি পূর্ণ পৃষ্ঠা {times} পড়া হবে।',reply:'একই আয়াতের পুনরাবৃত্তির মাঝে {secs} বিরতি।',between:'পরের আয়াতে যাওয়ার আগে {secs} বিরতি।',
        speed:'গতি {x}',slow:'মুখস্থ পাকা করতে একটু ধীর',fast:'রিভিশনের জন্য একটু দ্রুত',normal:'স্বাভাবিক গতি',
        ask:'এই পরিকল্পনার কোড লিখে দেব? চাইলে অন্য পরিকল্পনাও চাইতে পারেন।',write:'পরিকল্পনার কোড লেখো'},
      id:{memorization:'rencana hafalan',review:'rencana murojaah',light:'ringan',balanced:'seimbang',focused:'intensif',intro:'Saya sarankan {kind} yang {intensity} untuk wirid Anda saat ini:',
        times:n=>n+' kali',secs:n=>n+' detik',
        auto:'Pengulangan otomatis sesuai panjang ayat: ayat terpanjang diulang {times}, ayat yang lebih pendek lebih sedikit secara proporsional (minimal sekali).',each:'Setiap ayat diulang {times} sebelum lanjut ke ayat berikutnya.',once:'Setiap ayat dibaca sekali.',
        page:'Setiap halaman penuh diputar {times}.',reply:'Jeda {secs} di antara pengulangan ayat yang sama.',between:'Jeda {secs} sebelum pindah ke ayat berikutnya.',
        speed:'Kecepatan {x}',slow:'sedikit lebih lambat untuk memantapkan hafalan',fast:'sedikit lebih cepat untuk murojaah',normal:'kecepatan normal',
        ask:'Haruskah saya menulis kode rencana ini? Anda juga bisa meminta rencana lain.',write:'Tulis kode rencana'}
    };
    function describePlan(s,lang){
      const w=planWords[lang]||planWords.en,fill=(t,v)=>t.replace(/\{(\w+)\}/g,(_,k)=>v[k]??'');
      const lines=[];
      if(s.ayahRepeats<=1)lines.push(w.once);else lines.push(fill(s.automatic?w.auto:w.each,{times:w.times(s.ayahRepeats)}));
      if(s.pageRepeats>1)lines.push(fill(w.page,{times:w.times(s.pageRepeats)}));
      if(s.ayahRepeats>1&&s.pauseReplySeconds)lines.push(fill(w.reply,{secs:w.secs(s.pauseReplySeconds)}));
      if(s.pauseBetweenSeconds)lines.push(fill(w.between,{secs:w.secs(s.pauseBetweenSeconds)}));
      lines.push(fill(w.speed,{x:s.speed})+' ('+(s.speed<1?w.slow:s.speed>1?w.fast:w.normal)+').');
      return fill(w.intro,{kind:w[s.mode],intensity:w[s.intensity]})+'\n\n'+lines.map(l=>'- '+l).join('\n')+'\n\n'+w.ask;
    }
    const proposedPlans=new Map();let proposedPlanId=0;
    async function proposeVariedPlan(mode){
      const varied=variedPlanArgs(mode),failed=r=>!r?.ok||r.data?.validation?.valid===false;
      let out=await assistantTools.invoke('propose_recitation_plan',varied);
      if(failed(out)&&varied.pageRepeats){const {pageRepeats,...rest}=varied;out=await assistantTools.invoke('propose_recitation_plan',rest);}
      if(failed(out))out=await assistantTools.invoke('propose_recitation_plan',{mode,intensity:'balanced'});
      return failed(out)?null:out.data;
    }
    async function handleQuickAction(action,requestText,userMessage){
      const lang=quickLang();
      if(typeof recordEvent==='function')recordEvent('quick_action',{action:action.split(':')[0],language:lang,model:null});
      if(action==='prayer'){answerPrayerTimes(requestText,lang);return;}
      if(action==='capabilities'){
        const message=quickText[lang].capabilitiesReply;
        appendAssistantReply({message,reveal:true});
        assistantHistory.push({role:'user',content:requestText},{role:'assistant',content:JSON.stringify({action:'reply',message})});
        return;
      }
      const engine=window.MihrabNabraIntent,scope=assistantScope?.();
      if(!engine||!assistantTools||!scope?.available){routeAssistantRequest(requestText,userMessage);return;}
      nabraPending=null;
      // Step 2: the user confirmed -> the same settings become code (deterministic, parser-checked), with apply.
      if(action.startsWith('plan_code:')){
        const plan=proposedPlans.get(action.slice(10));
        if(!plan||plan.scopeId!==scope.id){routeAssistantRequest(requestText,userMessage);return;}
        await renderDeterministic({kind:'plan',lang,args:plan.settings,header:engine.say(lang,'plan'),pending:null,
          suggestions:[{label:quickText[lang].another,prompt:quickText[lang][plan.action],quick:plan.action}]},requestText,userMessage);
        return;
      }
      // Step 1: explain the plan in words and wait; no code yet.
      const mode=action==='memorize'?'memorization':'review',data=await proposeVariedPlan(mode);
      if(!data){appendAssistantError('plan_unavailable',requestText,userMessage);return;}
      const {mode:m,intensity,ayahRepeats,pageRepeats,automatic,pauseReplySeconds,pauseBetweenSeconds,speed}=data.settings;
      const id=String(++proposedPlanId),settings={mode:m,intensity,ayahRepeats,pageRepeats,automatic,pauseReplySeconds,pauseBetweenSeconds,speed};
      proposedPlans.set(id,{settings,action,scopeId:scope.id});
      const message=describePlan(settings,lang),w=planWords[lang]||planWords.en;
      appendAssistantReply({message,reveal:true,suggestions:[{label:w.write,prompt:w.write,quick:'plan_code:'+id},{label:quickText[lang].another,prompt:quickText[lang][action],quick:action}]});
      assistantHistory.push({role:'user',content:requestText},{role:'assistant',content:JSON.stringify({action:'reply',message})});
    }
    async function answerPrayerTimes(requestText,lang){
      if(typeof recordEvent==='function')recordEvent('deterministic_reply',{kind:'prayer_times',language:lang,model:null});
      let data=null;
      try{data=await window.mihrabApi.getPrayerTimes();}catch{}
      const ok=!!data&&Array.isArray(data.prayers),message=ok?prayerSummary(data,lang):prayerPhrase(lang,'failed');
      appendAssistantReply({message,reveal:true});
      if(ok)assistant.querySelector('[role=log]').lastElementChild?.querySelector('.recitation-assistant-reply-body')?.after(buildPrayerCard(data,lang));
      // Keep the exchange in the model history so later questions have context; no live counter is stored.
      assistantHistory.push({role:'user',content:requestText},{role:'assistant',content:JSON.stringify({action:'reply',message})});
    }
    async function attachPrayerCard(row){
      try{const data=await window.mihrabApi.getPrayerTimes();if(row?.isConnected&&Array.isArray(data?.prayers))row.querySelector('.recitation-assistant-reply-body')?.after(buildPrayerCard(data,row.dir==='ltr'&&(document.documentElement.lang||'ar')==='ar'?'en':(document.documentElement.lang||'ar')));}catch{}
    }

    const cloudButton = document.createElement('button');
    cloudButton.type = 'button';
    cloudButton.setAttribute('aria-haspopup', 'dialog');
    cloudButton.innerHTML = svg('<path d="M7 17H6a4 4 0 0 1-1-8 7 7 0 0 1 13-1 4.5 4.5 0 0 1 0 9h-1m-5-5v9m-3-3 3 3 3-3"/>');
    find('.recitation-extras').prepend(cloudButton);
    const downloads = document.createElement('dialog');
    downloads.className = 'recitation-downloads';
    downloads.innerHTML = '<header><span class="recitation-downloads-mark">' + svg('<path d="M7 17H6a4 4 0 0 1-1-8 7 7 0 0 1 13-1 4.5 4.5 0 0 1 0 9h-1m-5-5v9m-3-3 3 3 3-3"/>') + '</span><div><h2></h2><p class="recitation-downloads-summary"></p></div><button type="button">×</button></header><select></select>' +
      '<section class="recitation-full-download"><button type="button"></button><progress hidden></progress><small role="status"></small></section><div class="recitation-downloads-filter" role="tablist"></div><div class="recitation-downloads-search"><input type="search" autocomplete="off" spellcheck="false"></div><div class="recitation-downloads-list" aria-live="polite" data-filter="all"></div>';
    root.append(downloads);
    downloads.querySelector('header button').onclick = () => downloads.close();
    const scriptControls = document.createElement('div');
    scriptControls.className = 'recitation-script-controls';
    scriptControls.hidden = true;
    scriptControls.innerHTML = '<button type="button" data-script-pause></button><button type="button" data-script-stop>' +
      svg('<path d="M6 6h12v12H6z" fill="currentColor"/>') + '</button>';
    editor.querySelector('.recitation-code').append(scriptControls);
    const pauseScript = scriptControls.firstElementChild;
    const stopScript = scriptControls.lastElementChild;
    const naming = document.createElement('dialog');
    naming.className = 'recitation-name';
    naming.innerHTML = '<form><header><span class="recitation-name-mark">' + svg('<path d="M5 4h12l3 3v13H4V4zm3 0v6h8V4M8 20v-6h8v6"/>') + '</span><strong></strong></header>' +
      '<label><span></span><input required maxlength="70" autocomplete="off" dir="auto"></label><small class="recitation-name-hint" role="status" hidden></small>' +
      '<menu><button type="button"></button><button type="submit"></button></menu></form>';
    naming.querySelector('[type="button"]').addEventListener('click', () => naming.close());
    root.append(naming);
    const tools = editor.querySelector('footer');
    const iconButton = (key, shape) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset[key] = '';
      button.innerHTML = shape;
      tools.append(button);
      return button;
    };
    const run = iconButton('apply', playIcon);
    const fontSmaller = iconButton('fontSmaller', svg('<path d="m3 17 5-10 5 10m-8-3h6m4-2h6"/>'));
    const fontLarger = iconButton('fontLarger', svg('<path d="m3 17 5-10 5 10m-8-3h6m4-2h6m-3-3v6"/>'));
    let codeSize = 15;
    function resizeCode(delta) {
      codeSize = Math.max(12, Math.min(24, codeSize + delta));
      editor.style.setProperty('--recitation-code-size', codeSize + 'px');
    }
    fontSmaller.addEventListener('click', () => resizeCode(-1));
    fontLarger.addEventListener('click', () => resizeCode(1));
    const clear = iconButton('clearCode', svg('<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7"/>'));
    const save = iconButton('saveCode', svg('<path d="M5 4h12l3 3v13H4V4zm3 0v6h8V4M8 20v-6h8v6"/>'));
    // Saved presets: a labeled button opening a floating panel (top layer) instead of a native select.
    const saved = document.createElement('button');
    saved.type = 'button';
    saved.className = 'recitation-presets-button';
    saved.setAttribute('aria-haspopup', 'dialog');
    saved.setAttribute('aria-expanded', 'false');
    const presetPanel = document.createElement('div');
    presetPanel.className = 'recitation-presets-panel';
    presetPanel.setAttribute('popover', 'auto');
    presetPanel.setAttribute('role', 'dialog');
    editor.append(presetPanel);
    {
      const group = (...nodes) => { const box = document.createElement('div'); box.className = 'recitation-editor-group'; box.append(...nodes); return box; };
      const spacer = document.createElement('span');
      spacer.className = 'recitation-editor-spacer';
      tools.replaceChildren(run, group(fontSmaller, fontLarger), group(clear, save), spacer, saved);
    }
    function placePresetPanel() {
      const box = saved.getBoundingClientRect();
      const width = Math.min(22 * 16, window.innerWidth - 16);
      const rtl = getComputedStyle(editor).direction === 'rtl';
      const start = rtl ? box.left : box.right - width;
      presetPanel.style.inlineSize = width + 'px';
      presetPanel.style.left = Math.max(8, Math.min(start, window.innerWidth - width - 8)) + 'px';
      presetPanel.style.bottom = Math.max(8, window.innerHeight - box.top + 6) + 'px';
      presetPanel.style.maxBlockSize = Math.max(160, box.top - 16) + 'px';
    }
    saved.addEventListener('click', () => {
      if (presetPanel.matches(':popover-open')) return presetPanel.hidePopover();
      syncPresets();
      placePresetPanel();
      presetPanel.showPopover();
      presetPanel.querySelector('button')?.focus();
    });
    presetPanel.addEventListener('toggle', event => saved.setAttribute('aria-expanded', String(event.newState === 'open')));
    function loadPreset(index) {
      codeInput.value = presets[index].code;
      checkEditor();
      presetPanel.hidePopover();
      codeInput.focus();
    }
    function deletePreset(index) {
      const next = presets.filter((_, i) => i !== index);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); presets = next; }
      catch { editor.querySelector('output').textContent = '[Storage Error] Unable to update presets on this device.'; }
      syncPresets();
      presetPanel.querySelector('button')?.focus();
    }
    const storageKey = 'mihrab.recitation.rule-presets.v2';
    let presets = [];
    try {
      const current = localStorage.getItem(storageKey);
      const stored = JSON.parse(current ?? localStorage.getItem('mihrab.recitation.rule-presets.v1') ?? '[]');
      if (Array.isArray(stored)) presets = stored.filter(item => typeof item?.name === 'string' && typeof item?.code === 'string');
      if (current === null) {
        presets = presets.map(({ name, code }) => ({ name, code: code
          .replace(/^([ \t]*repeat[ \t]+)ayah[ \t]+1:(\d+)([ \t]*=)/gim, '$1ayah $2 in surah 1$3')
          .replace(/^([ \t]*repeat[ \t]+)ayah(?=[ \t]*(?:=|in\b|\d+[ \t]*=))/gim, '$1all ayah')
          .replace(/^([ \t]*pause[ \t]+)(each|between)[ \t]+ayah\b/gim,
            (_, prefix, timing) => prefix + (timing.toLowerCase() === 'each' ? 'reply' : 'between') + ' all ayah') }));
      }
    } catch {}
    const wordsForTools = {
      ar: ['الدليل','مسح الأوامر','حفظ القالب','القوالب المحفوظة','اسم القالب'],
      en: ['Guide','Clear commands','Save preset','Saved presets','Preset name'],
      fr: ['Guide','Effacer les commandes','Enregistrer le modèle','Modèles enregistrés','Nom du modèle'],
      id: ['Panduan','Hapus perintah','Simpan preset','Preset tersimpan','Nama preset'],
      tr: ['Kılavuz','Komutları temizle','Şablonu kaydet','Kayıtlı şablonlar','Şablon adı'],
      ur: ['رہنما','احکامات صاف کریں','سانچہ محفوظ کریں','محفوظ سانچے','سانچے کا نام'],
      bn: ['নির্দেশিকা','কমান্ড মুছুন','নমুনা সংরক্ষণ করুন','সংরক্ষিত নমুনা','নমুনার নাম'],
    };
    const toolLabels = () => wordsForTools[document.documentElement.lang] || wordsForTools.en;
    function syncPresets() {
      const label = loc('recitation.myPresets', tr('قوالبي', 'My presets'));
      saved.innerHTML = svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>');
      const text = document.createElement('span');
      text.textContent = label;
      const count = document.createElement('bdi');
      count.className = 'recitation-presets-count';
      count.textContent = digits(presets.length);
      saved.append(text, count);
      saved.insertAdjacentHTML('beforeend', svg('<path d="m7 14 5-5 5 5"/>'));
      saved.setAttribute('aria-label', label + ' · ' + digits(presets.length));
      saved.title = label;
      presetPanel.setAttribute('aria-label', label);
      const heading = document.createElement('header');
      const title = document.createElement('strong');
      title.textContent = label;
      heading.append(title);
      const list = document.createElement('ul');
      list.append(...presets.map((item, index) => {
        const row = document.createElement('li');
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'recitation-preset-open';
        const name = document.createElement('strong');
        name.textContent = item.name;
        const code = document.createElement('code');
        code.dir = 'ltr';
        const lines = item.code.split(/\r?\n/).filter(line => line.trim());
        code.textContent = lines[0] || '';
        const more = document.createElement('small');
        more.textContent = lines.length > 1 ? loc('recitation.presetLines', tr('{count} أسطر', '{count} lines')).replace('{count}', digits(lines.length)) : '';
        open.append(name, code, more);
        open.title = item.code;
        open.addEventListener('click', () => loadPreset(index));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'recitation-preset-delete';
        remove.innerHTML = svg('<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7"/>');
        remove.setAttribute('aria-label', loc('recitation.presetDelete', tr('حذف القالب', 'Delete preset')) + ' · ' + item.name);
        remove.title = remove.getAttribute('aria-label');
        remove.addEventListener('click', () => {
          if (remove.dataset.confirm !== undefined) return deletePreset(index);
          remove.dataset.confirm = '';
          remove.innerHTML = svg('<path d="m5 12 4 4L19 6"/>');
          remove.setAttribute('aria-label', loc('recitation.presetDeleteConfirm', tr('اضغط مجددًا لتأكيد الحذف', 'Press again to confirm deletion')));
          remove.title = remove.getAttribute('aria-label');
        });
        row.append(open, remove);
        return row;
      }));
      const empty = document.createElement('p');
      empty.className = 'recitation-presets-empty';
      empty.textContent = loc('recitation.presetsEmpty', tr('لا توجد قوالب بعد. اكتب الأوامر ثم احفظها بزر الحفظ لتعود إليها بنقرة.', 'No presets yet. Write commands, then save them to reuse with one click.'));
      presetPanel.replaceChildren(heading, presets.length ? list : empty);
    }
    const speed = find('[name="speed"]');
    const volume = find('[name="volume"]');
    const position = find('[name="position"]');
    const times = root.querySelectorAll('.recitation-timeline time');
    const volumeLabels = { ar: 'مستوى الصوت', en: 'Volume', fr: 'Volume', tr: 'Ses düzeyi', id: 'Volume', ur: 'آواز کی سطح', bn: 'শব্দের মাত্রা' };
    const timelineLabels = { ar: 'موضع التلاوة', en: 'Playback position', fr: 'Position de lecture', tr: 'Oynatma konumu', id: 'Posisi pemutaran', ur: 'تلاوت کا مقام', bn: 'তিলাওয়াতের অবস্থান' };
    const loc = (key, fallback) => window.mihrabLocale?.has(key) ? window.mihrabLocale.t(key) : fallback;
    const tr = (ar, en) => document.documentElement.lang === 'ar' ? ar : en;
    const time = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

    function syncTimeline() {
      const current = track ? Math.min(audio.currentTime || 0, track.end) : 0;
      const duration = track?.end ?? 0;
      position.max = duration;
      position.value = current;
      position.style.setProperty('--recitation-progress', (duration ? current / duration * 100 : 0) + '%');
      times[0].textContent = time(current);
      times[1].textContent = time(duration);
    }
    let ruleText = '';
    let useCommandRange = false;
    let pauseTimer = 0;
    const guides = {
      ar: 'اكتب أمرًا في كل سطر. آخر سطر ينطبق على المقطع له الأولوية. الفواصل لا تعمل إلا بين إعادتين للمقطع نفسه.',
      en: 'One rule per line. The last matching rule wins. Pauses apply only between repeats of the same passage.',
      fr: 'Une règle par ligne. La dernière règle applicable prime. Les pauses séparent les répétitions du même passage.',
      id: 'Satu aturan per baris. Aturan terakhir yang cocok berlaku. Jeda hanya di antara pengulangan bagian yang sama.',
      tr: 'Her satıra bir kural yazın. Son eşleşen kural geçerlidir. Bekleme yalnızca aynı bölümün tekrarları arasındadır.',
      ur: 'ہر سطر میں ایک اصول۔ آخری قابل اطلاق اصول کو ترجیح ہے۔ وقفہ صرف اسی حصے کی تکرار کے درمیان ہے۔',
      bn: 'প্রতি লাইনে একটি নিয়ম। সর্বশেষ প্রযোজ্য নিয়ম কার্যকর। বিরতি শুধু একই অংশের পুনরাবৃত্তির মাঝে।',
    };
    const notice = find('output');
    const listen = find('[data-listen]');
    const audio = new Audio();
    audio.preload = 'none';
    audio.preservesPitch = true;
    let track, objectUrl, request = 0, sequence = [], cursor = 0, end = 0, playbackFrame;
    let loadedWird;
    const language = () => langs[document.documentElement.lang] || langs.en;
    const cacheKey = key => new URL(key, 'https://mihrab-cache.invalid/recitations/').href;
    const cacheName = 'mihrab-recitation-wird-v2';
    const husaryHafsRelease = 'https://github.com/Mohamed2006-Dev/mihrab-app/releases/download/husary-hafs-opus-v1/';

    async function fetchPackage(input) {
      const url = new URL(input, document.baseURI);
      const release = 'https://github.com/Mohamed2006-Dev/mihrab-app/releases/download/recitations-opus-v1/';
      const origin = [release, husaryHafsRelease].find(base => url.href.startsWith(base));
      if (!origin) return fetch(url);
      const name = url.href.slice(origin.length);
      const pattern = origin === husaryHafsRelease
        ? /^hafs-husary-\d{3}\.opus$/ : /^(?:fatiha\.json|(?:hafs|warsh)-\d{3}\.opus)$/;
      if (!pattern.test(name)) return fetch(url);
      if (window.mihrabApi?.readRecitationAsset) {
        return new Response(await window.mihrabApi.readRecitationAsset(name));
      }
      const capacitor = window.Capacitor;
      const http = capacitor?.Plugins?.CapacitorHttp;
      if (capacitor?.isNativePlatform() && http) {
        const response = await http.get({ url: url.href, responseType: 'arraybuffer', connectTimeout: 15000, readTimeout: 30000 });
        if (response.status !== 200) throw Error('Recitation asset could not be fetched');
        if (name === 'fatiha.json' && typeof response.data === 'object') {
          return new Response(JSON.stringify(response.data));
        }
        return new Response(Uint8Array.from(atob(response.data), character => character.charCodeAt(0)));
      }
      return fetch(url);
    }

    async function verifiedPackage(response, item) {
      if (!response || !item || !Number.isSafeInteger(item.bytes)) return null;
      const bytes = await response.arrayBuffer();
      const header = new TextDecoder().decode(bytes.slice(0, 64));
      if (bytes.byteLength !== item.bytes || !header.startsWith('OggS') || !header.includes('OpusHead')) return null;
      if (item.sha256) {
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        if (Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') !== item.sha256) return null;
      }
      return new Blob([bytes], { type: 'audio/ogg; codecs=opus' });
    }

    const cacheLimit = 100_000_000;
    const twelveHours = 12 * 60 * 60 * 1000;
    async function openWirdCache() {
      const native = window.mihrabApi?.recitationCache;
      if (!native) {
        try { return await window.caches?.open(cacheName); } catch { return null; }
      }
      const asset = key => (key.url ?? key).split('/').at(-1);
      return {
        async keys() {
          return (await native('list')).filter(item => item.headers).map(item => ({
            url: cacheKey(item.name.split('-')[0] + '/' + item.name), headers: item.headers,
          }));
        },
        async match(key) {
          if (key.headers) return new Response(null, { headers: key.headers });
          const entry = await native('get', asset(key));
          return entry && new Response(new Uint8Array(entry.bytes?.data ?? entry.bytes), { headers: entry.headers });
        },
        async put(key, response) {
          await native('put', asset(key), new Uint8Array(await response.arrayBuffer()), Object.fromEntries(response.headers));
        },
        touch: (key, time) => native('touch', asset(key), time),
        delete: key => native('delete', asset(key)),
      };
    }
    async function trimCache(cache, riwaya, keep = new Set()) {
      if (!cache) return;
      const entries = [];
      const prefix = cacheKey(riwaya + '/');
      for (const key of await cache.keys()) {
        if (!key.url.startsWith(prefix)) continue;
        const item = (await cache.match(key))?.headers;
        if (!item) continue;
        const expiry = Number(item.get('x-mihrab-expires'));
        if (expiry && expiry <= Date.now()) await cache.delete(key);
        else if (!item.has('x-mihrab-oversized')) {
          entries.push({ key, bytes: Number(item.get('content-length')), used: Number(item.get('x-mihrab-used')) });
        }
      }
      let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
      for (const entry of entries.sort((a, b) => a.used - b.used)) {
        if (total <= cacheLimit) break;
        if (keep.has(entry.key.url ?? entry.key)) continue;
        if (await cache.delete(entry.key)) total -= entry.bytes;
      }
    }

    const downloadEdition = downloads.querySelector('select');
    const fullDownload = downloads.querySelector('.recitation-full-download button');
    const fullStatus = downloads.querySelector('.recitation-full-download small');
    const fullProgress = downloads.querySelector('.recitation-full-download progress');
    const downloadSummary = downloads.querySelector('.recitation-downloads-summary');
    const downloadFilter = downloads.querySelector('.recitation-downloads-filter');
    const downloadSearch = downloads.querySelector('.recitation-downloads-search input');
    const normalizeSurahSearch = value => String(value ?? '')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
      .replace(/[-_'`ʿʾ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    function applyDownloadSearch() {
      const list = downloads.querySelector('.recitation-downloads-list');
      const query = normalizeSurahSearch(downloadSearch.value);
      const filter = list.dataset.filter || 'all';
      let visible = 0;
      for (const row of list.querySelectorAll('article')) {
        const matchesSearch = !query || (row.dataset.search || '').includes(query);
        row.hidden = !matchesSearch;
        const matchesFilter = filter === 'all'
          || (filter === 'saved' && row.dataset.state !== 'missing')
          || (filter === 'missing' && row.dataset.state === 'missing');
        if (matchesSearch && matchesFilter) visible++;
      }
      const noMatch = list.querySelector('.recitation-downloads-no-match');
      if (noMatch) noMatch.hidden = !query || visible > 0;
    }
    downloadSearch.oninput = applyDownloadSearch;
    // Filters only change visibility; rows keep their state in data-state (stored, bundled, missing).
    function renderDownloadFilter(counts) {
      const list = downloads.querySelector('.recitation-downloads-list');
      const current = list.dataset.filter || 'all';
      downloadFilter.setAttribute('aria-label', labeled('filter', 'عرض السور', 'Show surahs'));
      downloadFilter.replaceChildren(...[
        ['all', labeled('filterAll', 'الكل', 'All')],
        ['saved', labeled('filterSaved', 'على الجهاز', 'On this device')],
        ['missing', labeled('filterMissing', 'للتحميل', 'To download')],
      ].map(([value, text]) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(value === current));
        tab.append(text);
        const count = document.createElement('bdi');
        count.textContent = digits(counts[value]);
        tab.append(count);
        tab.onclick = () => {
          list.dataset.filter = value;
          for (const other of downloadFilter.children) other.setAttribute('aria-selected', String(other === tab));
          applyDownloadSearch();
        };
        return tab;
      }));
    }
    const downloadIcons = {
      download: svg('<path d="M12 4v11m-4-4 4 4 4-4M5 20h14"/>'),
      delete: svg('<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7"/>'),
      bundled: svg('<path d="m5 12 4 4 10-10"/>'),
      busy: svg('<path d="M12 3a9 9 0 1 0 9 9"/>'),
      retry: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>'),
    };
    const setDownloadButton = (button, state, text) => {
      button.dataset.state = state;
      button.innerHTML = downloadIcons[state];
      const label = document.createElement('span');
      label.textContent = text;
      button.append(label);
    };
    const activeDownloads = new Set();
    const exactSize = bytes => new Intl.NumberFormat(document.documentElement.lang).format(bytes) + ' ' + tr('بايت', 'bytes');
    const labeled = (key, ar, en, values = {}) => {
      const id = 'reader.recitationDownloads.' + key;
      return window.mihrabLocale?.has(id) ? window.mihrabLocale.t(id, values) :
        tr(ar, en).replace(/\{(\w+)\}/g, (_, name) => values[name]);
    };
    function storedAudio(blob, item, expiry = 0, protectedPackage = false) {
      const headers = new Headers({
        'content-type': 'audio/ogg; codecs=opus', 'content-length': String(item.bytes),
        'x-mihrab-expires': String(expiry), 'x-mihrab-used': String(Date.now()),
      });
      if (item.sha256) headers.set('x-mihrab-sha256', item.sha256);
      if (protectedPackage) headers.set('x-mihrab-oversized', '1');
      return new Response(blob, { headers });
    }
    async function fetchAudio(item) {
      const response = await fetchPackage(new URL(item.file,
        item.file.startsWith('hafs-husary-') ? husaryHafsRelease : manifestUrl));
      const blob = response.ok && await verifiedPackage(response, item);
      if (!blob) throw Error('Recitation asset failed verification');
      return blob;
    }
    async function readLocalAudio(cache, key, item, touch = false) {
      const local = await cache?.match(key);
      const expiry = Number(local?.headers.get('x-mihrab-expires') || 0);
      if (!local || (expiry && expiry <= Date.now())) return { blob: null, expiry: 0 };
      const blob = await verifiedPackage(local, item);
      if (blob && touch) {
        if (cache.touch) await cache.touch(key, Date.now()).catch(() => {});
        else {
          const headers = new Headers(local.headers);
          headers.set('x-mihrab-used', String(Date.now()));
          await cache.put(key, new Response(blob, { headers })).catch(() => {});
        }
      }
      return { blob, expiry };
    }
    downloadEdition.innerHTML = '<option value="hafs">حفص · Hafs</option><option value="warsh">ورش · Warsh</option>';
    async function renderDownloads() {
      const riwaya = downloadEdition.value;
      const list = downloads.querySelector('.recitation-downloads-list');
      list.textContent = tr('جارٍ فحص التخزين…', 'Checking storage…');
      list.dataset.loading = '';
      const cache = await openWirdCache();
      const storedKeys = await cache?.keys() ?? [];
      const available = new Map();
      for (const key of storedKeys) {
        if (!key.url.startsWith(cacheKey(riwaya + '/'))) continue;
        const headers = (await cache.match(key))?.headers;
        const expiry = Number(headers?.get('x-mihrab-expires'));
        if (headers && (!expiry || expiry > Date.now())) available.set(key.url, headers);
      }
      const catalog = window.MIHRAB_RECITATION_CATALOG?.[riwaya] ?? {};
      if (!downloads.open || downloadEdition.value !== riwaya) return;
      const entries = Object.values(catalog).map(item => {
        const key = cacheKey(riwaya + '/' + item.file);
        const headers = available.get(key);
        const hash = headers?.get('x-mihrab-sha256');
        const stored = Boolean(headers && Number(headers.get('content-length')) === item.bytes && (!hash || hash === item.sha256));
        return { item, key, stored, rank: stored ? 0 : item.bundled ? 1 : 2 };
      }).sort((a, b) => a.rank - b.rank || a.item.chapter - b.item.chapter);
      const total = entries.reduce((sum, { item }) => sum + item.bytes, 0);
      const isDownloadingFull = activeDownloads.has(riwaya);
      setDownloadButton(fullDownload, isDownloadingFull ? 'delete' : 'download', isDownloadingFull ? tr('إيقاف التحميل', 'Stop download') : labeled('complete', 'تحميل المصحف كاملًا', 'Download the complete Mushaf'));
      const readyCount = entries.filter(({ item, stored }) => stored || item.bundled).length;
      downloadSummary.textContent = labeled('summary', '{ready} من {count} سورة متاحة دون اتصال', '{ready} of {count} surahs available offline',
        { ready: digits(readyCount), count: digits(entries.length) });
      downloads.style.setProperty('--recitation-ready', entries.length ? readyCount / entries.length : 0);
      fullDownload.disabled = !cache || !entries.length;
      if (!activeDownloads.size) fullStatus.textContent = labeled('total', 'حجم المصحف كاملًا {size}', 'Complete Mushaf size {size}', { size: exactSize(total) });
      const confirmAction = ({ title, message, detail = '', confirmLabel, danger = false }) => new Promise(resolve => {
        const modal = document.createElement('dialog');
        modal.className = 'recitation-confirm-dialog' + (danger ? ' is-danger' : '');
        modal.dir = document.documentElement.dir || 'rtl';
        const iconSvg = danger
          ? svg('<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7"/>')
          : svg('<path d="M7 17H6a4 4 0 0 1-1-8 7 7 0 0 1 13-1 4.5 4.5 0 0 1 0 9h-1m-5-5v9m-3-3 3 3 3-3"/>');
        const head = document.createElement('header');
        const mark = document.createElement('span'); mark.className = 'recitation-confirm-mark'; mark.innerHTML = iconSvg;
        const heading = document.createElement('h3'); heading.textContent = title;
        head.append(mark, heading);
        const body = document.createElement('div'); body.className = 'recitation-confirm-body';
        const p = document.createElement('p'); p.textContent = message;
        body.append(p);
        if (detail) {
          const badge = document.createElement('span'); badge.className = 'recitation-confirm-badge'; badge.dir = 'ltr'; badge.textContent = detail;
          body.append(badge);
        }
        const actions = document.createElement('footer');
        const cancelBtn = document.createElement('button'); cancelBtn.type = 'button'; cancelBtn.className = 'recitation-confirm-cancel'; cancelBtn.textContent = tr('إلغاء', 'Cancel');
        const okBtn = document.createElement('button'); okBtn.type = 'button'; okBtn.className = danger ? 'recitation-confirm-danger' : 'recitation-confirm-primary'; okBtn.textContent = confirmLabel;
        actions.append(cancelBtn, okBtn);
        modal.append(head, body, actions);
        downloads.append(modal);
        let done = false;
        const finish = value => { if (done) return; done = true; modal.close(); modal.remove(); resolve(value); };
        cancelBtn.onclick = () => finish(false);
        okBtn.onclick = () => finish(true);
        modal.addEventListener('cancel', e => { e.preventDefault(); finish(false); });
        modal.addEventListener('click', e => { if (e.target === modal) finish(false); });
        modal.showModal();
        (danger ? cancelBtn : okBtn).focus();
      });
      const stopFullDownloads = window.__mihrabStopFullDownloads || (window.__mihrabStopFullDownloads = new Set());
      fullDownload.onclick = async () => {
        if (activeDownloads.has(riwaya)) {
          stopFullDownloads.add(riwaya);
          fullDownload.disabled = true;
          fullStatus.textContent = tr('جارٍ إيقاف التحميل...', 'Stopping download...');
          return;
        }
        stopFullDownloads.delete(riwaya);
        activeDownloads.add(riwaya);
        downloadEdition.disabled = true;
        let result, stopped = false;
        try {
          const missing = [];
          for (const { item, key } of entries) {
            if (item.bundled) continue;
            if (!(await readLocalAudio(cache, key, item)).blob) missing.push({ item, key });
          }
          const bytes = missing.reduce((sum, { item }) => sum + item.bytes, 0);
          if (missing.length && !(await confirmAction({
            title: tr('تحميل المصحف كاملاً', 'Download complete Mushaf'),
            message: labeled('confirm',
              'حجم المصحف كاملًا {size}، والمتبقي للتنزيل {missing}. هل تريد المتابعة؟',
              'Complete Mushaf size {size}. Download remaining {missing}?',
              { size: exactSize(total), missing: exactSize(bytes) }),
            detail: exactSize(bytes),
            confirmLabel: tr('بدء التحميل', 'Start download'),
          }))) return;
          setDownloadButton(fullDownload, 'delete', tr('إيقاف التحميل', 'Stop download'));
          fullDownload.disabled = false;
          for (const { item, key } of entries) {
            if (stopFullDownloads.has(riwaya)) { stopped = true; break; }
            if (item.bundled || missing.some(entry => entry.key === key)) continue;
            const local = await readLocalAudio(cache, key, item);
            if (local.blob) await cache.put(key, storedAudio(local.blob, item, 0, true));
          }
          for (const [index, { item, key }] of missing.entries()) {
            if (stopFullDownloads.has(riwaya)) { stopped = true; break; }
            const surahTitle = context()?.surahName?.(item.chapter) ?? (tr('السورة ', 'Surah ') + digits(item.chapter));
            const pct = Math.round(((index) / missing.length) * 100);
            fullStatus.textContent = labeled('progress', 'التنزيل {done} من {count}', 'Downloading {done} of {count}',
              { done: digits(index + 1), count: digits(missing.length) }) + ` · ${surahTitle} (${pct}%)`;
            fullProgress.hidden = false;
            fullProgress.max = missing.length;
            fullProgress.value = index;
            const audioBlob = await fetchAudio(item);
            await cache.put(key, storedAudio(audioBlob, item, 0, true));
            fullProgress.value = index + 1;
            if (stopFullDownloads.has(riwaya)) { stopped = true; break; }
          }
          result = stopped
            ? tr('تم إيقاف التحميل. السور المحمّلة محفوظة على الجهاز.', 'Download stopped. Downloaded surahs are saved on this device.')
            : labeled('ready', 'المصحف كاملًا متاح دون اتصال.', 'The complete Mushaf is available offline.');
        } catch {
          result = labeled('failed', 'توقّف التنزيل. أعد المحاولة لتنزيل الملفات الناقصة.', 'Download interrupted. Retry to fetch remaining files.');
        } finally {
          stopFullDownloads.delete(riwaya);
          activeDownloads.delete(riwaya);
          fullProgress.hidden = true;
          downloadEdition.disabled = false;
          if (downloads.open) await renderDownloads().catch(() => {});
          if (result) fullStatus.textContent = result;
        }
      };
      const rows = entries.map(({ item, key, stored }) => {
        const row = document.createElement('article');
        row.dataset.state = item.bundled ? 'bundled' : stored ? 'stored' : 'missing';
        const number = document.createElement('bdi');
        number.className = 'recitation-downloads-number';
        number.textContent = digits(item.chapter);
        const title = document.createElement('span');
        const name = context()?.surahName?.(item.chapter) ?? tr('السورة ', 'Surah ') + item.chapter;
        row.dataset.search = normalizeSurahSearch(`${item.chapter} ${digits(item.chapter)} ${name}`);
        const size = (item.bytes / 1024 ** 2).toFixed(2) + ' MiB';
        const heading = document.createElement('strong');
        heading.textContent = name;
        const meta = document.createElement('small');
        const sizeText = document.createElement('bdi');
        sizeText.textContent = size;
        meta.append(sizeText, ' · ', item.bundled ? tr('مدمجة في التطبيق', 'Bundled with the app') :
          stored ? tr('محفوظة على الجهاز', 'Saved on this device') : tr('غير محمّلة', 'Not downloaded'));
        title.append(heading, meta);
        const button = document.createElement('button');
        button.type = 'button';
        setDownloadButton(button, item.bundled ? 'bundled' : stored ? 'delete' : 'download',
          item.bundled ? tr('مدمجة', 'Bundled') : stored ? tr('حذف', 'Delete') : tr('تحميل', 'Download'));
        button.setAttribute('aria-label', button.textContent + ' · ' + name);
        button.disabled = item.bundled || !cache || activeDownloads.has(riwaya);
        button.onclick = async () => {
          if (activeDownloads.has(riwaya)) return;
          if (stored) {
            if (!(await confirmAction({
              title: tr('حذف التسجيل المحمّل', 'Delete downloaded recording'),
              message: tr(`هل تريد حذف تسجيل سورة ${name} من التخزين المحلي؟`, `Delete the local recording for ${name}?`),
              detail: size,
              confirmLabel: tr('حذف', 'Delete'),
              danger: true,
            }))) return;
            await cache.delete(key);
            for (const media of loadedWird?.values() ?? []) if (media.key === key) media.expiry = 1;
          } else {
            if (!(await confirmAction({
              title: tr('تحميل تلاوة السورة', 'Download surah recitation'),
              message: tr(`هل تريد تحميل تسجيل سورة ${name} للاستماع دون اتصال؟`, `Download ${name} for offline playback?`),
              detail: size,
              confirmLabel: tr('تحميل', 'Download'),
            }))) return;
            button.disabled = true;
            setDownloadButton(button, 'busy', tr('جارٍ التحميل…', 'Downloading…'));
            const bar = document.createElement('div');
            bar.className = 'recitation-row-progress';
            bar.setAttribute('role', 'progressbar');
            bar.setAttribute('aria-label', tr('جارٍ تحميل السورة', 'Downloading surah'));
            bar.innerHTML = '<span class="recitation-row-progress-fill"></span>';
            row.append(bar);
            try {
              await cache.put(key, storedAudio(await fetchAudio(item), item));
              await trimCache(cache, riwaya);
            } catch {
              bar.remove();
              setDownloadButton(button, 'retry', tr('تعذّر التحميل · أعد المحاولة', 'Download failed · Retry'));
              button.disabled = false;
              return;
            }
            bar.remove();
          }
          if (downloads.open) await renderDownloads();
        };
        row.append(number, title, button);
        return row;
      });
      delete list.dataset.loading;
      const empty = document.createElement('p');
      empty.className = 'recitation-downloads-empty';
      empty.textContent = labeled('emptySaved', 'لا توجد سور على الجهاز بعد.', 'No surahs on this device yet.');
      const done = document.createElement('p');
      done.className = 'recitation-downloads-done';
      done.textContent = labeled('emptyMissing', 'كل السور متاحة دون اتصال.', 'Every surah is available offline.');
      const noMatch = document.createElement('p');
      noMatch.className = 'recitation-downloads-no-match';
      noMatch.hidden = true;
      noMatch.textContent = labeled('noMatch', 'لا توجد سورة مطابقة للبحث.', 'No matching surah found.');
      const missingCount = entries.filter(({ item, stored }) => !item.bundled && !stored).length;
      renderDownloadFilter({ all: entries.length, saved: entries.length - missingCount, missing: missingCount });
      list.replaceChildren(...rows, noMatch, ...(entries.length === missingCount ? [empty] : []), ...(missingCount ? [] : [done]));
      applyDownloadSearch();
    }
    downloadEdition.onchange = renderDownloads;
    cloudButton.onclick = () => {
      downloadEdition.value = context()?.edition ?? 'hafs';
      downloadEdition.setAttribute('aria-label', tr('الرواية', 'Edition'));
      downloadSearch.value = '';
      downloadSearch.placeholder = labeled('searchPlaceholder', 'ابحث عن سورة…', 'Search surah…');
      downloadSearch.setAttribute('aria-label', downloadSearch.placeholder);
      downloads.querySelector('h2').textContent = cloudButton.title;
      downloads.querySelector('header button').setAttribute('aria-label', tr('إغلاق', 'Close'));
      downloads.showModal();
      renderDownloads().catch(() => { downloads.querySelector('.recitation-downloads-list').textContent = tr('تعذّر قراءة التخزين', 'Storage unavailable'); });
    };

    function playbackRules(state) {
      const fields = form.elements;
      if (!useCommandRange && !form.reportValidity()) throw Error('[Value Error] Check the playback range and repeat counts.');
      return useCommandRange ? rules(state.first, state.last)
        : rules(fields.first.valueAsNumber, fields.last.valueAsNumber, '');
    }

    async function loadWird(state, requested, id) {
      const catalog = window.MIHRAB_RECITATION_CATALOG?.[state.edition];
      if (!catalog) throw Error('Recitation catalog unavailable');
      const chapters = state.chapters.filter(chapter => chapter.start <= requested.last && chapter.end >= requested.first);
      for (const chapter of chapters) {
        if (catalog[chapter.number]?.ayahs?.length !== chapter.end - chapter.start + 1) {
          const text = {
            ar: 'توقيت الآيات غير متاح بعد',
            en: 'Ayah timing is not available yet',
            fr: 'Le minutage des versets est encore indisponible',
            id: 'Penanda waktu ayat belum tersedia',
            tr: 'Ayet zamanlaması henüz hazır değil',
            ur: 'آیات کے اوقات ابھی دستیاب نہیں',
            bn: 'আয়াতের সময়সূচি এখনও উপলভ্য নয়',
          };
          throw Error('[Timing Error] ' + chapter.name + ' · ' + (text[document.documentElement.lang] || text.en));
        }
      }
      const active = new Map();
      const missing = [];
      const cache = await openWirdCache();
      let oldCache;
      if (chapters.some(chapter => chapter.number === 1)) {
        try { oldCache = await window.caches?.open('mihrab-recitation-fatiha-v1'); } catch {}
      }
      const current = () => id === request && context()?.identity === state.identity;
      for (const chapter of chapters) {
        const item = catalog[chapter.number];
        const key = cacheKey(state.edition + '/' + item.file);
        let blob;
        let expiry = 0;
        if (item.bundled) {
          const bundledFile = item.bundleFile ?? item.file;
          const file = window.mihrabApi?.readBundledRecitationAsset
            ? new Response(await window.mihrabApi.readBundledRecitationAsset(bundledFile))
            : await fetch(new URL('recitation-assets/' + bundledFile, document.baseURI));
          blob = await verifiedPackage(file, item);
          if (!blob) throw Error('Bundled recitation asset failed verification');
        } else {
          ({ blob, expiry } = await readLocalAudio(cache, key, item, true));
          if (!blob && chapter.number === 1) {
            const legacy = await oldCache?.match(new URL('recitations/' + state.edition, document.baseURI)).catch(() => null);
            const oldExpiry = Number(legacy?.headers.get('x-mihrab-expires') || 0);
            if (legacy && (!oldExpiry || oldExpiry > Date.now())) {
              blob = await verifiedPackage(legacy, item);
              if (blob) expiry = oldExpiry;
            }
          }
        }
        const media = { ...item, name: chapter.name, start: chapter.start, blob, expiry, key,
          end: item.ayahs.at(-1)[1] };
        active.set(chapter.number, media);
        if (!blob) missing.push(media);
        if (!current()) return null;
      }
      if (!missing.length) return active;
      const total = missing.reduce((bytes, item) => bytes + item.bytes, 0);
      confirmation.dir = document.documentElement.dir || 'rtl';
      confirmation.returnValue = '';
      confirmation.dataset.downloading = 'false';
      confirmation.querySelector('header strong').textContent = missing.map(item => item.name).join('، ');
      const unit = total < 1024 ** 2 ? 'KiB' : 'MiB';
      const size = total / (unit === 'KiB' ? 1024 : 1024 ** 2);
      confirmation.querySelector('header small').textContent = find('.recitation-meta small').textContent + ' · ' +
        new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 1 }).format(size) + ' ' + unit;
      const cleanupInput = confirmation.querySelector('input');
      const progressBox = confirmation.querySelector('.recitation-confirm-progress');
      const progressLabel = confirmation.querySelector('.recitation-confirm-progress-label');
      const progressPct = confirmation.querySelector('.recitation-confirm-progress-pct');
      const progressBar = confirmation.querySelector('.recitation-confirm-bar');
      const progressFill = confirmation.querySelector('.recitation-confirm-bar .recitation-row-progress-fill');
      const cancelBtn = confirmation.querySelector('[value="cancel"]');
      const downloadBtn = confirmation.querySelector('[value="download"]');
      cleanupInput.checked = false;
      cleanupInput.disabled = false;
      downloadBtn.disabled = false;
      cancelBtn.disabled = false;
      if (progressBox) progressBox.hidden = true;
      if (progressFill) { progressFill.style.width = '0%'; progressFill.classList.remove('is-indeterminate'); }
      if (progressPct) progressPct.textContent = '0%';
      const readerDlg = root.closest('#quran-reader-dialog');
      if (readerDlg && !readerDlg.hasAttribute('data-audio-panel')) {
        readerDlg.setAttribute('data-audio-panel', '');
        document.getElementById('quran-reader-audio-toggle')?.setAttribute('aria-expanded', 'true');
      }
      root.hidden = false;
      let cancelled = false;
      const decision = await new Promise(resolve => {
        const cleanupHandlers = () => {
          downloadBtn.onclick = null;
          cancelBtn.onclick = null;
          confirmation.removeEventListener('cancel', onCancel);
        };
        const onCancel = event => {
          event.preventDefault();
          cancelled = true;
          cleanupHandlers();
          if (confirmation.open) confirmation.close('cancel');
          resolve('cancel');
        };
        cancelBtn.onclick = () => {
          cancelled = true;
          cleanupHandlers();
          if (confirmation.open) confirmation.close('cancel');
          resolve('cancel');
        };
        downloadBtn.onclick = () => {
          cleanupHandlers();
          resolve('download');
        };
        confirmation.addEventListener('cancel', onCancel);
        confirmation.showModal();
      });
      if (decision !== 'download' || !current()) return null;

      const expiry = cleanupInput.checked ? Date.now() + twelveHours : 0;
      confirmation.dataset.downloading = 'true';
      cleanupInput.disabled = true;
      downloadBtn.disabled = true;
      if (progressBox) progressBox.hidden = false;
      const cancelDuringDownload = event => {
        if (event) event.preventDefault();
        cancelled = true;
        if (confirmation.open) confirmation.close('cancel');
      };
      cancelBtn.onclick = cancelDuringDownload;
      confirmation.addEventListener('cancel', cancelDuringDownload);

      let completedBytes = 0;
      try {
        for (let i = 0; i < missing.length; i++) {
          if (cancelled || !current()) return null;
          const media = missing[i];
          const startPct = Math.round((completedBytes / Math.max(1, total)) * 100);
          if (progressLabel) {
            progressLabel.textContent = tr(
              `جارٍ تحميل ${media.name} (${digits(i + 1)} من ${digits(missing.length)})…`,
              `Downloading ${media.name} (${i + 1} of ${missing.length})…`,
            );
          }
          if (progressPct) progressPct.textContent = digits(startPct) + '%';
          if (progressBar) progressBar.setAttribute('aria-valuenow', String(startPct));
          if (progressFill) {
            progressFill.style.width = Math.max(10, startPct) + '%';
            progressFill.classList.add('is-indeterminate');
          }
          const cached = await readLocalAudio(cache, media.key, media, true);
          media.blob = cached.blob || await fetchAudio(media);
          if (cancelled || !current()) return null;
          if (!media.blob) throw Error('Recitation asset failed verification');
          media.expiry = expiry;
          if (!cached.blob) await cache?.put(media.key, storedAudio(media.blob, media, expiry, total > cacheLimit)).catch(() => {});
          completedBytes += media.bytes;
          const donePct = Math.min(100, Math.round((completedBytes / Math.max(1, total)) * 100));
          if (progressPct) progressPct.textContent = digits(donePct) + '%';
          if (progressBar) progressBar.setAttribute('aria-valuenow', String(donePct));
          if (progressFill) {
            progressFill.classList.remove('is-indeterminate');
            progressFill.style.width = donePct + '%';
          }
        }
      } finally {
        cancelBtn.onclick = null;
        confirmation.removeEventListener('cancel', cancelDuringDownload);
        confirmation.dataset.downloading = 'false';
        cleanupInput.disabled = false;
        downloadBtn.disabled = false;
        if (progressFill) progressFill.classList.remove('is-indeterminate');
        if (confirmation.open) confirmation.close('done');
      }
      // Newly downloaded items have the newest activity timestamp and are evicted last.
      if (!activeDownloads.has(state.edition))
        await trimCache(cache, state.edition, new Set([...active.values()].map(media => media.key))).catch(() => {});
      if (downloads.open) renderDownloads().catch(() => {});
      return active;
    }

    function stop() {
      ++request;
      for (const detail of panels) detail.open = false;
      clearTimeout(pauseTimer);
      pauseTimer = 0;
      audio.pause();
      cancelAnimationFrame(playbackFrame);
      sequence = [];
      highlight(null);
      if (confirmation.open) confirmation.close();
      if (naming.open) naming.close();
      if (help.open) help.close();
      if (editor.open) editor.close();
      if (downloads.open) downloads.close();
      if (picker.open) picker.close();
      if (repeatDialog.open) repeatDialog.close();
      if (countDialog.open) countDialog.close();
      configuring = true;
      dismissed = false;
      if (objectUrl) {
        audio.removeAttribute('src');
        audio.load();
        URL.revokeObjectURL(objectUrl);
      }
      objectUrl = track = null;
      loadedWird = null;
      listen.disabled = false;
      useCommandRange = false;
      sync();
    }

    function sync() {
      const state = context();
      const text = language();
      root.hidden = !state || dismissed;
      root.toggleAttribute('data-configuring', configuring);
      // Configure above the footer; keep active playback in the toolbar.
      const footer = surface.closest('#quran-reader-dialog')?.querySelector('.quran-reader-footer');
      const dock = desktopDock.matches && configuring && footer ? footer : surface;
      if (root.parentElement !== dock) {
        // Moving the player (e.g. when a script ends) must not drop open modal dialogs such as the editor out of
        // the top layer; a plain append leaves them rendered inline inside the footer.
        let moved = false;
        if (dock.moveBefore && root.isConnected && dock.isConnected) {
          try { dock.moveBefore(root, null); moved = true; } catch {}
        }
        if (!moved) {
          const modals = [...root.querySelectorAll('dialog')].filter(dialog => dialog.matches(':modal'));
          dock.append(root);
          for (const dialog of modals) if (!dialog.matches(':modal')) { dialog.close(); dialog.showModal(); }
        }
      }

      root.toggleAttribute('data-script-active', useCommandRange);
      {
        const box = speed.closest('details');
        box.toggleAttribute('data-locked', useCommandRange);
        box.querySelector('summary').setAttribute('aria-disabled', String(useCommandRange));
        box.querySelector('summary').tabIndex = useCommandRange ? -1 : 0;
        box.querySelector('summary').title = useCommandRange
          ? localized('recitation.speedScript', 'السرعة يحددها السكريبت أثناء تشغيله', 'Speed is set by the running script') : '';
        if (useCommandRange && box.open) box.open = false;
      }
      startButton.disabled = listen.disabled || useCommandRange;
      startButton.setAttribute('aria-label', text[13]);
      find('[data-return-transport]').hidden = !configuring || !sequence.length;
      find('[data-return-transport]').setAttribute('aria-label', localized('recitation.audioControls', 'العودة إلى أدوات التشغيل', 'Back to playback controls'));
      // A running script owns repeats; keep seek, chapter, editor, downloads and speed available.
      const repeatButton = find('[data-reconfigure]');
      repeatButton.disabled = useCommandRange;
      repeatButton.setAttribute('aria-label', useCommandRange
        ? localized('recitation.repeatsScript', 'التكرار يتحكم فيه السكريبت أثناء تشغيله', 'Repeats are controlled by the running script')
        : (localized('recitation.repeats', '', '') || text[1]));
      repeatButton.title = repeatButton.getAttribute('aria-label');
      if (useCommandRange) { if (repeatDialog.open) repeatDialog.close(); if (countDialog.open) countDialog.close(); }
      find('[data-stop]').setAttribute('aria-label', localized('recitation.stopPlayback', 'إيقاف التلاوة', 'Stop recitation'));
      find('[data-stop]').hidden = useCommandRange;
      find('[data-dismiss]').setAttribute('aria-label', localized('recitation.closePlayback', 'إغلاق المشغّل وإعادة ضبط التلاوة', 'Close and reset recitation'));
      if (!state || root.closest('[data-hide-chrome],[data-reader-focus]')) {
        for (const detail of panels) detail.open = false;
      }
      const playing = !audio.paused || Boolean(pauseTimer);
      scriptControls.hidden = !useCommandRange;
      pauseScript.innerHTML = playing ? pauseIcon : playIcon;
      pauseScript.setAttribute('aria-label', playing ? text[14] : text[13]);
      pauseScript.title = pauseScript.getAttribute('aria-label');
      pauseScript.disabled = listen.disabled;
      stopScript.title = tr('إيقاف السكريبت', 'Stop script');
      stopScript.setAttribute('aria-label', stopScript.title);
      cloudButton.title = tr('التلاوات والتنزيلات', 'Recitations and downloads');
      cloudButton.setAttribute('aria-label', cloudButton.title);
      listen.innerHTML = playing ? pauseIcon : playIcon;
      listen.setAttribute('aria-label', playing ? text[14] : text[track ? 13 : 0]);
      listen.title = listen.getAttribute('aria-label');
      speed.setAttribute('aria-label', text[8]);
      speed.closest('details').querySelector('summary').setAttribute('aria-label', text[8]);
      const lang = document.documentElement.lang;
      volume.setAttribute('aria-label', volumeLabels[lang] || volumeLabels.en);
      volume.closest('details').querySelector('summary').setAttribute('aria-label', volume.getAttribute('aria-label'));
      position.setAttribute('aria-label', timelineLabels[lang] || timelineLabels.en);
      position.disabled = !track || Boolean(pauseTimer);
      find('[data-chapter="next"]').setAttribute('aria-label', loc('action.next', 'Next'));
      find('[data-chapter="previous"]').setAttribute('aria-label', loc('action.previous', 'Previous'));
      for (const direction of ['next', 'previous']) {
        find('[data-chapter="' + direction + '"]').disabled = chapterPosition(direction) < 0 || Boolean(pauseTimer);
      }
      syncTimeline();
      const terminal = find('[data-terminal]');
      terminal.title = text[9];
      terminal.setAttribute('aria-label', text[9]);
      editor.querySelector('strong').textContent = text[9];
      syncAssistant();
      fontSmaller.setAttribute('aria-label', loc('action.decreaseFont', 'A−'));
      fontLarger.setAttribute('aria-label', loc('action.increaseFont', 'A+'));
      [editor.querySelector('[data-help]'), clear, save].forEach((node, i) => {
        node.setAttribute('aria-label', toolLabels()[i]);
        node.title = toolLabels()[i];
      });
      help.querySelector('strong').textContent = toolLabels()[0];
      syncPresets();
      editor.querySelector('[data-apply]').setAttribute('aria-label', text[13]);
      if (!state) return;
      const meta = find('.recitation-meta');
      const native = ['ar', 'ur'].includes(lang);
      meta.querySelector('strong').textContent = track?.name || state.name || (native ? 'الفاتحة' : 'Al-Fātiḥah');
      meta.querySelector('small').textContent = native ? 'محمود خليل الحصري' : 'Mahmoud Khalil Al-Husary';
      findAllSkips().forEach(button => { button.disabled = !track || Boolean(pauseTimer);
        button.setAttribute('aria-label', (Number(button.dataset.skip) > 0 ? '+' : '−') + '5 s'); });
      confirmation.querySelector('label span').textContent = text[10];
      confirmation.querySelector('[value="download"]').textContent = text[2];
      confirmation.querySelector('[value="cancel"]').textContent = loc('action.cancel', 'Cancel');
      if (!form.elements.first) {
        const field = name => '<section data-repeat-group="' + name + '"><label><span></span><input name="' + name +
          '" type="number" value="1" min="1" max="10" required><button type="button" data-count-for="' + name +
          '"></button></label><label><span></span><input name="' + name + 'Pause" type="number" value="0" min="0" max="3600" step=".5" required></label></section>';
        repeatDialog.querySelector('.recitation-repeat-fields').innerHTML =
          '<input type="number" name="first" hidden><input type="number" name="last" hidden>' +
          field('range') + field('verse') + '<section data-repeat-group="verse"><label><span></span><input name="smart" type="checkbox" role="switch"></label><small data-smart-hint></small></section>';
        repeatDialog.querySelectorAll('input').forEach(input => input.setAttribute('form', form.id));
        repeatDialog.querySelectorAll('[data-count-for]').forEach(button => {
          button.onclick = () => chooseCount(button.dataset.countFor);
        });
      }
      if (form.dataset.wird !== state.identity) {
        form.dataset.wird = state.identity;
        form.elements.first.value = state.first;
        form.elements.last.value = state.last;
        form.elements.range.value = 1;
        form.elements.verse.value = 1;
        form.elements.smart.checked = false;
      }
      syncRepeats();
      const uiDir = document.documentElement.dir || 'rtl';
      for (const dlg of [confirmation, editor, help, downloads, picker, repeatDialog, countDialog]) {
        if (dlg) dlg.dir = uiDir;
      }
      form.dir = uiDir;
      for (const button of [firstButton, lastButton]) {
        button.querySelector('small').textContent = boundaryLabel(button.dataset.boundary);
        button.querySelector('strong').textContent = verseLabel(state, form.elements[button.dataset.boundary].valueAsNumber);
      }
    }
    const findAllSkips = () => [...root.querySelectorAll('[data-skip]')];

    function rules(first, last, source = ruleText, diagnostics = null, scopeState = null, blockUnit = null) {
      const state = scopeState || context();
      const warnings = [];
      const warn = (line, code, reason) => { if (!warnings.some(w => w.line === line && w.code === code)) warnings.push({ line, code, message: '[Warning ' + code + '] ' + (line + 1) + ' — ' + reason }); };
      const parsed = [];
      const explanations = [];
      const scopes = ['juz', 'hizb', 'rub', 'page', 'ayah'];
      const lines = source.split(/\r?\n/).map(line => line.replace(/\/\/.*$/, '').replace(/(\d)\s*\.\.\.\s*(?=\d)/g, '$1..'));
      const firstCommand = lines.findIndex(text => text.trim());
      const global = firstCommand >= 0 && /^use global;$/i.test(lines[firstCommand].trim());
      if (global) explanations.push({ line: firstCommand, action: 'global' });
      const allowed = type => {
        if (type === 'surah') return true;
        const minimum = state.unit === 'surah' ? scopes.indexOf('page') : scopes.indexOf(state.unit);
        return scopes.indexOf(type) >= minimum;
      };
      const endpoints = new Map();
      // [<Category> Error <CODE>] line:column — message. Categories and codes are stable: tools and models rely on them.
      const report = (line, column, reason, kind = 'Syntax', code = '') => {
        const message = '[' + kind + ' Error' + (code ? ' ' + code : '') + '] ' + (line + 1) + ':' + column + ' — ' + reason;
        if (!diagnostics) throw Error(message);
        diagnostics.set(line, { message, column });
      };
      if (!scopeState && lines.some(text => /\{\s*;?$/.test(text.trim()) || /^\}/.test(text.trim())))
        return blockRules(first, last, lines, report, warn, warnings, state, global, firstCommand, diagnostics);
      let repeatSeen = false;
      let automaticLine, automaticMax = null;
      const autoRe = /^automatic\s+(?:repeat\s+ayah|ayah\s+repeat)(?:\s*(?:=\s*)?(\d+)\s*(times)?)?\s*;?$/i;
      function endpoint(line, raw, side, type, id, verseId, fromBounds) {
        if (repeatSeen) { report(line, 1, 'Place ' + (fromBounds ? 'bounds' : 'start and end') + ' before repeat and pause rules', 'Order', 'ORD01'); return; }
        if (endpoints.has(side)) { report(line, 1, fromBounds ? 'Use either one bounds line or start/end, not both' : 'Set ' + side + ' only once', 'Duplicate', fromBounds ? 'DUP03' : 'DUP02'); return; }
        if (!allowed(type)) { report(line, 1, 'Unit ' + type + ' is larger than this Wird (' + state.unit + ')', 'Bounds', 'BND01'); return; }
        if (verseId && type !== 'surah') { report(line, 1, 'An ayah can qualify only a surah boundary', 'Bounds', 'BND02'); return; }
        const bounds = verseId ? null : state.bounds(type, Number(id), global);
        const result = verseId ? state.resolveBoundary(Number(id), Number(verseId), global) :
          bounds && bounds[0] >= state.first && bounds[1] <= state.last
            ? { value: side === 'start' ? bounds[0] : bounds[1] }
            : { field: 'surah', error: 'Boundary is outside the current Wird or has no audio in this pilot' };
        if (result.error) {
          const column = raw.search(result.field === 'surah' ? /\d/ : /\d+\s*;?\s*$/) + 1, value = result.field === 'ayah' && result.error.includes('does not exist');
          report(line, column, result.error, value ? 'Value' : 'Bounds', value ? 'VAL05' : 'BND03'); return;
        }
        endpoints.set(side, { value: result.value, line, verseQualified: Boolean(verseId) });
        explanations.push({ line, action: side, unit: type, from: Number(id), to: Number(id), numbered: true, position: result.value, verseId, viaBounds: fromBounds });
      }
      for (const [line, raw] of lines.entries()) {
        const text = raw.trim();
        if (!text || (global && line === firstCommand)) continue;
        const autoMatch = autoRe.exec(text);
        if (autoMatch) {
          if (automaticLine !== undefined) report(line, 1, 'Set automatic repeat ayah only once', 'Duplicate', 'DUP01');
          else if (autoMatch[1] === undefined) {
            report(line, raw.search(/\S/) + 1, 'automatic repeat ayah requires a maximum repeat count from 1 to 10, e.g. automatic repeat ayah 3 times', 'Value', 'VAL02');
          } else {
            const cap = Number(autoMatch[1]);
            if (!Number.isInteger(cap) || cap < 1 || cap > 10) {
              report(line, raw.indexOf(autoMatch[1]) + 1, 'Use a whole repeat count from 1 to 10, optionally followed by times', 'Value', 'VAL02');
              continue;
            }
            automaticMax = cap;
            automaticLine = line;
          }
          continue;
        }
        if (/^bounds\b/i.test(text)) {
          const m = /^bounds\s+(juz|hizb|rub|surah|page)\s+([1-9]\d*)(?:\s+ayah\s+([1-9]\d*))?\s*(?:->|→)\s*(juz|hizb|rub|surah|page)\s+([1-9]\d*)(?:\s+ayah\s+([1-9]\d*))?\s*;?$/i.exec(text);
          if (!m) { report(line, 1, 'Expected bounds <unit> <n> [ayah <a>] -> <unit> <n> [ayah <a>]', 'Syntax', 'SYN08'); continue; }
          if (m[1].toLowerCase() !== m[4].toLowerCase()) { report(line, 1, 'Both sides of bounds must use the same unit', 'Bounds', 'BND05'); continue; }
          endpoint(line, raw, 'start', m[1].toLowerCase(), m[2], m[3], true);
          endpoint(line, raw, 'end', m[4].toLowerCase(), m[5], m[6], true);
          continue;
        }
        if (!/^(start|end)\b/i.test(text)) { repeatSeen = true; continue; }
        const match = /^(start|end)\s+(juz|hizb|rub|surah|page)\s+([1-9]\d*)(?:\s+ayah\s+([1-9]\d*))?\s*;?$/i.exec(text);
        if (!match) { report(line, 1, 'Expected start or end, one unit and its number, optionally followed by an ayah for surah', 'Syntax', 'SYN01'); continue; }
        const [, keyword, unit, id, verseId] = match;
        endpoint(line, raw, keyword.toLowerCase(), unit.toLowerCase(), id, verseId, false);
      }
      first = endpoints.get('start')?.value ?? first;
      last = endpoints.get('end')?.value ?? last;
      if (!Number.isInteger(first) || !Number.isInteger(last) || first < state.first || last > state.last || first > last) {
        report(endpoints.get('end')?.line ?? endpoints.get('start')?.line ?? 0, 1, 'The start must be at or before the end, within the Wird', 'Bounds', 'BND04');
        return { first, last, parsed, explanations, automatic: false, warnings };
      }
      const aliases = { a: 'ayah', p: 'page', j: 'juz', h: 'hizb', r: 'rub', s: 'surah' };
      const unitPattern = '(ayah|page|surah|hizb|juz|rub|a|p|s|h|j|r)';
      const indexPattern = '([1-9]\\d*)(?:\\s*\\.\\.\\s*([1-9]\\d*))?';
      const targetPattern = new RegExp('^(?:(all|relative|\\*|%)\\s*)?' + unitPattern +
        '(?:\\s*' + indexPattern + ')?(?:\\s+in\\s+(?:(wird)|' + unitPattern + '\\s*' + indexPattern + '))?$', 'i');
      const unitName = name => aliases[name] ?? name;
      const clip = (a, b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
      const overlaps = (a, b) => a[0] <= b[1] && b[0] <= a[1];
      const contains = (a, b) => a[0] <= b[0] && a[1] >= b[1];
      const playable = [first, last];
      const where = position => (state.chapterAt?.(position)?.number ?? '?') + ':' + (state.verseNumber?.(position) ?? position);

      function unitsWithin(unit, scope) {
        const ranges = [];
        for (let index = 1, bounds; (bounds = state.bounds(unit, index, false)); index++) {
          if (overlaps(bounds, scope)) ranges.push(bounds);
        }
        return ranges;
      }

      // Inline modifiers on a repeat line, in any order after the target: clip | speed <x> | pause <reply|between> <d>(s|min).
      // Normalised to the canonical repeat line plus an inline pause line for the same target. A dedicated line always wins.
      const commands = [];
      for (const [line, raw] of lines.entries()) {
        const text = raw.trim();
        if (!text || (global && line === firstCommand) || /^(start|end|bounds)\b/i.test(text) || autoRe.test(text)) continue;
        const head = /^repeat\s+(.+?)\s*=\s*(\d+(?:\.\d+)?)\s*(times)?\s*;?$/i.exec(text);
        if (!head || !/\s(?:clip|speed|pause)(?=\s|$)/i.test(' ' + head[1])) { commands.push([line, raw, text, false]); continue; }
        let core = ' ' + head[1], clipFound = false, speedValue, pauseSpec, bad = '';
        core = core.replace(/\s+pause(?:\s+(reply|replay|between)\s+(\d+(?:\.\d+)?)\s*(s|min)(?=\s|$))?/gi, (match, tag, value, suffix) => {
          if (!tag) bad = 'Inline pause needs reply or between and a duration, e.g. pause reply 2s';
          else if (pauseSpec) bad = 'Write the inline pause only once';
          else pauseSpec = { tag: tag.toLowerCase(), value, suffix: suffix.toLowerCase() };
          return ' ';
        });
        core = core.replace(/\s+speed(?:\s+(\d+(?:\.\d+)?))?(?=\s|$)/gi, (match, value) => {
          if (!value) bad = 'Inline speed needs a value, e.g. speed 1.25';
          else if (speedValue !== undefined) bad = 'Write the inline speed only once';
          else speedValue = value;
          return ' ';
        });
        core = core.replace(/\s+clip(?=\s|$)/gi, () => { if (clipFound) bad = 'Write clip only once'; clipFound = true; return ' '; });
        core = core.replace(/\s+/g, ' ').trim();
        if (bad) { report(line, raw.search(/\S/) + 1, bad, 'Syntax', 'SYN05'); continue; }
        const tail = clipFound ? ' clip' : '';
        commands.push([line, raw, 'repeat ' + core + tail + (speedValue !== undefined ? ' speed ' + speedValue : '') + ' = ' + head[2] + (head[3] ? ' times' : ''), false]);
        if (pauseSpec) commands.push([line, raw, 'pause ' + pauseSpec.tag + ' ' + core + tail + ' = ' + pauseSpec.value + pauseSpec.suffix, true]);
      }
      for (const [line, raw, text, inlineRule] of commands) {
        const generalSpeed = /^set\s+speed\s*=\s*(\d+(?:\.\d+)?)\s*;?$/i.exec(text);
        if (generalSpeed) {
          const rate = Number(generalSpeed[1]);
          if (rate < .75 || rate > 1.5) report(line, raw.indexOf(generalSpeed[1]) + 1, 'Speed must be between 0.75 and 1.5', 'Value', 'VAL01');
          else {
            parsed.push({ speedOnly: true, rate, bounds: playable, declaration: playable, specificity: -1, scopeRank: 0 });
            explanations.push({ line, action: 'speed', rate });
          }
          continue;
        }
        const scopedSpeed = /^set\s+(.+?)\s+speed\s*=\s*(\d+(?:\.\d+)?)\s*;?$/i.exec(text);
        const command = /^(repeat|pause)\s+(?:(reply|replay|each|between)\s+)?(.+?)\s*=\s*(\d+(?:\.\d+)?)\s*(times|min|s)?\s*;?$/i.exec(text);
        const repeatOrPause = text.includes('=') && command;
        const targetText = scopedSpeed?.[1] ?? repeatOrPause?.[3];
        const inline = repeatOrPause?.[1]?.toLowerCase() === 'repeat' && /\s+speed\s+(\d+(?:\.\d+)?)$/i.exec(targetText);
        const originalTarget = inline ? targetText.slice(0, inline.index) : targetText;
        const eachRequested = (!scopedSpeed && command?.[2]?.toLowerCase()==='each') || /^each\s+/i.test(originalTarget || '');
        const targetSpec = originalTarget?.replace(/^each\s+/i, '');
        const clipRequested = /\s+clip$/i.test(targetSpec || '');
        const target = targetSpec && targetPattern.exec(clipRequested ? targetSpec.replace(/\s+clip$/i, '') : targetSpec);
        // most common mistake (people and models): inline options written after the count
        const lateOption = /^\s*(repeat|set)\b[^=]*=\s*\d+(?:\.\d+)?s?\s+(pause|speed|clip)\b/i.exec(raw);
        if (!target && lateOption) {
          report(line, raw.search(/=\s*\d/) + 1, 'Inline options (pause, speed, clip) go before "=", e.g. repeat each all ayah pause reply 2s = 3', 'Syntax', 'SYN09');
          continue;
        }
        if (!target) {
          report(line, raw.search(/\S/) + 1, 'Expected repeat, pause reply/between, or set speed', 'Syntax', 'SYN02');
          continue;
        }
        const rate = scopedSpeed || inline ? Number(scopedSpeed?.[2] ?? inline[1]) : undefined;
        const delay = !scopedSpeed && command[1].toLowerCase() === 'pause';
        const timing = !scopedSpeed && !(command[1].toLowerCase()==='repeat' && command[2]?.toLowerCase()==='each') && command[2]?.toLowerCase();
        const suffix = scopedSpeed ? undefined : command[5]?.toLowerCase();
        const value = scopedSpeed ? 1 : Number(command[4]);
        const amount = delay ? value * (suffix === 'min' ? 60000 : 1000) : value;
        const modifier = target[1]?.toLowerCase();
        const all = modifier === 'all' || modifier === '*';
        const relative = modifier === 'relative' || modifier === '%';
        const unit = unitName(target[2].toLowerCase());
        const outer = target[6] && unitName(target[6].toLowerCase());
        const from = Number(target[3] || 1);
        const to = Number(target[4] || from);
        const outerFrom = Number(target[7] || 1);
        const outerTo = Number(target[8] || outerFrom);
        const verse = unit === 'ayah';
        const verseLayer = verse && (eachRequested || (!target[4] && !all));
        const unitBlock = !verse && !eachRequested && (Boolean(target[4]) || all || !target[3]);
        const boundary = timing === 'between' ? ((verse ? !verseLayer : unitBlock) ? 'block' : unit) : undefined;
        const fail = (reason, kind = 'Value', token = targetText, code = '') => report(line, raw.indexOf(token) + 1, reason, kind, code);
        if (rate !== undefined && (rate < .75 || rate > 1.5)) {
          fail('Speed must be between 0.75 and 1.5', 'Value', scopedSpeed?.[2] ?? inline[1], 'VAL01'); continue;
        }

        if (delay && command[2]?.toLowerCase()==='each') { fail('pause each is no longer supported; use pause reply each or pause between each', 'Syntax', targetText, 'SYN03'); continue; }
        if (!delay && timing) { fail('Replay and between are pause keywords', 'Syntax', targetText, 'SYN04'); continue; }
        if (delay ? !['s', 'min'].includes(suffix) || amount > 3600000 :
          ![undefined, 'times'].includes(suffix) || !Number.isInteger(value) || value < 1 || value > 10) {
          fail(delay ? 'Use a duration from 0s to 60min' : 'Use a whole repeat count from 1 to 10, optionally followed by times', 'Value', raw.slice(raw.indexOf('=') + 1).trim(), delay ? 'VAL03' : 'VAL02');
          continue;
        }
        if (![from, to, outerFrom, outerTo].every(Number.isSafeInteger) || from > to || outerFrom > outerTo) {
          fail('Range bounds must be safe integers in ascending order', 'Range', targetText, 'RNG01'); continue;
        }
        if ((!verse && !allowed(unit) && !(scopedSpeed && unit === 'surah')) || 
          (outer && (outer === 'ayah' || !allowed(outer)))) {
          fail('This unit or nesting is unavailable for the current Wird', 'Scope', targetText, 'SCP01'); continue;
        }
        if ((relative && (!verse || !target[3])) || (!verse && all && target[3]) || (delay && !timing && verse)) {
          fail('Use relative with a numbered ayah target and reply or between with an ayah pause', 'Syntax', targetText, 'SYN06'); continue;
        }

        if (clipRequested && all) { fail('all and clip cannot be combined; choose the full scope or an explicit clipped target', 'Syntax', targetText, 'SYN07'); continue; }
        if (clipRequested && !outer && !target[5]) { fail('clip requires an explicit in container', 'Container', targetText, 'CNT01'); continue; }
        const outerFirst = outer && state.bounds(outer, outerFrom, global);
        const outerLast = outer && state.bounds(outer, outerTo, global);
        if (outer && (!outerFirst || !outerLast)) { fail('No ' + outer + ' ' + (outerFrom === outerTo ? outerFrom : outerFrom + '..' + outerTo) + ' in this Wird', 'Container', targetText, 'CNT02'); continue; }
        if (outer && !overlaps(playable, [outerFirst[0], outerLast[1]])) { fail('The container is outside the playback range', 'Container', targetText, 'CNT03'); continue; }
        // A container always intersects the playback range (start/end): automatic and not configurable.
        const declaredContainer = outer ? clip([outerFirst[0], outerLast[1]], playable) : [state.first,state.last];
        const scope = outer ? declaredContainer : playable;
        let selected;
        let specificity;
        let declaration;
        let unitSizes;
        if (verse) {
          const ordinalScope = relative && outer ? declaredContainer : scope;
          const length = ordinalScope[1] - ordinalScope[0] + 1;
          if (relative && (from > length || (!clipRequested && to > length))) {
            fail('Relative ayah positions in this scope are 1..' + length, 'Range', targetText, 'RNG02'); continue;
          }
          if (!target[3] || relative) {
            const ordinal = [ordinalScope[0]+from-1,Math.min(ordinalScope[1],ordinalScope[0]+to-1)];
            if (relative && !overlaps(ordinal,scope)) { fail('No relative ayah remains inside the playback scope', 'Target', targetText, 'TGT02'); continue; }
            if (relative && !clipRequested && !contains(scope,ordinal)) { fail('The full relative ayah interval must be inside its scope', 'Target', targetText, 'TGT03'); continue; }
            selected = [all ? scope : relative ? (clipRequested ? clip(ordinal,scope) : ordinal) : [scope[0]+from-1,Math.min(scope[1],scope[0]+to-1)]];
          } else {
            const matches = [];
            let previous;
            for (let position = scope[0]; position <= scope[1]; position++) {
              const number = state.verseNumber?.(position) ?? position;
              if (number < from || number > to) { previous = undefined; continue; }
              if (previous && number > (state.verseNumber?.(position - 1) ?? position - 1)) {
                previous[1] = position;
              } else {
                previous = [position, position];
                matches.push(previous);
              }
            }
            if (!all && matches.length > 1) { fail('Ayah ' + (from === to ? from : from + '..' + to) + ' appears more than once here (' + matches.map(run => where(run[0])).join(', ') + '); add in surah, or use all', 'Ambiguity', targetText, 'AMB01'); continue; }
            selected = matches;
          }
          specificity = all && !target[3] ? 0 : from === to ? (all ? 3 : 4) : all ? 1 : 2;
          declaration = scope;
        } else {
          const relativeUnits = unitsWithin(unit, outer ? declaredContainer : scope);
          const resolve = index => outer ? relativeUnits[index - 1] : state.bounds(unit, index, global);
          const endpoints = target[3] ? [resolve(from), resolve(to)] : [];
          if (target[3] && endpoints.some(range => !range)) { fail('No ' + unit + ' ' + (endpoints[0] ? to : from) + (outer ? ' in this ' + outer + ' container' : ' in this Wird'), 'Target', targetText, 'TGT04'); continue; }
          // A surah without container may be partly outside the playback range (Wird edge): its inside part is used.
          const autoClip = unit === 'surah' && !outer && !clipRequested;
          if (autoClip && target[3] && endpoints.some(range => !overlaps(range, scope))) { fail(unit + ' ' + (overlaps(endpoints[0], scope) ? to : from) + ' is outside the playback range', 'Target', targetText, 'TGT05'); continue; }
          const partial = target[3] && !clipRequested && !autoClip && endpoints.find(range => !contains(scope, range));
          if (partial && !overlaps(partial, scope)) { fail(unit + ' ' + (partial === endpoints[0] ? from : to) + ' is outside ' + (outer ? 'this container' : 'the playback range'), 'Target', targetText, 'TGT05'); continue; }
          if (partial) { fail(unit + ' ' + (partial === endpoints[0] ? from : to) + ' is only partly inside ' + (outer ? 'this container' : 'the playback range') + ' (' + where(Math.max(partial[0], scope[0])) + '–' + where(Math.min(partial[1], scope[1])) + '); add clip', 'Target', targetText, 'TGT06'); continue; }
          const extent = target[3] ? [endpoints[0][0], endpoints[1][1]] : scope;
          if (clipRequested && !overlaps(extent,scope)) { fail('No intersection remains after clip', 'Target', targetText, 'TGT07'); continue; }
          const chosenUnits = relativeUnits.filter(range => overlaps(range, scope) && overlaps(range, extent));
          // Surahs have no fixed place in juz/hizb/rub/page ordering. Compare original sizes, before clipping.
          if (autoClip && chosenUnits.some(range => !contains(scope, range))) warn(line, 'TGT10', 'Only the part of the surah inside the playback range is used');
          if (!clipRequested && !autoClip && chosenUnits.some(range => !contains(scope, range))) {
            const cut = chosenUnits.find(range => !contains(scope, range));
            fail('A ' + unit + ' is only partly inside ' + (outer ? 'this container' : 'the playback range') + ' (' + where(Math.max(cut[0], scope[0])) + '–' + where(Math.min(cut[1], scope[1])) + '); add clip', 'Target', targetText, 'TGT06'); continue;
          }
          if (unitBlock && chosenUnits.length > 1) {
            const merged = [chosenUnits[0][0], chosenUnits[chosenUnits.length - 1][1]];
            selected = [clipRequested || autoClip ? clip(merged, scope) : merged];
            const declaredMerged = outer ? clip(merged, [outerFirst[0], outerLast[1]]) : merged;
            unitSizes = [declaredMerged[1] - declaredMerged[0] + 1];
          } else {
            selected = clipRequested || autoClip ? chosenUnits.map(range=>clip(range,scope)) : chosenUnits;
            unitSizes = chosenUnits.map(range => { const declared = outer ? clip(range,[outerFirst[0],outerLast[1]]) : range; return declared[1]-declared[0]+1; });
          }
          specificity = 1;
          declaration = clip(extent, scope);
        }
        if (!selected.length) { fail('No ayah or unit matches this target in the playback range', 'Target', targetText, 'TGT08'); continue; }

        if (!clipRequested && verse && target[3] && !relative && selected.some(bounds =>
          (state.verseNumber?.(bounds[0]) ?? bounds[0]) !== from ||
          (state.verseNumber?.(bounds[1]) ?? bounds[1]) !== to)) {
          fail('The full requested ayah interval must exist inside its scope; implicit clipping is not allowed', 'Target', targetText, 'TGT09'); continue;
        }
        const explicit = verseLayer && !(all && !target[3]);
        if (verse && !verseLayer) { specificity=1;unitSizes=selected.map(bounds=>bounds[1]-bounds[0]+1); }
        if (verseLayer && eachRequested && target[3] && from===to) specificity=3;
        const scopeRank = outer ? 1 : 0;
        const candidates = selected.map((bounds, index) => ({ line, inline:Boolean(inlineRule), delay, verse:verseLayer, bounds, amount, boundary, explicit, each:eachRequested, specificity, declaration, scopeRank, rate, unit, clipped:clipRequested, unitSize:clipRequested ? bounds[1]-bounds[0]+1 : unitSizes?.[index], speedOnly: Boolean(scopedSpeed) }));
        const overlapsWithoutNesting = (a, b) => overlaps(a, b) && !contains(a, b) && !contains(b, a);
        if (parsed.some(rule => Boolean(rule.inline) === Boolean(inlineRule) && rule.speedOnly === Boolean(scopedSpeed) && rule.verse === verseLayer && rule.delay === delay &&
          rule.boundary === boundary &&
          candidates.some(candidate => (verseLayer || Boolean(rule.clipped) === clipRequested) && (verseLayer ? rule.specificity === specificity : rule.unitSize === candidate.unitSize) && overlaps(rule.bounds, candidate.bounds) &&
            (overlapsWithoutNesting(rule.bounds, candidate.bounds) ||
              (contains(rule.bounds, candidate.bounds) && contains(candidate.bounds, rule.bounds) &&
                overlapsWithoutNesting(rule.declaration, declaration)))))) {
          fail('Overlapping targets of equal specificity must be nested', 'Conflict', targetText, 'CNF01'); continue;
        }
        parsed.push(...candidates);
        explanations.push({ line, action: scopedSpeed ? 'speed' : delay ? (boundary ? 'between' : 'reply') : 'repeat',
          rate, amount, unit, from, to, numbered: Boolean(target[3]), all, relative,
          outer, outerFrom, outerTo, each:eachRequested, block:(verse&&!verseLayer)||unitBlock, clip:clipRequested });
      }
      // Surah priority: tell the user where a surah rule overrides page / rub / hizb / juz rules.
      const playRules = parsed.filter(rule => !rule.verse && !rule.speedOnly && !rule.delay);
      for (const rule of playRules.filter(rule => rule.unit === 'surah'))
        if (playRules.some(other => ['page', 'rub', 'hizb', 'juz'].includes(other.unit) && overlaps(rule.bounds, other.bounds)))
          warn(rule.line, 'PRI01', 'This surah takes priority over every page, rub, hizb or juz it overlaps; ayah rules inside it still apply');
      const automatic = automaticLine !== undefined;
      const hasSmartCap = automaticMax !== null || parsed.some(rule => !rule.delay && !rule.speedOnly && !rule.boundary && !rule.each && rule.amount > 1);
      if (automaticLine !== undefined) explanations.push({ line: automaticLine, action: hasSmartCap ? 'automatic' : 'automaticInactive', amount: automaticMax });
      explanations.sort((a, b) => a.line - b.line);
      return { first, last, parsed, automatic, automaticMax, explanations, global, warnings };
    }
    // ---------- Blocks: repeat <target> { … } [= n] [pause reply d] [pause between d] ----------
    // Each instance of the header target (every page of a page range, each ayah with each, one run for an ayah range, every
    // surah…) plays the body as if it were the whole Wird, in written order (no priority between blocks). Numbers inside are
    // local to the instance and use global; does not apply inside. Lines outside blocks are ignored with a warning (BLK10).
    function blockRules(first, last, lines, report, warn, warnings, state, global, firstCommand, diagnostics) {
      const explanations = [], blocks = [], order = { ayah: 0, page: 1, rub: 2, hizb: 3, juz: 4 };
      const isBound = text => /^(start|end|bounds)\b/i.test(text);
      const spans = []; let open = null;
      lines.forEach((raw, line) => {
        const text = raw.trim(); if (!text) return;
        if (/\{\s*;?$/.test(text)) { if (open) { report(line, 1, 'Blocks cannot be nested', 'Block', 'BLK02'); return; } open = { open: line, body: [] }; return; }
        if (/^\}/.test(text)) { if (!open) { report(line, 1, 'This } closes no block', 'Block', 'BLK03'); return; } open.close = line; spans.push(open); open = null; return; }
        if (open) open.body.push(line);
      });
      if (open) report(open.open, 1, 'This block is never closed with }', 'Block', 'BLK01');
      const inBlock = new Set(spans.flatMap(span => [span.open, span.close, ...span.body]));
      if (open) [open.open, ...open.body].forEach(line => inBlock.add(line));
      const firstBlock = spans.length ? spans[0].open : open ? open.open : Infinity;
      lines.forEach((raw, line) => {
        const text = raw.trim();
        if (!text || inBlock.has(line) || (global && line === firstCommand)) return;
        if (isBound(text)) { if (line > firstBlock) report(line, 1, 'Place bounds or start/end before the first block', 'Order', 'ORD02'); return; }
        warn(line, 'BLK10', 'This line is outside every block and will be ignored; write it inside the block it belongs to');
        explanations.push({ line, action: 'ignored' });
      });
      // explicit playback range (bounds / start / end before the blocks) and the global flag
      const head = rules(first, last, lines.map((raw, line) => (global && line === firstCommand) || (!inBlock.has(line) && isBound(raw.trim()) && line < firstBlock) ? raw : '').join('\n'), diagnostics);
      explanations.push(...head.explanations);
      const explicit = head.explanations.some(rule => rule.action === 'start' || rule.action === 'end');
      let minimum = Infinity, maximum = -Infinity;
      for (const span of spans) {
        const header = lines[span.open].trim().replace(/\s*\{\s*;?$/, ''), match = /^repeat\s+(.+)$/i.exec(header);
        if (!match || /=/.test(match[1])) { report(span.open, 1, 'A block starts with repeat <target> { (the count goes after })', 'Block', 'BLK04'); continue; }
        if (/^each\b/i.test(match[1].trim())) { report(span.open, 1, 'Do not use each on a block header; a block already runs per instance', 'Block', 'BLK12'); continue; }
        // the header target is judged by the ordinary rules on the playback range (numbering, containers, clip, surah rules);
        // non-ayah block headers expand per instance automatically (so repeat page 1..2 { ... } runs page 1 then page 2)
        const headerTarget = match[1].trim();
        const isAyahHeader = /^(?:(?:all|relative|\*|%)\s+)?(?:ayah|a)\b/i.test(headerTarget);
        const headerDiagnostics = new Map();
        const judged = rules(head.first, head.last, lines.map((raw, line) => line === span.open ? 'repeat ' + (isAyahHeader ? '' : 'each ') + headerTarget + ' = 1' : (global && line === firstCommand ? raw : '')).join('\n'), headerDiagnostics);
        if (headerDiagnostics.size) { for (const [line, error] of headerDiagnostics) { if (!diagnostics) throw Error(error.message); diagnostics.set(line, error); } continue; }
        const target = judged.explanations.find(rule => rule.line === span.open) || {}, unit = target.unit || 'ayah';
        const instances = [];
        for (const rule of judged.parsed) {
          if (rule.speedOnly || rule.delay) continue;
          if (rule.verse && rule.each) for (let position = rule.bounds[0]; position <= rule.bounds[1]; position++) instances.push([position, position]);
          else instances.push([rule.bounds[0], rule.bounds[1]]);
        }
        instances.sort((x, y) => x[0] - y[0]);
        // closing line: } [= n] [pause reply d] [pause between d], any order
        let rest = lines[span.close].trim().slice(1), count = 1, reply = 0, between = 0, tooLong = false;
        rest = rest.replace(/=\s*(\d+)\s*(?:times)?/i, (_, value) => { count = Number(value); return ' '; });
        rest = rest.replace(/pause\s+(reply|replay|between)\s+(\d+(?:\.\d+)?)\s*(s|min)\b/gi, (_, tag, value, suffix) => {
          const ms = Number(value) * (suffix.toLowerCase() === 'min' ? 60000 : 1000); if (ms > 3600000) tooLong = true;
          if (tag.toLowerCase() === 'between') between = ms; else reply = ms; return ' ';
        });
        if (rest.replace(/;/g, '').trim()) { report(span.close, 1, 'After } write = <count> and optionally pause reply <d> / pause between <d>', 'Block', 'BLK04'); continue; }
        if (!Number.isInteger(count) || count < 1 || count > 10) { report(span.close, 1, 'A block repeats 1 to 10 times', 'Block', 'BLK09'); continue; }
        if (tooLong) { report(span.close, 1, 'Use a duration from 0s to 60min', 'Value', 'VAL03'); continue; }
        for (const line of span.body) if (isBound(lines[line].trim())) report(line, 1, 'Bounds and start/end are not allowed inside a block', 'Block', 'BLK05');
        // units allowed inside: smaller than the block unit; surah and ayah blocks take ayah rules only (checked on the text first)
        const refused = new Set();
        for (const line of span.body) {
          if (/^use\s+global\s*;?$/i.test(lines[line].trim())) { report(line, 1, 'use global; belongs on the first line of the script; numbers inside a block are always local', 'Block', 'BLK11'); refused.add(line); continue; }
          const units = [...lines[line].matchAll(/\b(juz|hizb|rub|page|surah|ayah)\b/gi)].map(m => m[1].toLowerCase());
          for (const inner of units) {
            let why = null;
            if (unit === 'surah' && inner !== 'ayah') why = ['A surah block accepts ayah rules only', 'BLK08'];
            else if (unit === 'ayah' && inner !== 'ayah') why = ['An ayah block accepts ayah rules only', 'BLK07'];
            else if (unit !== 'ayah' && inner === unit) why = ['A block cannot contain its own unit type (' + unit + ')', 'BLK06'];
            else if (inner !== 'surah' && inner !== 'ayah' && order[inner] > order[unit]) why = ['Unit ' + inner + ' is larger than the block unit ' + unit, 'BLK07'];
            if (why) { report(line, 1, why[0], 'Block', why[1]); refused.add(line); break; }
          }
        }
        const body = new Set(span.body), source = lines.map((raw, line) => body.has(line) && !refused.has(line) && !isBound(raw.trim()) ? raw : '').join('\n');
        const runs = [];
        instances.forEach(([a, b], k) => {
          // the instance acts as the whole Wird: local unit numbering, absolute numbers ignored
          const scoped = { ...state, first: a, last: b, bounds: (u, id, absolute) => {
            if (absolute) return state.bounds(u, id, true);
            const list = []; for (let index = 1, range; (range = state.bounds(u, index, false)); index++) if (range[0] <= b && range[1] >= a) list.push(range);
            return list[id - 1];
          } };
          const local = new Map(), result = rules(a, b, source, local, scoped, unit);
          for (const [line, error] of local) {
            if (diagnostics?.has(line)) continue;
            const message = k ? error.message.replace(' — ', ' — (' + unit + ' instance ' + (k + 1) + ' of the block) ') : error.message;
            if (!diagnostics) throw Error(message);
            diagnostics.set(line, { ...error, message });
          }
          if (k === 0) {
            explanations.push(...result.explanations.map(rule => ({ ...rule, inBlock: true })));
            for (const note of result.warnings || []) if (!warnings.some(w => w.line === note.line && w.code === note.code)) warnings.push(note);
          }
          runs.push({ range: [a, b], result, state: scoped });
          minimum = Math.min(minimum, a); maximum = Math.max(maximum, b);
        });
        explanations.push({ line: span.open, action: 'blockOpen', unit, instances: instances.length, target }, { line: span.close, action: 'blockClose', count, reply, between });
        blocks.push({ line: span.open, unit, runs, count, reply, between });
      }
      explanations.sort((x, y) => x.line - y.line);
      const bounded = explicit || !blocks.length;
      return { first: bounded ? head.first : minimum, last: bounded ? head.last : maximum, parsed: [], blocks, automatic: false, explanations, global, warnings };
    }
    // Playlist: every instance of every block, in written order; reply = between repeats of one instance,
    // between = after an instance (before the next one).
    function blockParts(result, preview) {
      const all = [];
      result.blocks.forEach((block, blockIndex) => block.runs.forEach((run, runIndex) => {
        const lastRun = blockIndex === result.blocks.length - 1 && runIndex === block.runs.length - 1;
        for (let loop = 0; loop < block.count; loop++) {
          const parts = planParts(run.result, run.state, preview).map(part => ({ ...part }));
          if (!parts.length) continue;
          parts[parts.length - 1].waitAfter = loop < block.count - 1 ? block.reply : lastRun ? 0 : block.between;
          all.push(...parts);
        }
      }));
      return all;
    }

    function plan(preview) {
      const state = context();
      const fields = form.elements;
      if (!preview && !useCommandRange && !form.checkValidity()) throw Error('[Value Error] Check the playback range and repeat counts.');
      const result = preview ?? (useCommandRange ? rules(state.first, state.last) : rules(fields.first.valueAsNumber, fields.last.valueAsNumber, ''));
      const parts = result.blocks ? blockParts(result, preview) : planParts(result, state, preview);
      if (preview) return parts;
      sequence = parts;
      cursor = 0;
    }
    function planParts(result, state, preview) {
      const fields = form.elements;
      const { first, last, parsed: overrides, automatic, automaticMax = null } = result;
      const span = range => range[1] - range[0];
      const priority = rule => [rule.specificity, -span(rule.bounds), -span(rule.declaration), rule.scopeRank];
      const compare = (a, b) => {
        // A full dedicated line always beats an inline value (inline pauses written on a repeat line).
        if (Boolean(a.inline) !== Boolean(b.inline)) return a.inline ? -1 : 1;
        if (Boolean(a.verse) !== Boolean(b.verse)) return a.verse ? 1 : -1;
        // Block layer: an ayah range beats a surah, and a surah beats any page / rub / hizb / juz, whatever their sizes.
        const rank = rule => rule.unit === 'ayah' ? 3 : rule.unit === 'surah' ? 2 : 1;
        if (!a.verse && !b.verse && !a.speedOnly && !b.speedOnly && rank(a) !== rank(b)) return rank(a) - rank(b);
        if (!a.verse && Boolean(a.clipped) !== Boolean(b.clipped)) return a.clipped ? 1 : -1;
        if (!a.verse && a.clipped && b.clipped) return span(b.bounds)-span(a.bounds) || span(b.declaration)-span(a.declaration);

        if (!a.verse && !b.verse && Number.isFinite(a.unitSize) && Number.isFinite(b.unitSize)) {
          // Fewer original ayahs means a more specific unit, independent of its name.
          return b.unitSize-a.unitSize || span(b.declaration)-span(a.declaration) || a.scopeRank-b.scopeRank;
        }
        const right = priority(b);
        return priority(a).map((value, index) => value - right[index]).find(Boolean) ?? 0;
      };
      const best = predicate => overrides.reduce((winner, rule) =>
        predicate(rule) && (!winner || compare(rule, winner) >= 0) ? rule : winner, undefined);
      const lookup = (verse, delay, from, to) => best(rule =>
        !rule.speedOnly && !rule.boundary && rule.verse === verse && rule.delay === delay && rule.bounds[0] <= from && rule.bounds[1] >= to);
      const limit = preview || useCommandRange ? 1 : fields.verse.valueAsNumber;
      let longest = 1;
      for (let index = first; index <= last; index++) longest = Math.max(longest, state.words(index));
      // Standalone "automatic repeat ayah N [times]": scales each ayah by length up to N without hijacking block repeats.
      // The no-cap branch is only for internal legacy data; parsed DSL requires an explicit cap.
      const legacyAutomatic = automatic && automaticMax === null;
      const smartStates=new Map(),smartLongest=new Map();
      if (legacyAutomatic) for (let ayah=first;ayah<=last;ayah++) {
        const eligible=rule=>!rule.speedOnly&&!rule.boundary&&!rule.delay&&rule.bounds[0]<=ayah&&rule.bounds[1]>=ayah;
        const winner=best(eligible);
        const fixedEach=Boolean(best(rule=>eligible(rule)&&rule.each));
        const ceiling=winner?.amount ?? 1;
        smartStates.set(ayah,{winner,fixedEach,ceiling});
        if (!fixedEach && ceiling>1) smartLongest.set(winner,Math.max(smartLongest.get(winner)||1,state.words(ayah)));
      }
      const groups = [];
      for (let ayah = first; ayah <= last; ayah++) {
        const rule = legacyAutomatic ? undefined : lookup(false, false, ayah, ayah);
        const previous = groups.at(-1);
        if (previous && previous.rule === rule) previous.last = ayah;
        else groups.push({ first: ayah, last: ayah, rule });
      }
      const parts = [];
      const mediaFor = !preview && state.chapterAt ? ayah => loadedWird.get(state.chapterAt(ayah).number) : null;
      if (!preview && !mediaFor && first === 1) parts.push({ start: track.intro, end: track.basmala ?? track.verses[0], ayah: null });
      for (const group of groups) {
        const repeats = legacyAutomatic ? 1 : group.rule?.amount ?? (preview || useCommandRange ? 1 : fields.range.valueAsNumber);
        const repeatPause = lookup(false, true, group.first, group.last)?.amount ?? (!preview && !useCommandRange ? fields.rangePause.valueAsNumber * 1000 : 0);
        for (let loop = 0; loop < repeats; loop++) {
          if (!preview && !mediaFor && group.first === 1 && track.basmala != null)
            parts.push({ start: track.basmala, end: track.verses[0], ayah: 'basmala' });
          for (let ayah = group.first; ayah <= group.last; ayah++) {
            const media = mediaFor?.(ayah);
            const timing = media?.ayahs[ayah - media.start];
            if (media && ayah === media.start) {
              if (Number.isFinite(media.intro) && media.intro < (media.basmala ?? timing[0])) {
                parts.push({ media, start: media.intro, end: media.basmala ?? timing[0], ayah: null });
              }
              if (Number.isFinite(media.basmala) && media.basmala < timing[0]) {
                parts.push({ media, start: media.basmala, end: timing[0], ayah: { chapter: media.chapter, index: ayah } });
              }
            }
            const words = state.words(ayah);
            const rate = Math.max(1, words) / longest;
            const verseRule = lookup(true, false, ayah, ayah);
            const ceiling = verseRule?.amount ?? limit;
            const smart = !preview && !useCommandRange && fields.smart.checked;
            const smartState=smartStates.get(ayah);
            const count = automaticMax !== null
              ? (verseRule ? verseRule.amount : Math.max(1, Math.ceil(automaticMax * rate)))
              : legacyAutomatic
                ? smartState.fixedEach ? (verseRule?.amount ?? smartState.ceiling)
                  : smartState.ceiling>1 ? Math.max(1,Math.ceil(smartState.ceiling*Math.max(1,words)/(smartLongest.get(smartState.winner)||1))) : 1
                : smart && !verseRule?.explicit ? Math.max(1, Math.ceil(ceiling * rate)) : ceiling;
            const versePause = lookup(true, true, ayah, ayah)?.amount ?? (!preview && !useCommandRange ? fields.versePause.valueAsNumber * 1000 : 0);
            // Speed: a dedicated 'set <target> speed' line beats an inline 'speed x' on a repeat line; 'set speed = x' is the default.
            const covers = rule => rule.rate !== undefined && rule.bounds[0] <= ayah && rule.bounds[1] >= ayah;
            const playbackRate = (best(rule => covers(rule) && rule.speedOnly && rule.specificity !== -1) ?? best(rule => covers(rule) && !rule.speedOnly) ?? best(rule => covers(rule) && rule.speedOnly))?.rate;
            for (let repeat = 0; repeat < count; repeat++) parts.push({
              media, start: timing?.[0] ?? track?.verses?.[ayah - 1], end: timing?.[1] ?? (track?.verses?.[ayah] ?? track?.end),
              ayah, playbackRate,
              waitAfter: repeat < count - 1 ? versePause :
                ayah === group.last && loop < repeats - 1 ? repeatPause : 0,
            });
          }
        }
      }
      for (let i=0;i+1<parts.length;i++) {
        const current=parts[i];let following=i+1,next=parts[following];
        while(next&&!Number.isInteger(next.ayah))next=parts[++following];
        if(!next||current.waitAfter||!Number.isInteger(current.ayah)||next.ayah<=current.ayah)continue;
        const transition=best(rule=>rule.boundary&&rule.bounds[0]<=current.ayah&&rule.bounds[1]>=current.ayah&&
          (rule.boundary==='block' ? current.ayah===rule.bounds[1]
            : rule.boundary==='ayah' || state.crossesBoundary(rule.boundary,current.ayah,next.ayah)));
        if(transition)current.waitAfter=transition.amount;
      }
      return parts;
    }
    function seekPart() {
      const part = sequence[cursor];
      if (part.media && part.media !== track) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        track = part.media;
        objectUrl = URL.createObjectURL(track.blob);
        audio.src = objectUrl;
        sync();
      }
      applyRate();
      audio.currentTime = part.start;
      end = part.end;
      highlight(part.ayah);
    }
    function advance() {
        if (!sequence.length) return;
        const wait = sequence[cursor].waitAfter;
        cursor++;
        if (cursor >= sequence.length) {
          finishPlayback();
          return;
        }
        if (wait) {
          audio.pause();
          highlight(null);
          pauseTimer = setTimeout(() => {
            pauseTimer = 0;
            seekPart();
            audio.play().catch(() => { sync(); notice.textContent = language()[11]; });
          }, wait);
          sync();
          return;
        }
        const part = sequence[cursor];
        if ((!part.media || part.media === track) && !audio.ended && Math.abs(part.start - end) < .001) {
          end = sequence[cursor].end;
          applyRate();
          highlight(sequence[cursor].ayah);
        } else {
          seekPart();
          if (audio.paused) audio.play().catch(finishPlayback);
        }
    }
    function tick() {
      if (audio.paused) return;
      syncTimeline();
      if (audio.currentTime >= end) {
        advance();
      }
      playbackFrame = requestAnimationFrame(tick);
    }
    audio.addEventListener('play', () => { sync(); cancelAnimationFrame(playbackFrame); tick(); });
    audio.addEventListener('pause', sync);
    audio.addEventListener('ended', advance);
    function finishPlayback() {
      configuring = true;
      useCommandRange = false;
      resetPlan();
    }
    document.addEventListener('keydown', event => {
      if (!useCommandRange || root.hidden || !event.ctrlKey || event.altKey ||
          event.key.toLowerCase() !== 'c' ||
          event.target.closest?.('input, textarea, [contenteditable]') ||
          document.getSelection()?.type === 'Range') return;
      event.preventDefault();
      finishPlayback();
    });
    form.addEventListener('submit', event => event.preventDefault());
    function applyRate() {
      audio.playbackRate = sequence[cursor]?.playbackRate ?? Number(speed.value);
      speed.nextElementSibling.textContent = audio.playbackRate.toFixed(2) + '×';
      showSpeed(audio.playbackRate);
    }
    // The speed button always shows the effective rate, including per-ayah script rates.
    function showSpeed(rate) {
      const box = speed.closest('details');
      const angle = rate < 1 ? Math.max(-90, (rate - 1) / .25 * 90) : Math.min(90, (rate - 1) / .5 * 90);
      box.style.setProperty('--speed-angle', angle.toFixed(1) + 'deg');
      box.querySelector('.recitation-speed-value').textContent = digits(Number(rate.toFixed(2))) + '×';
      box.toggleAttribute('data-custom', Math.abs(rate - 1) > .001);
    }
    speed.addEventListener('input', applyRate);
    speed.closest('details').querySelector('summary').addEventListener('click', event => { if (useCommandRange) event.preventDefault(); });
    showSpeed(Number(speed.value));
    volume.addEventListener('input', () => {
      audio.volume = Number(volume.value);
      volume.nextElementSibling.textContent = Math.round(audio.volume * 100) + '%';
    });
    function resetPlan() {
      ++request;
      listen.disabled = false;
      if (confirmation.open) confirmation.close();
      clearTimeout(pauseTimer);
      pauseTimer = 0;
      audio.pause();
      sequence = [];
      applyRate();
      highlight(null);
      sync();
    }
    form.addEventListener('change', sync);
    const codeInput = editor.querySelector('textarea');
    // Code applied by Nabra while its page is shown: flag the editor tab instead of jumping away from the reply.
    codeInput.addEventListener('input',()=>{if(editor.dataset.page==='assistant')codeTab.classList.add('has-update');});
    const codeMirror = editor.querySelector('.recitation-code pre');
    const suggestion = document.createElement('span');
    suggestion.className = 'recitation-suggestion';
    suggestion.dir = 'ltr';
    suggestion.setAttribute('aria-hidden', 'true');
    const explanation = document.createElement('section');
    explanation.className = 'recitation-explanation';
    explanation.hidden = true;
    editor.querySelector('footer').before(explanation);
    // Drag handle under the code field: only the field's height changes, the explanation takes what is left.
    const resizer = document.createElement('div');
    resizer.className = 'recitation-resize'; resizer.setAttribute('role', 'separator'); resizer.setAttribute('aria-orientation', 'horizontal');
    editor.querySelector('.recitation-code').after(resizer);
    const setCodeHeight = height => {
      if (!height) { delete editor.dataset.codeSized; editor.style.removeProperty('--code-height'); return; }
      editor.dataset.codeSized = ''; editor.style.setProperty('--code-height', Math.round(height) + 'px');
    };
    try { setCodeHeight(Number(localStorage.getItem('mihrab.recitation.codeHeight')) || 0); } catch {}
    resizer.addEventListener('pointerdown', event => {
      event.preventDefault();
      const code = editor.querySelector('.recitation-code'), top = code.getBoundingClientRect().top;
      const max = editor.getBoundingClientRect().bottom - top - 140;
      resizer.setPointerCapture(event.pointerId);
      const move = e => setCodeHeight(Math.max(90, Math.min(max, e.clientY - top)));
      const up = () => {
        resizer.removeEventListener('pointermove', move);
        try { localStorage.setItem('mihrab.recitation.codeHeight', parseFloat(editor.style.getPropertyValue('--code-height')) || ''); } catch {}
      };
      resizer.addEventListener('pointermove', move);
      resizer.addEventListener('pointerup', up, { once: true });
      resizer.addEventListener('pointercancel', up, { once: true });
    });
    resizer.addEventListener('dblclick', () => { setCodeHeight(0); try { localStorage.removeItem('mihrab.recitation.codeHeight'); } catch {} });
    const examples = ['repeat each all ayah = 2', 'repeat all ayah = 3', 'repeat ayah 1..3 = 2', 'repeat each ayah 1..5 = 3', 'repeat relative ayah 1 = 2',
      'repeat page 1 = 2', 'repeat page 1..2 {', 'repeat each ayah 1..3 {', 'repeat surah 1 = 3', 'repeat surah 1 {', 'repeat surah 1 in page 5 clip = 2',
      'pause reply all ayah = 2s', 'pause between all ayah = 1s', 'pause between each all ayah = 1s', 'set speed = 1.2',
      'set ayah 1 speed = 1.1', 'set surah 1 speed = 1.2', 'automatic repeat ayah 4',
      'bounds surah 1 -> surah 1', 'bounds surah 1 ayah 1 -> surah 1 ayah 10', 'bounds page 1 -> page 2',
      'start surah 1', 'end surah 1', 'use global;'];
    // A line's shape without its numbers: an example whose shape is already written is not offered again.
    const shape = line => line.replace(/\/\/.*$/, '').trim().toLowerCase().replace(/\s*;$/, '').replace(/\d+(?:\.\d+)?/g, '#').replace(/\s*=.*$/, '');
    function completion() {
      const cursor = codeInput.selectionStart;
      if (cursor !== codeInput.selectionEnd || (codeInput.value[cursor] && codeInput.value[cursor] !== '\n')) return '';
      const before = codeInput.value.slice(0, cursor).split('\n');
      const prefix = before.at(-1).trimStart().toLowerCase();
      if (!prefix || prefix.startsWith('//')) return '';
      const row = before.length - 1;
      const otherLines = new Set(codeInput.value.split('\n').filter((_, index) => index !== row).map(shape));
      const example = examples.find(example => example.startsWith(prefix) && example !== prefix &&
        !otherLines.has(shape(example)));
      if (example) return example.slice(prefix.length);
      if (examples.includes(prefix.trim()) || !/^(repeat|pause|set|start|end|bounds)\s/.test(prefix)) return '';
      const word = /[a-z]+$/.exec(prefix)?.[0];
      const tokens = /\bin\s+[a-z]*$/.test(prefix) ? ['juz', 'hizb', 'rub', 'page', 'surah', 'wird'] :
        /^(start|end|bounds)\s+[a-z]*$|->\s*[a-z]*$/.test(prefix) ? ['surah', 'page', 'rub', 'hizb', 'juz'] :
        ['speed', 'ayah', 'reply', 'between', 'relative', 'all', 'in', 'clip', 'times', 'surah', 'page', 'rub', 'hizb', 'juz'];
      const match = word && tokens.find(token => token.startsWith(word) && token !== word);
      return match ? match.slice(word.length) + ' ' : '';
    }
    function showCompletion() {
      suggestion.remove();
      const suffix = document.activeElement === codeInput ? completion() : '';
      completeButton.hidden = !suffix;
      completeButton.textContent = suffix ? '⇥ ' + suffix.trim() : '';
      if (!suffix) return;
      const row = codeInput.value.slice(0, codeInput.selectionStart).split('\n').length - 1;
      suggestion.textContent = suffix;
      codeMirror.children[row]?.append(suggestion);
    }
    function acceptCompletion() {
      const suffix = completion();
      if (!suffix) return false;
      codeInput.setRangeText(suffix, codeInput.selectionStart, codeInput.selectionEnd, 'end');
      codeInput.dispatchEvent(new Event('input'));
      codeInput.focus();
      return true;
    }
    // A tappable completion chip: phones have no Tab key.
    const completeButton = document.createElement('button');
    completeButton.type = 'button'; completeButton.className = 'recitation-complete'; completeButton.dir = 'ltr'; completeButton.hidden = true;
    completeButton.addEventListener('pointerdown', event => { event.preventDefault(); acceptCompletion(); showCompletion(); });
    codeInput.after(completeButton);
    const indentUnit = '  ';
    function edit(text, start, end, caret) {
      codeInput.setRangeText(text, start, end, 'end');
      if (caret !== undefined) codeInput.selectionStart = codeInput.selectionEnd = caret;
      codeInput.dispatchEvent(new Event('input'));
      showCompletion();
    }
    // Typing helpers through beforeinput, so phone keyboards (no reliable keydown keys) get them too.
    codeInput.addEventListener('beforeinput', event => {
      const { selectionStart: start, selectionEnd: end, value } = codeInput;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const indent = /^[ \t]*/.exec(value.slice(lineStart, start))[0];
      if (event.inputType === 'insertText' && event.data === '{') {
        event.preventDefault();
        edit('{' + value.slice(start, end) + '}', start, end, start + 1 + (end - start));
      } else if (event.inputType === 'insertText' && event.data === '}' && start === end && value[start] === '}') {
        event.preventDefault();
        codeInput.selectionStart = codeInput.selectionEnd = start + 1;
      } else if (event.inputType === 'insertLineBreak' || (event.inputType === 'insertText' && event.data === '\n')) {
        event.preventDefault();
        if (/\{\s*$/.test(value.slice(lineStart, start)) && /^\s*\}/.test(value.slice(end, value.indexOf('\n', end) < 0 ? value.length : value.indexOf('\n', end)))) {
          const inner = '\n' + indent + indentUnit;
          edit(inner + '\n' + indent, start, end, start + inner.length);
        } else {
          const deeper = /\{\s*$/.test(value.slice(lineStart, start)) ? indentUnit : '';
          edit('\n' + indent + deeper, start, end);
        }
      } else if (event.inputType === 'deleteContentBackward' && start === end && value[start - 1] === '{' && value[start] === '}') {
        event.preventDefault();
        edit('', start - 1, start + 1);
      }
    });
    codeInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        // Desktop browsers fire beforeinput too; keydown only covers engines that do not.
        if (!('onbeforeinput' in codeInput)) return;
      }
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      if (!event.shiftKey && acceptCompletion()) { event.preventDefault(); return; }
      event.preventDefault();
      const { selectionStart: start, selectionEnd: end, value } = codeInput;
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      if (event.shiftKey) {
        const lineEnd = value.indexOf('\n', end) < 0 ? value.length : value.indexOf('\n', end);
        const block = value.slice(lineStart, lineEnd).split('\n');
        const removed = block.map(line => /^ {1,2}|^\t/.exec(line)?.[0].length || 0);
        if (!removed.some(Boolean)) return;
        codeInput.setRangeText(block.map((line, i) => line.slice(removed[i])).join('\n'), lineStart, lineEnd, 'preserve');
        codeInput.selectionStart = Math.max(lineStart, start - removed[0]);
        codeInput.selectionEnd = Math.max(codeInput.selectionStart, end - removed.reduce((a, b) => a + b, 0));
        codeInput.dispatchEvent(new Event('input'));
      } else if (start !== end && value.slice(start, end).includes('\n')) {
        const lineEnd = value.indexOf('\n', end - 1) < 0 ? value.length : value.indexOf('\n', end - 1);
        const block = value.slice(lineStart, lineEnd).split('\n');
        codeInput.setRangeText(block.map(line => indentUnit + line).join('\n'), lineStart, lineEnd, 'preserve');
        codeInput.selectionStart = start + indentUnit.length;
        codeInput.selectionEnd = end + indentUnit.length * block.length;
        codeInput.dispatchEvent(new Event('input'));
      } else edit(indentUnit, start, end);
    });
    for (const event of ['click', 'keyup', 'select', 'focus', 'blur', 'input']) codeInput.addEventListener(event, showCompletion);
    function explain(state, parsed, source = codeInput.value.split(/\r?\n/), host = explanation) {
      const text = (key, ar, en, values = {}) => {
        const id = 'reader.recitationExplain.' + key;
        const locale = window.mihrabLocale;
        if (locale?.has(id)) return locale.t(id, values);
        return tr(ar, en).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
      };
      const unitLabel = unit => ({
        juz: text('juz', 'الجزء', 'Juz'), hizb: text('hizb', 'الحزب', 'Hizb'),
        rub: text('rub', 'الربع', 'Rub'), page: text('page', 'الصفحة', 'Page'),
        surah: text('surah', 'السورة', 'Surah'), ayah: text('ayah', 'الآية', 'Ayah'),
      })[unit];
      function unitName(unit, from, to, position) {
        if (unit === 'wird') return text('wird', 'الورد', 'the Wird');
        const label = unitLabel(unit);
        const chapterName = number => {
          if (unit !== 'surah') return '';
          const index = position ?? state.bounds('surah', number, parsed.global)?.[0];
          const chapter = index === undefined ? null : state.chapterAt?.(Math.max(state.first, index));
          return chapter?.name || (parsed.global ? state.surahName?.(number) : '');
        };
        const named = number => {
          const name = chapterName(number);
          return name ? number + ' «' + name + '»' : number;
        };
        return from === to
          ? text('oneUnit', '{unit} رقم {index}', '{unit} {index}', { unit: label, index: named(from) })
          : text('unitRange', '{unit} من {first} إلى {last}', '{unit} {first} through {last}',
              { unit: label, first: named(from), last: named(to) });
      }
      function target(rule) {
        const { unit, from, to, numbered, all, relative, outer, outerFrom, outerTo } = rule;
        let result;
        if (!unit) return text('allAyahs', 'جميع الآيات', 'all ayahs');
        if (unit !== 'ayah') {
          result = numbered ? unitName(unit, from, to) :
            text('eachUnit', 'كل وحدة من نوع «{unit}»', 'every unit of type {unit}', { unit: unitLabel(unit) });
        } else if (!numbered) {
          result = all ? text('allAyahs', 'جميع الآيات', 'all ayahs') :
            text('firstAyah', 'أول آية', 'the first ayah');
        } else if (relative) {
          result = from === to
            ? text('relativeAyah', 'الآية في الموضع {first}', 'the ayah at position {first}', { first: from })
            : text('relativeAyahs', 'الآيات في المواضع من {first} إلى {last}', 'ayahs at positions {first} through {last}', { first: from, last: to });
        } else if (from === to) {
          result = all ? text('allNumberedAyahs', 'جميع الآيات التي تحمل الرقم {first}', 'all ayahs numbered {first}', { first: from })
            : text('firstNumberedAyah', 'أول آية تحمل الرقم {first}', 'the first ayah numbered {first}', { first: from });
        } else {
          result = all ? text('allNumberedRange', 'جميع الآيات التي أرقامها من {first} إلى {last}', 'all ayahs numbered {first} through {last}', { first: from, last: to })
            : text('firstNumberedRange', 'أول مجموعة من الآيات التي أرقامها من {first} إلى {last}', 'the first matching run of ayahs numbered {first} through {last}', { first: from, last: to });
        }
        return outer ? text('within', '{target} ضمن {scope}', '{target} within {scope}',
          { target: result, scope: unitName(outer, outerFrom, outerTo) }) : result;
      }
      function describe(rule) {
        const { action, unit, amount, rate, position, verseId, from, to } = rule;
        if (action === 'ignored') return text('ignoredLine', 'سيُتجاهل هذا السطر لأنه خارج كل البلوكات؛ اكتبه داخل البلوك الذي ينتمي إليه ليعمل.', 'This line is outside every block and will be ignored; write it inside the block it belongs to.');
        if (action === 'blockOpen') return text('blockOpen', 'بداية بلوك: لكل نسخة من {target} بالترتيب ({count})، تُطبَّق الأسطر التالية حتى } وكأن النسخة هي الورد كله؛ الأرقام داخله محلية.', 'Block start: for each instance of {target}, in order ({count}), the lines up to } apply as if that instance were the whole Wird; numbers inside are local.', { target: target(rule.target || {}), count: rule.instances });
        if (action === 'blockClose') return text('blockClose', 'نهاية البلوك: تُشغَّل كل نسخة {count} مرة{reply}{between}.', 'Block end: each instance plays {count} times{reply}{between}.', { count: rule.count,
          reply: rule.reply ? tr((window.mihrabLocale?.fragment('، مع وقفة ') ?? '، مع وقفة ') + rule.reply / 1000 + (window.mihrabLocale?.fragment(' ث بين تكراراتها') ?? ' ث بين تكراراتها'), ', with a ' + rule.reply / 1000 + ' s pause between its repeats') : '',
          between: rule.between ? tr((window.mihrabLocale?.fragment('، ووقفة ') ?? '، ووقفة ') + rule.between / 1000 + (window.mihrabLocale?.fragment(' ث قبل النسخة التالية') ?? ' ث قبل النسخة التالية'), ', and a ' + rule.between / 1000 + ' s pause before the next instance') : '' });
        if (action === 'global') return text('global', 'استخدم أرقام المصحف عند تحديد الوحدات.', 'Use Mushaf numbers when selecting units.');
        if (action === 'automatic') return text('automatic', "كرّر كل آية بحسب طولها حتى السقف الصريح {count}، مع احترام أي عدد ثابت تحدده قاعدة آية صريحة. تكرارات المقاطع مستقلة.", "Repeat each ayah by length up to the explicit cap of {count}, respecting fixed counts from explicit ayah rules. Block repeats stay independent.", { count: amount });
        if (action === 'automaticInactive') return text('automaticInactive', "حدّد سقفًا من 1 إلى 10 في السطر نفسه، مثل automatic repeat ayah 4 times.", "Set a cap from 1 to 10 on the same line, such as automatic repeat ayah 4 times.");
        if (action === 'start' || action === 'end') {
          const scope = unitName(unit, from, to, position);
          const bound = verseId ? text('ayahInUnit', 'الآية {ayah} من {scope}', 'ayah {ayah} of {scope}', { ayah: verseId, scope }) : scope;
          return action === 'start' ? text('start', 'ابدأ من {target}.', 'Start at {target}.', { target: bound })
            : text('end', 'توقّف عند نهاية {target}.', 'Stop at the end of {target}.', { target: bound });
        }
        const intent = rule.each ? text('eachTarget','كل آية على حدة من {target}','each ayah individually in {target}',{target:target(rule)}) : rule.block ? text('blockTarget','المقطع {target} بالتسلسل','the contiguous block {target} in order',{target:target(rule)}) : target(rule);
        const description = rule.clip ? text('clippedTarget','الجزء المتقاطع فقط من {target} داخل الحدود المسموحة','only the intersection of {target} with the allowed bounds',{target:intent}) : intent;
        if (action === 'speed') return text('speed', 'اضبط سرعة {target} على ×{rate}.', 'Set the speed for {target} to {rate}×.', { target: description, rate });
        if (action === 'repeat') return rate === undefined
          ? text('repeat', 'كرّر {target} {count} مرة.', 'Play {target} {count} times.', { target: description, count: amount })
          : text('repeatSpeed', 'كرّر {target} {count} مرة بسرعة ×{rate}.', 'Play {target} {count} times at {rate}×.', { target: description, count: amount, rate });
        const duration = amount / 1000;
        return action === 'reply'
          ? text('reply', 'انتظر {seconds} ث قبل إعادة {target}.', 'Wait {seconds} s before replaying {target}.', { seconds: duration, target: description })
          : text('between', 'انتظر {seconds} ث بعد {target} قبل الانتقال إلى التالي.', 'Wait {seconds} s after {target} before advancing.', { seconds: duration, target: description });
      }
      const title = document.createElement('strong');
      title.textContent = text('title', 'شرح السكريبت سطرًا بسطر', 'Script explained line by line');
      const list = document.createElement('ol');
      for (let index = 0; index < parsed.explanations.length; index++) {
        // one row per line: every explanation of the same line (bounds start/end, an inline pause…) is joined
        const rule = parsed.explanations[index], extra = [];
        while (parsed.explanations[index + 1]?.line === rule.line) extra.push(parsed.explanations[++index]);
        const row = document.createElement('li');
        row.value = rule.line + 1;
        const command = document.createElement('code');
        command.dir = 'ltr';
        command.textContent = source[rule.line].trim();
        const description = document.createElement('p');
        description.textContent = (rule.inBlock ? text('inBlock', 'داخل البلوك: ', 'Inside the block: ') : '') + [rule, ...extra].map(describe).join(' ');
        row.append(command, description);
        list.append(row);
      }
      host.replaceChildren(title, list);
      host.hidden = !parsed.explanations.length;
    }
    let diagnosisTimer;
    function checkEditor(validate = true) {
      const errors = new Map();
      const state = context();
      const parsed = validate && state && codeInput.value.trim() ? rules(state.first, state.last, codeInput.value, errors) : null;
      explanation.hidden = true;
      if (parsed && !errors.size) explain(state, parsed);
      codeMirror.replaceChildren(...codeInput.value.split(/\r?\n/).map((line, index) => {
        const row = document.createElement('span');
        const error = errors.get(index);
        const chunks = line.match(/\/\/.*|->|[{}]|\b(?:bounds|use|global|start|end|automatic|repeat|pause|reply|replay|each|between|set|speed|in|all|relative|clip|juz|hizb|rub|surah|page|ayah|wird)\b|\b[apjhrs](?=\d|\b)|times\b|\d+(?:\.\d+)?(?:min|s)?|\.\.|[^]/gi) || [' '];
        let offset = 0;
        for (const token of chunks) {
          const piece = document.createElement('span');
          piece.textContent = token;
          if (token === '{' || token === '}' || token === '->') piece.className = 'recitation-keyword token-block';
          else if (/^(bounds|use|global|start|end|automatic|repeat|pause|reply|replay|each|between|set|speed|in|all|relative|clip|juz|hizb|rub|surah|page|ayah|wird|times|[apjhrs])$/i.test(token)) piece.className = 'recitation-keyword token-' + token.toLowerCase();
          else if (/^\d/.test(token)) piece.className = 'recitation-number';
          if (error && offset + token.length >= error.column) piece.classList.add('recitation-syntax-error');
          offset += token.length;
          row.append(piece);
        }
        if (error && offset < error.column) {
          const marker = document.createElement('span');
          marker.className = 'recitation-syntax-error';
          marker.textContent = ' ';
          row.append(marker);
        }
        return row;
      }));
      showCompletion();
      editor.querySelector('output').textContent = [...errors.values()].map(error => error.message).concat(errors.size ? [] : (parsed?.warnings || []).map(note => note.message)).join('\n');
      codeMirror.scrollTop = codeInput.scrollTop;
      codeMirror.scrollLeft = codeInput.scrollLeft;
      return errors;
    }
    codeInput.addEventListener('input', () => {
      clearTimeout(diagnosisTimer);
      checkEditor(false);
      diagnosisTimer = setTimeout(checkEditor, 2000);
    });
    editor.addEventListener('close', () => clearTimeout(diagnosisTimer));
    clear.addEventListener('click', () => {
      codeInput.value = '';
      clearTimeout(diagnosisTimer);
      checkEditor(false);
      codeInput.focus();
    });
    save.addEventListener('click', () => {
      if (!codeInput.value.trim() || checkEditor().size) return;
      naming.querySelector('label span').textContent = toolLabels()[4];
      naming.querySelector('header strong').textContent = toolLabels()[2];
      const submit = naming.querySelector('[type="submit"]');
      submit.innerHTML = svg('<path d="m5 12 4 4L19 6"/>');
      submit.append(loc('action.save', tr('حفظ', 'Save')));
      submit.disabled = true;
      naming.querySelector('[type="button"]').textContent = loc('action.cancel', tr('إلغاء', 'Cancel'));
      naming.querySelector('.recitation-name-hint').hidden = true;
      const input = naming.querySelector('input');
      input.value = '';
      naming.showModal();
      input.focus();
    });
    naming.querySelector('input').addEventListener('input', event => {
      const name = event.target.value.trim();
      const hint = naming.querySelector('.recitation-name-hint');
      naming.querySelector('[type="submit"]').disabled = !name;
      hint.hidden = !presets.some(item => item.name === name);
      hint.textContent = loc('recitation.presetReplace', tr('يوجد قالب بهذا الاسم وسيُستبدل.', 'A preset with this name exists and will be replaced.'));
    });
    naming.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const name = naming.querySelector('input').value.trim();
      if (!name) return;
      const next = [...presets.filter(item => item.name !== name), { name, code: codeInput.value }];
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
        presets = next;
        syncPresets();
        naming.close();
      } catch (error) {
        naming.close();
        editor.querySelector('output').textContent = '[Storage Error] Unable to save the preset on this device.';
      }
    });
    const helpIcons = [
      svg('<path d="M12 3l2.2 5.2L20 9l-4.4 3.8L17 19l-5-3-5 3 1.4-6.2L4 9l5.8-.8z"/>'),
      svg('<path d="m3 7 9-4 9 4-9 4zm0 5 9 4 9-4m-18 5 9 4 9-4"/>'),
      svg('<path d="M5 8h14M5 16h14M9 4 7 20m10-16-2 16"/>'),
      terminalIcon,
      repeatIcon,
      svg('<path d="M12 4v16M6 20h12M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0zm14 0-2.5 6a2.5 2.5 0 0 0 5 0z"/>'),
      svg('<path d="M4 4h16v16H4zM8 9h8m-8 5h5"/>'),
      svg('<path d="M8 4C5 4 6 10 3 12c3 2 2 8 5 8m8-16c3 0 2 6 5 8-3 2-2 8-5 8"/>'),
    ];
    const guideCopy={"scopeTitle":["المجال والترقيم","Bounds and numbering"],"scopeIntro":["تُفحص حدود الورد ثم start/end ثم الحاوية in. الاحتواء الكامل إلزامي ما لم تطلب clip صراحةً. لا يوسّع أي أمر حدود الورد.","Validate Wird bounds, then start/end, then the in container. Require full containment unless clip is explicit. No command expands the Wird."],"bounds":["حدود الاستماع","Listening bounds"],"boundsHelp":["start/end قبل بقية الأوامر. يمكن تأهيل السورة برقم آية. غياب أحدهما يبقي حد الورد المقابل.","Place start/end before other commands. A surah boundary may specify an ayah. An omitted boundary keeps the corresponding Wird bound."],"numbers":["نسبي أم مطلق؟","Relative or absolute?"],"numbersHelp":["بدون use global; أرقام الوحدات نسبية للورد. معها أرقام المصحف. داخل in يبقى الهدف مرقمًا محليًا داخل الحاوية. رقم ayah العادي رقم الآية في سورتها؛ relative يحوله إلى موضع داخل المرجع، ولا يعاد ترقيمه بعد clip.","Unit numbers are Wird-relative unless use global; is first. Inside in, target indexes stay local to the container. Ordinary ayah numbers are actual surah verse numbers; relative means ordinal position in the reference and does not renumber after clip."],"unitsTitle":["الوحدات والأولوية والقص","Units, priority and clipping"],"unitsIntro":["السورة والصفحة والربع والحزب والجزء وحدات قابلة للتكرار. الأضيق بعدد الآيات يتقدم؛ لا توجد رتبة ثابتة لاسم الوحدة.","Surah, page, rub, hizb and juz are repeatable units. Smaller ayah spans win; unit names do not determine rank."],"units":["تكرار السور والوحدات","Repeat surahs and units"],"unitsHelp":["مجال السور يكرر كل سورة على حدة. قاعدة الوحدة الأضيق تستبدل الأوسع في منطقة التداخل دون ضرب أعداد الوحدات. قد تنقسم الوحدة الأوسع إلى مقاطع متتابعة.","A surah range repeats each surah separately. Narrower unit rules replace broader rules in their intersection without multiplying unit counts. A broader unit may split into contiguous segments."],"clip":["قص صريح فقط","Explicit clipping only"],"clipHelp":["مع in فقط، أضف clip بعد الحاوية وقبل speed الاختيارية. يُرفض التقاطع الجزئي بدونه. clip يتوافق مع each وrelative ولا يتوافق مع all. لا يغيّر القص هل التكرار للمقطع أو لكل آية. المقاطع المقتصة تتقدم على العادية، والأقصر بعد القص يتقدم؛ التطابق يتبع آخر سطر والتقاطع المتساوي دون احتواء تعارض.","After an explicit in container, add clip before optional speed. Partial overlap is rejected without it. Clip works with each and relative, never all, and preserves block/per-ayah intent. Clipped blocks outrank ordinary blocks; smaller effective clips win. Identical targets use the last rule; equal-priority partial crossings are conflicts."],"eachTitle":["المقطع وeach وall","Blocks, each and all"],"eachIntro":["مجال الآيات دون each مقطع متتابع. each يطبق التأثير على كل آية منفردة. الآية المفردة المخصصة أقوى من قاعدة each العامة بغض النظر عن ترتيب السطور.","An ayah range without each is a contiguous block. Each applies the effect to individual ayahs. A direct single-ayah rule overrides an each range in either line order."],"block":["إعادة المقطع","Replay the block"],"blockHelp":["تُقرأ الآيات 3 إلى 10 بالتسلسل، ثم يُعاد المقطع.","Read ayahs 3 through 10 in order, then replay the block."],"each":["كل آية على حدة","Each ayah individually"],"eachHelp":["تُكرر كل آية في المجال مرتين، باستثناء الآية 7 أربع مرات.","Repeat each ayah in the range twice, except ayah 7 four times."],"all":["كل التطابقات","All matches"],"allHelp":["بلا all يؤخذ أول تطابق. مع all تؤخذ جميع المجموعات المطابقة، أو المجال كله دون أرقام. repeat all ayah يعيد المجال كمقطع؛ repeat each all ayah يكرر آياته منفردة. all لا يجتمع مع relative أو clip.","Without all use the first match. All selects every matching run, or the entire scope without numbers. repeat all ayah replays the scope as a block; repeat each all ayah repeats its ayahs individually. All cannot combine with relative or clip."],"relative":["المواضع النسبية","Ordinal ayah positions"],"relativeHelp":["relative مستقل عن each. يعد من بداية المرجع المحدد، لا من بداية التقاطع بعد القص. use global; لا يغيّر معنى relative ayah.","Relative is independent of each. Count from the declared reference, not from the post-clip intersection. use global; does not change relative ayah positions."],"pauseTitle":["الفواصل والسرعة","Pauses and speed"],"pauseIntro":["reply بين إعادات الهدف نفسه؛ between عند الانتقال إلى هدف آخر. each يحدد الآيات المنفردة، وغيابه عن مجال الآيات يحدد المقطع. pause each القديمة مرفوضة.","Reply pauses between replays of the same target; between pauses on transitions to another target. Each selects individual ayahs; an ayah range without it selects a block. The old pause each alias is rejected."],"reply":["فاصل الإعادة","Replay gap"],"replyHelp":["انتظار ثانيتين بين إعادات كل آية. لا يضيف pause تكرارات، ولا توجد وقفة إعادة بعد آخر تكرار. للمقطع احذف each من repeat وpause reply.","Wait two seconds between replays of each ayah. Pause creates no repeats and adds no replay gap after the final replay. For a block omit each from repeat and pause reply."],"between":["فاصل الانتقال","Transition gap"],"betweenHelp":["مع each وقفة بين الآيات المتتابعة. دونها لا توجد وقفات داخل المقطع، بل عند مغادرته لهدف تالٍ. لا توجد وقفة انتقال إن لم يوجد هدف تالٍ.","With each, pause between successive ayahs. Without it, do not pause inside a block: pause when leaving it for a next target. No next target means no transition pause."],"speed":["السرعة","Speed"],"speedHelp":["السرعة من 0.75 إلى 1.5؛ القاعدة الأخص تتقدم على العامة.","Speed ranges from 0.75 to 1.5; more specific rules override general ones."],"autoTitle":["التكرار الآلي المستقل","Independent automatic repeats"],"autoIntro":["يتطلب التكرار الآلي سقفًا صريحًا من 1 إلى 10 في سطر automatic repeat ayah نفسه. يتكيف العدد مع طول الآية داخل حدود التشغيل، وتبقى قواعد الآيات الصريحة وتكرارات المقاطع مستقلة. يكفي الرقم؛ كلمة times اختيارية.","Automatic repeats require an explicit cap from 1 to 10 on the automatic repeat ayah line. Counts adapt to ayah length within playback bounds, while explicit ayah rules and block repeats remain independent. The number is enough; times is optional."],"auto":["تكرار بحسب طول الآية","Repeats by ayah length"],"autoHelp":["السقف 4 في هذا السطر نفسه: تتكرر أطول آية أربع مرات، والأقصر أقل بحسب طولها، وبحد أدنى مرة واحدة. لا تحتاج إلى قاعدة repeat أخرى لتحديد السقف.","This line itself sets a cap of 4: the longest ayah repeats four times, shorter ayahs fewer times according to length, with a minimum of once. No other repeat rule is needed to set the cap."],"fixed":["تكرار each يبقى ثابتًا","each remains fixed"],"fixedHelp":["الآيات 1–3 من السورة الأولى تتكرر مرتين بالضبط بسبب قاعدة each الصريحة؛ بقية الآيات تتكرر بحسب طولها حتى السقف 5.","Ayahs 1–3 of the first surah repeat exactly twice because of the explicit each rule. Other ayahs follow their length up to the cap of 5."],"i6":["اكتب سقف التكرار صراحة من 1 إلى 10. يتحدد عدد تكرار كل آية بحسب طولها مقارنة بأطول آية داخل حدود التشغيل. قواعد تكرار الآيات الصريحة تبقى ثابتة، وتكرار الصفحة أو المقطع يبقى مستقلًا. يكفي الرقم؛ كلمة times اختيارية.","Set an explicit cap from 1 to 10. Each ayah’s repeat count follows its length relative to the longest ayah within playback bounds. Explicit ayah repeat rules remain fixed; page and block repeats stay independent. The number is enough; times is optional."],"autoBlock":["سقف الآية وتكرار الصفحة مستقلان","Ayah cap and page repeats are independent"],"autoBlockHelp":["السقف الآلي لكل آية هو 4. تُعاد الصفحة الأولى كاملة مرتين، وفي كل دورة تتكرر آياتها بحسب طولها حتى 4. العدد 2 هو عدد دورات الصفحة، وليس سقف الآية.","The automatic cap for each ayah is 4. Page 1 plays twice as a whole; within each pass, its ayahs repeat by length up to 4. The number 2 counts page passes, not the ayah cap."],"m_automatic":["السقف الصريح {n}: عدد تكرار كل آية بحسب طولها داخل حدود التشغيل، ما لم تحدده قاعدة آية صريحة. تكرار المقاطع مستقل.","Explicit cap {n}: repeat each ayah according to its length within playback bounds, unless an explicit ayah rule fixes its count. Block repeats are independent."]};
    // Guide v2 (7 languages): written around how the parser decides; keys are new so stale locale text never overrides them.
    const guideV2 = {"t1":{"ar":"حدود التلاوة والترقيم","en":"Playback bounds and numbering","fr":"Limites de lecture et numérotation","tr":"Okuma sınırları ve numaralandırma","ur":"تلاوت کی حدود اور نمبر","bn":"তিলাওয়াতের সীমা ও নম্বর","id":"Batas bacaan dan penomoran"},"i1":{"ar":"كل أمر يعمل داخل وردك فقط. start و end يضيّقان مجال التشغيل، وأي حاوية in تُقص تلقائيًا على هذا المجال.","en":"Every command works inside your Wird only. start and end narrow playback, and any in container is automatically clipped to that range.","fr":"Chaque commande agit uniquement dans votre wird. start et end réduisent la lecture, et tout conteneur in est automatiquement limité à cette plage.","tr":"Her komut yalnızca virdinizin içinde çalışır. start ve end okumayı daraltır; her in kabı bu aralığa otomatik olarak kırpılır.","ur":"ہر حکم صرف آپ کے ورد کے اندر چلتا ہے۔ start اور end تلاوت کی حد تنگ کرتے ہیں، اور ہر in کنٹینر خود بخود اسی حد تک محدود ہو جاتا ہے۔","bn":"প্রতিটি নির্দেশ শুধু আপনার উইরদের ভেতরে কাজ করে। start ও end পাঠের সীমা ছোট করে, আর যেকোনো in কন্টেইনার স্বয়ংক্রিয়ভাবে এই সীমায় কাটা হয়।","id":"Setiap perintah hanya berlaku di dalam wirid Anda. start dan end mempersempit bacaan, dan setiap wadah in otomatis dipotong ke rentang itu."},"bounds":{"ar":"البداية والنهاية","en":"Start and end","fr":"Début et fin","tr":"Başlangıç ve bitiş","ur":"آغاز اور اختتام","bn":"শুরু ও শেষ","id":"Awal dan akhir"},"boundsHelp":{"ar":"يُكتبان قبل كل الأوامر الأخرى. رقم الآية يُذكر مع السورة فقط. إن غاب أحدهما بقي حد الورد كما هو.","en":"Write them before every other command. An ayah number goes with a surah only. If one is missing, the Wird bound stays.","fr":"À écrire avant toute autre commande. Un numéro de verset accompagne seulement une sourate. S’il en manque un, la limite du wird reste.","tr":"Diğer tüm komutlardan önce yazılır. Ayet numarası yalnızca sureyle birlikte verilir. Biri yoksa virdin sınırı kalır.","ur":"یہ باقی تمام احکام سے پہلے لکھے جاتے ہیں۔ آیت نمبر صرف سورت کے ساتھ آتا ہے۔ کوئی ایک نہ ہو تو ورد کی حد برقرار رہتی ہے۔","bn":"অন্য সব নির্দেশের আগে লিখুন। আয়াত নম্বর শুধু সূরার সাথে দেওয়া যায়। একটি না থাকলে উইরদের সীমাই থাকে।","id":"Ditulis sebelum perintah lain. Nomor ayat hanya bersama surah. Jika salah satunya tidak ada, batas wirid tetap."},"numbers":{"ar":"الترقيم المطلق","en":"Absolute numbering","fr":"Numérotation absolue","tr":"Mutlak numaralandırma","ur":"مطلق نمبر","bn":"পরম নম্বর","id":"Penomoran mutlak"},"numbersHelp":{"ar":"دون use global; تُعد الوحدات داخل وردك: surah 1 أول سورة فيه. معها تصبح أرقام المصحف. رقم الآية دائمًا رقمها الحقيقي في سورتها.","en":"Without use global; units count inside your Wird: surah 1 is its first surah. With it, numbers are Mushaf numbers. An ayah number is always its real number in its surah.","fr":"Sans use global;, les unités se comptent dans votre wird : surah 1 est sa première sourate. Avec, ce sont les numéros du Mushaf. Un numéro de verset est toujours son vrai numéro dans sa sourate.","tr":"use global; olmadan birimler virdinizin içinde sayılır: surah 1 ilk suredir. Onunla Mushaf numaraları geçerlidir. Ayet numarası her zaman suresindeki gerçek numarasıdır.","ur":"use global; کے بغیر اکائیاں آپ کے ورد کے اندر گنی جاتی ہیں: surah 1 اس کی پہلی سورت ہے۔ اس کے ساتھ مصحف کے نمبر ہوتے ہیں۔ آیت نمبر ہمیشہ اپنی سورت میں اصل نمبر ہے۔","bn":"use global; ছাড়া একক গোনা হয় উইরদের ভেতরে: surah 1 মানে এর প্রথম সূরা। এটি থাকলে মুসহাফের নম্বর। আয়াত নম্বর সবসময় সূরার আসল নম্বর।","id":"Tanpa use global; satuan dihitung di dalam wirid: surah 1 adalah surah pertamanya. Dengannya, nomor mengikuti mushaf. Nomor ayat selalu nomor aslinya dalam surah."},"bounded":{"ar":"الحاوية داخل الحدود","en":"Container within bounds","fr":"Conteneur dans les limites","tr":"Sınırlar içindeki kap","ur":"حدود کے اندر کنٹینر","bn":"সীমার ভেতরে কন্টেইনার","id":"Wadah dalam batas"},"boundedHelp":{"ar":"الحاوية in تتقاطع دائمًا مع حدود التلاوة: هنا تبدأ الصفحتان من الآية 5 لأن start يبدأ منها. هذا تلقائي ولا يمكن تغييره.","en":"An in container always intersects the playback bounds: here both pages start at ayah 5 because start does. This is automatic and fixed.","fr":"Un conteneur in croise toujours les limites de lecture : ici les deux pages commencent au verset 5, comme start. C’est automatique et fixe.","tr":"in kabı her zaman okuma sınırlarıyla kesişir: burada iki sayfa da start gibi 5. ayetten başlar. Bu otomatiktir ve değiştirilemez.","ur":"in کنٹینر ہمیشہ تلاوت کی حدود سے ملتا ہے: یہاں دونوں صفحے آیت 5 سے شروع ہوتے ہیں کیونکہ start وہیں سے ہے۔ یہ خودکار اور مستقل ہے۔","bn":"in কন্টেইনার সবসময় পাঠের সীমার সাথে মিলে যায়: এখানে দুই পৃষ্ঠাই আয়াত ৫ থেকে শুরু, কারণ start সেখানে। এটি স্বয়ংক্রিয় ও স্থির।","id":"Wadah in selalu berpotongan dengan batas bacaan: di sini kedua halaman mulai dari ayat 5 karena start dimulai di sana. Ini otomatis dan tetap."},"t2":{"ar":"الوحدات والحاويات","en":"Units and containers","fr":"Unités et conteneurs","tr":"Birimler ve kaplar","ur":"اکائیاں اور کنٹینر","bn":"একক ও কন্টেইনার","id":"Satuan dan wadah"},"i2":{"ar":"الصفحة والربع والحزب والجزء والسورة مجموعات من الآيات. نطاق الوحدات يُكرَّر وحدةً وحدة بالترتيب، والحاوية in تجعل الترقيم محليًا داخلها.","en":"Page, rub, hizb, juz and surah are groups of ayahs. A range of units repeats one unit at a time, in order; an in container makes numbering local inside it.","fr":"Page, rub, hizb, juz et sourate sont des groupes de versets. Une plage d’unités se répète unité par unité, dans l’ordre ; un conteneur in rend la numérotation locale.","tr":"Sayfa, rub, hizb, cüz ve sure ayet gruplarıdır. Birim aralığı birer birer sırayla tekrarlanır; in kabı numaralandırmayı kendi içinde yerel yapar.","ur":"صفحہ، ربع، حزب، جز اور سورت آیات کے مجموعے ہیں۔ اکائیوں کی حد ایک ایک کر کے ترتیب سے دہرائی جاتی ہے، اور in کنٹینر اپنے اندر نمبر مقامی بناتا ہے۔","bn":"পৃষ্ঠা, রুব, হিজব, জুজ ও সূরা হলো আয়াতের গুচ্ছ। এককের পরিসর একটি একটি করে ক্রমানুসারে পুনরাবৃত্তি হয়; in কন্টেইনার ভেতরের নম্বর স্থানীয় করে।","id":"Halaman, rub, hizb, juz, dan surah adalah kelompok ayat. Rentang satuan diulang satu per satu sesuai urutan; wadah in membuat penomoran lokal di dalamnya."},"units":{"ar":"عدة وحدات","en":"Several units","fr":"Plusieurs unités","tr":"Birden çok birim","ur":"کئی اکائیاں","bn":"একাধিক একক","id":"Beberapa satuan"},"unitsHelp":{"ar":"تُعاد الصفحة 1 كاملة مرتين، ثم الصفحة 2 مرتين. النطاق لا يُدمج في مقطع واحد.","en":"Page 1 plays twice in full, then page 2 twice. The range is not merged into one passage.","fr":"La page 1 est lue deux fois en entier, puis la page 2 deux fois. La plage n’est pas fusionnée en un seul passage.","tr":"Sayfa 1 tamamen iki kez, sonra sayfa 2 iki kez okunur. Aralık tek bir parçada birleşmez.","ur":"صفحہ 1 پورا دو بار، پھر صفحہ 2 دو بار چلتا ہے۔ حد ایک حصے میں نہیں ملتی۔","bn":"পৃষ্ঠা ১ পুরোটা দুইবার, তারপর পৃষ্ঠা ২ দুইবার। পরিসর একটি অংশে মেশে না।","id":"Halaman 1 diputar penuh dua kali, lalu halaman 2 dua kali. Rentang tidak digabung menjadi satu bagian."},"local":{"ar":"ترقيم محلي","en":"Local numbering","fr":"Numérotation locale","tr":"Yerel numara","ur":"مقامی نمبر","bn":"স্থানীয় নম্বর","id":"Penomoran lokal"},"localHelp":{"ar":"page 2 in rub 1..2 هي الصفحة الثانية داخل الربعين معًا، لا الصفحة 2 من الورد. نطاق الحاوية مكان واحد متصل.","en":"page 2 in rub 1..2 is the second page inside both rubs together, not page 2 of the Wird. A container range is one continuous place.","fr":"page 2 in rub 1..2 est la deuxième page à l’intérieur des deux rubs ensemble, pas la page 2 du wird. Une plage de conteneur est un seul lieu continu.","tr":"page 2 in rub 1..2, iki rubun birlikte içindeki ikinci sayfadır, virdin 2. sayfası değil. Kap aralığı tek ve kesintisiz bir yerdir.","ur":"page 2 in rub 1..2 دونوں ربعوں کے اندر دوسرا صفحہ ہے، ورد کا صفحہ 2 نہیں۔ کنٹینر کی حد ایک مسلسل جگہ ہے۔","bn":"page 2 in rub 1..2 মানে দুই রুব মিলিয়ে ভেতরের দ্বিতীয় পৃষ্ঠা, উইরদের পৃষ্ঠা ২ নয়। কন্টেইনারের পরিসর একটি ধারাবাহিক জায়গা।","id":"page 2 in rub 1..2 adalah halaman kedua di dalam kedua rub bersama, bukan halaman 2 wirid. Rentang wadah adalah satu tempat yang bersambung."},"clip":{"ar":"القص بـ clip","en":"Cutting with clip","fr":"Couper avec clip","tr":"clip ile kesme","ur":"clip سے کاٹنا","bn":"clip দিয়ে কাটা","id":"Memotong dengan clip"},"clipHelp":{"ar":"الصفحة 3 تعبر حدود السورة، فيأخذ clip جزءها الواقع داخلها فقط.","en":"Page 3 crosses the surah boundary, so clip keeps only its part inside the surah.","fr":"La page 3 franchit la limite de la sourate ; clip ne garde que sa partie à l’intérieur.","tr":"Sayfa 3 sure sınırını geçer; clip yalnızca surenin içindeki kısmını alır.","ur":"صفحہ 3 سورت کی حد سے گزرتا ہے، اس لیے clip صرف اندر والا حصہ لیتا ہے۔","bn":"পৃষ্ঠা ৩ সূরার সীমা পার হয়, তাই clip শুধু ভেতরের অংশ রাখে।","id":"Halaman 3 melewati batas surah, jadi clip hanya mengambil bagian di dalamnya."},"noClip":{"ar":"بلا clip","en":"Without clip","fr":"Sans clip","tr":"clip olmadan","ur":"clip کے بغیر","bn":"clip ছাড়া","id":"Tanpa clip"},"noClipHelp":{"ar":"السطر نفسه دون clip مرفوض برسالة تذكر الجزء الواقع داخل الحاوية. المحلل لا يقص أي وحدة بصمت.","en":"The same line without clip is refused, and the message names the part inside the container. The parser never cuts a unit silently.","fr":"La même ligne sans clip est refusée, et le message indique la partie à l’intérieur. L’analyseur ne coupe jamais une unité en silence.","tr":"Aynı satır clip olmadan reddedilir; mesaj kabın içindeki kısmı söyler. Ayrıştırıcı hiçbir birimi sessizce kesmez.","ur":"یہی سطر clip کے بغیر رد ہوتی ہے، اور پیغام کنٹینر کے اندر والا حصہ بتاتا ہے۔ تجزیہ کار کوئی اکائی خاموشی سے نہیں کاٹتا۔","bn":"clip ছাড়া একই লাইন বাতিল হয়, আর বার্তা ভেতরের অংশটি জানায়। পার্সার কখনো চুপচাপ কোনো একক কাটে না।","id":"Baris yang sama tanpa clip ditolak, dan pesannya menyebut bagian di dalam wadah. Parser tidak pernah memotong satuan diam-diam."},"t3":{"ar":"المقطع وكل آية","en":"Passage or each ayah","fr":"Passage ou chaque verset","tr":"Bölüm ya da her ayet","ur":"حصہ یا ہر آیت","bn":"অংশ নাকি প্রতিটি আয়াত","id":"Bagian atau tiap ayat"},"i3":{"ar":"نطاق الآيات بلا each مقطع واحد يُعاد كاملًا. مع each تُكرَّر كل آية وحدها قبل الانتقال إلى التالية.","en":"An ayah range without each is one passage repeated in full. With each, every ayah repeats on its own before moving on.","fr":"Une plage de versets sans each est un passage répété en entier. Avec each, chaque verset se répète seul avant de passer au suivant.","tr":"each olmadan ayet aralığı tamamen tekrarlanan tek bir bölümdür. each ile her ayet sonrakine geçmeden önce tek başına tekrarlanır.","ur":"each کے بغیر آیات کی حد ایک حصہ ہے جو پورا دہرایا جاتا ہے۔ each کے ساتھ ہر آیت اگلی سے پہلے الگ دہرائی جاتی ہے۔","bn":"each ছাড়া আয়াতের পরিসর একটি অংশ, যা পুরোটা পুনরাবৃত্তি হয়। each থাকলে প্রতিটি আয়াত পরেরটিতে যাওয়ার আগে আলাদা পুনরাবৃত্তি হয়।","id":"Rentang ayat tanpa each adalah satu bagian yang diulang penuh. Dengan each, tiap ayat diulang sendiri sebelum lanjut."},"block":{"ar":"مقطع","en":"Passage","fr":"Passage","tr":"Bölüm","ur":"حصہ","bn":"অংশ","id":"Bagian"},"blockHelp":{"ar":"تُقرأ الآيات 3 إلى 10 متتابعة، ثم تُعاد كلها مرة ثانية.","en":"Ayahs 3 to 10 play in order, then the whole passage plays again.","fr":"Les versets 3 à 10 sont lus à la suite, puis tout le passage recommence.","tr":"3–10. ayetler sırayla okunur, sonra bölümün tamamı yeniden okunur.","ur":"آیات 3 سے 10 ترتیب سے پڑھی جاتی ہیں، پھر پورا حصہ دوبارہ۔","bn":"আয়াত ৩ থেকে ১০ ক্রমানুসারে, তারপর পুরো অংশ আবার।","id":"Ayat 3 sampai 10 dibaca berurutan, lalu seluruh bagian diulang."},"each":{"ar":"كل آية مع استثناء","en":"Each ayah, one exception","fr":"Chaque verset, une exception","tr":"Her ayet, bir istisna","ur":"ہر آیت، ایک استثنا","bn":"প্রতিটি আয়াত, একটি ব্যতিক্রম","id":"Tiap ayat, satu pengecualian"},"eachHelp":{"ar":"كل آية من 3 إلى 10 تُقرأ مرتين قبل التالية، والآية 7 أربع مرات لأن السطر المخصص لها أدق.","en":"Each ayah from 3 to 10 plays twice before the next; ayah 7 plays four times because its own line is more specific.","fr":"Chaque verset de 3 à 10 est lu deux fois ; le verset 7 quatre fois, car sa ligne est plus précise.","tr":"3–10 arasındaki her ayet ikişer kez okunur; 7. ayet dört kez, çünkü kendi satırı daha özeldir.","ur":"3 سے 10 تک ہر آیت دو بار، اور آیت 7 چار بار کیونکہ اس کی اپنی سطر زیادہ مخصوص ہے۔","bn":"৩ থেকে ১০ প্রতিটি আয়াত দুইবার; আয়াত ৭ চারবার, কারণ এর নিজস্ব লাইন বেশি নির্দিষ্ট।","id":"Tiap ayat 3 sampai 10 dibaca dua kali; ayat 7 empat kali karena barisnya lebih spesifik."},"relative":{"ar":"بالموضع لا بالرقم","en":"By position, not number","fr":"Par position, pas par numéro","tr":"Numaraya değil, sıraya göre","ur":"نمبر نہیں، ترتیب سے","bn":"নম্বর নয়, অবস্থান অনুযায়ী","id":"Menurut posisi, bukan nomor"},"relativeHelp":{"ar":"relative تعدّ الآيات بترتيبها داخل المجال: الثالثة حتى العاشرة في السورة، أيًّا كانت أرقامها.","en":"relative counts ayahs by their order in the scope: the third to the tenth in the surah, whatever their numbers.","fr":"relative compte les versets selon leur ordre : du troisième au dixième de la sourate, quels que soient leurs numéros.","tr":"relative ayetleri kapsamdaki sırasına göre sayar: suredeki üçüncüden onuncuya, numaraları ne olursa olsun.","ur":"relative آیات کو دائرے میں ترتیب سے گنتا ہے: سورت میں تیسری سے دسویں تک، نمبر جو بھی ہوں۔","bn":"relative আয়াত গোনে পরিসরের ক্রম অনুযায়ী: সূরায় তৃতীয় থেকে দশম, নম্বর যা-ই হোক।","id":"relative menghitung ayat menurut urutannya: ketiga sampai kesepuluh dalam surah, apa pun nomornya."},"all":{"ar":"كل آيات الورد","en":"Every ayah of the Wird","fr":"Tous les versets du wird","tr":"Virdin tüm ayetleri","ur":"ورد کی ہر آیت","bn":"উইরদের প্রতিটি আয়াত","id":"Semua ayat wirid"},"allHelp":{"ar":"each all ayah تكرر كل آية في الورد مرتين. و all ayah دون each تعيد الورد كله كمقطع واحد.","en":"each all ayah repeats every ayah of the Wird twice. all ayah without each repeats the whole Wird as one passage.","fr":"each all ayah répète chaque verset du wird deux fois. all ayah sans each répète tout le wird comme un passage.","tr":"each all ayah virdin her ayetini ikişer kez tekrarlar. each olmadan all ayah virdi tek bölüm olarak tekrarlar.","ur":"each all ayah ورد کی ہر آیت دو بار دہراتا ہے۔ each کے بغیر all ayah پورا ورد ایک حصے کی طرح دہراتا ہے۔","bn":"each all ayah উইরদের প্রতিটি আয়াত দুইবার। each ছাড়া all ayah পুরো উইরদ একটি অংশ হিসেবে।","id":"each all ayah mengulang tiap ayat wirid dua kali. all ayah tanpa each mengulang seluruh wirid sebagai satu bagian."},"ambiguity":{"ar":"رقم في أكثر من سورة","en":"Number in several surahs","fr":"Numéro dans plusieurs sourates","tr":"Birden çok surede numara","ur":"کئی سورتوں میں نمبر","bn":"একাধিক সূরায় নম্বর","id":"Nomor di beberapa surah"},"ambiguityHelp":{"ar":"الصفحتان 3–4 تضمان الآية 28 من سورتين. دون all يُرفض السطر حتى تحدد السورة بـ in surah. مع all تُكرَّر كلتاهما.","en":"Pages 3–4 contain ayah 28 of two surahs. Without all the line is refused until you name the surah with in surah; with all, both repeat.","fr":"Les pages 3–4 contiennent le verset 28 de deux sourates. Sans all la ligne est refusée tant que la sourate n’est pas précisée avec in surah ; avec all, les deux sont répétés.","tr":"3–4. sayfalar iki surenin 28. ayetini içerir. all olmadan sure in surah ile belirtilene kadar satır reddedilir; all ile ikisi de tekrarlanır.","ur":"صفحات 3–4 میں دو سورتوں کی آیت 28 ہے۔ all کے بغیر سطر رد ہوگی جب تک in surah سے سورت نہ بتائیں؛ all کے ساتھ دونوں دہرائی جاتی ہیں۔","bn":"পৃষ্ঠা ৩–৪-এ দুই সূরার আয়াত ২৮ আছে। all ছাড়া in surah দিয়ে সূরা না বলা পর্যন্ত লাইন বাতিল; all দিলে দুটোই পুনরাবৃত্তি হয়।","id":"Halaman 3–4 memuat ayat 28 dari dua surah. Tanpa all baris ditolak sampai surah disebut dengan in surah; dengan all keduanya diulang."},"t4":{"ar":"الوقفات والسرعة","en":"Pauses and speed","fr":"Pauses et vitesse","tr":"Duraklamalar ve hız","ur":"وقفے اور رفتار","bn":"বিরতি ও গতি","id":"Jeda dan kecepatan"},"i4":{"ar":"reply وقفة بين تكرارات الشيء نفسه، و between وقفة عند الانتقال إلى التالي. تُكتب في سطر مستقل أو داخل سطر التكرار.","en":"reply pauses between repetitions of the same thing; between pauses when moving to the next. Write them on their own line or inside the repeat line.","fr":"reply fait une pause entre les répétitions d’un même élément ; between au passage au suivant. À écrire sur une ligne à part ou dans la ligne de répétition.","tr":"reply aynı şeyin tekrarları arasında, between sonrakine geçerken duraklar. Ayrı satıra ya da tekrar satırının içine yazılır.","ur":"reply ایک ہی چیز کی تکرار کے درمیان وقفہ ہے، اور between اگلے پر جاتے وقت۔ الگ سطر میں یا تکرار کی سطر کے اندر لکھیں۔","bn":"reply একই জিনিসের পুনরাবৃত্তির মাঝে বিরতি, between পরেরটিতে যাওয়ার সময়। আলাদা লাইনে বা পুনরাবৃত্তির লাইনের ভেতরে লিখুন।","id":"reply adalah jeda di antara pengulangan hal yang sama; between saat pindah ke berikutnya. Tulis di baris sendiri atau di dalam baris pengulangan."},"reply":{"ar":"وقفة بين التكرارات","en":"Pause between repeats","fr":"Pause entre répétitions","tr":"Tekrarlar arası duraklama","ur":"تکرار کے درمیان وقفہ","bn":"পুনরাবৃত্তির মাঝে বিরতি","id":"Jeda antar-pengulangan"},"replyHelp":{"ar":"ثانيتان بين قراءتي الآية نفسها، ولا وقفة بعد آخر قراءة.","en":"Two seconds between the two readings of the same ayah; no pause after the last reading.","fr":"Deux secondes entre les deux lectures du même verset ; pas de pause après la dernière.","tr":"Aynı ayetin iki okuması arasında iki saniye; son okumadan sonra duraklama yok.","ur":"ایک ہی آیت کی دو قراءتوں کے درمیان دو سیکنڈ؛ آخری کے بعد وقفہ نہیں۔","bn":"একই আয়াতের দুই পাঠের মাঝে দুই সেকেন্ড; শেষ পাঠের পরে বিরতি নেই।","id":"Dua detik di antara dua bacaan ayat yang sama; tanpa jeda setelah bacaan terakhir."},"between":{"ar":"وقفة عند الانتقال","en":"Pause when moving on","fr":"Pause au passage","tr":"Geçişte duraklama","ur":"منتقلی پر وقفہ","bn":"পরিবর্তনের সময় বিরতি","id":"Jeda saat berpindah"},"betweenHelp":{"ar":"ثانيتان بعد آخر قراءة لكل آية، قبل الانتقال إلى الآية التالية.","en":"Two seconds after the last reading of each ayah, before moving to the next ayah.","fr":"Deux secondes après la dernière lecture de chaque verset, avant le suivant.","tr":"Her ayetin son okumasından sonra, sonrakine geçmeden iki saniye.","ur":"ہر آیت کی آخری قراءت کے بعد، اگلی آیت سے پہلے دو سیکنڈ۔","bn":"প্রতিটি আয়াতের শেষ পাঠের পর, পরের আয়াতের আগে দুই সেকেন্ড।","id":"Dua detik setelah bacaan terakhir tiap ayat, sebelum pindah ke ayat berikutnya."},"inline":{"ar":"داخل سطر التكرار","en":"Inside the repeat line","fr":"Dans la ligne de répétition","tr":"Tekrar satırının içinde","ur":"تکرار کی سطر کے اندر","bn":"পুনরাবৃত্তির লাইনের ভেতরে","id":"Di dalam baris pengulangan"},"inlineHelp":{"ar":"بعد الهدف يمكن كتابة pause و speed و clip بأي ترتيب، كل منها كاملًا ومرة واحدة. الوقفة تعود على الهدف نفسه.","en":"After the target you can write pause, speed and clip in any order, each complete and once. The pause applies to the same target.","fr":"Après la cible, écrivez pause, speed et clip dans n’importe quel ordre, chacun complet et une seule fois. La pause s’applique à la même cible.","tr":"Hedeften sonra pause, speed ve clip herhangi bir sırayla, her biri eksiksiz ve bir kez yazılabilir. Duraklama aynı hedefe uygulanır.","ur":"ہدف کے بعد pause، speed اور clip کسی بھی ترتیب سے، ہر ایک مکمل اور ایک بار لکھ سکتے ہیں۔ وقفہ اسی ہدف پر لاگو ہوتا ہے۔","bn":"লক্ষ্যের পরে pause, speed ও clip যেকোনো ক্রমে, প্রতিটি সম্পূর্ণ ও একবার লেখা যায়। বিরতি একই লক্ষ্যে প্রযোজ্য।","id":"Setelah target, tulis pause, speed, dan clip dalam urutan apa pun, masing-masing lengkap dan sekali. Jeda berlaku untuk target yang sama."},"speed":{"ar":"السرعة","en":"Speed","fr":"Vitesse","tr":"Hız","ur":"رفتار","bn":"গতি","id":"Kecepatan"},"speedHelp":{"ar":"set speed للورد كله، و set مع هدف لسرعة خاصة به: الآية 7 بسرعة 1.1 وبقية الورد 1.2.","en":"set speed sets the whole Wird; set with a target sets its own speed: ayah 7 at 1.1, the rest at 1.2.","fr":"set speed règle tout le wird ; set avec une cible règle sa vitesse : verset 7 à 1,1, le reste à 1,2.","tr":"set speed tüm virdi ayarlar; hedefle set kendi hızını ayarlar: 7. ayet 1.1, kalanı 1.2.","ur":"set speed پورے ورد کی رفتار ہے؛ ہدف کے ساتھ set اس کی اپنی رفتار: آیت 7 پر 1.1، باقی 1.2۔","bn":"set speed পুরো উইরদের গতি; লক্ষ্যসহ set তার নিজের গতি: আয়াত ৭ ১.১, বাকি ১.২।","id":"set speed untuk seluruh wirid; set dengan target untuk kecepatannya sendiri: ayat 7 pada 1,1, sisanya 1,2."},"t5":{"ar":"الأولوية","en":"Priority","fr":"Priorité","tr":"Öncelik","ur":"ترجیح","bn":"অগ্রাধিকার","id":"Prioritas"},"i5":{"ar":"إذا غطّت قاعدتان الآية نفسها فالأخص يتقدم: الآية المفردة أخص من each، والمقطع الأصغر أخص من الأكبر، والسطر المستقل يتقدم على ما كُتب داخل سطر التكرار.","en":"When two rules cover the same ayah, the more specific wins: a single ayah beats each, a smaller passage beats a larger one, and a dedicated line beats what is written inside a repeat line.","fr":"Quand deux règles couvrent le même verset, la plus précise l’emporte : un verset seul bat each, un passage plus court bat un plus long, et une ligne dédiée bat ce qui est écrit dans une ligne de répétition.","tr":"İki kural aynı ayeti kapsarsa daha özel olan kazanır: tek ayet each’i, küçük bölüm büyüğünü, ayrı satır da tekrar satırı içindekini geçer.","ur":"جب دو قواعد ایک ہی آیت پر ہوں تو زیادہ مخصوص غالب ہے: اکیلی آیت each سے، چھوٹا حصہ بڑے سے، اور الگ سطر تکرار کی سطر کے اندر لکھے سے۔","bn":"দুটি নিয়ম একই আয়াতে পড়লে বেশি নির্দিষ্টটি জেতে: একক আয়াত each-কে, ছোট অংশ বড়টিকে, আর আলাদা লাইন পুনরাবৃত্তির লাইনের ভেতরেরটিকে।","id":"Jika dua aturan mencakup ayat yang sama, yang lebih spesifik menang: ayat tunggal mengalahkan each, bagian kecil mengalahkan yang besar, dan baris khusus mengalahkan yang ditulis di dalam baris pengulangan."},"smaller":{"ar":"الأصغر يتقدم","en":"Smaller wins","fr":"Le plus petit l’emporte","tr":"Küçük olan kazanır","ur":"چھوٹا غالب","bn":"ছোটটি জেতে","id":"Yang kecil menang"},"smallerHelp":{"ar":"الآيات 3–4 تُعاد 3 مرات، وبقية المقطع 1–6 تُعاد مرتين على قطعتين: 1–2 ثم 5–6. المقطع الأكبر لا يُسمع كاملًا.","en":"Ayahs 3–4 repeat three times; the rest of passage 1–6 repeats twice in two pieces, 1–2 then 5–6. The larger passage is never heard whole.","fr":"Les versets 3–4 sont répétés trois fois ; le reste du passage 1–6 deux fois, en deux morceaux : 1–2 puis 5–6. Le grand passage n’est jamais entendu entier.","tr":"3–4. ayetler üç kez; 1–6 bölümünün kalanı iki parçada iki kez: 1–2, sonra 5–6. Büyük bölüm hiç bütün duyulmaz.","ur":"آیات 3–4 تین بار؛ حصہ 1–6 کا باقی دو ٹکڑوں میں دو بار: 1–2 پھر 5–6۔ بڑا حصہ کبھی پورا نہیں سنا جاتا۔","bn":"আয়াত ৩–৪ তিনবার; অংশ ১–৬-এর বাকিটা দুই টুকরায় দুইবার: ১–২, তারপর ৫–৬। বড় অংশটি কখনো পুরো শোনা যায় না।","id":"Ayat 3–4 diulang tiga kali; sisa bagian 1–6 dua kali dalam dua potong: 1–2 lalu 5–6. Bagian besar tidak pernah terdengar utuh."},"lineWins":{"ar":"السطر المستقل يتقدم","en":"Dedicated line wins","fr":"La ligne dédiée l’emporte","tr":"Ayrı satır kazanır","ur":"الگ سطر غالب","bn":"আলাদা লাইন জেতে","id":"Baris khusus menang"},"lineWinsHelp":{"ar":"الوقفة المستقلة 5 ثوانٍ تلغي وقفة الثانيتين المكتوبة داخل سطر التكرار. والأمر نفسه للسرعة.","en":"The dedicated 5-second pause overrides the 2-second pause written inside the repeat line. The same holds for speed.","fr":"La pause dédiée de 5 secondes remplace celle de 2 secondes écrite dans la ligne de répétition. Pareil pour la vitesse.","tr":"Ayrı 5 saniyelik duraklama, tekrar satırındaki 2 saniyeyi geçersiz kılar. Hız için de aynıdır.","ur":"الگ 5 سیکنڈ کا وقفہ تکرار کی سطر کے اندر لکھے 2 سیکنڈ کو منسوخ کرتا ہے۔ رفتار کے لیے بھی یہی۔","bn":"আলাদা ৫ সেকেন্ডের বিরতি পুনরাবৃত্তির লাইনের ভেতরের ২ সেকেন্ডকে বাতিল করে। গতির ক্ষেত্রেও একই।","id":"Jeda khusus 5 detik menggantikan jeda 2 detik di dalam baris pengulangan. Sama untuk kecepatan."},"multiply":{"ar":"التكرار يتضاعف","en":"Repeats multiply","fr":"Les répétitions se multiplient","tr":"Tekrarlar çarpılır","ur":"تکرار ضرب ہوتی ہے","bn":"পুনরাবৃত্তি গুণিত হয়","id":"Pengulangan berlipat"},"multiplyHelp":{"ar":"تكرار الآية يُضرب في تكرار مقطعها: الآية 2 تُقرأ 3 مرات في كل مرور على المقطع 1–4، أي 6 مرات.","en":"An ayah’s repeat multiplies with its passage’s repeat: ayah 2 plays three times on each pass of 1–4, six times in all.","fr":"La répétition d’un verset se multiplie avec celle de son passage : le verset 2 est lu trois fois à chaque passage de 1–4, soit six fois.","tr":"Ayet tekrarı bölümünün tekrarıyla çarpılır: 2. ayet 1–4 bölümünün her geçişinde üç kez, toplam altı kez okunur.","ur":"آیت کی تکرار اپنے حصے کی تکرار سے ضرب ہوتی ہے: حصہ 1–4 کے ہر دور میں آیت 2 تین بار، کل چھ بار۔","bn":"আয়াতের পুনরাবৃত্তি তার অংশের পুনরাবৃত্তির সাথে গুণ হয়: ১–৪ অংশের প্রতি পাঠে আয়াত ২ তিনবার, মোট ছয়বার।","id":"Pengulangan ayat dikalikan dengan pengulangan bagiannya: ayat 2 dibaca tiga kali di tiap putaran 1–4, total enam kali."},"t6":{"ar":"التكرار التلقائي","en":"Automatic repeat","fr":"Répétition automatique","tr":"Otomatik tekrar","ur":"خودکار تکرار","bn":"স্বয়ংক্রিয় পুনরাবৃত্তি","id":"Pengulangan otomatis"},"i6":{"ar":"اكتب سقف التكرار صراحة من 1 إلى 10. يتحدد عدد تكرار كل آية بحسب طولها مقارنة بأطول آية داخل حدود التشغيل. قواعد تكرار الآيات الصريحة تبقى ثابتة، وتكرار الصفحة أو المقطع يبقى مستقلًا. يكفي الرقم؛ كلمة times اختيارية.","en":"Set an explicit cap from 1 to 10. Each ayah’s repeat count follows its length relative to the longest ayah within playback bounds. Explicit ayah repeat rules remain fixed; page and block repeats stay independent. The number is enough; times is optional.","fr":"Définissez un plafond explicite de 1 à 10. Le nombre de répétitions de chaque verset dépend de sa longueur par rapport au verset le plus long dans les limites de lecture. Les règles de répétition explicites des versets restent fixes ; les répétitions de page ou de bloc restent indépendantes. Le nombre suffit ; times est facultatif.","tr":"1 ile 10 arasında açık bir üst sınır belirleyin. Her ayetin tekrar sayısı, oynatma sınırları içindeki en uzun ayete göre uzunluğuna bağlıdır. Açık ayet tekrar kuralları sabit kalır; sayfa veya blok tekrarları bağımsız kalır. Sayı yeterlidir; times isteğe bağlıdır.","id":"Tetapkan batas eksplisit dari 1 hingga 10. Jumlah pengulangan setiap ayat mengikuti panjangnya relatif terhadap ayat terpanjang dalam batas pemutaran. Aturan pengulangan ayat eksplisit tetap; pengulangan halaman atau blok tetap independen. Angka saja cukup; times bersifat opsional.","bn":"১ থেকে ১০ এর মধ্যে একটি স্পষ্ট ক্যাপ সেট করুন। প্লেব্যাকের সীমার মধ্যে দীর্ঘতম আয়াতের সাপেক্ষে প্রতিটি আয়াতের দৈর্ঘ্যের ওপর ভিত্তি করে তার পুনরাবৃত্তির সংখ্যা নির্ধারিত হয়। স্পষ্ট আয়াতের পুনরাবৃত্তি নিয়মগুলো স্থির থাকে; পৃষ্ঠা বা ব্লকের পুনরাবৃত্তি স্বাধীন থাকে। শুধু সংখ্যাই যথেষ্ট; times ঐচ্ছিক।","ur":"1 سے 10 تک ایک واضح حد مقرر کریں۔ ہر آیت کی تکرار کی تعداد پلے بیک کی حد کے اندر سب سے طبیعی آیت کے مقابلے میں اس کی لمبائی کے لحاظ سے طے ہوتی ہے۔ واضح آیت کی تکرار کے اصول مستقل رہتے ہیں؛ صفحہ یا بلاک کی تکرار آزاد رہتی ہے۔ صرف عدد کافی ہے؛ times اختیاری ہے۔"},"auto":{"ar":"تكرار بحسب طول الآية","en":"Repeats by ayah length","fr":"Répétitions selon la longueur du verset","tr":"Ayet uzunluğuna göre tekrarlar","id":"Pengulangan berdasarkan panjang ayat","bn":"আয়াতের দৈর্ঘ্য অনুযায়ী পুনরাবৃত্তি","ur":"آیت کی لمبائی کے لحاظ سے تکرار"},"autoHelp":{"ar":"السقف 4 في هذا السطر نفسه: تتكرر أطول آية أربع مرات، والأقصر أقل بحسب طولها، وبحد أدنى مرة واحدة. لا تحتاج إلى قاعدة repeat أخرى لتحديد السقف.","en":"This line itself sets a cap of 4: the longest ayah repeats four times, shorter ayahs fewer times according to length, with a minimum of once. No other repeat rule is needed to set the cap.","fr":"Cette ligne définit elle-même un plafond de 4 : le verset le plus long est répété quatre fois, les plus courts le sont moins selon leur longueur, avec un minimum d'une fois. Aucune autre règle de répétition n'est nécessaire pour définir le plafond.","tr":"Bu satırin kendisi 4'lük bir üst sınır belirler: en uzun ayet dört kez, daha kısa ayetler ise uzunluklarına göre daha az ve en az bir kez tekrarlanır. Üst sınırı belirlemek için başka bir repeat kuralına gerek yoktur.","id":"Baris ini sendiri menetapkan batas 4: ayat terpanjang diulang empat kali, ayat yang lebih pendek lebih sedikit sesuai panjangnya, dengan minimum sekali. Tidak memerlukan aturan repeat lain untuk menetapkan batas.","bn":"এই লাইন নিজেই ৪ এর একটি ক্যাপ সেট করে: দীর্ঘতম আয়াতটি চারবার পুনরাবৃত্তি হয়, এবং ছোট আয়াতগুলো দৈর্ঘ্যের অনুপատ অনুযায়ী কমবার এবং কমপক্ষে একবার পুনরাবৃত্তি হয়। ক্যাপ নির্ধারণের জন্য অন্য কোনো repeat নিয়মের প্রয়োজন নেই।","ur":"یہ سطر خود 4 کی حد مقرر کرتی ہے: سب سے لمبی آیت چار بار دہرائی جاتی ہے، اور چھوٹی آیات لمبائی کے لحاظ سے کم بار، کم از کم ایک بار۔ حد مقرر کرنے کے لیے کسی دوسرے repeat اصول کی ضرورت نہیں ہے۔"},"fixed":{"ar":"تكرار each يبقى ثابتًا","en":"each remains fixed","fr":"La répétition each reste fixe","tr":"each tekrarı sabit kalır","id":"each tetap konstan","bn":"each অপরিবর্তিত থাকে","ur":"each مستقل رہتا ہے"},"fixedHelp":{"ar":"الآيات 1–3 من السورة الأولى تتكرر مرتين بالضبط بسبب قاعدة each الصريحة؛ بقية الآيات تتكرر بحسب طولها حتى السقف 5.","en":"Ayahs 1–3 of the first surah repeat exactly twice because of the explicit each rule. Other ayahs follow their length up to the cap of 5.","fr":"Les versets 1 à 3 de la première sourate sont répétés exactement deux fois en raison de la règle each explicite ; les autres versets suivent leur longueur jusqu'au plafond de 5.","tr":"Birinci surenin 1-3. ayetleri, açık each kuralı nedeniyle tam olarak iki kez tekrarlanır; diğer ayetler 5 sınırına kadar uzunluklarına göre tekrarlanır.","id":"Ayat 1-3 dari surah pertama diulang tepat dua kali karena aturan each yang eksplisit; ayat lainnya mengikuti panjangnya hingga batas 5.","bn":"প্রথম সূরার ১-৩ নং আয়াতগুলো স্পষ্ট each নিয়মের কারণে ঠিক দু'বার পুনরাবৃত্তি হয়; বাকি আয়াতগুলো ৫ এর ক্যাপ পর্যন্ত তাদের দৈর্ঘ্য অনুযায়ী পুনরাবৃত্তি হয়।","ur":"پہلی سورت کی آیات 1-3 واضح each اصول کی وجہ سے بالکل دو بار دہرائی جاتی ہیں؛ باقی آیات 5 کی حد تک اپنی لمبائی کے مطابق دہرائی جاتی ہیں۔"},"t0":{"ar":"مقدمة","en":"Introduction","fr":"Introduction","tr":"Giriş","ur":"تعارف","bn":"ভূমিকা","id":"Pengantar"},"i0":{"ar":"لغة التكرار طريقة قصيرة ودقيقة لتقول لمحراب كيف تريد أن تستمع: أي جزء من وردك، وكم مرة، وبأي وقفات وسرعة. كل سطر قاعدة واحدة، والمحلل يفحص الكود قبل التشغيل فلا يُشغَّل شيء خاطئ بصمت، ونبرة يكتبه لك إن وصفت ما تريد بكلماتك. مرّر على أي كلمة في الأمثلة لترى معناها.","en":"The repeat language is a short, precise way to tell Mihrab how you want to listen: which part of your Wird, how many times, with which pauses and speed. Each line is one rule; the parser checks the code before playback, so nothing wrong plays silently, and Nabra writes it for you if you describe what you want in your own words. Hover any word in the examples to see what it means.","fr":"Le langage de répétition est une façon courte et précise de dire à Mihrab comment écouter : quelle partie du wird, combien de fois, avec quelles pauses et quelle vitesse. Chaque ligne est une règle ; l’analyseur vérifie le code avant la lecture, rien de faux n’est joué en silence, et Nabra l’écrit pour vous si vous décrivez votre besoin. Survolez un mot des exemples pour voir son sens.","tr":"Tekrar dili, Mihrab’a nasıl dinlemek istediğinizi kısa ve kesin söylemenin yoludur: virdin hangi kısmı, kaç kez, hangi duraklama ve hızla. Her satır bir kuraldır; ayrıştırıcı kodu çalmadan önce denetler, hatalı hiçbir şey sessizce çalınmaz, ve isteğinizi kendi sözlerinizle anlatırsanız Nabra yazar. Anlamını görmek için örneklerdeki bir kelimenin üzerine gelin.","ur":"تکرار کی زبان محراب کو یہ بتانے کا مختصر اور درست طریقہ ہے کہ آپ کیسے سننا چاہتے ہیں: ورد کا کون سا حصہ، کتنی بار، کن وقفوں اور رفتار سے۔ ہر سطر ایک قاعدہ ہے؛ تجزیہ کار چلانے سے پہلے کوڈ جانچتا ہے، کوئی غلطی خاموشی سے نہیں چلتی، اور اپنی بات اپنے الفاظ میں بتائیں تو نبرہ لکھ دیتا ہے۔ معنی دیکھنے کے لیے مثالوں کے کسی لفظ پر ماؤس لے جائیں۔","bn":"পুনরাবৃত্তির ভাষা হলো মিহরাবকে আপনি কীভাবে শুনতে চান তা সংক্ষেপে ও নির্ভুলভাবে বলার উপায়: উইরদের কোন অংশ, কতবার, কোন বিরতি ও গতিতে। প্রতিটি লাইন একটি নিয়ম; পার্সার বাজানোর আগে কোড যাচাই করে, তাই ভুল কিছু চুপচাপ বাজে না, আর নিজের ভাষায় বললে নাবরা লিখে দেয়। অর্থ দেখতে উদাহরণের যেকোনো শব্দে মাউস রাখুন।","id":"Bahasa pengulangan adalah cara singkat dan tepat untuk memberi tahu Mihrab cara Anda ingin mendengar: bagian wirid mana, berapa kali, dengan jeda dan kecepatan apa. Setiap baris adalah satu aturan; parser memeriksa kode sebelum diputar sehingga tidak ada yang salah diputar diam-diam, dan Nabra menuliskannya jika Anda menjelaskan keinginan Anda. Arahkan kursor ke kata mana pun dalam contoh untuk melihat artinya."},"first":{"ar":"أول سطر","en":"A first line","fr":"Une première ligne","tr":"İlk satır","ur":"پہلی سطر","bn":"প্রথম লাইন","id":"Baris pertama"},"firstHelp":{"ar":"فعل، ثم هدف، ثم عدد: كرر الصفحة الأولى من وردك ثلاث مرات. هذا كل ما تحتاجه للبداية.","en":"A verb, a target, a count: repeat the first page of your Wird three times. That is all you need to start.","fr":"Un verbe, une cible, un nombre : répéter la première page du wird trois fois. C’est tout pour commencer.","tr":"Bir fiil, bir hedef, bir sayı: virdinizin ilk sayfasını üç kez tekrarla. Başlamak için bu kadarı yeter.","ur":"فعل، ہدف، تعداد: اپنے ورد کا پہلا صفحہ تین بار دہرائیں۔ شروع کرنے کے لیے یہی کافی ہے۔","bn":"ক্রিয়া, লক্ষ্য, সংখ্যা: উইরদের প্রথম পৃষ্ঠা তিনবার। শুরু করতে এটুকুই যথেষ্ট।","id":"Kata kerja, target, jumlah: ulangi halaman pertama wirid tiga kali. Itu saja untuk mulai."},"together":{"ar":"جلسة كاملة","en":"A full session","fr":"Une séance complète","tr":"Tam bir oturum","ur":"مکمل نشست","bn":"পূর্ণ একটি সেশন","id":"Satu sesi lengkap"},"togetherHelp":{"ar":"أسطر قليلة تصنع جلسة حفظ: من الآية 1 إلى 10، كل آية ثلاث مرات مع ثانية بين القراءتين، والآية 5 خمس مرات، وسرعة أهدأ قليلًا.","en":"A few lines make a memorization session: ayahs 1 to 10, each three times with a second between readings, ayah 5 five times, and a slightly calmer speed.","fr":"Quelques lignes font une séance de mémorisation : versets 1 à 10, chacun trois fois avec une seconde entre les lectures, le verset 5 cinq fois, et une vitesse un peu plus calme.","tr":"Birkaç satır bir ezber oturumu kurar: 1–10. ayetler, her biri okumalar arasında bir saniyeyle üç kez, 5. ayet beş kez ve biraz daha sakin bir hız.","ur":"چند سطریں حفظ کی نشست بناتی ہیں: آیات 1 تا 10، ہر آیت تین بار اور قراءتوں کے درمیان ایک سیکنڈ، آیت 5 پانچ بار، اور قدرے پرسکون رفتار۔","bn":"কয়েকটি লাইনেই মুখস্থের সেশন: আয়াত ১ থেকে ১০, প্রতিটি তিনবার, দুই পাঠের মাঝে এক সেকেন্ড, আয়াত ৫ পাঁচবার, আর একটু ধীর গতি।","id":"Beberapa baris membentuk sesi hafalan: ayat 1 sampai 10, tiap ayat tiga kali dengan satu detik di antara bacaan, ayat 5 lima kali, dan kecepatan sedikit lebih tenang."},"hoverHint":{"ar":"مرّر على أي كلمة (أو المسها) لترى معناها في السطر.","en":"Hover (or tap) any word to see what it means in the line.","fr":"Survolez (ou touchez) un mot pour voir son sens dans la ligne.","tr":"Satırdaki anlamını görmek için bir kelimenin üzerine gelin (ya da dokunun).","ur":"سطر میں معنی دیکھنے کے لیے کسی لفظ پر ماؤس لے جائیں (یا چھوئیں)۔","bn":"লাইনে অর্থ দেখতে যেকোনো শব্দে মাউস রাখুন (বা স্পর্শ করুন)।","id":"Arahkan kursor (atau ketuk) kata mana pun untuk melihat artinya dalam baris."},"m_repeat":{"ar":"repeat: يحدد ما يُعاد، وعدده في آخر السطر.","en":"repeat: says what to play again; the count ends the line.","fr":"repeat : indique ce qui est répété ; le nombre termine la ligne.","tr":"repeat: neyin tekrarlanacağını söyler; sayı satırın sonundadır.","ur":"repeat: بتاتا ہے کیا دہرانا ہے؛ تعداد سطر کے آخر میں ہے۔","bn":"repeat: কী পুনরাবৃত্তি হবে তা বলে; সংখ্যা লাইনের শেষে।","id":"repeat: menyatakan apa yang diulang; jumlahnya di akhir baris."},"m_pauseLine":{"ar":"pause: لا يكرر شيئًا، بل يضيف صمتًا في موضع محدد.","en":"pause: repeats nothing; it adds silence at a set place.","fr":"pause : ne répète rien ; ajoute un silence à un endroit précis.","tr":"pause: hiçbir şeyi tekrarlamaz; belirli bir yere sessizlik ekler.","ur":"pause: کچھ نہیں دہراتا؛ مقررہ جگہ پر خاموشی ڈالتا ہے۔","bn":"pause: কিছু পুনরাবৃত্তি করে না; নির্দিষ্ট জায়গায় নীরবতা যোগ করে।","id":"pause: tidak mengulang apa pun; menambah hening di tempat tertentu."},"m_set":{"ar":"set: يضبط السرعة لهدف محدد.","en":"set: sets the speed for a target.","fr":"set : règle la vitesse d’une cible.","tr":"set: bir hedefin hızını ayarlar.","ur":"set: کسی ہدف کی رفتار مقرر کرتا ہے۔","bn":"set: একটি লক্ষ্যের গতি ঠিক করে।","id":"set: mengatur kecepatan untuk satu target."},"m_each":{"ar":"each: كل آية وحدها، لا المقطع كاملًا.","en":"each: every ayah on its own, not the whole passage.","fr":"each : chaque verset seul, pas le passage entier.","tr":"each: tüm bölüm değil, her ayet tek başına.","ur":"each: ہر آیت الگ، پورا حصہ نہیں۔","bn":"each: পুরো অংশ নয়, প্রতিটি আয়াত আলাদা।","id":"each: tiap ayat sendiri, bukan seluruh bagian."},"m_all":{"ar":"all: كل ما يطابق داخل المجال.","en":"all: everything that matches in the scope.","fr":"all : tout ce qui correspond dans la portée.","tr":"all: kapsamdaki eşleşen her şey.","ur":"all: دائرے میں ملنے والی ہر چیز۔","bn":"all: পরিসরে মেলে এমন সবকিছু।","id":"all: semua yang cocok dalam cakupan."},"m_relative":{"ar":"relative: بالترتيب داخل المجال، لا برقم الآية.","en":"relative: by order in the scope, not by ayah number.","fr":"relative : par ordre dans la portée, pas par numéro.","tr":"relative: ayet numarasına değil, kapsamdaki sıraya göre.","ur":"relative: آیت نمبر نہیں، دائرے میں ترتیب سے۔","bn":"relative: আয়াত নম্বর নয়, পরিসরের ক্রম অনুযায়ী।","id":"relative: menurut urutan dalam cakupan, bukan nomor ayat."},"m_clip":{"ar":"clip: يأخذ الجزء الواقع داخل الحاوية فقط.","en":"clip: keeps only the part inside the container.","fr":"clip : ne garde que la partie dans le conteneur.","tr":"clip: yalnızca kabın içindeki kısmı alır.","ur":"clip: صرف کنٹینر کے اندر والا حصہ لیتا ہے۔","bn":"clip: শুধু কন্টেইনারের ভেতরের অংশ রাখে।","id":"clip: hanya mengambil bagian di dalam wadah."},"m_target":{"ar":"الهدف: {what}.","en":"Target: {what}.","fr":"Cible : {what}.","tr":"Hedef: {what}.","ur":"ہدف: {what}۔","bn":"লক্ষ্য: {what}।","id":"Target: {what}."},"m_container":{"ar":"الحاوية: داخل {what}. ترقيم الهدف قبلها محلي داخلها، وتُقص على حدود التلاوة تلقائيًا.","en":"Container: inside {what}. Numbering before it is local, and it is clipped to the playback bounds automatically.","fr":"Conteneur : dans {what}. La numérotation y est locale et il est limité automatiquement à la lecture.","tr":"Kap: {what} içinde. Numaralandırma yereldir ve okuma sınırlarına otomatik kırpılır.","ur":"کنٹینر: {what} کے اندر۔ نمبر مقامی ہیں، اور یہ خود بخود تلاوت کی حد تک کٹ جاتا ہے۔","bn":"কন্টেইনার: {what}-এর ভেতরে। নম্বর স্থানীয়, আর এটি স্বয়ংক্রিয়ভাবে পাঠের সীমায় কাটা হয়।","id":"Wadah: di dalam {what}. Penomorannya lokal, dan otomatis dipotong ke batas bacaan."},"m_inlineSpeed":{"ar":"سرعة هذا التكرار: {x}. سطر set مستقل يتقدم عليها.","en":"Speed of this repeat: {x}. A separate set line overrides it.","fr":"Vitesse de cette répétition : {x}. Une ligne set séparée la remplace.","tr":"Bu tekrarın hızı: {x}. Ayrı bir set satırı onu geçersiz kılar.","ur":"اس تکرار کی رفتار: {x}۔ الگ set سطر اس پر غالب ہے۔","bn":"এই পুনরাবৃত্তির গতি: {x}। আলাদা set লাইন এটিকে ছাপিয়ে যায়।","id":"Kecepatan pengulangan ini: {x}. Baris set terpisah menggantikannya."},"m_reply":{"ar":"وقفة {d} بين تكرارات الهدف نفسه.","en":"A {d} pause between repetitions of the same target.","fr":"Pause de {d} entre les répétitions de la même cible.","tr":"Aynı hedefin tekrarları arasında {d} duraklama.","ur":"ایک ہی ہدف کی تکرار کے درمیان {d} وقفہ۔","bn":"একই লক্ষ্যের পুনরাবৃত্তির মাঝে {d} বিরতি।","id":"Jeda {d} di antara pengulangan target yang sama."},"m_between":{"ar":"وقفة {d} عند الانتقال إلى التالي.","en":"A {d} pause when moving to the next one.","fr":"Pause de {d} au passage au suivant.","tr":"Sonrakine geçerken {d} duraklama.","ur":"اگلے پر جاتے وقت {d} وقفہ۔","bn":"পরেরটিতে যাওয়ার সময় {d} বিরতি।","id":"Jeda {d} saat pindah ke berikutnya."},"m_count":{"ar":"عدد التكرار: {n}.","en":"Repeat count: {n}.","fr":"Nombre de répétitions : {n}.","tr":"Tekrar sayısı: {n}.","ur":"تکرار کی تعداد: {n}۔","bn":"পুনরাবৃত্তির সংখ্যা: {n}।","id":"Jumlah pengulangan: {n}."},"m_duration":{"ar":"مدة الوقفة: {d}.","en":"Pause length: {d}.","fr":"Durée de la pause : {d}.","tr":"Duraklama süresi: {d}.","ur":"وقفے کی مدت: {d}۔","bn":"বিরতির দৈর্ঘ্য: {d}।","id":"Lama jeda: {d}."},"m_speedValue":{"ar":"السرعة: {x}.","en":"Speed: {x}.","fr":"Vitesse : {x}.","tr":"Hız: {x}.","ur":"رفتار: {x}۔","bn":"গতি: {x}।","id":"Kecepatan: {x}."},"m_start":{"ar":"بداية التشغيل: {what}.","en":"Playback starts at {what}.","fr":"La lecture commence à {what}.","tr":"Okuma {what} ile başlar.","ur":"تلاوت {what} سے شروع۔","bn":"পাঠ শুরু: {what}।","id":"Bacaan dimulai dari {what}."},"m_end":{"ar":"نهاية التشغيل: {what}.","en":"Playback ends at {what}.","fr":"La lecture se termine à {what}.","tr":"Okuma {what} ile biter.","ur":"تلاوت {what} پر ختم۔","bn":"পাঠ শেষ: {what}।","id":"Bacaan berakhir di {what}."},"m_global":{"ar":"أرقام الوحدات بعد هذا السطر أرقام المصحف، لا ترتيبها في وردك.","en":"Unit numbers after this line are Mushaf numbers, not their order in your Wird.","fr":"Après cette ligne, les numéros d’unités sont ceux du Mushaf, pas leur ordre dans le wird.","tr":"Bu satırdan sonra birim numaraları virddeki sıra değil, Mushaf numaralarıdır.","ur":"اس سطر کے بعد اکائیوں کے نمبر مصحف کے ہیں، ورد کی ترتیب نہیں۔","bn":"এই লাইনের পরে এককের নম্বর মুসহাফের, উইরদের ক্রম নয়।","id":"Setelah baris ini, nomor satuan adalah nomor mushaf, bukan urutan di wirid."},"m_automatic":{"ar":"السقف الصريح {n}: عدد تكرار كل آية بحسب طولها داخل حدود التشغيل، ما لم تحدده قاعدة آية صريحة. تكرار المقاطع مستقل.","en":"Explicit cap {n}: repeat each ayah according to its length within playback bounds, unless an explicit ayah rule fixes its count. Block repeats are independent.","fr":"Plafond explicite {n} : répéter chaque verset selon sa longueur dans les limites de lecture, sauf si une règle de verset explicite fixe son compte. Les répétitions de blocs sont indépendantes.","tr":"Açık sınır {n}: Oynatma sınırları içinde açık bir ayet kuralı sayısını sabitlemediği sürece her ayeti uzunluğuna göre tekrarlayın. Blok tekrarları bağımsızdır.","id":"Batas eksplisit {n}: ulangi setiap ayat sesuai panjangnya dalam batas pemutaran, kecuali aturan ayat eksplisit menetapkan jumlahnya. Pengulangan blok bersifat independen.","bn":"স্পষ্ট সীমা {n}: প্লেব্যাক সীমার মধ্যে প্রতিটি আয়তকে তার দৈর্ঘ্য অনুযায়ী পুনরাবৃত্তি করুন, যদি না কোনো স্পষ্ট আয়াত নিয়ম তার সংখ্যা নির্দিষ্ট করে। ব্লক পুনরাবৃত্তিগুলো স্বাধীন।","ur":"واضح حد {n}: پلے بیک کی حدود میں ہر آیت کو اس کی لمبائی کے مطابق دہرائیں، جب تک کہ کوئی واضح آیت کا اصول اس کی گنتی طے نہ کر دے۔ بلاک کی تکرار آزاد ہیں۔"},"u_ayah":{"ar":"الآية","en":"ayah","fr":"verset","tr":"ayet","ur":"آیت","bn":"আয়াত","id":"ayat"},"u_ayahs":{"ar":"الآيات","en":"ayahs","fr":"versets","tr":"ayetler","ur":"آیات","bn":"আয়াত","id":"ayat"},"u_surah":{"ar":"السورة","en":"surah","fr":"sourate","tr":"sure","ur":"سورت","bn":"সূরা","id":"surah"},"u_page":{"ar":"الصفحة","en":"page","fr":"page","tr":"sayfa","ur":"صفحہ","bn":"পৃষ্ঠা","id":"halaman"},"u_rub":{"ar":"الربع","en":"rub","fr":"rub","tr":"rub","ur":"ربع","bn":"রুব","id":"rub"},"u_hizb":{"ar":"الحزب","en":"hizb","fr":"hizb","tr":"hizb","ur":"حزب","bn":"হিজব","id":"hizb"},"u_juz":{"ar":"الجزء","en":"juz","fr":"juz","tr":"cüz","ur":"جز","bn":"জুজ","id":"juz"},"u_wird":{"ar":"الورد","en":"the Wird","fr":"le wird","tr":"vird","ur":"ورد","bn":"উইরদ","id":"wirid"},"u_to":{"ar":" إلى ","en":" to ","fr":" à ","tr":"–","ur":" سے ","bn":" থেকে ","id":" sampai "},"u_whole":{"ar":"كل {unit}","en":"every {unit}","fr":"chaque {unit}","tr":"her {unit}","ur":"ہر {unit}","bn":"প্রতিটি {unit}","id":"setiap {unit}"},"t7":{"ar":"البلوكات","en":"Blocks","fr":"Blocs","tr":"Bloklar","ur":"بلاک","bn":"ব্লক","id":"Blok"},"i7":{"ar":"البلوك يطبّق الأسطر بين { و } داخل هدف محدد. نطاق الصفحات أو السور ينشئ نسخة لكل وحدة، أما نطاق الآيات فيبقى مقطعًا واحدًا. لا تضع each في رأس البلوك؛ يمكن استخدامها في قاعدة الآية داخله. الأرقام داخل البلوك محلية وتُنفذ البلوكات بالترتيب.","en":"A block applies the lines between { and } within a target. A page or surah range creates one instance per unit; an ayah range stays one contiguous segment. Do not put each on a block header; use it on an ayah rule inside. Numbers inside are local, and blocks run in written order.","fr":"Un bloc applique les lignes entre { et } dans une cible. Une plage de pages ou de sourates crée une instance par unité ; une plage d'ayahs reste un segment continu. Ne mettez pas each dans l'en-tête du bloc ; utilisez-le sur une règle d'ayah à l'intérieur. Les nombres à l'intérieur sont locaux et les blocs s'exécutent dans l'ordre d'écriture.","tr":"Bir blok, { ve } arasındaki satırları bir hedef içinde uygular. Bir sayfa veya sure aralığı birim başına bir örnek oluşturur; bir ayet aralığı tek bir bitişik parça olarak kalır. Blok başlığına each koymayın; içindeki bir ayet kuralında kullanın. İçindeki sayılar yereldir ve bloklar yazılı sırayla çalışır.","id":"Sebuah blok menerapkan baris antara { dan } dalam target tertentu. Rentang halaman atau surah membuat satu instans per unit; rentang ayah tetap menjadi satu segmen utuh. Jangan letakkan each pada header blok; gunakan pada aturan ayah di dalamnya. Angka di dalamnya bersifat lokal, dan blok berjalan sesuai urutan penulisan.","bn":"একটি ব্লক নির্দিষ্ট লক্ষ্যের মধ্যে { এবং } এর মধ্যবর্তী লাইনগুলো প্রয়োগ করে। একটি পৃষ্ঠা বা সূরা রেঞ্জ প্রতি ইউনিটে একটি ইনস্ট্যান্স তৈরি করে; একটি আয়াত রেঞ্জ একটি অবিচ্ছিন্ন অংশ থাকে। ব্লকের হেডার-এ each রাখবেন না; এর ভেତরের একটি আয়াত নিয়মে এটি ব্যবহার করুন। ভেତরের সংখ্যাগুলো স্থানীয় এবং ব্লকগুলো লিখিত ক্রমানুসারে চলে।","ur":"ایک بلاک کسی ہدف کے اندر { اور } کے درمیان کی لائنوں کا اطلاق کرتا ہے۔ صفحہ یا سورہ کی حد فی یونٹ ایک انسٹانس بناتی ہے؛ آیت کی حد ایک متصل حصہ رہتی ہے۔ بلاک ہیڈر پر each مت رکھیں؛ اسے اندر ایک آیت کے اصول پر استعمال کریں۔ اندر کے نمبر مقامی ہوتے ہیں اور بلاکس لکھی ہوئی ترتیب میں چلتے ہیں۔"},"blockPages":{"ar":"صفحة بعد صفحة","en":"Page after page","fr":"Page après page","tr":"Sayfa sayfa","ur":"صفحہ بہ صفحہ","bn":"পৃষ্ঠার পর পৃষ্ঠা","id":"Halaman demi halaman"},"blockPagesHelp":{"ar":"الصفحة 1 بنمطها مرتين، ثم الصفحة 2 بالنمط نفسه مرتين: كل آية مرتين مع ثانية بين قراءتيها، و3 ثوانٍ قبل الصفحة التالية.","en":"Page 1 with its pattern twice, then page 2 the same way: each ayah twice with a second between readings, and 3 s before the next page.","fr":"La page 1 avec son modèle deux fois, puis la page 2 de même : chaque verset deux fois avec une seconde entre les lectures, et 3 s avant la page suivante.","tr":"Sayfa 1 kalıbıyla iki kez, sonra sayfa 2 aynı şekilde: her ayet iki kez, okumalar arasında bir saniye, sonraki sayfadan önce 3 sn.","ur":"صفحہ 1 اپنے انداز سے دو بار، پھر صفحہ 2 اسی طرح: ہر آیت دو بار، قراءتوں کے درمیان ایک سیکنڈ، اور اگلے صفحے سے پہلے 3 سیکنڈ۔","bn":"পৃষ্ঠা ১ তার ধরনে দুইবার, তারপর পৃষ্ঠা ২ একইভাবে: প্রতিটি আয়াত দুইবার, দুই পাঠের মাঝে এক সেকেন্ড, পরের পৃষ্ঠার আগে ৩ সেকেন্ড।","id":"Halaman 1 dengan polanya dua kali, lalu halaman 2 dengan cara yang sama: tiap ayat dua kali dengan satu detik di antara bacaan, dan 3 detik sebelum halaman berikutnya."},"blockEach":{"ar":"آية آية","en":"Ayah by ayah","fr":"Verset par verset","tr":"Ayet ayet","ur":"آیت بہ آیت","bn":"আয়াত ধরে ধরে","id":"Ayat demi ayat"},"blockEachHelp":{"ar":"الآيات 1–3 مقطع واحد في رأس البلوك. داخله، تكرّر قاعدة each كل آية ثلاث مرات، وتضيف قاعدة pause between each وقفة ثانيتين قبل الآية التالية.","en":"Ayahs 1–3 form one segment in the block header. Inside, the each rule repeats each ayah three times, and pause between each adds two seconds before the next ayah.","fr":"Les ayahs 1–3 forment un seul segment dans l'en-tête du bloc. À l'intérieur, la règle each répète chaque ayah trois fois, et pause between each ajoute deux secondes avant l'ayah suivante.","tr":"1–3. ayetler blok başlığında tek bir parça oluşturur. İçinde, each kuralı her ayeti üç kez tekrarlar ve pause between each bir sonraki ayetten önce iki saniye ekler.","id":"Ayat 1–3 membentuk satu segmen di header blok. Di dalamnya, aturan each mengulangi setiap ayat tiga kali, dan pause between each menambahkan dua detik sebelum ayat berikutnya.","bn":"আয়াত ১–৩ ব্লকের হেডারে একটি অংশ গঠন করে। এর ভেতরে, each নিয়মটি প্রতিটি আয়াত তিনবার পুনরাবৃত্তি করে এবং pause between each পরবর্তী আয়াতের আগে দুই সেকেন্ড যোগ করে।","ur":"آیات 1–3 بلاک ہیڈر میں ایک حصہ بناتی ہیں۔ اندر، each کا اصول ہر آیت کو تین بار دہراتا ہے، اور pause between each اگلی آیت سے پہلے دو سیکنڈ کا وقفہ جوڑتا ہے۔"},"blockOutside":{"ar":"سطر خارج البلوك","en":"A line outside","fr":"Une ligne hors bloc","tr":"Dışarıdaki satır","ur":"باہر کی سطر","bn":"বাইরের লাইন","id":"Baris di luar"},"blockOutsideHelp":{"ar":"عند وجود بلوكات يُتجاهل كل سطر خارجها، ويظهر تنبيه يطلب كتابته داخل البلوك الذي ينتمي إليه. يُستثنى use global; وسطر الحدود قبل البلوكات.","en":"With blocks present, every line outside them is ignored and a warning asks you to write it inside the block it belongs to. use global; and a bounds line before the blocks are allowed.","fr":"En présence de blocs, toute ligne hors bloc est ignorée et un avertissement demande de l’écrire dans son bloc. use global; et une ligne bounds avant les blocs sont permis.","tr":"Bloklar varken dışarıdaki her satır yok sayılır ve uyarı onu ait olduğu bloğun içine yazmanızı ister. use global; ve bloklardan önceki bounds satırı serbesttir.","ur":"بلاک موجود ہوں تو باہر کی ہر سطر نظرانداز ہوتی ہے اور انتباہ اسے متعلقہ بلاک میں لکھنے کو کہتا ہے۔ use global; اور بلاکوں سے پہلے bounds کی سطر جائز ہیں۔","bn":"ব্লক থাকলে বাইরের প্রতিটি লাইন উপেক্ষিত হয় এবং সতর্কতা সেটি সংশ্লিষ্ট ব্লকে লিখতে বলে। use global; ও ব্লকের আগের bounds লাইন অনুমোদিত।","id":"Jika ada blok, setiap baris di luarnya diabaikan dan peringatan meminta menulisnya di blok yang sesuai. use global; dan baris bounds sebelum blok diperbolehkan."},"boundsHelp2":{"ar":"سطر واحد للبداية والنهاية بالوحدة نفسها على الطرفين. صيغة start/end القديمة ما زالت مقبولة.","en":"One line for start and end, with the same unit on both sides. The older start/end lines still work.","fr":"Une ligne pour le début et la fin, même unité des deux côtés. Les anciennes lignes start/end restent valides.","tr":"Başlangıç ve bitiş için tek satır, iki tarafta aynı birim. Eski start/end satırları da geçerlidir.","ur":"آغاز اور اختتام کے لیے ایک سطر، دونوں طرف ایک ہی اکائی۔ پرانی start/end سطریں بھی چلتی ہیں۔","bn":"শুরু ও শেষের জন্য এক লাইন, দুই পাশে একই একক। পুরনো start/end লাইনও চলে।","id":"Satu baris untuk awal dan akhir, satuan yang sama di kedua sisi. Baris start/end lama tetap berlaku."},"surahWins":{"ar":"السورة أولًا","en":"Surah first","fr":"La sourate d’abord","tr":"Önce sure","ur":"پہلے سورت","bn":"আগে সূরা","id":"Surah dulu"},"surahWinsHelp":{"ar":"السورة تتقدم على أي صفحة أو ربع أو حزب أو جزء يتقاطع معها، مهما كان حجمها، ويظهر تنبيه بذلك. نطاق آيات داخلها يتقدم عليها.","en":"A surah beats any page, rub, hizb or juz it overlaps, whatever its size, and a warning says so. An ayah range inside it still wins.","fr":"Une sourate l’emporte sur toute page, rub, hizb ou juz qu’elle croise, quelle que soit sa taille, avec un avertissement. Une plage de versets à l’intérieur l’emporte encore.","tr":"Sure, boyutu ne olursa olsun kesiştiği her sayfa, rub, hizb veya cüzü geçer; bir uyarı bunu söyler. İçindeki ayet aralığı yine kazanır.","ur":"سورت ہر اس صفحے، ربع، حزب یا جز پر غالب ہے جس سے ملتی ہے، حجم جو بھی ہو، اور انتباہ یہ بتاتا ہے۔ اس کے اندر آیات کی حد پھر بھی غالب ہے۔","bn":"সূরা যে পৃষ্ঠা, রুব, হিজব বা জুজের সাথে মেলে তার ওপর অগ্রাধিকার পায়, আকার যা-ই হোক, সতর্কতাসহ। ভেতরের আয়াতের পরিসর তবুও জেতে।","id":"Surah mengalahkan halaman, rub, hizb, atau juz yang bersinggungan, berapa pun ukurannya, dengan peringatan. Rentang ayat di dalamnya tetap menang."},"m_bounds":{"ar":"حدود التلاوة: {what}.","en":"Playback bounds: {what}.","fr":"Limites de lecture : {what}.","tr":"Okuma sınırları: {what}.","ur":"تلاوت کی حدود: {what}۔","bn":"পাঠের সীমা: {what}।","id":"Batas bacaan: {what}."},"m_blockOpen":{"ar":"بداية بلوك: لكل نسخة من {what} بالترتيب تُطبَّق الأسطر التالية حتى }، والأرقام داخله محلية.","en":"Block start: for each instance of {what}, in order, the lines up to } apply; numbers inside are local.","fr":"Début de bloc : pour chaque instance de {what}, dans l’ordre, les lignes jusqu’à } s’appliquent ; numéros locaux.","tr":"Blok başlangıcı: {what} öğesinin her örneği için sırayla } işaretine kadar satırlar uygulanır; numaralar yereldir.","ur":"بلاک کا آغاز: {what} کے ہر حصے پر ترتیب سے } تک کی سطریں لاگو ہوتی ہیں؛ نمبر مقامی ہیں۔","bn":"ব্লকের শুরু: {what}-এর প্রতিটি অংশে ক্রমানুসারে } পর্যন্ত লাইন প্রযোজ্য; নম্বর স্থানীয়।","id":"Awal blok: untuk setiap bagian {what}, berurutan, baris sampai } berlaku; nomor di dalamnya lokal."},"m_blockClose":{"ar":"نهاية البلوك.","en":"End of the block.","fr":"Fin du bloc.","tr":"Bloğun sonu.","ur":"بلاک کا اختتام۔","bn":"ব্লকের শেষ।","id":"Akhir blok."},"autoBlock":{"ar":"سقف الآية وتكرار الصفحة مستقلان","en":"Ayah cap and page repeats are independent","fr":"Le plafond des versets et les répétitions de pages sont indépendants","tr":"Ayet sınırı ve sayfa tekrarları bağımsızdır","id":"Batas ayat dan pengulangan halaman bersifat independen","bn":"আয়াতের সর্বোচ্চ সীমা এবং পৃষ্ঠার পুনরাবৃত্তি স্বাধীন","ur":"آیت کی حد اور صفحے کی تکرار آزاد ہیں"},"autoBlockHelp":{"ar":"السقف الآلي لكل آية هو 4. تُعاد الصفحة الأولى كاملة مرتين، وفي كل دورة تتكرر آياتها بحسب طولها حتى 4. العدد 2 هو عدد دورات الصفحة، وليس سقف الآية.","en":"The automatic cap for each ayah is 4. Page 1 plays twice as a whole; within each pass, its ayahs repeat by length up to 4. The number 2 counts page passes, not the ayah cap.","fr":"Le plafond automatique pour chaque verset est de 4. La page 1 est lue deux fois en entier ; à chaque passage, ses versets se répètent selon leur longueur jusqu'à 4. Le nombre 2 compte les passages de page, pas le plafond du verset.","tr":"Her ayet için otomatik sınır 4'tür. 1. sayfa bütünüyle iki kez çalınır; her turda ayetler uzunluklarına göre 4'e kadar tekrarlanır. 2 sayısı sayfa turu sayısını belirtir, ayet sınırını değil.","id":"Batas otomatis untuk setiap ayat adalah 4. Halaman 1 diputar dua kali secara utuh; dalam setiap putaran, ayat-ayatnya berulang sesuai panjangnya hingga 4. Angka 2 menghitung putaran halaman, bukan batas ayat.","bn":"প্রতিটি আয়াতের জন্য স্বয়ংক্রিয় সীমা হলো ৪। পৃষ্ঠা ১ সম্পূর্ণ দুইবার বাজানো হয়; প্রতি দফায় এর আয়াতগুলো দৈর্ঘ্য অনুযায়ী ৪ পর্যন্ত পুনরাবৃত্তি হয়। সংখ্যাটি পৃষ্ঠা আবর্তনের সংখ্যা নির্দেশ করে, আয়াতের সীমা নয়।","ur":"ہر آیت کی خودکار حد 4 ہے۔ صفحہ 1 پورا دو بار چلتا ہے؛ ہر دور میں اس کی آیات اپنی لمبائی کے لحاظ سے 4 تک دہرائی جاتی ہیں۔ نمبر 2 صفحے کے دوروں کی گنتی کرتا ہے، آیت کی حد نہیں۔"},"autoIntro":{"ar":"يتطلب التكرار الآلي سقفًا صريحًا من 1 إلى 10 في سطر automatic repeat ayah نفسه. يتكيف العدد مع طول الآية داخل حدود التشغيل، وتبقى قواعد الآيات الصريحة وتكرارات المقاطع مستقلة. يكفي الرقم؛ كلمة times اختيارية.","en":"Automatic repeats require an explicit cap from 1 to 10 on the automatic repeat ayah line. Counts adapt to ayah length within playback bounds, while explicit ayah rules and block repeats remain independent. The number is enough; times is optional.","fr":"Les répétitions automatiques nécessitent un plafond explicite de 1 à 10 sur la ligne automatic repeat ayah elle-même. Les comptes s'adaptent à la longueur du verset dans les limites de lecture, tandis que les règles de versets explicites et les répétitions de blocs restent indépendantes. Le nombre suffit ; times est facultatif.","tr":"Otomatik tekrarlar, automatic repeat ayah satırında 1 ile 10 arasında açık bir sınır gerektirir. Sayılar oynatma sınırları içinde ayet uzunluğuna uyarlanırken, açık ayet kuralları ve blok tekrarları bağımsız kalır. Sayı yeterlidir; times isteğe bağlıdır.","id":"Pengulangan otomatis memerlukan batas eksplisit dari 1 hingga 10 pada baris automatic repeat ayah itu sendiri. Jumlah disesuaikan dengan panjang ayat dalam batas pemutaran, sementara aturan ayat eksplisit dan pengulangan blok tetap independen. Angka saja cukup; times bersifat opsional.","bn":"স্বয়ংক্রিয় পুনরাবৃত্তির জন্য automatic repeat ayah লাইনে ১ থেকে ১০ পর্যন্ত একটি স্পষ্ট সীমা প্রয়োজন। প্লেব্যাক সীমার মধ্যে আয়াতের দৈর্ঘ্যের সাথে গণনা খাপ খায়, অন্যদিকে স্পষ্ট আয়াতের নিয়ম এবং ব্লক পুনরাবৃত্তি স্বাধীন থাকে। শুধু সংখ্যাই যথেষ্ট; times ঐচ্ছিক।","ur":"خودکار تکرار کے لیے automatic repeat ayah کی سطر پر 1 سے 10 تک کی واضح حد درکار ہوتی ہے۔ گنتی پلے بیک کی حدود میں آیت کی لمبائی کے مطابق ڈھل جاتی ہے، جبکہ واضح آیات کے اصول اور بلاک کی تکرار آزاد رہتی ہیں۔ صرف عدد کافی ہے؛ times اختیاری ہے۔"}};
    const guideText=key=>{const id='recitation.guide.'+key;if(window.mihrabLocale?.has(id))return window.mihrabLocale.t(id);const v=guideV2[key];if(v){const l=(document.documentElement.lang||"ar").split("-")[0];return v[l]||v.en;}return loc("recitation.guide."+key,guideCopy[key][document.documentElement.lang==="ar"?0:1]);};
    // ---- Recitation guide: topics, related examples, copy/try/preview on the current Wird.
    Object.assign(guideCopy, {"noClip": ["بلا clip", "Without clip"], "noClipHelp": ["الحاوية نفسها دون clip: إن لم تقع السورة كاملة داخل الصفحة يُرفض السطر بدل قصه بصمت.", "The same container without clip: if the surah is not fully inside the page, the line is rejected instead of silently clipped."]});
    const guideUiCopy = {"home": ["كل الأقسام", "All topics"], "examples": ["أمثلة مترابطة", "Related examples"], "count": ["{count} أمثلة", "{count} examples"], "step": ["القسم {n} من {total}", "Topic {n} of {total}"], "copy": ["نسخ", "Copy"], "copied": ["نُسخ", "Copied"], "copyFailed": ["تعذر النسخ", "Copy failed"], "insert": ["جرّب في المحرر", "Try in editor"], "preview": ["ماذا يفعل في وردي؟", "What it does on my Wird"], "noWird": ["حدد وردًا أولًا لمعاينة المثال عليه.", "Choose a Wird first to preview this example."], "fits": ["يناسب وردك الحالي:", "Fits your current Wird:"], "invalid": ["لا يناسب وردك الحالي:", "Does not fit your current Wird:"], "unsaved": ["في المحرر نص لم يُطبّق بعد. كيف تريد إدراج المثال؟", "The editor has text that is not applied yet. How should the example be added?"], "replace": ["استبدال النص", "Replace text"], "append": ["إضافة في النهاية", "Append at end"], "cancel": ["إلغاء", "Cancel"], "appendInvalid": ["الإضافة تجعل السكريبت غير صالح:", "Appending would make the script invalid:"], "inserted": ["أُدرج المثال في المحرر دون تشغيله.", "Example inserted without running it."], "changed": ["الأجزاء المميزة تغيرت عن المثال السابق.", "Highlighted parts changed from the previous example."]};
    const guideUi = (key, values = {}) => loc('recitation.guide.ui.' + key, guideUiCopy[key][document.documentElement.lang === 'ar' ? 0 : 1]).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
    const helpPages = () => [
      ["t0", "i0", [["first", "repeat page 1 = 3", "firstHelp"], ["together", "start surah 1 ayah 1\nend surah 1 ayah 10\nset speed = 0.9\nrepeat each all ayah pause reply 1s = 3\nrepeat ayah 5 = 5", "togetherHelp"]]],
      ["t1", "i1", [["bounds", "bounds surah 1 ayah 3 -> surah 1 ayah 10", "boundsHelp2"], ["numbers", "use global;\nrepeat surah 67 = 2", "numbersHelp"], ["bounded", "start surah 1 ayah 5\nend surah 2 ayah 52\nrepeat all ayah in page 1..2 = 2", "boundedHelp"]]],
      ["t2", "i2", [["units", "repeat page 1..2 = 2", "unitsHelp"], ["local", "repeat page 2 in rub 1..2 = 2", "localHelp"], ["clip", "repeat page 3 in surah 1 clip = 2", "clipHelp"], ["noClip", "repeat page 3 in surah 1 = 2", "noClipHelp"]]],
      ["t3", "i3", [["block", "repeat ayah 3..10 in surah 1 = 2", "blockHelp"], ["each", "repeat each ayah 3..10 in surah 1 = 2\nrepeat ayah 7 in surah 1 = 4", "eachHelp"], ["relative", "repeat each relative ayah 3..10 in surah 1 = 2", "relativeHelp"], ["all", "repeat each all ayah = 2", "allHelp"], ["ambiguity", "repeat all ayah 28 in page 3..4 = 2", "ambiguityHelp"]]],
      ["t4", "i4", [["reply", "repeat each ayah 3..10 in surah 1 = 2\npause reply each ayah 3..10 in surah 1 = 2s", "replyHelp"], ["between", "repeat each ayah 3..10 in surah 1 = 2\npause between each ayah 3..10 in surah 1 = 2s", "betweenHelp"], ["inline", "repeat each ayah 3..10 in surah 1 pause reply 2s speed 0.9 = 2", "inlineHelp"], ["speed", "set speed = 1.2\nset ayah 7 in surah 1 speed = 1.1", "speedHelp"]]],
      ["t5", "i5", [["smaller", "repeat ayah 1..6 in surah 1 = 2\nrepeat ayah 3..4 in surah 1 = 3", "smallerHelp"], ["lineWins", "repeat ayah 1..3 in surah 1 pause reply 2s = 2\npause reply ayah 1..3 in surah 1 = 5s", "lineWinsHelp"], ["multiply", "repeat ayah 1..4 in surah 1 = 2\nrepeat ayah 2 in surah 1 = 3", "multiplyHelp"], ["surahWins", "repeat surah 1 = 2\nrepeat page 1 = 3", "surahWinsHelp"]]],
      ["t7", "i7", [["blockPages", "repeat page 1..2 {\nrepeat each all ayah pause reply 1s = 2\n} = 2 pause between 3s", "blockPagesHelp"], ["blockEach", "repeat ayah 1..3 in surah 1 {\nrepeat each all ayah = 3\npause between each all ayah = 2s\n}", "blockEachHelp"], ["blockOutside", "repeat page 1 {\nrepeat all ayah = 2\n}\nrepeat page 2 = 5", "blockOutsideHelp"]]],
      ["t6", "i6", [["auto", "automatic repeat ayah 4", "autoHelp"], ["fixed", "automatic repeat ayah 5 times\nrepeat each ayah 1..3 in surah 1 = 2", "fixedHelp"], ["autoBlock", "automatic repeat ayah 4 times\nrepeat page 1 = 2", "autoBlockHelp"]]]
    ].map(([title, intro, examples]) => [guideText(title), guideText(intro), examples.map(([name, code, note]) => [guideText(name), code, guideText(note)])]);
    const guideIcons = {
      copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
      insert: svg('<path d="M4 17V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm4-7 3 2-3 2m5 1h3"/>'),
      preview: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
      check: svg('<path d="m5 12 5 5 9-10"/>'),
      home: svg('<path d="M4 5h6v6H4zm10 0h6v6h-6zM4 15h6v4H4zm10 0h6v4h-6z"/>'),
    };
    const guideState = { page: -1, example: 0, previous: null };
    function guideTokens(code) {
      return code.match(/\/\/.*|->|[{}]|\b(?:bounds|use|global|start|end|automatic|repeat|pause|reply|each|between|set|speed|in|all|relative|clip|juz|hizb|rub|surah|page|ayah|wird)\b|\d+(?:\.\d+)?(?:min|s)?|\.\.|\s+|[^\s]/gi) || [];
    }
    // Semantic groups of a guide line (hover/tap shows the group's meaning; no permanent frames).
    function guideGroups(tokens) {
      const words = tokens.map((t, i) => ({ t, i, l: t.toLowerCase() })).filter(x => x.t.trim()), groups = [];
      const unitWord = w => w && /^(ayah|surah|page|rub|hizb|juz|wird)$/.test(w.l);
      const unitName = (u, plural) => guideText(u === 'ayah' && plural ? 'u_ayahs' : 'u_' + u);
      const take = (from, kind, vars = {}) => { groups.push({ idx: words.slice(from.a, from.b).map(w => w.i), kind, vars }); };
      const readRange = k => { const nums = []; let j = k; while (words[j] && (/^\d/.test(words[j].t) || words[j].t === '..')) { if (/^\d/.test(words[j].t)) nums.push(words[j].t); j++; } return { j, nums }; };
      const describe = (u, nums, all) => nums.length ? unitName(u, nums.length > 1) + ' ' + nums.join(guideText('u_to')) : all ? guideText('u_whole').replace('{unit}', unitName(u)) : unitName(u);
      if (!words.length) return groups;
      let head = words[0].l;
      if (head === 'bounds') { take({ a: 0, b: words.length }, 'm_bounds', { what: words.slice(1).map(w => w.t).join(' ') }); return groups; }
      if (words.at(-1)?.t === '{') { take({ a: 0, b: words.length }, 'm_blockOpen', { what: words.slice(1, -1).map(w => w.t).join(' ') }); return groups; }
      if (words[0].t === '}') { take({ a: 0, b: 1 }, 'm_blockClose'); words.shift(); if (!words.length) return groups; head = words[0].l; }
      if (head === 'use') { take({ a: 0, b: words.length }, 'm_global'); return groups; }
      if (head === 'automatic') { take({ a: 0, b: words.length }, 'm_automatic', { n: words.find(word => /^\d+$/.test(word.t))?.t || '?' }); return groups; }
      if (head === 'start' || head === 'end') { take({ a: 0, b: words.length }, head === 'start' ? 'm_start' : 'm_end', { what: words.slice(1).map(w => w.t).join(' ') }); return groups; }
      let k = 0, pauseLine = false;
      if (head === 'set' && words[1]?.l === 'speed') { take({ a: 0, b: words.length }, 'm_speedValue', { x: words.at(-1).t }); return groups; }
      if (head === 'repeat') { take({ a: 0, b: 1 }, 'm_repeat'); k = 1; }
      else if (head === 'set') { take({ a: 0, b: 1 }, 'm_set'); k = 1; }
      else if (head === 'pause') { pauseLine = words[1]?.l === 'between' ? 'm_between' : 'm_reply'; take({ a: 0, b: words[1] && /^(reply|between)$/.test(words[1].l) ? 2 : 1 }, 'm_pauseLine'); k = words[1] && /^(reply|between)$/.test(words[1].l) ? 2 : 1; }
      let all = false;
      while (k < words.length) {
        const w = words[k];
        if (/^(each|all|relative)$/.test(w.l)) { if (w.l === 'all') all = true; take({ a: k, b: k + 1 }, 'm_' + w.l); k++; continue; }
        if (unitWord(w) && words[k - 1]?.l !== 'in') { const r = readRange(k + 1); take({ a: k, b: r.j }, 'm_target', { what: describe(w.l, r.nums, all) }); k = r.j; continue; }
        if (w.l === 'in' && unitWord(words[k + 1])) { const r = readRange(k + 2); take({ a: k, b: r.j }, 'm_container', { what: words[k + 1].l === 'wird' ? guideText('u_wird') : describe(words[k + 1].l, r.nums, false) }); k = r.j; continue; }
        if (w.l === 'clip') { take({ a: k, b: k + 1 }, 'm_clip'); k++; continue; }
        if (w.l === 'speed' && words[k + 1] && /^\d/.test(words[k + 1].t)) { take({ a: k, b: k + 2 }, 'm_inlineSpeed', { x: words[k + 1].t }); k += 2; continue; }
        if (w.l === 'speed' && words[k + 1]?.t === '=') { take({ a: k, b: k + 3 }, 'm_speedValue', { x: words[k + 2]?.t || '' }); k += 3; continue; }
        if (w.l === 'pause' && words[k + 1] && /^(reply|between)$/.test(words[k + 1].l) && words[k + 2]) { take({ a: k, b: k + 3 }, words[k + 1].l === 'between' ? 'm_between' : 'm_reply', { d: words[k + 2].t }); k += 3; continue; }
        if (w.t === '=') { const end = words[k + 2]?.l === 'times' ? k + 3 : k + 2; take({ a: k, b: end }, pauseLine ? 'm_duration' : 'm_count', { n: words[k + 1]?.t || '', d: words[k + 1]?.t || '' }); k = end; continue; }
        k++;
      }
      return groups;
    }
    function guideTip(pre, piece) {
      const group = piece?.dataset.group;
      pre.querySelectorAll('.is-focus').forEach(node => node.classList.remove('is-focus'));
      let tip = pre.querySelector('.recitation-guide-tip');
      if (!group) { if (tip) tip.hidden = true; return; }
      pre.querySelectorAll('[data-group="' + group + '"]').forEach(node => node.classList.add('is-focus'));
      if (!tip) { tip = document.createElement('span'); tip.className = 'recitation-guide-tip'; tip.setAttribute('role', 'status'); tip.dir = 'auto'; pre.append(tip); }
      tip.textContent = pre._meanings[group]; tip.hidden = false;
      tip.style.insetBlockStart = (piece.offsetTop + piece.offsetHeight + 6) + 'px';
      tip.style.insetInlineStart = Math.max(0, Math.min(piece.offsetLeft, pre.clientWidth - tip.offsetWidth - 8)) + 'px';
    }
    function guideCode(code, previous) {
      const pre = document.createElement('pre');
      pre.dir = 'ltr';
      pre.className = 'recitation-guide-code';
      const before = previous ? previous.split('\n') : null;
      code.split('\n').forEach((line, index) => {
        const row = document.createElement('span');
        row.className = 'recitation-guide-line';
        row.setAttribute('data-no-ui-translation', '');
        row.setAttribute('translate', 'no');
        const tokens = guideTokens(line), groups = guideGroups(tokens), groupOf = new Map();
        pre._meanings = pre._meanings || {};
        groups.forEach((g, gi) => { const id = index + '-' + gi; pre._meanings[id] = guideText(g.kind).replace(/\{(\w+)\}/g, (_, n) => g.vars[n] ?? ''); g.idx.forEach(i => groupOf.set(i, id)); });
        tokens.forEach((token, ti) => {
          const piece = document.createElement('span');
          piece.textContent = token;
          if (/^(use|global|start|end|automatic|repeat|pause|reply|each|between|set|speed|in|all|relative|clip|juz|hizb|rub|surah|page|ayah|wird)$/i.test(token)) piece.className = 'recitation-keyword token-' + token.toLowerCase();
          else if (/^\d/.test(token)) piece.className = 'recitation-number';
          if (groupOf.has(ti)) piece.dataset.group = groupOf.get(ti);
          row.append(piece);
        });
        pre.append(row, '\n');
      });
      pre.addEventListener('pointerover', event => guideTip(pre, event.target.closest('[data-group]')));
      pre.addEventListener('pointerleave', () => guideTip(pre, null));
      pre.addEventListener('click', event => guideTip(pre, event.target.closest('[data-group]')));
      return pre;
    }
    function guideCheck(code) {
      const state = context();
      if (!state) return { state: null, errors: new Map(), parsed: null };
      const errors = new Map();
      let parsed = null;
      try { parsed = rules(state.first, state.last, code, errors); }
      catch (error) { errors.set(0, { message: error?.message || String(error) }); }
      return { state, errors, parsed: errors.size ? null : parsed };
    }
    async function guideCopyText(text) {
      try { await navigator.clipboard.writeText(text); return true; }
      catch {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;opacity:0;inset:0 auto auto 0';
        help.append(area);
        area.select();
        let done = false;
        try { done = document.execCommand('copy'); } catch {}
        area.remove();
        return done;
      }
    }
    function guideButton(text, icon, action, className = '') {
      const button = document.createElement('button');
      button.type = 'button';
      if (className) button.className = className;
      button.innerHTML = icon || '';
      const label = document.createElement('span');
      label.textContent = text;
      button.append(label);
      button.addEventListener('click', action);
      return button;
    }
    function guideStatus(panel, kind, title, lines = []) {
      const box = document.createElement('div');
      box.className = 'recitation-guide-status is-' + kind;
      box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
      const heading = document.createElement('strong');
      heading.textContent = title;
      box.append(heading);
      for (const line of lines) {
        const text = document.createElement('p');
        text.dir = 'auto';
        text.textContent = line;
        box.append(text);
      }
      panel.replaceChildren(box);
      panel.hidden = false;
    }
    function guidePreview(panel, code) {
      const { state, errors, parsed } = guideCheck(code);
      if (!state) return guideStatus(panel, 'info', guideUi('noWird'));
      if (!parsed) return guideStatus(panel, 'error', guideUi('invalid'), [...errors.values()].map(error => error.message));
      const host = document.createElement('section');
      host.className = 'recitation-explanation';
      explain(state, parsed, code.split('\n'), host);
      host.hidden = false;
      const intro = document.createElement('strong');
      intro.className = 'recitation-guide-fits';
      intro.innerHTML = guideIcons.check;
      intro.append(guideUi('fits'));
      panel.replaceChildren(intro, host);
      panel.hidden = false;
    }
    function guideInsert(panel, code, mode) {
      const current = codeInput.value;
      const pending = current.trim() && current !== ruleText && current.trim() !== code.trim();
      if (!mode && pending) {
        const box = document.createElement('div');
        box.className = 'recitation-guide-status is-warn';
        box.setAttribute('role', 'alert');
        const heading = document.createElement('strong');
        heading.textContent = guideUi('unsaved');
        const actions = document.createElement('div');
        actions.className = 'recitation-guide-choices';
        actions.append(
          guideButton(guideUi('append'), '', () => guideInsert(panel, code, 'append'), 'is-primary'),
          guideButton(guideUi('replace'), '', () => guideInsert(panel, code, 'replace')),
          guideButton(guideUi('cancel'), '', () => { panel.hidden = true; panel.replaceChildren(); }),
        );
        box.append(heading, actions);
        panel.replaceChildren(box);
        panel.hidden = false;
        actions.firstChild.focus();
        return;
      }
      const next = mode === 'append' ? current.replace(/\s+$/, '') + '\n' + code : code;
      const { state, errors, parsed } = guideCheck(next);
      if (!state) return guideStatus(panel, 'info', guideUi('noWird'));
      if (!parsed) return guideStatus(panel, 'error', guideUi(mode === 'append' ? 'appendInvalid' : 'invalid'), [...errors.values()].map(error => error.message));
      codeInput.value = next;
      clearTimeout(diagnosisTimer);
      checkEditor();
      help.close();
      editor.querySelector('output').textContent = guideUi('inserted');
      codeInput.focus();
      codeInput.setSelectionRange(next.length - code.length, next.length);
    }
    function showHelp(index = -1, example = 0) {
      const pages = helpPages();
      const nav = help.querySelector('nav');
      const article = help.querySelector('article');
      const footer = help.querySelector('footer');
      const rtl = getComputedStyle(help).direction === 'rtl';
      if (index !== guideState.page) guideState.previous = null;
      guideState.page = index;
      guideState.example = example;
      help.dataset.view = index < 0 ? 'home' : 'topic';
      nav.hidden = false;
      article.hidden = index < 0;
      nav.setAttribute('aria-label', guideUi('home'));
      nav.replaceChildren(...pages.map(([title, intro, examples], i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'recitation-guide-topic';
        button.innerHTML = helpIcons[i];
        const text = document.createElement('span');
        const name = document.createElement('strong');
        name.textContent = title;
        const summary = document.createElement('small');
        summary.textContent = index < 0 ? intro : '';
        const count = document.createElement('em');
        count.textContent = guideUi('count', { count: digits(examples.length) });
        text.append(name, summary);
        button.append(text, count);
        if (i === index) button.setAttribute('aria-current', 'page');
        button.addEventListener('click', () => showHelp(i));
        return button;
      }));
      footer.replaceChildren();
      article.scrollTop = 0;
      if (index < 0) { help.scrollTop = 0; return; }
      // Phone: keep the current topic chip visible in the one-line topic strip.
      requestAnimationFrame(() => nav.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      const [title, intro, examples] = pages[index];
      const [label, snippet, note] = examples[example];
      const heading = document.createElement('h3');
      heading.innerHTML = helpIcons[index];
      heading.append(title);
      heading.tabIndex = -1;
      const description = document.createElement('p');
      description.className = 'recitation-guide-intro';
      description.textContent = intro;
      const tabs = document.createElement('div');
      tabs.className = 'recitation-guide-variants';
      tabs.setAttribute('role', 'tablist');
      tabs.setAttribute('aria-label', guideUi('examples'));
      const panelId = 'recitation-guide-panel';
      const tabButtons = examples.map(([name], i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.id = 'recitation-guide-tab-' + i;
        tab.setAttribute('aria-controls', panelId);
        tab.setAttribute('aria-selected', String(i === example));
        tab.tabIndex = i === example ? 0 : -1;
        tab.textContent = name;
        tab.addEventListener('click', () => {
          if (i === example) return;
          guideState.previous = snippet;
          showHelp(index, i);
          help.querySelector('#recitation-guide-tab-' + i)?.focus();
        });
        return tab;
      });
      tabs.addEventListener('keydown', event => {
        const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, Home: -example, End: examples.length - 1 - example }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        tabButtons[(example + step + examples.length) % examples.length].click();
      });
      tabs.append(...tabButtons);
      const card = document.createElement('section');
      card.className = 'recitation-guide-example';
      card.id = panelId;
      card.setAttribute('role', 'tabpanel');
      card.setAttribute('aria-labelledby', 'recitation-guide-tab-' + example);
      const caption = document.createElement('h4');
      caption.textContent = label;
      const code = guideCode(snippet, guideState.previous);
      const notes = document.createElement('p');
      notes.textContent = note;
      const result = document.createElement('div');
      result.className = 'recitation-guide-result';
      result.setAttribute('aria-live', 'polite');
      result.hidden = true;
      const tools = document.createElement('div');
      tools.className = 'recitation-guide-tools';
      const copy = guideButton(guideUi('copy'), guideIcons.copy, async () => {
        const ok = await guideCopyText(snippet);
        copy.querySelector('span').textContent = guideUi(ok ? 'copied' : 'copyFailed');
        copy.classList.toggle('is-done', ok);
        setTimeout(() => { copy.querySelector('span').textContent = guideUi('copy'); copy.classList.remove('is-done'); }, 1600);
      });
      const preview = guideButton(guideUi('preview'), guideIcons.preview, () => {
        const open = preview.getAttribute('aria-expanded') === 'true';
        preview.setAttribute('aria-expanded', String(!open));
        if (open) { result.hidden = true; result.replaceChildren(); } else guidePreview(result, snippet);
      });
      preview.setAttribute('aria-expanded', 'false');
      const insert = guideButton(guideUi('insert'), guideIcons.insert, () => { preview.setAttribute('aria-expanded', 'false'); guideInsert(result, snippet); }, 'is-primary');
      tools.append(insert, preview, copy);
      card.append(caption, code);
      {
        const hint = document.createElement('small');
        hint.className = 'recitation-guide-diff';
        hint.textContent = guideText('hoverHint');
        card.append(hint);
      }
      card.append(notes, tools, result);
      const progress = document.createElement('small');
      progress.className = 'recitation-guide-progress';
      progress.textContent = guideUi('step', { n: digits(index + 1), total: digits(pages.length) });
      if (index === 0) {
        const ar = (document.documentElement.lang || 'ar').startsWith('ar');
        const overview = document.createElement('div');
        overview.className = 'recitation-guide-overview';
        const cardsData = [
          {
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 4 6v6c0 4 3 7 8 10 5-3 8-6 8-10V6Z"/></svg>',
            title: 'تعمل داخل وردك فقط',
            body: 'كل قاعدة تكتبها أو تطلبها تبقى محصورة داخل حدود الورد المفتوح أمامك، فلا تتجاوزه ولا تغيّر ترتيب المصحف.'
          },
          {
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
            title: 'تكرار، وقفات، وسرعة مخصصة',
            body: 'كرّر آية أو صفحة أو سورة بالعدد الذي يناسبك، وأضف وقفات للترديد أو بين الآيات، وتحكّم بسرعة القارئ بدقة.'
          },
          {
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg>',
            title: 'المحلل يحميك قبل التشغيل',
            body: 'يُفحص كل سطر قبل بدء الصوت؛ إن وُجد خطأ أو تعارض يخبرك به فورًا بوضوح فلا يعمل أي شيء خاطئ بصمت.'
          },
          {
            icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.8L19 9.5l-4.2 3.2 1.4 5.3L12 15l-4.2 3 1.4-5.3L5 9.5l5.2-1.7Z"/></svg>',
            title: 'صف ما تريد بكلماتك مع «نبرة»',
            body: 'لست مضطرًا لحفظ أي صيغة؛ اكتب ما تريد سماعه بلغتك العادية، وستتولى «نبرة» تجهيز الخطة وفحصها لك.'
          }
        ].map((card, index) => { const id = ['scoped','controls','validation','nabra'][index]; return { ...card, title: loc('recitation.guide.overview.' + id + '.title', card.title), body: loc('recitation.guide.overview.' + id + '.body', card.body) }; });
        overview.innerHTML = `
          <div class="recitation-guide-hero">
            <p>${loc('recitation.guide.overview.hero', '')}</p>
          </div>
          <div class="recitation-guide-pillars">
            ${cardsData.map(c => `
              <div class="recitation-guide-pillar">
                <span class="recitation-guide-pillar-icon" aria-hidden="true">${c.icon}</span>
                <h4>${c.title}</h4>
                <p>${c.body}</p>
              </div>`).join('')}
          </div>
          <div class="recitation-guide-note">${loc('recitation.guide.overview.next', '')}</div>`;
        article.replaceChildren(heading, progress, overview);
      } else {
        article.replaceChildren(heading, progress, description, tabs, card);
      }
      nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      help.scrollTop = 0;
      const nav2 = (text, action, className) => guideButton(text, '', action, className);
      footer.append(guideButton(guideUi('home'), guideIcons.home, () => showHelp()));
      const pager = document.createElement('div');
      pager.className = 'recitation-guide-pager';
      if (index > 0) pager.append(nav2(loc('action.previous', 'Previous'), () => showHelp(index - 1)));
      if (index + 1 < pages.length) pager.append(nav2(loc('action.next', 'Next'), () => showHelp(index + 1), 'is-primary'));
      footer.append(pager);
    }
    editor.querySelector('[data-help]').addEventListener('click', () => { showHelp(); help.showModal(); });
    help.querySelector('[data-close-help]').addEventListener('click', () => help.close());
    // ---- End recitation guide
    codeInput.addEventListener('scroll', () => {
      codeMirror.scrollTop = codeInput.scrollTop;
      codeMirror.scrollLeft = codeInput.scrollLeft;
    });
    function openEditor(focusCode = true) {
      if (context()?.kind === 'reading') return;
      for (const detail of panels) detail.open = false;
      codeInput.value = ruleText;
      checkEditor();
      setEditorPage('code');
      // The pilot (bounds controller) may be hidden: keep only its dialogs renderable so the editor still opens.
      root.classList.toggle('editor-only', root.hidden || root.offsetParent === null);
      editor.showModal();
      startAssistantEntrance();
      if (focusCode) codeInput.focus();
      else { editor.tabIndex = -1; editor.focus(); }
    }
    find('[data-terminal]').addEventListener('click', () => openEditor());
    // Keyboard toggle (desktop E): opens without focusing the code, so the same key closes it again.
    root.addEventListener('recitation-toggle-editor', () => {
      if (context()?.kind === 'reading') return;
      if (editor.open) editor.close();
      else openEditor(false);
    });
    editor.addEventListener('keydown', event => {
      if (event.code !== 'KeyE' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
          event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault(); event.stopPropagation(); editor.close();
    });
    editor.addEventListener('close', () => { root.classList.remove('editor-only'); document.dispatchEvent(new Event('recitation-editor-state')); });
    editor.addEventListener('focusin', () => document.dispatchEvent(new Event('recitation-editor-state')), { once: false });
    editor.querySelector('[data-close-editor]').addEventListener('click', () => editor.close());
    editor.querySelector('[data-apply]').addEventListener('click', () => {
      if (checkEditor().size) return;
      ruleText = codeInput.value;
      useCommandRange = true;
      resetPlan();
      listen.click();
    });
    pauseScript.onclick = () => listen.click();
    stopScript.onclick = finishPlayback;

    function seekTo(time) {
      if (track && !sequence.length) {
        try { plan(); seekPart(); }
        catch (error) { notice.textContent = error.message; return; }
      }
      const active = sequence[cursor];
      if (!active) return;
      const slice = sequence.map((part, index) => ({ part, index })).filter(({ part }) => part.media === active.media);
      const desired = Math.max(Math.min(...slice.map(({ part }) => part.start)),
        Math.min(Math.max(...slice.map(({ part }) => part.end)), time));
      if (desired < active.start || desired >= active.end) {
        const targets = desired >= active.end ? slice.filter(({ index }) => index > cursor) :
          slice.filter(({ index }) => index < cursor).reverse();
        const match = targets.find(({ part }) => part.start <= desired && desired < part.end);
        if (match) cursor = match.index;
        end = sequence[cursor].end;
        applyRate();
        highlight(sequence[cursor].ayah);
      }
      audio.currentTime = Math.max(sequence[cursor].start, Math.min(end - .01, desired));
      syncTimeline();
    }

    findAllSkips().forEach(button => button.addEventListener('click', () =>
      seekTo(audio.currentTime + Number(button.dataset.skip))));
    position.addEventListener('input', () => seekTo(position.valueAsNumber));
    function chapterPosition(direction) {
      const current = sequence[cursor]?.media?.chapter;
      if (!current) return -1;
      const target = direction === 'next' ? current + 1 : current - 1;
      return sequence.findIndex(part => part.media?.chapter === target);
    }
    for (const direction of ['next', 'previous']) {
      find('[data-chapter="' + direction + '"]').addEventListener('click', () => {
        const index = chapterPosition(direction);
        if (index < 0) return;
        const playing = !audio.paused;
        cursor = index;
        seekPart();
        if (playing) audio.play().catch(finishPlayback);
      });
    }

    listen.addEventListener('click', async () => {
      if (pauseTimer) {
        clearTimeout(pauseTimer);
        pauseTimer = 0;
        seekPart();
        sync();
        return;
      }
      if (!audio.paused) { audio.pause(); return; }
      const state = context();
      if (!state) return;
      const id = ++request;
      listen.disabled = true;
      sync();
      notice.textContent = '';
      try {
        const requested = playbackRules(state);
        const signature = [state.identity, requested.first, requested.last].join(':');
        if (loadedWird?.signature !== signature ||
            [...loadedWird.values()].some(media => media.expiry && media.expiry <= Date.now())) {
          const media = await loadWird(state, requested, id);
          if (!media || id !== request) {
            if (id === request) finishPlayback();
            return;
          }
          loadedWird = media;
          loadedWird.signature = signature;
          sequence = [];
        }
        if (!sequence.length) { plan(); seekPart(); }
        applyRate();
        configuring = false;
        if (editor.open) editor.close();
        await audio.play();
      } catch (error) {
        if (id === request) {
          const message = /^\[[A-Za-z]+ Error\]/.test(error.message) ? error.message : language()[11];
          finishPlayback();
          notice.textContent = message;
          if (editor.open) editor.querySelector('output').textContent = message;
        }
      } finally {
        if (id === request) { listen.disabled = false; sync(); }
      }
    });
    window.addEventListener('mihrab:interface-language-changed', sync);
    setInterval(async () => {
      const cache = await openWirdCache();
      for (const riwaya of ['hafs', 'warsh']) {
        if (!activeDownloads.has(riwaya)) await trimCache(cache, riwaya,
          new Set([...loadedWird?.values() ?? []].map(media => media.key))).catch(() => {});
      }
    }, 60_000);
    const assistantTools = window.createMihrabAssistantTools?.({
      getApi: () => window.mihrabApi,
      readWirdContext: args => window.MihrabNabraContext.query(assistantScope(),args),
      lookupTajweed: async query => { const kit=await tajweedKit(true),q=String(query||'');
        const r=kit.engine.answer(q,{lang:uiLang(),data:kit.data,riwaya:context()?.edition||'hafs'});
        if(['none','unknown'].includes(r?.kind)){const words=q.replace(/[«»"“”'()]/g,' ').trim(),occurrences=kit.engine.findWord(kit.data,words,3,uiLang());if(occurrences.length)return {kind:'word',word:words,occurrences};}
        return r; },
      readCurrentCode: () => {
        const state=context();
        return {code:codeInput.value,scope:assistantScope(),readOnly:true,executed:false};
      },
      readAppLinks: () => [...document.querySelectorAll('a[href]')].filter(a=>!a.closest('.recitation-assistant')).map(a=>({title:a.textContent.trim(),url:a.href})),
      readPrivacyLinks: () => [...document.querySelectorAll('a[data-privacy-link],a[href*="privacy"],a[href*="PRIVACY"]')].filter(a=>!a.closest('.recitation-assistant')).map(a => ({title:a.textContent.trim(),url:a.href})),
      validateCode: source => {
        const state=context();
        if(!state)throw new Error('[Scope Error] Open a Wird before validating recitation code');
        const parsed=rules(state.first,state.last,source);
        return {first:parsed.first,last:parsed.last,ruleCount:parsed.parsed.length,automatic:Boolean(parsed.automatic)};
      }
    });
    async function playSingleAyah(verseIndex) {
      const state = context();
      if (!state || verseIndex == null) return;
      const chapter = state.chapterAt(verseIndex);
      if (!chapter) return;
      // Ensure the audio panel (data-audio-panel) is open so the native download dialog is always visible & interactive!
      const readerDlg = root.closest('#quran-reader-dialog');
      if (readerDlg && !readerDlg.hasAttribute('data-audio-panel')) {
        readerDlg.setAttribute('data-audio-panel', '');
        document.getElementById('quran-reader-audio-toggle')?.setAttribute('aria-expanded', 'true');
      }
      root.hidden = false;
      stop();
      const id = ++request;
      notice.textContent = '';
      try {
        const requested = { first: verseIndex, last: verseIndex, parsed: [], automatic: false, speed: 1 };
        const media = await loadWird(state, requested, id);
        if (!media || id !== request) {
          if (id === request) finishPlayback();
          return;
        }
        loadedWird = media;
        loadedWird.signature = [state.identity, 'single', verseIndex].join(':');
        const item = media.get(chapter.number);
        const timing = item?.ayahs?.[state.verseNumber(verseIndex) - 1];
        if (!item || !timing) { finishPlayback(); return; }
        sequence = [{ ayah: verseIndex, media: item, start: timing[0], end: timing[1], speed: 1, pause: 0, pauseKind: null }];
        cursor = 0;
        configuring = false;
        if (editor.open) editor.close();
        seekPart();
        applyRate();
        await audio.play();
      } catch (error) {
        if (id === request) {
          finishPlayback();
          notice.textContent = language()[11];
        }
      } finally {
        if (id === request) sync();
      }
    }
    return {
      assistantTools,
      appendAssistantReply,
      setAssistantGenerating,
      sync() {
        const st = context();
        root.dataset.readerKind = st?.kind || 'hifz';
        if (st?.kind === 'reading' && editor.open) editor.close();
        if (loadedWird && !loadedWird.signature.startsWith(st?.identity + ':')) stop();
        sync();
      },
      stop,
      openSetup,
      playSingleAyah,
    };
  };
})();
