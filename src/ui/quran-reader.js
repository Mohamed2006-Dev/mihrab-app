'use strict';

(() => {
  const scriptBase = new URL('./assets/quran-reader/', document.currentScript.src);
  const data = window.mihrabQuranReaderData = Object.create(null);
  const loads = new Map();
  const $ = id => document.getElementById('quran-reader-' + id);
  const reader = $('dialog');
  const leadingTools = document.createElement('div');
  leadingTools.className = 'reader-leading-tools';
  const toolbar = reader.querySelector('.quran-reader-tools');
  toolbar.prepend(leadingTools);
  leadingTools.append($('exit'), $('surah'), $('surah-picker'));

  const confirmation = $('exit-confirmation');
  const book = $('book');
  book.setAttribute('data-no-ui-translation', '');
  book.setAttribute('translate', 'no');
  const annotation = $('annotation');
  const layout = matchMedia('(min-width: 850px)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const key = 'mihrab.quran-reader.v1';
  const highlightPrefix = 'mihrab-tajweed-';
  const canHighlight = typeof Highlight === 'function' && Boolean(CSS.highlights);
  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  if (typeof preferences !== 'object' || Array.isArray(preferences)) preferences = {};
  let session;
  let loading = false;
  let measuredSize = '';
  let updating = false;
  let migration;

  function publish(status) {
    window.dispatchEvent(new CustomEvent('mihrab:quran-state', { detail: status }));
  }

  function removeMigratedBookmarks(status) {
    const bookmarks = { ...preferences.bookmarks };
    let changed = false;
    for (const slot of Object.keys(bookmarks)) {
      if (status.settings[slot.split(':')[0]]?.bookmark === undefined) continue;
      delete bookmarks[slot];
      changed = true;
    }
    if (changed) persist({ ...preferences, bookmarks });
  }

  window.migrateQuranBookmarks = function (status) {
    if (migration) return migration;
    if (!status?.settings || !preferences.bookmarks) return Promise.resolve(status);
    const pending = ['reading', 'hifz'].flatMap(kind => {
      if (status.settings[kind]?.bookmark !== undefined) return [];
      const mark = preferences.bookmarks[kind + ':' + status.riwaya]?.[0];
      return mark ? [[kind, mark]] : [];
    });
    if (!pending.length) {
      try { removeMigratedBookmarks(status); } catch {}
      return Promise.resolve(status);
    }
    migration = (async () => {
      let latest = status;
      for (const [kind, mark] of pending)
        latest = await window.mihrabApi.saveQuranBookmark(kind, { ...mark, riwaya: status.riwaya }, true);
      try { removeMigratedBookmarks(latest); } catch {}
      publish(latest);
      return latest;
    })().finally(() => { migration = null; });
    return migration;
  };

  const numeral = new Intl.NumberFormat('ar', { numberingSystem: 'arab', useGrouping: false });
  const n = value => numeral.format(value);

  function load(name) {
    if (data[name]) return Promise.resolve(data[name]);
    if (loads.has(name)) return loads.get(name);
    const file = name === 'tajweed' ? 'tajweed-hafs' : name;
    const job = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(file + '.js', scriptBase);
      script.onload = () => {
        script.remove();
        if (data[name]) resolve(data[name]);
        else reject(new Error('ملف القراءة غير مكتمل.'));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('تعذر فتح ملف القراءة المحلي.'));
      };
      document.head.append(script);
    }).finally(() => loads.delete(name));
    loads.set(name, job);
    return job;
  }

  function persist(next) {
    localStorage.setItem(key, JSON.stringify(next));
    const viewChanged = next.translationView !== preferences.translationView;
    preferences = next;
    if (viewChanged) window.mihrabApi.flushReaderPreferences?.();
  }

  const bookmarkToast = document.createElement('div');
  bookmarkToast.className = 'quran-reader-bookmark-toast';
  bookmarkToast.setAttribute('role', 'status');
  bookmarkToast.hidden = true;
  reader.append(bookmarkToast);
  let bookmarkToastTimer;
  function goToSavedBookmark() {
    if (loading || updating || !session?.range) return;
    const mark = session.bookmark;
    const index = mark?.riwaya === session.riwaya ? QuranReaderModel.resume(session.range, [mark]) : null;
    if (index === null) {
      bookmarkToast.textContent = ui('reader.noSavedBookmark', 'لا توجد علامة محفوظة');
      clearTimeout(bookmarkToastTimer);
      bookmarkToast.hidden = false;
      bookmarkToast.getAnimations().forEach(animation => animation.cancel());
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        bookmarkToast.animate([{ opacity: 0, transform: 'translate(-50%, 8px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 180, easing: 'ease-out' });
      }
      bookmarkToastTimer = setTimeout(() => { bookmarkToast.hidden = true; }, 2600);
      return;
    }
    closeAnnotation();
    session.selected = index;
    session.drafts.delete(session.riwaya);
    goToVerse(index);
    refreshSelection();
  }

  function notify(message = '') {
    $('status').textContent = message;
  }

  const interfaceNumber = value => new Intl.NumberFormat(document.documentElement.lang || 'ar', { useGrouping: false }).format(value);

  function readerSurahName(surah) {
    return ui('surah.name.' + surah.number, surah.name);
  }

  function refText(index) {
    const surah = session.range.surahs.find(row => row.start <= index && index <= row.end);
    const ayah = index - surah.start + 1;
    const locale = window.mihrabLocale;
    return locale.has('reader.verseReference')
      ? locale.t('reader.verseReference', {
          surah: readerSurahName(surah),
          ayah: document.documentElement.lang === 'ar' ? n(ayah) : ayah,
        })
      : surah.name + (window.mihrabLocale?.fragment('، الآية ') ?? '، الآية ') + n(ayah);
  }

  function refreshSelection() {
    const selected = session.selected;
    for (const verse of book.querySelectorAll('[data-verse]')) {
      verse.setAttribute('aria-pressed', String(Number(verse.dataset.verse) === selected));
      verse.toggleAttribute('data-bookmarked', session.saved !== null && Number(verse.dataset.verse) === session.saved);
    }
    $('bookmark').textContent = session.saved !== null
      ? window.mihrabLocale.t('reader.savedPosition', { verse: refText(session.saved) })
      : ui('reader.noNewSavedPosition', 'لم تحفظ نقطة جديدة بعد');
  }

  function clearHighlights() {
    if (canHighlight) {
      for (let i = 0; i < 7; i++) CSS.highlights.delete(highlightPrefix + i);
    }
  }

  const daylightLabels = [
    '', 'الإدغام والإخفاء', 'النون والتنوين', 'الميم الساكنة',
    'المشددتان', 'المد المتصل والمنفصل واللازم', 'القلقلة',
  ];

  function daylightRule(topic, name) {
    if (topic === 0 || /^الإظهار|^إظهار/u.test(name)) return false;
    return topic !== 5 || /^المد (الواجب|الجائز|اللازم)/u.test(name);
  }

  const ivoryRuleNames = new Map([
    [1, /[إا]دغام.*الكامل/u],
    [3, /الميم الساكنة|[إا]خفاء الشفوي/u],
    [2, /[إا]دغام|[إا]خفاء|غنة|المشدد[ةت]/u],
    [4, /المد اللازم|المد المشبع/u],
    [5, /المد (الجائز|العارض)/u],
    [6, /القلقلة/u],
  ]);

  function ivoryRule(name) {
    for (const [color, pattern] of ivoryRuleNames) {
      if (pattern.test(name)) return color;
    }
    return null;
  }

  const tajweedRuleColorCache = new Map();
  function getTajweedColorMap(tajweed, modeKey) {
    let table = tajweedRuleColorCache.get(modeKey);
    if (table && table._rules === tajweed.rules) return table;
    const rules = tajweed.rules;
    table = new Int8Array(rules.length);
    const ivory = modeKey === 'ivory';
    const daylight = modeKey === 'daylight';
    for (let id = 0; id < rules.length; id++) {
      const [topic, name] = rules[id];
      const color = ivory ? ivoryRule(name) : topic;
      table[id] = (color === null || (!ivory && daylight && !daylightRule(topic, name))) ? -1 : color;
    }
    table._rules = rules;
    tajweedRuleColorCache.set(modeKey, table);
    return table;
  }

  function isArabicCombiningMark(code) {
    return (code >= 0x064B && code <= 0x065F) || code === 0x0670 ||
      (code >= 0x0610 && code <= 0x061A) || (code >= 0x06D6 && code <= 0x06ED);
  }

  const canStaticRange = typeof StaticRange === 'function';
  function makeHighlightRange(textNode, from, to) {
    if (canStaticRange) {
      return new StaticRange({ startContainer: textNode, startOffset: from, endContainer: textNode, endOffset: to });
    }
    const range = new Range();
    range.setStart(textNode, from);
    range.setEnd(textNode, to);
    return range;
  }

  function syncTajweedRootVars() {
    const active = reader.open && reader.dataset.tajweedActive === 'true';
    const rootStyle = document.documentElement.style;
    if (!active) {
      for (let i = 0; i < 7; i++) rootStyle.removeProperty('--tajweed-' + i);
      return;
    }
    const cs = getComputedStyle(reader);
    for (let i = 0; i < 7; i++) {
      const val = cs.getPropertyValue('--tajweed-' + i).trim();
      if (val) rootStyle.setProperty('--tajweed-' + i, val);
    }
  }

  const tajweedVerseSpanCache = new WeakMap();
  function getResolvedVerseSpans(tajweed, corpus, index, modeKey) {
    let byMode = tajweedVerseSpanCache.get(tajweed);
    if (!byMode) tajweedVerseSpanCache.set(tajweed, byMode = new Map());
    let byVerse = byMode.get(modeKey);
    if (!byVerse) byMode.set(modeKey, byVerse = new Map());
    let resolved = byVerse.get(index);
    if (resolved !== undefined) return resolved;
    const rawSpans = tajweed.verses[index];
    if (!rawSpans || !rawSpans.length) {
      byVerse.set(index, null);
      return null;
    }
    const colorMap = getTajweedColorMap(tajweed, modeKey);
    const verseText = corpus.verses[index];
    const verseLen = verseText.length;
    resolved = [];
    for (let s = 0; s < rawSpans.length; s++) {
      const span = rawSpans[s];
      const id = span[2];
      const color = colorMap[id];
      if (color < 0) continue;
      let first = span[0];
      let last = span[1];
      if (tajweed.rules[id][0] === 6) {
        const target = verseText.slice(first, last).match(/[قطبجد][\u0652\u06e1]/u);
        if (target) { first += target.index; last = first + target[0].length; }
      }
      // Keep base Arabic glyph and all its combining marks intact so Highlight painting never cuts a glyph.
      while (first > 0 && isArabicCombiningMark(verseText.charCodeAt(first))) first--;
      while (last < verseLen && isArabicCombiningMark(verseText.charCodeAt(last))) last++;
      if (first < last) resolved.push(first, last, color);
    }
    if (!resolved.length) resolved = null;
    byVerse.set(index, resolved);
    return resolved;
  }

  let paintFrame = 0;
  let paintedWindow = '';
  function queueVerticalHighlights() {
    if (paintFrame || !reader.open || !verticalReading() || $('legend').hidden) return;
    paintFrame = requestAnimationFrame(() => {
      paintFrame = 0;
      if (reader.open && verticalReading()) applyHighlights(false);
    });
  }

  function applyHighlights(force = true, extraContainer = null) {
    if (!canHighlight) return;
    let firstVisible, lastVisible;
    if (!$('legend').hidden && verticalReading()) {
      firstVisible = Math.max(session.range.start, (verticalAnchor() ?? session.range.start) - 2);
      lastVisible = firstVisible;
      const bottom = viewport.getBoundingClientRect().bottom;
      let row = book.querySelector('.quran-translation-row[data-index="' + firstVisible + '"]');
      while (row && row.getBoundingClientRect().top < bottom + 320) {
        if (row.dataset.index != null) lastVisible = Number(row.dataset.index);
        row = row.nextElementSibling;
      }
      const windowKey = firstVisible + ':' + lastVisible;
      if (!force && windowKey === paintedWindow) return;
      paintedWindow = windowKey;
    } else {
      paintedWindow = '';
    }
    clearHighlights();
    if ($('legend').hidden || !data.tajweed || !session?.corpus) return;
    const tajweed = data.tajweed;
    const ivory = reader.dataset.paper === 'paper';
    const daylight = reader.dataset.tajweedTone !== 'bright';
    const modeKey = ivory ? 'ivory' : daylight ? 'daylight' : 'bright';
    const priority = ivory ? [0, 7, 4, 3, 5, 2, 6] : [0, 1, 4, 3, 5, 2, 6];
    const buckets = [null, null, null, null, null, null, null];
    const addFromRoot = root => {
      const verses = firstVisible === undefined
        ? root.querySelectorAll('[data-verse]')
        : Array.from({ length: lastVisible - firstVisible + 1 }, (_, offset) =>
            root.querySelector('.quran-translation-verse[data-verse="' + (firstVisible + offset) + '"]')).filter(Boolean);
      for (let v = 0; v < verses.length; v++) {
        const verse = verses[v];
        const text = verse.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) continue;
        const offset = Number(verse.dataset.textOffset || 0);
        const index = Number(verse.dataset.verse);
        const resolved = getResolvedVerseSpans(tajweed, session.corpus, index, modeKey);
        if (!resolved) continue;
        const textLen = text.length;
        for (let i = 0; i < resolved.length; i += 3) {
          const from = Math.max(0, resolved[i] - offset);
          const to = Math.min(textLen, resolved[i + 1] - offset);
          if (from >= to) continue;
          const color = resolved[i + 2];
          let bucket = buckets[color];
          if (!bucket) buckets[color] = bucket = [];
          bucket.push(makeHighlightRange(text, from, to));
        }
      }
    };
    addFromRoot(book);
    if (extraContainer) addFromRoot(extraContainer);
    for (let color = 0; color < 7; color++) {
      const ranges = buckets[color];
      if (!ranges) continue;
      const highlight = new Highlight(...ranges);
      highlight.priority = priority[color];
      CSS.highlights.set(highlightPrefix + color, highlight);
    }
  }

  const brightRuleKeys = ['tafkheem', 'relations', 'noon', 'meem', 'mushaddadat', 'madd', 'qalqalah'];
  const daylightRuleKeys = ['', 'idgham', 'noon', 'meem', 'mushaddadat', 'maddTypes', 'qalqalah'];

  function syncLegend() {
    const visible = canHighlight && $('tajweed').checked && session?.riwaya === 'hafs' && data.tajweed;
    const legend = $('legend');
    const rules = $('legend-rules');
    legend.hidden = !visible;
    reader.dataset.tajweedActive = visible ? 'true' : 'false';
    syncTajweedRootVars();
    const tone = reader.dataset.tajweedTone;
    const lang = document.documentElement.lang;
    const ivory = reader.dataset.paper === 'paper';
    const signature = (ivory ? 'ivory' : tone) + ':' + lang;
    if (!visible || rules.dataset.tone === signature) return;
    rules.replaceChildren();
    rules.dataset.tone = signature;
    const ruleLabel = (topic) => data.tajweed.rules.find(([, name]) => ivoryRule(name) === topic)?.[1];
    const labels = ivory
      ? ['', ruleLabel(1), daylightLabels[1], daylightLabels[3], ruleLabel(4),
          data.tajweed.rules.find(([, name]) => name.startsWith('المد الجائز'))?.[1], daylightLabels[6]]
      : tone === 'bright' ? data.tajweed.topics : daylightLabels;
    for (const [topic, label] of labels.entries()) {
      if (!label) continue;
      const item = document.createElement('span');
      item.className = 'quran-reader-rule quran-reader-rule-color-' + topic;
      const key = 'tajweed.transliteration.' + (tone === 'bright' ? brightRuleKeys : daylightRuleKeys)[topic];
      item.setAttribute('data-no-ui-translation', '');
      item.dir = lang === 'ar' ? 'rtl' : 'ltr';
      item.textContent = (!ivory || topic === 6) && window.mihrabLocale.has(key) ? window.mihrabLocale.t(key) : label;
      rules.append(item);
    }
  }

  window.addEventListener('mihrab:interface-language-changed', () => {
    session?.paperCache?.clear();
    syncLegend();
  });

  const fixedLineFitCache = new Map();

  // Each row is pinned to a source line. The slices refer to the existing verse
  // text so selection, translation and Tajweed retain their original offsets.
  function renderFixedPage(page, { corpus }) {
    const paper = document.createElement('section');
    paper.className = 'quran-reader-page quran-reader-fixed';
    paper.dir = 'rtl';
    paper.setAttribute('aria-label', window.mihrabLocale.t('reader.mushafPage', { page: interfaceNumber(page.number) }));
    const body = document.createElement('div');
    body.className = 'quran-reader-fixed-grid';
    paper.append(body);
    const font = corpus.riwaya === 'warsh' ? 'MihrabReaderWarsh' : 'MihrabReaderHafs';
    const fitCacheKey = corpus.riwaya + ':' + page.number;
    let cachedFits = fixedLineFitCache.get(fitCacheKey);
    if (!cachedFits) {
      fixedMeasure ??= document.createElement('canvas').getContext('2d');
      fixedMeasure.font = '24px ' + font;
      fixedMeasure.direction = 'rtl';
      cachedFits = [];
    }
    const pageRows = corpus.layout[page.number - 1];
    const first = pageRows.find(Array.isArray)[0][0];
    const surahAt = index => corpus.surahs.find(surah => surah.start <= index && index <= surah.end);
    const saveFits = !fixedLineFitCache.has(fitCacheKey);
    for (let rowIndex = 0; rowIndex < pageRows.length; rowIndex++) {
      const item = pageRows[rowIndex];
      const row = document.createElement('div');
      row.className = 'quran-reader-fixed-row';
      if (typeof item === 'number') {
        const surah = corpus.surahs[Math.abs(item) - 1];
        const isTitle = item < 0;
        const ornament = document.createElement(isTitle ? 'h3' : 'p');
        if (!isTitle) {
          ornament.className = 'quran-reader-basmala';
          ornament.dataset.basmalaSurah = surah.number;
        }
        ornament.textContent = isTitle ? 'سورة ' + surah.name : stretchBasmala(surah.basmala, false);
        if (surah.start < page.start || surah.start > page.end) row.inert = true;
        row.classList.toggle('quran-reader-redacted', row.inert);
        row.append(ornament);
      } else {
        const line = document.createElement('div');
        line.className = 'quran-reader-fixed-line';
        let fitValue = cachedFits[rowIndex];
        if (!fitValue) {
          const text = item.map(([index, from, to]) => corpus.verses[index].slice(from, to)).join(' ');
          const width = fixedMeasure.measureText(text).width;
          fitValue = String(2350 / Math.max(1, width)) + 'cqw';
          cachedFits[rowIndex] = fitValue;
        }
        line.style.setProperty('--reader-fit', fitValue);
        const end = item.at(-1);
        const surah = surahAt(end[0]);
        if (end[0] === surah.end && end[2] === corpus.verses[end[0]].length) line.classList.add('quran-reader-fixed-last');
        item.forEach(([index, from, to], offset) => {
          if (offset) line.append(' ');
          const verse = document.createElement('span');
          verse.textContent = corpus.verses[index].slice(from, to);
          if (index < page.start || index > page.end) {
            verse.className = 'quran-reader-redacted';
            verse.setAttribute('aria-hidden', 'true');
          } else {
            const ayahSurah = surahAt(index);
            verse.className = 'quran-reader-verse';
            verse.setAttribute('role', 'button');
            verse.tabIndex = 0;
            verse.dataset.verse = String(index);
            verse.dataset.surah = String(ayahSurah.number);
            verse.dataset.textOffset = String(from);
            verse.setAttribute('aria-label', refText(index) + ' · ' + corpus.verses[index]);
          }
          line.append(verse);
        });
        row.append(line);
      }
      body.append(row);
    }
    if (saveFits) fixedLineFitCache.set(fitCacheKey, cachedFits);
    const number = document.createElement('footer');
    const originalLines = corpus.layout[page.number - 1].filter(Array.isArray);
    const boundary = [
      page.start > first && window.mihrabLocale.t('reader.rangeStartsHere'),
      page.end < originalLines.at(-1).at(-1)[0] && window.mihrabLocale.t('reader.rangeEndsHere'),
    ].filter(Boolean).join(' · ');
    number.textContent = boundary ? n(page.number) + ' · ' + boundary : n(page.number);
    if (boundary) number.className = 'quran-reader-range-cut';
    number.title = surahAt(first).name;
    paper.append(number);
    return paper;
  }

  let fixedMeasure;

  function renderPage(page, { corpus, range } = session) {
    const paper = document.createElement('section');
    paper.className = 'quran-reader-page';
    const original = corpus.units.page[page.number - 1];
    const opening = page.number <= 2 && page.start === original[0] && page.end === original[1];
    if (opening) paper.classList.add('quran-reader-opening');
    paper.setAttribute('aria-label', window.mihrabLocale.t('reader.mushafPage', { page: interfaceNumber(page.number) }));
    const body = document.createElement('div');
    body.className = 'quran-reader-page-body';
    paper.append(body);
    const flow = document.createElement('div');
    flow.className = 'quran-reader-page-flow';
    body.append(flow);
    const surahs = range.surahs.filter(surah => surah.start <= page.end && surah.end >= page.start);
    const corner = document.createElement('div');
    corner.className = 'quran-reader-running-title';
    corner.textContent = surahs[0].name;
    const content = opening ? document.createElement('div') : flow;
    if (opening) {
      body.append(corner);
      content.className = 'quran-reader-opening-content';
      flow.append(content);
    } else {
      body.insertBefore(corner, flow);
    }
    const text = document.createElement('div');
    text.className = 'quran-reader-verses';
    for (const surah of surahs) {
      const first = Math.max(surah.start, page.start);
      const last = Math.min(surah.end, page.end);
      if (first === surah.start && (first !== page.start || !page.startOffset)) {
        const title = document.createElement(first === page.start ? 'h3' : 'span');
        title.textContent = 'سورة ' + surah.name;
        if (first === page.start) content.append(title);
        else { title.className = 'quran-reader-inline-surah'; text.append(' ', title, ' '); }
        if (surah.basmala) {
          const basmala = document.createElement(first === page.start ? 'p' : 'span');
          basmala.className = 'quran-reader-basmala';
          basmala.dataset.basmalaSurah = surah.number;
          basmala.textContent = stretchBasmala(surah.basmala, opening);
          if (first === page.start) content.append(basmala);
          else text.append(basmala, ' ');
        }
      }
      for (let i = first; i <= last; i++) {
        const verse = document.createElement('span');
        verse.setAttribute('role', 'button');
        verse.tabIndex = 0;
        verse.className = 'quran-reader-verse';
        verse.dataset.verse = String(i);
        verse.dataset.surah = String(surah.number);
        verse.textContent = corpus.verses[i];
        verse.setAttribute('aria-label', (window.mihrabLocale?.fragment('تحديد سورة ') ?? 'تحديد سورة ') + surah.name + (window.mihrabLocale?.fragment('، الآية ') ?? '، الآية ') + n(i - surah.start + 1) + ' · ' + verse.textContent);
        if (i !== first) text.append(' ');
        text.append(verse);
      }
    }
    const baseline = document.createElement('span');
    baseline.className = 'quran-reader-baseline';
    baseline.setAttribute('aria-hidden', 'true');
    text.append(baseline);
    content.append(text);
    const number = document.createElement('footer');
    const clippedAtStart = page.start === range.start && page.start > original[0];
    const clippedAtEnd = page.end === range.end && page.end < original[1];
    const boundary = [
      clippedAtStart && window.mihrabLocale.t('reader.rangeStartsHere'),
      clippedAtEnd && window.mihrabLocale.t('reader.rangeEndsHere'),
    ].filter(Boolean).join(' · ');
    number.textContent = boundary ? n(page.number) + ' · ' + boundary : n(page.number);
    if (boundary) {
      number.className = 'quran-reader-range-cut';
      paper.classList.add('quran-reader-clipped');
    }
    paper.classList.toggle('quran-reader-cut-start', clippedAtStart);
    paper.classList.toggle('quran-reader-cut-end', clippedAtEnd);
    for (const atStart of [true, false]) {
      if (!(atStart ? clippedAtStart : clippedAtEnd)) continue;
      const divider = document.createElement('div');
      divider.className = 'quran-reader-end-divider';
      divider.setAttribute('aria-hidden', 'true');
      divider.textContent = '* * * *';
      if (atStart) content.insertBefore(divider, content.firstChild === corner ? corner.nextSibling : content.firstChild);
      else content.append(divider);
    }
    paper.append(number);
    return paper;
  }

  function pageCount() { return layout.matches ? 2 : 1; }

  function paperFits(paper, size, body, frame) {
    paper.style.setProperty('--reader-type-size', size + 'px');
    return body.scrollHeight <= body.clientHeight &&
      body.scrollWidth <= body.clientWidth + 1 &&
      (!frame || frame.offsetHeight <= frame.parentElement.clientHeight * .64);
  }

  function naturalLastLine(block) {
    const rect = block.getBoundingClientRect();
    const left = block.lastElementChild.getBoundingClientRect().left;
    return Math.max(0, Math.min(1, (rect.right - left) / Math.max(1, rect.width)));
  }

  const wordWidths = new Map();
  let wordCanvas;
  let useWordEstimate = false;
  const verseWords = new WeakMap();

  function estimatedLines(page, corpus, width, size, referenceSize, riwaya) {
    if (typeof OffscreenCanvas !== 'function') return null;
    wordCanvas ??= new OffscreenCanvas(1, 1).getContext('2d');
    if (!wordCanvas) return null;
    const font = referenceSize + 'px ' + (riwaya === 'warsh' ? 'MihrabReaderWarsh' : 'MihrabReaderHafs');
    let widths = wordWidths.get(font);
    if (!widths) {
      if (wordWidths.size === 16) wordWidths.delete(wordWidths.keys().next().value);
      wordWidths.set(font, widths = new Map());
    }
    wordCanvas.font = font;
    wordCanvas.direction = 'rtl';
    function widthOf(word) {
      let measured = widths.get(word);
      if (measured === undefined) {
        measured = wordCanvas.measureText(word).width;
        if (widths.size < 4096) widths.set(word, measured);
      }
      return measured;
    }
    let byVerse = verseWords.get(corpus);
    if (!byVerse) verseWords.set(corpus, byVerse = new Map());
    const scale = size / referenceSize;
    const gap = widthOf(' ') * scale;
    let lines = 1, used = 0;
    for (let index = page.start; index <= page.end; index++) {
      let words = byVerse.get(index);
      if (!words) byVerse.set(index, words = corpus.verses[index].split(/\s+/u).filter(Boolean));
      for (const word of words) {
        const advance = widthOf(word) * scale;
        if (used && used + gap + advance > width) {
          ++lines;
          used = 0;
        }
        used += used ? gap + advance : advance;
      }
    }
    return lines;
  }

  function fitPage(page, preferred) {
    const steps = fitPageSteps(page, preferred);
    let step;
    do { step = steps.next(); } while (!step.done);
    return step.value;
  }

  function* fitPageSteps(page, preferred, context = session, surface = book) {
    const paper = renderPage(page, context);
    const width = Math.floor(surface.clientWidth / pageCount()) - (pageCount() === 2 ? 1 : 0);
    const height = surface.clientHeight;
    const minimum = Math.min(16, width / 18);
    const maximum = Math.min(36, Math.max(22, width / 13));
    paper.classList.add('quran-reader-probe');
    paper.inert = true;
    paper.style.width = width + 'px';
    paper.style.height = height + 'px';
    const body = paper.firstElementChild;
    const block = body.querySelector('.quran-reader-verses');
    const frame = paper.querySelector('.quran-reader-opening-content');
    const fits = size => paperFits(paper, size, body, frame);
    surface.append(paper);
    try {
      yield;
      if (preferred != null && fits(preferred))
        return { size: preferred, leading: 0 };
      let low = Math.min(minimum, preferred ?? maximum);
      let high = preferred ?? maximum;
      while (low > 1 && !fits(low)) { low /= 2; yield; }
      // Estimate a starting bracket without changing the browser's shaping or line breaks.
      if (useWordEstimate && preferred == null && !frame && !paper.classList.contains('quran-reader-clipped')) {
        const textWidth = block.clientWidth;
        const availableHeight = body.clientHeight - (block.offsetTop - body.offsetTop);
        const riwaya = context.riwaya ?? surface.parentElement?.dataset.riwaya ?? reader.dataset.riwaya;
        const referenceSize = 24;
        let floor = low, ceiling = high;
        for (let pass = 0; pass < 4; pass++) {
          const size = Math.round((floor + ceiling) / 2);
          yield;
          const lines = estimatedLines(page, context.corpus, textWidth, size, referenceSize, riwaya);
          if (lines == null || size <= floor || size >= ceiling) break;
          if (lines * size * 1.75 <= availableHeight) floor = size;
          else ceiling = size;
        }
        for (const size of [floor, Math.min(high, floor + 1)]) {
          yield;
          if (size > low && size < high) {
            if (fits(size)) low = size;
            else high = size;
          }
        }
      }
      while (high - low > .1) {
        yield;
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      const opening = paper.classList.contains('quran-reader-opening');
      if (preferred != null || opening) return { size: low, leading: 0 };

      // Prefer the largest fitting size whose last line can be justified naturally.
      let best = { size: low, line: 0 };
      for (let size = low; size >= Math.min(low, Math.max(low * .87, minimum)); size -= .25) {
        yield;
        if (!fits(size)) continue;
        const line = naturalLastLine(block);
        if (line >= .9) {
          best = { size, line };
          break;
        }
        if (line > best.line) best = { size, line };
      }
      yield;
      const { size, line } = best;
      paper.style.setProperty('--reader-type-size', size + 'px');
      const leading = parseFloat(getComputedStyle(block).lineHeight);
      const justifyLast = line >= .9;
      if (justifyLast) block.style.textAlignLast = 'justify';
      let extra = 0;
      // Each line consumes at least one increment. Bound the search by its
      // current height and the unused space, allowing for pixel rounding.
      const textHeight = block.getBoundingClientRect().height;
      const lineCount = Math.max(1, Math.round(textHeight / leading));
      const unused = body.getBoundingClientRect().bottom - block.getBoundingClientRect().bottom;
      let limit = paper.classList.contains('quran-reader-clipped') ? body.clientHeight
        : Math.min(body.clientHeight, Math.max(0, unused + 2) / lineCount + 2);
      while (limit - extra > .1) {
        yield;
        const middle = (extra + limit) / 2;
        paper.style.setProperty('--reader-leading', leading + middle + 'px');
        if (fits(size)) extra = middle;
        else limit = middle;
      }
      return { size, leading: leading + extra, justifyLast };
    } finally {
      paper.remove();
    }
  }

  function pageAt(index) {
    return session.range.pages.find(page => page.start <= index && index <= page.end);
  }

  function adjacentPage(page, direction) {
    const pages = session.range.pages;
    return pages[pages.indexOf(page) + direction];
  }

  function visiblePages(first) {
    if (pageCount() !== 2) return [first];
    if (first.number % 2 === 0) {
      const right = adjacentPage(first, -1);
      return right ? [right, first] : [first];
    }
    const second = adjacentPage(first, 1);
    return second ? [first, second] : [first];
  }

  function turnTarget(direction) {
    if (direction > 0) return adjacentPage(session.visiblePages.at(-1), 1);
    const prior = adjacentPage(session.visiblePages[0], -1);
    return prior;
  }

  function completePage(page, corpus) {
    const [start, end] = corpus.units.page[page.number - 1];
    return page.start === start && page.end === end;
  }

  function updatePageHeading(heading) {
    const { corpus } = session;
    const surah = corpus.surahs[Number(heading.dataset.surah) - 1];
    const { unit, number } = heading.dataset;
    heading.dir = 'rtl';
    heading.firstElementChild.textContent = surah.name;
    const mushafUnit = { juz: 'جزء', hizb: 'حزب', rub: 'ربع', surah: 'سورة', page: 'صفحة' };
    heading.lastElementChild.textContent = (mushafUnit[unit] || unit) + ' ' + n(Number(number));
  }

  function makePaper(page) {
    const cache = session.paperCache || (session.paperCache = new Map());
    const cached = cache.get(page);
    if (cached) {
      cache.delete(page);
      cache.set(page, cached);
      cached.classList.remove('quran-reader-turning');
      cached.style.removeProperty('transform');
      cached.style.removeProperty('opacity');
      return cached;
    }
    const { corpus, assignment } = session;
    const fixed = corpus.layout?.[page.number - 1];
    const paper = fixed ? renderFixedPage(page, session) : renderPage(page);
    const unit = assignment.unit;
    const number = unit === 'page' ? page.number :
      corpus.units[unit].findIndex(([start, end]) => start <= page.start && page.start <= end) + 1;
    const heading = document.createElement('header');
    heading.className = 'quran-reader-page-heading';
    heading.dataset.surah = QuranReaderModel.reference(corpus.surahs, page.start).surah;
    heading.dataset.unit = unit;
    heading.dataset.number = number;
    heading.append(document.createElement('span'), document.createElement('span'));
    updatePageHeading(heading);
    paper.append(heading);
    const footer = paper.querySelector('footer');
    const folio = document.createElement('span');
    folio.className = 'quran-reader-folio';
    folio.textContent = n(page.number);
    const boundary = footer.textContent.slice(folio.textContent.length);
    footer.replaceChildren(folio, boundary);
    if (!fixed) {
      const metrics = pageMetrics(page);
      paper.style.setProperty('--reader-type-size', metrics.size + 'px');
      if (metrics.leading) paper.style.setProperty('--reader-leading', metrics.leading + 'px');
      if (metrics.justifyLast) paper.classList.add('quran-reader-fill-last');
    }
    const profile = window.mihrabPerformance?.profile?.id;
    const maxCache = profile === 'eco' ? 4 : profile === 'balanced' ? 8 : 12;
    cache.set(page, paper);
    while (cache.size > maxCache) {
      const oldestKey = cache.keys().next().value;
      if (session.visiblePages?.includes(oldestKey)) break;
      cache.delete(oldestKey);
    }
    return paper;
  }

  const cacheTTL = 5 * 60 * 1000;
  let expiryTimer;
  let windowTimer, windowIdle;
  let windowGeneration = 0;

  function pageMetrics(page) {
    const { corpus, range, pageSizes } = session;
    if (!pageSizes.has(page)) {
      const sampleLimit = document.documentElement.dataset.performance === 'eco' ? 1 : 3;
      const middle = range.pages.filter(leaf => completePage(leaf, corpus));
      const nearby = page === range.pages[0] ? middle.slice(0, sampleLimit) : middle.slice(-sampleLimit);
      const sample = middle.filter(leaf => pageSizes.has(leaf));
      if (!sample.length) sample.push(...nearby);
      let preferred;
      if (!completePage(page, corpus) && sample.length) {
        preferred = sample.reduce((sum, leaf) => sum + pageMetrics(leaf).size, 0) / sample.length;
      }
      pageSizes.set(page, fitPage(page, preferred));
    }
    return pageSizes.get(page);
  }

  function warmWindow(page) {
    const active = session;
    const generation = ++windowGeneration;
    clearTimeout(expiryTimer);
    const pages = active.range.pages;
    const start = pages.indexOf(page);
    const profile = window.mihrabPerformance?.profile.id;
    const lookahead = profile === 'eco' ? 2 : profile === 'balanced' ? 4 : 6;
    const ahead = start;
    const retainedPages = pages.slice(Math.max(0, start - (lookahead ? 4 : 0)), Math.max(start + pageCount(), ahead + lookahead + 1));
    for (const cached of active.pageSizes.keys()) {
      if (!retainedPages.includes(cached)) active.pageSizes.delete(cached);
    }
    if (active.paperCache) {
      for (const cached of active.paperCache.keys()) {
        if (!retainedPages.includes(cached) && !active.visiblePages?.includes(cached)) active.paperCache.delete(cached);
      }
    }
    // Warm next spread first, then previous spread, then remaining lookahead (both fixed & flowing pages).
    const following = start + pageCount();
    const upcoming = [
      ...pages.slice(following, Math.max(following, ahead + lookahead)),
      ...pages.slice(Math.max(0, start - pageCount()), start),
    ].filter(leaf => {
      const hasFixed = Boolean(active.corpus.layout?.[leaf.number - 1]);
      const needsDom = !active.paperCache?.has(leaf);
      const needsFit = !hasFixed && !active.pageSizes.has(leaf);
      return needsDom || needsFit;
    });
    function prewarmTajweedForPage(leaf) {
      if ($('legend').hidden || !data.tajweed || !active.corpus) return;
      const ivory = reader.dataset.paper === 'paper';
      const daylight = reader.dataset.tajweedTone !== 'bright';
      const modeKey = ivory ? 'ivory' : daylight ? 'daylight' : 'bright';
      for (let idx = leaf.start; idx <= leaf.end; idx++) {
        getResolvedVerseSpans(data.tajweed, active.corpus, idx, modeKey);
      }
    }
    function step(deadline) {
      if (active !== session || generation !== windowGeneration || !reader.open || resizePending) return;
      if (document.hidden) return;
      if (book.getAnimations({ subtree: true }).length || (deadline && deadline.timeRemaining() < 8)) {
        schedule();
        return;
      }
      const next = upcoming.shift();
      if (!next) return;
      warmPage(next).then(() => {
        if (upcoming.length && generation === windowGeneration) schedule();
      }).catch(console.warn);
    }
    async function warmPage(leaf) {
      const hasFixed = Boolean(active.corpus.layout?.[leaf.number - 1]);
      if (!hasFixed && !active.pageSizes.has(leaf)) {
        const steps = fitPageSteps(leaf);
        try {
          for (;;) {
            await new Promise(resolve => setTimeout(resolve, 0));
            if (active !== session || generation !== windowGeneration || resizePending || !reader.open) return;
            const step = steps.next();
            if (step.done) {
              active.pageSizes.set(leaf, step.value);
              break;
            }
          }
        } finally { steps.return(); }
      }
      if (active !== session || generation !== windowGeneration || resizePending || !reader.open) return;
      if (!active.paperCache?.has(leaf)) makePaper(leaf);
      prewarmTajweedForPage(leaf);
    }
    function schedule() {
      windowTimer = setTimeout(() => {
        if (window.requestIdleCallback) windowIdle = requestIdleCallback(step);
        else step();
      }, 24);
    }
    clearTimeout(windowTimer);
    if (windowIdle !== undefined) window.cancelIdleCallback?.(windowIdle);
    if (!resizePending && upcoming.length) schedule();
    expiryTimer = setTimeout(() => {
      if (session === active) {
        active.pageSizes.clear();
        active.paperCache?.clear();
      }
    }, cacheTTL);
  }

  function syncPagination() {
    syncLegend();
    const size = [book.clientWidth, book.clientHeight, pageCount()].join(':');
    if (measuredSize !== size) {
      session.pageSizes.clear();
      session.paperCache?.clear();
      session.meanTypeSize = null;
    }
    measuredSize = size;
  }

  function render(anchor = null, target = null) {
    closeAnnotation();
    closeTranslation();
    updateTranslationControls();
    if (verticalReading()) {
      renderVertical(anchor ?? verticalAnchor());
      return;
    }
    $('previous').hidden = $('next').hidden = false;
    viewport.scrollTop = 0;
    syncPagination();
    const previousPage = session.visiblePages?.[0];
    const first = target || (anchor === null && previousPage?.start === session.viewStart &&
      session.range.pages.includes(previousPage) ? previousPage : pageAt(session.viewStart));
    if (!first) return;
    const visible = session.visiblePages = visiblePages(first);
    session.viewStart = visible[0].start;
    session.viewEnd = visible.at(-1).end;
    const pages = visible.map(makePaper);
    if (pageCount() === 2 && visible.length === 1) {
      const blank = document.createElement('div');
      blank.className = 'quran-reader-page quran-reader-empty-leaf';
      blank.setAttribute('aria-hidden', 'true');
      if (visible[0].number % 2 === 0) pages.unshift(blank);
      else pages.push(blank);
    }
    book.replaceChildren(...pages);
    updateRecitationHighlight(activeRecitation);
    $('previous').disabled = !adjacentPage(visible[0], -1);
    $('next').disabled = !adjacentPage(visible.at(-1), 1);
    $('page-number').textContent = window.mihrabLocale.t('reader.mushafPage', { page: visible.map(page => interfaceNumber(page.number)).join(' – ') });
    $('surah').value = QuranReaderModel.reference(session.range.surahs, anchor ?? first.start)?.surah || '';
    syncSurahPicker();
    refreshSelection();
    applyHighlights();
  }

  function goToVerse(index) {
    if (verticalReading() && book.querySelector('.quran-translation-row')) {
      jumpVertical(index);
      return;
    }
    session.viewStart = index;
    render(index);
    if (!verticalReading()) warmWindow(pageAt(index));
  }

  function resumeSpread(index, mark) {
    if (verticalReading()) {
      render(index);
      return;
    }
    syncPagination();
    if (pageCount() === 2) {
      const { start, end } = session.range;
      const sameRange = mark?.rangeStart === start && mark?.rangeEnd === end;
      if (sameRange && Number.isInteger(mark.spreadStart) && mark.spreadStart >= start && mark.spreadStart <= index) {
        const first = pageAt(mark.spreadStart);
        const last = visiblePages(first).at(-1);
        if (index <= last.end) {
          session.viewStart = first.start;
          render(index);
          warmWindow(first);
          return;
        }
      }
      // Older bookmarks record only an ayah. Use the parity of the source pages.
      const page = pageAt(index);
      if (page.start > start && page.number % 2 === 0) {
        const previous = adjacentPage(page, -1);
        session.viewStart = previous.start;
        render(index);
        warmWindow(previous);
        return;
      }
    }
    goToVerse(index);
  }

  function currentMark(index) {
    return {
      index,
      rangeStart: session.range.start,
      rangeEnd: session.range.end,
      ...(!verticalReading() && pageCount() === 2 && { spreadStart: session.viewStart }),
    };
  }

  let activeTurnOverlay = null;
  function clearTurnSnapshot() {
    if (!activeTurnOverlay) return;
    activeTurnOverlay.getAnimations({ subtree: true }).forEach(a => a.cancel());
    activeTurnOverlay.remove();
    activeTurnOverlay = null;
  }

  function turn(direction) {
    if (!session?.range || loading || resizePending || confirmation.open || verticalReading()) return;
    const target = turnTarget(direction);
    if (!target) return;

    clearTurnSnapshot();
    const profileId = window.mihrabPerformance?.profile?.id || 'balanced';
    const isSpread = pageCount() === 2;
    const animate = !reduceMotion.matches && profileId !== 'eco';
    const bookRect = animate && isSpread ? book.getBoundingClientRect() : null;
    const slotBox = el => {
      if (!el || !bookRect) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left - bookRect.left, top: r.top - bookRect.top, width: r.width, height: r.height };
    };
    // In RTL 2-page spread: slot[0] is ALWAYS the Right page, slot[1] is ALWAYS the Left page (real or empty-leaf).
    const oldSlots = animate && isSpread ? [...book.querySelectorAll(':scope > .quran-reader-page')] : [];
    const outSlot = oldSlots.length === 2 ? (direction > 0 ? oldSlots[1] : oldSlots[0]) : null;
    const oppSlot = oldSlots.length === 2 ? (direction > 0 ? oldSlots[0] : oldSlots[1]) : null;
    const outBox = slotBox(outSlot);
    const oppBox = slotBox(oppSlot);
    const outClone = outSlot ? outSlot.cloneNode(true) : null;
    const oppClone = oppSlot && profileId === 'full' ? oppSlot.cloneNode(true) : null;

    session.viewStart = target.start;
    session.moved = true;
    render(null, target);
    warmWindow(target);
    $('page-number').focus({ preventScroll: true });
    if (!animate) return;

    // Single-page narrow desktop fallback: silky GPU glide
    if (!isSpread || !outClone || !outBox) {
      const targetEl = book.firstElementChild;
      if (targetEl) {
        targetEl.getAnimations().forEach(a => a.cancel());
        targetEl.animate([
          { transform: 'translate3d(' + (-direction * 22) + 'px, 0, 0)', opacity: .68 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        ], { duration: profileId === 'full' ? 280 : 210, easing: 'cubic-bezier(.22, .68, .28, 1)' });
      }
      return;
    }

    const overlay = document.createElement('div');
    overlay.className = 'quran-reader-turn-stage';
    overlay.inert = true;
    overlay.setAttribute('aria-hidden', 'true');
    const stripInteractive = root => {
      root.removeAttribute('id');
      root.classList.remove('quran-reader-turning');
      root.style.removeProperty('transform');
      root.style.removeProperty('opacity');
    };
    stripInteractive(outClone);

    const newSlots = [...book.querySelectorAll(':scope > .quran-reader-page')];
    const landingSlot = newSlots.length === 2 ? (direction > 0 ? newSlots[0] : newSlots[1]) : null;

    if (profileId === 'full') {
      // Luxury 120 FPS two-sided 3D physical Mushaf page turn with dynamic paper lighting & reveal shadow
      const duration = 440;
      const easing = 'cubic-bezier(.26, .08, .22, 1)';

      // Keep previous opposite slot pinned to its exact pixel box until the turning leaf crosses 90deg and covers it
      if (oppClone && oppBox) {
        stripInteractive(oppClone);
        oppClone.classList.add('quran-reader-turn-underlay');
        Object.assign(oppClone.style, {
          left: oppBox.left + 'px', top: oppBox.top + 'px',
          width: oppBox.width + 'px', height: oppBox.height + 'px',
        });
        overlay.append(oppClone);
      }

      // Soft shadow fading off the newly revealed slot underneath the lifting leaf
      const revealShadow = document.createElement('div');
      revealShadow.className = 'quran-reader-turn-reveal ' + (direction > 0 ? 'from-spine-right' : 'from-spine-left');
      Object.assign(revealShadow.style, {
        left: outBox.left + 'px', top: outBox.top + 'px',
        width: outBox.width + 'px', height: outBox.height + 'px',
      });
      overlay.append(revealShadow);

      // 3D two-sided turning leaf pivoted on the book's central spine
      const flipper = document.createElement('div');
      flipper.className = 'quran-reader-turn-flipper';
      Object.assign(flipper.style, {
        left: outBox.left + 'px', top: outBox.top + 'px',
        width: outBox.width + 'px', height: outBox.height + 'px',
        transformOrigin: direction > 0 ? 'right center' : 'left center',
      });

      const front = document.createElement('div');
      front.className = 'quran-reader-turn-face quran-reader-turn-front';
      outClone.classList.add('quran-reader-turn-leaf-content');
      const frontShade = document.createElement('div');
      frontShade.className = 'quran-reader-turn-shade ' + (direction > 0 ? 'shade-right' : 'shade-left');
      front.append(outClone, frontShade);

      const back = document.createElement('div');
      back.className = 'quran-reader-turn-face quran-reader-turn-back';
      if (landingSlot) {
        const backClone = landingSlot.cloneNode(true);
        stripInteractive(backClone);
        backClone.classList.add('quran-reader-turn-leaf-content');
        back.append(backClone);
      }
      const backShade = document.createElement('div');
      backShade.className = 'quran-reader-turn-shade ' + (direction > 0 ? 'shade-left' : 'shade-right');
      back.append(backShade);

      flipper.append(front, back);
      overlay.append(flipper);
      activeTurnOverlay = overlay;
      book.append(overlay);
      if (!$('legend').hidden) applyHighlights(true, overlay);

      const anim = flipper.animate([
        { transform: 'rotateY(0deg)' },
        { transform: 'rotateY(' + (direction * 180) + 'deg)' },
      ], { duration, easing, fill: 'forwards' });
      frontShade.animate([
        { opacity: 0 },
        { opacity: .32, offset: .5 },
        { opacity: .1, offset: 1 },
      ], { duration, easing, fill: 'forwards' });
      backShade.animate([
        { opacity: .34 },
        { opacity: .28, offset: .5 },
        { opacity: 0 },
      ], { duration, easing, fill: 'forwards' });
      revealShadow.animate([
        { opacity: .34 },
        { opacity: .16, offset: .45 },
        { opacity: 0 },
      ], { duration, easing, fill: 'forwards' });
      anim.finished.then(
        () => { if (activeTurnOverlay === overlay) { activeTurnOverlay = null; overlay.remove(); if (!$('legend').hidden) applyHighlights(true); } },
        () => { if (activeTurnOverlay === overlay) activeTurnOverlay = null; overlay.remove(); },
      );
      return;
    }

    // Balanced (60 FPS): refined lightweight single-sheet soft fold + crisp reveal
    const duration = 290;
    const easing = 'cubic-bezier(.22, .62, .28, 1)';
    outClone.classList.add('quran-reader-turning', 'quran-reader-turning-soft');
    Object.assign(outClone.style, {
      left: outBox.left + 'px', top: outBox.top + 'px',
      width: outBox.width + 'px', height: outBox.height + 'px',
      transformOrigin: direction > 0 ? 'right center' : 'left center',
    });
    const softShade = document.createElement('div');
    softShade.className = 'quran-reader-turn-shade ' + (direction > 0 ? 'shade-right' : 'shade-left');
    outClone.append(softShade);
    overlay.append(outClone);
    activeTurnOverlay = overlay;
    book.append(overlay);
    if (!$('legend').hidden) applyHighlights(true, overlay);

    const anim = outClone.animate([
      { transform: 'rotateY(0deg)', opacity: 1 },
      { transform: 'rotateY(' + (direction * 52) + 'deg)', opacity: .88, offset: .55 },
      { transform: 'rotateY(' + (direction * 88) + 'deg)', opacity: 0 },
    ], { duration, easing, fill: 'forwards' });
    softShade.animate([
      { opacity: 0 },
      { opacity: .26 },
    ], { duration, easing, fill: 'forwards' });
    anim.finished.then(
      () => { if (activeTurnOverlay === overlay) { activeTurnOverlay = null; overlay.remove(); if (!$('legend').hidden) applyHighlights(true); } },
      () => { if (activeTurnOverlay === overlay) activeTurnOverlay = null; overlay.remove(); },
    );
  }

  async function setEdition(riwaya) {
    loading = true;
    $('riwaya').disabled = true;
    $('surah').disabled = true;
    notify('جارٍ فتح المصحف…');
    try {
      const active = session;
      const [corpus, layout] = await Promise.all([load(riwaya), load(riwaya + '-layout')]);
      corpus.layout = layout;
      if (active !== session) return;
      const switching = Boolean(active.range);
      const previousPage = switching && !verticalReading() ? active.visiblePages?.[0] : null;
      const position = switching && (verticalReading() ? verticalAnchor() : active.viewStart);
      const reference = switching ? QuranReaderModel.reference(active.corpus.surahs, position) : null;
      const font = riwaya === 'hafs' ? 'MihrabReaderHafs' : 'MihrabReaderWarsh';
      await document.fonts.load('20px ' + font);
      if (active !== session) return;

      if (switching) {
        const result = await window.mihrabApi.saveSettings({ quranWird: { riwaya } });
        const status = result?.quranState;
        if (status?.riwaya !== riwaya || !status[active.kind + 'Summary'])
          throw new Error(window.mihrabLocale.t('ui.aa2283699af602ad'));
        publish(status);
        if (active !== session) return;
        active.assignment = status[active.kind + 'Summary'];
        active.bookmark = status.settings?.[active.kind]?.bookmark || null;
      }
      const range = QuranReaderModel.open(corpus, active.assignment);
      const storedMark = session.bookmark?.riwaya === riwaya ? session.bookmark : null;
      const saved = QuranReaderModel.resume(range, storedMark ? [storedMark] : []);
      const draft = session.drafts.get(riwaya);
      const selected = draft && draft.index >= range.start && draft.index <= range.end ? draft.index : saved;
      const samePage = previousPage && range.pages.find(page => page.number === previousPage.number);
      const surah = reference && corpus.surahs[reference.surah - 1];
      const mapped = surah ? Math.min(surah.end, surah.start + reference.ayah - 1) : range.start;
      const anchor = switching ? (samePage?.start ?? Math.max(range.start, Math.min(range.end, mapped))) :
        (selected ?? range.start);
      Object.assign(session, { corpus, riwaya, range, selected, saved, pageSizes: new Map(), paperCache: new Map(), meanTypeSize: null });
      reader.dataset.riwaya = riwaya;
      recitation?.stop();
      $('riwaya').value = riwaya;
      customSelects.get($('riwaya'))?.sync();
      $('range').textContent = refText(range.start) + ' — ' + refText(range.end);
      $('surah').replaceChildren(...range.surahs.map(surah => new Option(readerSurahName(surah), surah.number)));
      await refreshTajweed();
      await loadTranslation();
      if (active === session) resumeSpread(anchor, switching ? null : (draft ?? storedMark));
    } finally {
      loading = false;
      $('riwaya').disabled = false;
      $('surah').disabled = false;
    }
  }

  async function refreshTajweed() {
    const active = session;
    const supported = active.riwaya === 'hafs' && canHighlight;
    $('tajweed').disabled = !supported;
    $('tajweed').checked = supported && Boolean(preferences.tajweed);
    try {
      if ($('tajweed').checked) await load('tajweed');
      if (active === session) notify();
    } catch (error) {
      if (active !== session) return;
      $('tajweed').checked = false;
      notify(error.message);
    }
  }

  async function start(kind, opener) {
    if (session || reader.open) return;
    const active = session = { kind, opener, drafts: new Map(), savedThisVisit: false, moved: false };
    $('title').textContent = kind === 'hifz' ? 'مصحف الحفظ والمراجعة' : 'مصحف الورد';
    $('settings').open = false;
    $('range').textContent = '';
    $('bookmark').textContent = '';
    $('page-number').textContent = '';
    $('previous').disabled = true;
    $('next').disabled = true;
    $('complete').disabled = true;
    $('complete').querySelector('span').textContent = kind === 'hifz' ? 'أتممت ورد الحفظ والمراجعة' : 'أتممت ورد القراءة';
    $('riwaya').disabled = true;
    $('surah').disabled = true;
    $('tajweed').disabled = true;
    book.replaceChildren();
    const theme = ['paper', 'night', 'app'].includes(preferences.theme) ? preferences.theme : 'paper';
    reader.dataset.paper = confirmation.dataset.paper = $('theme').value = theme;
    $('theme-toggle').setAttribute('aria-pressed', String(theme === 'night'));
    setAudioPanel(false);
    updateTajweedPalette();
    updateTranslationControls();
    reader.showModal();
    syncShortcutLabels();
    if (typeof syncInterfaceZoom === 'function') syncInterfaceZoom();
    notify('جارٍ فتح الورد…');
    try {
      const status = await window.migrateQuranBookmarks(await window.mihrabApi.getQuranStatus());
      if (active !== session) return;
      publish(status);
      active.assignment = status[kind + 'Summary'];
      active.bookmark = status.settings?.[kind]?.bookmark || null;
      await setEdition(status.riwaya);
      if (active === session) $('complete').disabled = false;
    } catch (error) {
      if (active === session) notify(error.message);
    }
  }

  function leave() {
    if (updating || !reader.open) return;
    closeAnnotation();
    $('settings').open = false;
    const needsPrompt = Boolean(session && !session.savedThisVisit && (session.moved || session.drafts.size > 0 || session.saved === null));
    if (needsPrompt) {
      confirmation.dir = document.documentElement.dir || 'rtl';
      confirmation.dataset.paper = reader.dataset.paper || 'paper';
      if (!confirmation.open) confirmation.showModal();
    } else reader.close();
  }

  async function saveMark(riwaya, { index, rangeStart, rangeEnd, spreadStart }) {
    const ref = QuranReaderModel.reference(data[riwaya].surahs, index);
    const status = await window.mihrabApi.saveQuranBookmark(session.kind, {
      ...ref, riwaya, rangeStart, rangeEnd, spreadStart,
    });
    session.bookmark = status.settings[session.kind].bookmark;
    session.saved = index;
    session.selected = index;
    session.savedThisVisit = true;
    session.moved = false;
    session.drafts.delete(riwaya);
    refreshSelection();
    publish(status);
  }

  async function removeMark() {
    const status = await window.mihrabApi.saveQuranBookmark(session.kind, null);
    session.bookmark = status?.settings?.[session.kind]?.bookmark || null;
    session.saved = null;
    session.selected = null;
    session.savedThisVisit = true;
    session.moved = false;
    session.drafts.clear();
    refreshSelection();
    publish(status);
  }

  function closeAnnotation() {
    annotation.hidden = true;
  }

  function showAnnotation(verse, pointer) {
    const rectangles = [...verse.getClientRects()];
    const rect = rectangles.find(box => pointer.clientY >= box.top && pointer.clientY <= box.bottom) || rectangles[0];
    if (!rect) return;
    const verseIndex = Number(verse.dataset.verse);
    const isSavedVerse = session?.saved !== null && session?.saved === verseIndex;
    const saveBtn = $('annotation-save');
    if (saveBtn) {
      saveBtn.dataset.removeMark = String(isSavedVerse);
      const saveLabel = isSavedVerse
        ? ui('reader.removeProgressPosition', 'إزالة نقطة الحفظ')
        : ui('reader.saveProgressPosition', 'حفظ موضع التقدم');
      saveBtn.title = saveLabel;
      saveBtn.setAttribute('aria-label', saveLabel);
      const sr = saveBtn.querySelector('.sr-only');
      if (sr) sr.textContent = saveLabel;
      const svg = saveBtn.querySelector('svg');
      if (svg) {
        svg.innerHTML = isSavedVerse
          ? '<path d="M5 3h12l3 3v15H4V3Z"/><path d="M8 3v6h8V3M8 21v-8h8v8"/><path d="M3 3l18 18" stroke-width="2.2"/>'
          : '<path d="M5 3h12l3 3v15H4V3Z"/><path d="M8 3v6h8V3M8 21v-8h8v8"/>';
      }
    }
    annotation.hidden = false;
    const width = annotation.offsetWidth;
    const height = annotation.offsetHeight;
    const left = Math.max(8, Math.min(reader.clientWidth - width - 8, (rect.left + rect.right - width) / 2));
    const top = rect.top >= height + 10 ? rect.top - height - 6 : rect.bottom + 6;
    Object.assign(annotation.style, { left: left + 'px', top: top + 'px' });
    if (pointer.detail === 0) annotation.focus({ preventScroll: true });
  }

  function stretchBasmala(raw, isOpening) {
    if (!raw) return '';
    // Calligraphic Kashida stretch on opening Basmala only (never affects verses inside a surah or Hafs Al-Fatiha Ayah 1)
    const k1 = isOpening ? 'ـــــ' : 'ـــــــ';
    const k2 = isOpening ? 'ــــ' : 'ـــــ';
    const k3 = isOpening ? 'ـــــ' : 'ـــــــ';
    return raw
      .replace(/(س[ْۡ]?)(م)/u, '$1' + k1 + '$2')
      .replace(/(ح[ْۡ]?)(م)/u, '$1' + k2 + '$2')
      .replace(/(حِ?ي)(م)/u, '$1' + k3 + '$2');
  }

  function updateTajweedPalette() {
    const rgb = getComputedStyle(reader).color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    const brightInk = rgb?.length === 3 && rgb[0] * .213 + rgb[1] * .715 + rgb[2] * .072 > 138;
    reader.dataset.tajweedTone = brightInk ? 'bright' : 'deep';
  }

  async function saveAndLeave() {
    if (updating) return;
    updating = true;
    try {
      const draft = session.drafts.get(session.riwaya);
      const latest = draft ? [session.riwaya, draft] : [...session.drafts].at(-1);
      const liveIndex = verticalReading()
        ? (verticalAnchor() ?? session.viewStart ?? session.range.start)
        : (session.moved ? (session.viewStart ?? session.range.start) : (session.selected ?? session.viewStart ?? session.range.start));
      const position = latest || [session.riwaya, currentMark(liveIndex)];
      await saveMark(...position);
      confirmation.close();
      reader.close();
    } catch {
      $('exit-error').textContent = 'تعذر حفظ الموضع على هذا الجهاز. يمكنك البقاء في المصحف أو الخروج دون حفظ.';
    } finally {
      updating = false;
    }
  }

  $('complete').addEventListener('click', async () => {
    if (updating || loading || !session?.assignment) return;
    updating = true;
    $('complete').disabled = true;
    try {
      const { unit, startNumber, endNumber, riwaya } = session.assignment;
      const updated = await window.mihrabApi.advanceQuranProgress(session.kind, { unit, startNumber, endNumber, riwaya });
      reader.close();
      publish(updated);
      window.showSuccessFeedback?.('تم إتمام الورد وتحديث نطاق المتابعة.');
    } catch (error) {
      notify(error.message || 'تعذّر إتمام الورد.');
    } finally {
      updating = false;
      $('complete').disabled = false;
    }
  });

  const translationCard = $('translation-card');
  const viewport = book.parentElement;
  const translationLanguages = new Set(['en', 'id', 'ur', 'bn', 'fr', 'tr']);
  const translationLanguage = () => translationLanguages.has(preferences.translationLanguage)
    ? preferences.translationLanguage : 'en';
  const translationKey = () => 'translation-' + translationLanguage();
  const ui = (key, fallback, args = {}) => window.mihrabLocale.has(key) ? window.mihrabLocale.t(key, args) : fallback.replace(/\{(\w+)\}/g, (token, name) => args[name] ?? token);
  let translationRequest = 0;
  let viewChange = 0;
  let hold = null;
  let suppressClick = null;
  let hideTimer = 0;
  let scrollFrame = 0;

  function currentTranslation() {
    return session?.riwaya === 'hafs' && preferences.translationEnabled ? data[translationKey()] : null;
  }

  function verticalReading() {
    return Boolean(session?.range && preferences.translationView === 'vertical');
  }

  function closeTranslation() {
    clearTimeout(hideTimer);
    translationCard.hidden = true;
    translationCard.replaceChildren();
  }

  let activeRecitation;
  function updateRecitationHighlight(ayah) {
    const changed = ayah !== activeRecitation;
    activeRecitation = ayah;
    book.querySelectorAll('[data-reciting]').forEach(node => node.removeAttribute('data-reciting'));
    if (ayah == null || !session?.corpus) return;
    const index = typeof ayah === 'number' ? ayah : ayah.index;
    const selector = typeof ayah === 'number' ? '[data-verse="' + index + '"]' :
      '[data-basmala-surah="' + ayah.chapter + '"]';
    const nodes = book.querySelectorAll(selector);
    for (const node of nodes) {
      if (typeof ayah === 'number') {
        node.setAttribute('data-reciting', '');
        continue;
      }
      let text = node.querySelector(':scope > .quran-reader-basmala-text');
      if (!text) {
        text = document.createElement('span');
        text.className = 'quran-reader-basmala-text';
        text.append(...node.childNodes);
        node.append(text);
      }
      text.setAttribute('data-reciting', '');
    }
    if (!changed) return;
    if (verticalReading()) {
      const node = nodes[0]?.closest('.quran-translation-row') ?? nodes[0];
      const frame = viewport.getBoundingClientRect();
      if (node && (node.getBoundingClientRect().bottom > frame.bottom || node.getBoundingClientRect().top < frame.top)) {
        if (typeof ayah === 'number') jumpVertical(index);
        else viewport.scrollTop += node.getBoundingClientRect().top - frame.top;
      }
    } else if (index < session.viewStart || index > session.viewEnd) {
      goToVerse(index);
    }
  }
  const recitation = window.createMihrabRecitation?.(reader.querySelector('.quran-reader-tools'), () => {
    if (!reader.open || !session?.range) return null;
    const { corpus, range, assignment, riwaya } = session;
    const chapters = range.surahs.map(chapter => ({ ...chapter, name: readerSurahName(chapter) }));
    const chapterAt = index => chapters.find(chapter => chapter.start <= index && index <= chapter.end);
    const pages = corpus.units.page.map((bounds, index) => {
      const lines = corpus.layout?.[index]?.filter(Array.isArray);
      return lines?.length ? [lines[0][0][0], lines.at(-1).at(-1)[0]] : bounds;
    });
    const ranges = unit => unit === 'surah' ? corpus.surahs.map(row => [row.start, row.end]) :
      unit === 'page' ? pages : corpus.units[unit];
    const bounds = (unit, id, global) => {
      const rows = ranges(unit);
      return (global ? rows : rows?.filter(([start, end]) => start <= range.end && end >= range.start))?.[id - 1];
    };
    return {
      kind: session.kind,
      edition: riwaya, name: chapters[0]?.name, first: range.start, last: range.end,
      unit: assignment.unit, chapters, chapterAt,
      surahName: number => corpus.surahs[number - 1] && readerSurahName(corpus.surahs[number - 1]),
      identity: [riwaya, assignment.unit, range.start, range.end].join(':'),
      resolveBoundary: (surahId, ayah, global) => {
        const chapter = bounds('surah', surahId, global);
        if (!chapter || chapter[0] > range.end || chapter[1] < range.start)
          return { field: 'surah', error: 'This surah is outside the current Wird' };
        const value = chapter[0] + ayah - 1;
        if (value > chapter[1])
          return { field: 'ayah', error: 'This ayah does not exist in the selected surah' };
        if (value < range.start || value > range.end)
          return { field: 'ayah', error: 'This ayah is outside the current Wird' };
        return { value };
      },
      bounds,
      rangeUnits: unit => (ranges(unit) || []).flatMap(([first, last], index) => {
        const start = Math.max(first, range.start);
        const end = Math.min(last, range.end);
        return start <= end ? [{ start, end, number: index + 1 }] : [];
      }),
      verseText: index => corpus.verses[index],
      verseNumber: index => index - chapterAt(index).start + 1,
      crossesBoundary: (unit, from, to) => {
        const row = ranges(unit)?.find(([start, end]) => start <= from && from <= end);
        return Boolean(row && to > row[1]);
      },
      words: index => corpus.verses[index].trim().split(/\s+/u).length,
    };
  }, updateRecitationHighlight, window.MIHRAB_RECITATION_MANIFEST || 'https://github.com/Mohamed2006-Dev/mihrab-app/releases/download/recitations-opus-v1/fatiha.json');

  reader.addEventListener('mihrab:recitation-dismiss', () => { reader.setAttribute('data-reopen-audio', ''); setAudioPanel(false); });
  book.addEventListener('click', () => {
    if (!reader.hasAttribute('data-reopen-audio')) return;
    reader.removeAttribute('data-reopen-audio');
    recitation?.openSetup();
  });
  reader.addEventListener('close', () => reader.removeAttribute('data-reopen-audio'));

  function updateTranslationControls() {
    recitation?.sync();
    $('audio-toggle').hidden = !session?.range;
    const supported = session?.riwaya === 'hafs';
    $('translation-enabled').disabled = !supported;
    $('translation-enabled').checked = supported && Boolean(preferences.translationEnabled);
    $('translation-language').disabled = !supported || !preferences.translationEnabled;
    $('translation-language').value = translationLanguage();
    customSelects.get($('translation-language'))?.sync();
    const mode = $('view-mode');
    mode.disabled = !session?.range;
    mode.setAttribute('aria-pressed', String(verticalReading()));
    const label = verticalReading()
      ? ui('reader.translationPages', 'عرض الصفحات')
      : ui('reader.translationVertical', 'عرض عمودي');
    mode.title = label;
    mode.setAttribute('aria-label', label);
    reader.dataset.translationView = verticalReading() ? 'vertical' : 'pages';
    $('page-frame').checked = preferences.pageFrame !== false;
    reader.dataset.pageFrame = String($('page-frame').checked);
    $('vertical-size').value = preferences.verticalTextSize ?? 100;
    reader.style.setProperty('--reader-vertical-scale', $('vertical-size').valueAsNumber / 100);
    reader.querySelector('.quran-reader-shortcuts').setAttribute('aria-label', ui('settings.shortcuts', 'اختصارات لوحة المفاتيح'));
    reader.querySelector('[data-reader-next-key]').textContent = '←';
    reader.querySelector('[data-reader-prev-key]').textContent = '→';
  }

  async function loadTranslation() {
    const request = ++translationRequest;
    const active = session;
    if (active?.riwaya !== 'hafs' || !preferences.translationEnabled) return;
    try {
      await load(translationKey());
      if (active === session && request === translationRequest) notify();
    } catch {
      if (active === session && request === translationRequest)
        notify(ui('reader.translationLoadFailed', 'تعذر فتح ملف الترجمة المحلي.'));
    }
  }

  function translationContent(index) {
    const pack = currentTranslation();
    const ref = QuranReaderModel.reference(session.range.surahs, index);
    const row = ref && pack?.surahs[ref.surah - 1]?.[ref.ayah - 1];
    if (!row) return document.createDocumentFragment();
    const content = document.createElement('div');
    content.className = 'quran-translation-content';
    const paragraph = document.createElement('p');
    paragraph.lang = translationLanguage();
    paragraph.dir = translationLanguage() === 'ur' ? 'rtl' : 'ltr';
    paragraph.setAttribute('data-no-ui-translation', '');
    paragraph.textContent = row[0];
    content.append(paragraph);
    if (row[1]) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = ui('reader.translationNotes', 'الحواشي');
      const notes = document.createElement('p');
      notes.lang = translationLanguage();
      notes.dir = paragraph.dir;
      notes.setAttribute('data-no-ui-translation', '');
      notes.textContent = row[1];
      details.append(summary, notes);
      content.append(details);
    }
    return content;
  }

  function translationSource(pack) {
    const source = document.createElement('small');
    source.className = 'quran-translation-source';
    source.textContent = ui('reader.translationSourceLabel', 'المصدر') + ' · ';
    const link = document.createElement('a');
    link.href = pack.url;
    link.setAttribute('data-no-ui-translation', '');
    link.textContent = pack.credit + ' · QuranEnc · ' + pack.version;
    link.addEventListener('click', event => {
      event.preventDefault();
      window.mihrabApi.openExternalUrl(pack.url).catch(() => {});
    });
    source.append(link);
    return source;
  }

  function showTranslation(verse) {
    if (verticalReading() || !currentTranslation() || !verse.isConnected) return;
    clearTimeout(hideTimer);
    translationCard.replaceChildren(translationContent(Number(verse.dataset.verse)));
    translationCard.hidden = false;
    const rect = verse.getBoundingClientRect();
    const width = translationCard.offsetWidth;
    const height = translationCard.offsetHeight;
    translationCard.style.left = Math.max(8, Math.min(innerWidth - width - 8, rect.left)) + 'px';
    translationCard.style.top = Math.max(8, Math.min(innerHeight - height - 8,
      rect.bottom + height + 8 <= innerHeight ? rect.bottom + 8 : rect.top - height - 8)) + 'px';
  }

  function verticalAnchor() {
    const rows = book.querySelectorAll('.quran-translation-row');
    if (!rows.length) return session?.viewStart;
    const top = viewport.getBoundingClientRect().top + (book.querySelector('.quran-reader-vertical-header')?.offsetHeight || 0) + 6;
    let low = 0, high = rows.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (rows[mid].getBoundingClientRect().bottom <= top) low = mid + 1;
      else high = mid;
    }
    return Number(rows[low].dataset.index);
  }

  function renderVertical(anchor) {
    const { start, end, surahs } = session.range;
    const fragment = document.createDocumentFragment();
    const pack = currentTranslation();
    const header = document.createElement('header');
    header.className = 'quran-reader-vertical-header';
    const heading = document.createElement('span');
    heading.className = 'quran-reader-vertical-surah';
    heading.dir = 'auto';
    if (pack) header.append(translationSource(pack));
    header.append(heading);
    fragment.append(header);
    for (const surah of surahs) {
      const startsAtBeginning = start <= surah.start;
      if (startsAtBeginning) {
        const title = document.createElement('h3');
        title.className = 'quran-reader-surah-divider';
        title.dataset.surahTitle = String(surah.number);
        title.dir = 'rtl';
        title.lang = 'ar';
        title.setAttribute('data-no-ui-translation', '');
        title.textContent = 'سورة ' + surah.name;
        fragment.append(title);
        if (surah.number !== 9 && surah.basmala) {
          const basmala = document.createElement('p');
          basmala.className = 'quran-reader-basmala';
          basmala.dataset.basmalaSurah = surah.number;
          basmala.setAttribute('data-no-ui-translation', '');
          basmala.dir = 'rtl';
          basmala.textContent = surah.basmala;
          fragment.append(basmala);
        }
      }
      for (let index = Math.max(start, surah.start); index <= Math.min(end, surah.end); index++) {
        const row = document.createElement('article');
        row.className = 'quran-translation-row';
        row.dataset.index = String(index);
        const verse = document.createElement('button');
        verse.type = 'button';
        verse.className = 'quran-reader-verse quran-translation-verse';
        verse.dataset.verse = String(index);
        verse.dataset.surah = String(surah.number);
        verse.dir = 'rtl';
        verse.lang = 'ar';
        verse.setAttribute('data-no-ui-translation', '');
        verse.textContent = session.corpus.verses[index];
        row.append(verse);
        if (pack) row.append(translationContent(index));
        fragment.append(row);
      }
    }
    book.replaceChildren(fragment);
    updateRecitationHighlight(activeRecitation);
    const targetAnchor = anchor ?? start;
    session.viewStart = targetAnchor;
    session.viewEnd = end;
    $('previous').hidden = $('next').hidden = true;
    $('page-number').textContent = '';
    refreshSelection();
    jumpVertical(targetAnchor);
    paintedWindow = '';
    syncLegend();
    queueVerticalHighlights();
  }

  function syncVerticalHeading(number) {
    const heading = book.querySelector('.quran-reader-vertical-surah');
    const surah = session?.range?.surahs.find(row => row.number === Number(number));
    if (!heading || !surah) return;
    heading.textContent = 'سورة ' + surah.name + ' · ' + n(surah.number);
  }

  function jumpVertical(index) {
    const row = book.querySelector('.quran-translation-row[data-index="' + index + '"]');
    const sourceHeight = book.firstElementChild?.offsetHeight || 0;
    const prev = row?.previousElementSibling;
    const target = prev?.matches('[data-surah-title]')
      ? prev
      : prev?.matches('.quran-reader-basmala') && prev.previousElementSibling?.matches('[data-surah-title]')
        ? prev.previousElementSibling
        : row;
    if (target) viewport.scrollTop += target.getBoundingClientRect().top - viewport.getBoundingClientRect().top - sourceHeight;
    session.viewStart = index;
    const ref = QuranReaderModel.reference(session.range.surahs, index);
    if (ref) {
      $('surah').value = ref.surah;
      syncVerticalHeading(ref.surah);
    }
    syncSurahPicker();
  }

  async function changeTranslation(patch) {
    if (!session?.range || loading || updating) return;
    const active = session;
    const revision = ++viewChange;
    const anchor = verticalReading() ? verticalAnchor() : session.viewStart;
    closeTranslation();
    try {
      persist({ ...preferences, ...patch });
      if (patch.translationView) {
        session.viewStart = anchor ?? session.range.start;
        render(session.viewStart);
        if (!verticalReading() || !preferences.translationEnabled ||
            session.riwaya !== 'hafs' || currentTranslation()) return;
      }
      await loadTranslation();
      if (active !== session || revision !== viewChange) return;
      session.viewStart = (patch.translationView ? verticalAnchor() : anchor) ?? session.range.start;
      render(session.viewStart);
    } catch {
      notify(ui('reader.translationSaveFailed', 'تعذر حفظ إعدادات الترجمة.'));
      updateTranslationControls();
    }
  }

  $('translation-enabled').addEventListener('change', event => {
    changeTranslation({ translationEnabled: event.target.checked });
  });
  $('translation-language').addEventListener('change', event => {
    changeTranslation({ translationLanguage: event.target.value });
  });
  let zoomFrame = 0;
  $('vertical-size').addEventListener('input', event => {
    reader.style.setProperty('--reader-vertical-scale', event.target.valueAsNumber / 100);
    if (zoomFrame) cancelAnimationFrame(zoomFrame);
    zoomFrame = requestAnimationFrame(() => {
      zoomFrame = 0;
      if (reader.open && verticalReading()) applyHighlights();
    });
  });
  $('vertical-size').addEventListener('change', event => {
    persist({ ...preferences, verticalTextSize: event.target.valueAsNumber });
  });
  $('view-mode').addEventListener('click', () => {
    changeTranslation({ translationView: verticalReading() ? 'pages' : 'vertical' });
  });
  window.addEventListener('mihrab:interface-language-changed', () => {
    const dir = document.documentElement.dir || 'rtl';
    confirmation.dir = dir;
    indexSheet.dir = dir;
    if (!reader.open) return;
    closeTranslation();
    updateTranslationControls();
    if (verticalReading()) {
      syncVerticalHeading($('surah').value);
    } else {
      book.querySelectorAll('.quran-reader-page-heading').forEach(updatePageHeading);
    }
  });
  viewport.addEventListener('scroll', () => {
    queueVerticalHighlights();
    if (!verticalReading() || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (!verticalReading()) return;
      const topIndex = verticalAnchor();
      if (topIndex != null) {
        if (session.viewStart != null && Math.abs(topIndex - session.viewStart) >= 1) session.moved = true;
        session.viewStart = topIndex;
      }
      const ref = QuranReaderModel.reference(session.range.surahs, topIndex);
      if (ref && $('surah').value !== String(ref.surah)) {
        $('surah').value = ref.surah;
        syncVerticalHeading(ref.surah);
        syncSurahPicker();
      }
    });
  }, { passive: true });

  function scheduleTranslationClose() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(closeTranslation, 180);
  }
  book.addEventListener('pointerover', event => {
    const verse = event.target.closest('[data-verse]');
    if (event.pointerType === 'mouse' && verse) showTranslation(verse);
  });
  book.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse' && event.target.closest('[data-verse]')) scheduleTranslationClose();
  });
  translationCard.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  translationCard.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse') scheduleTranslationClose();
  });
  function cancelHold() {
    if (hold) clearTimeout(hold.timer);
    hold = null;
  }
  book.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !event.isPrimary || verticalReading() || !currentTranslation()) return;
    const verse = event.target.closest('[data-verse]');
    if (!verse) return;
    cancelHold();
    suppressClick = null;
    hold = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: setTimeout(() => {
      if (!verse.isConnected) return;
      suppressClick = { verse, until: performance.now() + 1200 };
      showTranslation(verse);
    }, 520) };
  });
  reader.addEventListener('pointermove', event => {
    if (hold?.id === event.pointerId && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10)
      cancelHold();
  });
  for (const type of ['pointerup', 'pointercancel']) reader.addEventListener(type, cancelHold);
  book.addEventListener('contextmenu', event => {
    if (hold || suppressClick?.until > performance.now()) event.preventDefault();
  });
  reader.addEventListener('pointerdown', event => {
    if (!translationCard.contains(event.target)) closeTranslation();
  }, true);

  // Fragments on different lines are parts of the same selectable ayah.
  function markAyahInteraction(attribute, from, to) {
    const previous = from?.closest?.('[data-verse]')?.dataset.verse;
    const current = to?.closest?.('[data-verse]')?.dataset.verse;
    if (previous === current) return;
    for (const part of book.querySelectorAll('[' + attribute + ']')) part.removeAttribute(attribute);
    if (current === undefined) return;
    for (const part of book.querySelectorAll('[data-verse="' + current + '"]')) part.setAttribute(attribute, '');
  }
  book.addEventListener('pointerover', event => {
    if (event.pointerType === 'mouse') markAyahInteraction('data-verse-hover', event.relatedTarget, event.target);
  });
  book.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse') markAyahInteraction('data-verse-hover', event.target, event.relatedTarget);
  });
  book.addEventListener('focusin', event => {
    markAyahInteraction('data-verse-focus', event.relatedTarget, event.target);
  });
  book.addEventListener('focusout', event => {
    markAyahInteraction('data-verse-focus', event.target, event.relatedTarget);
  });

  document.querySelectorAll('[data-open-quran-reader]').forEach(button => {
    button.addEventListener('click', () => start(button.dataset.openQuranReader, button));
  });
  book.addEventListener('click', event => {
    const verse = event.target.closest('[data-verse]');
    if (!verse || loading || updating) return;
    if (suppressClick?.verse === verse && performance.now() < suppressClick.until) {
      suppressClick = null;
      return;
    }
    session.selected = Number(verse.dataset.verse);
    if (session.selected === session.saved) session.drafts.delete(session.riwaya);
    else session.drafts.set(session.riwaya, currentMark(session.selected));
    $('surah').value = verse.dataset.surah;
    refreshSelection();
    showAnnotation(verse, event);
  });
  annotation.addEventListener('click', async (event) => {
    if (event.target.closest('#quran-reader-annotation-play')) {
      if (session?.selected != null && typeof recitation?.playSingleAyah === 'function') {
        const targetIndex = session.selected;
        closeAnnotation();
        session.selected = null;
        refreshSelection();
        recitation.playSingleAyah(targetIndex);
      }
      return;
    }
    if (!event.target.closest('#quran-reader-annotation-save')) return;
    if (updating || !session?.riwaya || session.selected == null) return;
    const removing = session.saved !== null && session.selected === session.saved;
    updating = true;
    try {
      if (removing) {
        await removeMark();
      } else {
        await saveMark(session.riwaya, currentMark(session.selected));
        session.saved = session.selected;
        session.selected = null;
        session.drafts.delete(session.riwaya);
      }
      closeAnnotation();
      refreshSelection();
    } catch {
      notify(removing ? 'تعذر إزالة نقطة الحفظ على هذا الجهاز.' : 'تعذر حفظ الموضع على هذا الجهاز.');
    } finally {
      updating = false;
    }
  });
  reader.addEventListener('pointerdown', event => {
    if (!event.target.closest('[data-verse], #quran-reader-annotation')) {
      closeAnnotation();
      if (session && session.selected != null) {
        session.selected = null;
        refreshSelection();
      }
    }
    const settings = $('settings');
    if (!settings.contains(event.target)) settings.open = false;
  });
  book.addEventListener('keydown', event => {
    if (event.repeat || ![' ', 'Enter'].includes(event.key) || !event.target.matches('[data-verse]')) return;
    event.preventDefault();
    event.target.click();
  });
  if (typeof bindReadingSwipe === 'function') bindReadingSwipe(book, turn);
  $('previous').addEventListener('click', () => turn(-1));
  $('next').addEventListener('click', () => turn(1));
  function syncSurahPicker() {
    const surah = $('surah').selectedOptions[0];
    $('current-surah').textContent = surah?.textContent || ui('reader.surah', 'السورة');
  }

  const indexSheet = $('index-sheet');
  const indexQuery = $('index-query');
  const indexResults = $('index-results');
  let indexMode = 'surah';
  let resultLimit = 40;

  function searchText(value) {
    return String(value).normalize('NFKC')
      .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => String(digit.charCodeAt(0) & 15))
      .replace(/\u0670/g, 'ا')
      .replace(/[\u0610-\u061a\u0640\u064b-\u065f\u06d6-\u06ed]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').trim().toLowerCase();
  }

  function renderReaderIndex() {
    if (!session?.range) return;
    const { range, corpus } = session;
    const query = searchText(indexQuery.value);
    const rows = document.createDocumentFragment();
    let count = 0;
    let more = false;
    function add(title, details, target, active = false) {
      if (indexMode === 'ayah' && count === resultLimit) { more = true; return; }
      count++;
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('strong');
      const info = document.createElement('small');
      name.textContent = title;
      info.textContent = details;
      button.append(name, info);
      if (active) button.setAttribute('aria-current', 'true');
      button.addEventListener('click', () => { indexSheet.close(); goToVerse(target); });
      rows.append(button);
    }
    if (indexMode === 'surah') {
      for (const surah of range.surahs) {
        const title = readerSurahName(surah);
        if (query && ![title, surah.name, String(surah.number)].some(name => searchText(name).includes(query))) continue;
        const target = Math.max(surah.start, range.start);
        const page = pageAt(target);
        if (!page) continue;
        add(title, ui('reader.indexDetails', 'السورة {surah} · الصفحة {page}', {
          surah: interfaceNumber(surah.number), page: interfaceNumber(page.number),
        }), target, String(surah.number) === $('surah').value);
      }
    } else if (query) {
      const reference = /^(?:(\d+)\s*:\s*)?(\d+)$/.exec(query);
      for (const surah of range.surahs) {
        if (reference && surah.number !== Number(reference[1] || $('surah').value)) continue;
        for (let i = Math.max(range.start, surah.start); i <= Math.min(range.end, surah.end); i++) {
          const verse = corpus.verses[i];
          if (reference ? i - surah.start + 1 !== Number(reference[2]) : !searchText(verse).includes(query) && !searchText(verse.replace(/\u0670/g, '')).includes(query)) continue;
          add(verse, refText(i), i);
          if (more) break;
        }
        if (more) break;
      }
    }
    if (more) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = ui('reader.moreSearchResults', 'عرض مزيد من النتائج');
      button.addEventListener('click', () => {
        resultLimit += 40;
        renderReaderIndex();
        indexResults.children[count]?.focus();
      });
      rows.append(button);
    } else if (query && count === 0) {
      const empty = document.createElement('p');
      empty.setAttribute('role', 'status');
      empty.textContent = ui('reader.noSearchResults', 'لا توجد نتائج في هذا الورد.');
      rows.append(empty);
    }
    indexResults.replaceChildren(rows);
  }

  function openReaderIndex(mode) {
    if (!session?.range || loading || indexSheet.open) return;
    indexMode = mode;
    resultLimit = 40;
    $('index-title').textContent = mode === 'surah' ? ui('reader.surahIndex', 'سور الورد') : ui('reader.findVerse', 'البحث عن آية');
    indexQuery.placeholder = mode === 'surah' ? ui('reader.searchSurah', 'اسم السورة أو رقمها') : ui('reader.searchAyah', 'كلمات من الآية أو رقمها (مثل 2:255)');
    indexQuery.value = '';
    indexSheet.dir = document.documentElement.dir || 'rtl';
    renderReaderIndex();
    const palette = getComputedStyle(reader);
    for (const name of ['paper','ink','muted','line','accent']) indexSheet.style.setProperty('--reader-' + name, palette.getPropertyValue('--reader-' + name));
    indexSheet.showModal();
    indexResults.scrollTop = 0;
  }

  $('surah-picker').addEventListener('click', () => openReaderIndex('surah'));
  $('find-verse').addEventListener('click', () => openReaderIndex('ayah'));
  indexQuery.addEventListener('input', () => {
    resultLimit = 40;
    renderReaderIndex();
    indexResults.scrollTop = 0;
  });
  indexSheet.addEventListener('click', event => { if (event.target === indexSheet) indexSheet.close(); });
  $('theme-toggle').addEventListener('click', () => {
    const theme = $('theme');
    theme.value = theme.value === 'night' ? 'paper' : 'night';
    customSelects.get(theme)?.sync();
    theme.dispatchEvent(new Event('change', { bubbles: true }));
  });
  function setAudioPanel(open) {
    reader.toggleAttribute('data-audio-panel', open);
    $('audio-toggle').setAttribute('aria-expanded', String(open));
    if (open) recitation?.openSetup();
    recitation?.sync();
  }
  $('audio-toggle').addEventListener('click', () => setAudioPanel(!reader.hasAttribute('data-audio-panel')));
  $('quick-save').addEventListener('click', goToSavedBookmark);
  $('surah').addEventListener('change', event => {
    const surah = session.range.surahs.find(row => row.number === Number(event.target.value));
    if (surah) goToVerse(Math.max(surah.start, session.range.start));
  });
  $('riwaya').addEventListener('change', async event => {
    if (!session?.assignment || loading) return;
    const edition = event.target.value;
    if (edition === session.riwaya) return;
    try { await setEdition(edition); }
    catch (error) {
      if (!session) return;
      $('riwaya').value = session.riwaya;
      customSelects.get($('riwaya'))?.sync();
      notify(error.message);
    }
  });
  $('page-frame').addEventListener('change', event => {
    const enabled = event.target.checked;
    persist({ ...preferences, pageFrame: enabled });
    reader.dataset.pageFrame = String(enabled);
    if (!session?.range || verticalReading()) return;
    session.pageSizes.clear();
    session.paperCache?.clear();
    session.meanTypeSize = null;
    render();
    warmWindow(session.visiblePages[0]);
  });
  $('theme').addEventListener('change', event => {
    const theme = event.target.value;
    reader.dataset.paper = confirmation.dataset.paper = theme;
    $('theme-toggle').setAttribute('aria-pressed', String(theme === 'night'));
    updateTajweedPalette();
    if (session?.range) { syncLegend(); applyHighlights(); }
    try { persist({ ...preferences, theme }); } catch { notify('تعذر حفظ مظهر المصحف.'); }
  });
  $('tajweed').addEventListener('change', async event => {
    const active = session;
    const tajweed = event.target.checked;
    try {
      if (tajweed) await load('tajweed');
      if (active !== session || active.riwaya !== 'hafs' || event.target.checked !== tajweed) return;
      persist({ ...preferences, tajweed });
      syncLegend();
      if (session.viewStart != null) applyHighlights();
      notify();
    } catch {
      if (active !== session) return;
      event.target.checked = Boolean(preferences.tajweed);
      notify('تعذر تغيير إعداد التلوين.');
    }
  });
  let resizeTimer, resizeIdle, resizePending = false;
  let resizeFit;
  const reflow = async () => {
    if (!reader.open || !session?.range || loading || session.viewStart == null || verticalReading()) {
      resizePending = false;
      return;
    }
    const size = [book.clientWidth, book.clientHeight, pageCount()].join(':');
    if (size === measuredSize) { resizePending = false; return; }
    session.pageSizes.clear();
    session.meanTypeSize = null;
    const anchor = session.selected != null && session.selected >= session.viewStart && session.selected <= session.viewEnd
      ? session.selected : session.viewStart;
    const active = session;
    const generation = windowGeneration;
    const current = active.visiblePages?.[0] ?? pageAt(active.viewStart);
    const first = anchor > visiblePages(current).at(-1).end ? pageAt(anchor) : current;
    for (const page of visiblePages(first)) {
      if (active.corpus.layout?.[page.number - 1]) continue;
      const steps = resizeFit = fitPageSteps(page);
      let step;
      do {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (generation !== windowGeneration || active !== session || !reader.open) {
          steps.return();
          return;
        }
        step = steps.next();
      } while (!step.done);
      active.pageSizes.set(page, step.value);
    }
    resizeFit = null;
    resizePending = false;
    measuredSize = size;
    active.viewStart = first.start;
    render(anchor, first);
    warmWindow(first);
  };
  function debounceReflow() {
    if (!reader.open || !session?.range || verticalReading()) return;
    if (!resizePending && [book.clientWidth, book.clientHeight, pageCount()].join(':') === measuredSize) return;
    resizePending = true;
    useWordEstimate = true;
    ++windowGeneration;
    resizeFit?.return();
    resizeFit = null;
    clearTimeout(windowTimer);
    if (windowIdle !== undefined) window.cancelIdleCallback?.(windowIdle);
    clearTimeout(resizeTimer);
    if (resizeIdle !== undefined) window.cancelIdleCallback?.(resizeIdle);
    resizeTimer = setTimeout(() => {
      if (window.requestIdleCallback) resizeIdle = requestIdleCallback(reflow);
      else reflow();
    }, 400);
  }
  const observer = new ResizeObserver(debounceReflow);
  observer.observe(book);
  new ResizeObserver(() => {
    if (reader.open && verticalReading() && !$('legend').hidden) applyHighlights();
  }).observe(viewport);
  layout.addEventListener('change', debounceReflow);
  window.addEventListener('resize', debounceReflow);
  // Shortcut labels name what the key will do now (fill / restore, hide / show …).
  const shortcutNodes = reader.querySelectorAll('.quran-reader-shortcuts li');
  function syncShortcutLabels() {
    if (!shortcutNodes.length) return;
    const t = (key, fallback) => window.mihrabLocale?.has(key) ? window.mihrabLocale.t(key) : fallback;
    const label = (letter, text) => {
      for (const item of shortcutNodes) {
        if (item.querySelector('kbd')?.textContent === letter) {
          const span = item.querySelector('span');
          if (span && span.textContent !== text) span.textContent = text;
        }
      }
    };
    const focus = reader.dataset.readerFocus;
    label('G', focus === 'full' ? t('reader.focusFullExit', 'تصغير النافذة') : t('reader.focusFull', 'ملء النافذة'));
    label('M', focus === 'margins' ? t('reader.focusMarginsExit', 'إظهار القوائم الجانبية') : t('reader.focusMargins', 'إخفاء القوائم الجانبية'));
    label('F', $('page-frame').checked ? t('reader.pageFrameHide', 'إخفاء إطار المصحف') : t('reader.pageFrameShow', 'إظهار إطار المصحف'));
    label('T', $('tajweed').checked ? t('reader.tajweedOff', 'إخفاء تلوين التجويد') : t('reader.tajweedOn', 'تلوين أحكام التجويد'));
    label('S', $('settings').open ? t('reader.settingsClose', 'إغلاق الإعدادات') : t('reader.settings', 'إعدادات المصحف'));
    const editorOpen = Boolean(reader.querySelector('.recitation-editor[open]'));
    label('E', editorOpen ? t('reader.editorClose', 'إغلاق المحرر') : t('reader.editorOpen', 'فتح المحرر'));
    const editorKey = reader.querySelector('.quran-shortcut-editor');
    if (editorKey) editorKey.hidden = session?.kind !== 'hifz' || !reader.querySelector('.recitation-pilot [data-terminal]');
  }
  for (const id of ['page-frame', 'tajweed']) $(id).addEventListener('change', () => queueMicrotask(syncShortcutLabels));
  $('settings').addEventListener('toggle', syncShortcutLabels);
  document.addEventListener('recitation-editor-state', () => setTimeout(syncShortcutLabels));
  reader.addEventListener('focusin', () => syncShortcutLabels());
  function toggleReaderFocus(mode) {
    if (reader.dataset.readerFocus === mode) {
      delete reader.dataset.readerFocus;
    } else {
      $('settings').open = false;
      closeAnnotation();
      reader.dataset.readerFocus = mode;
      book.focus({ preventScroll: true });
    }
    if (verticalReading() && !$('legend').hidden) {
      clearHighlights();
      paintedWindow = '';
      queueVerticalHighlights();
    }
    syncShortcutLabels();
  }

  confirmation.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && !updating) confirmation.close();
  });
  confirmation.addEventListener('cancel', event => {
    event.preventDefault();
    if (!updating) confirmation.close();
  });

  reader.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (confirmation.open) {
        if (!updating) confirmation.close();
        return;
      }
      if (indexSheet.open) {
        indexSheet.close();
        return;
      }
      const subDialog = reader.querySelector('dialog[open]');
      if (subDialog) {
        subDialog.close();
        return;
      }
      if ($('settings').open) {
        $('settings').open = false;
        return;
      }
      if (!annotation.hidden) {
        closeAnnotation();
        return;
      }
      if (reader.dataset.readerFocus) {
        toggleReaderFocus(reader.dataset.readerFocus);
        return;
      }
      leave();
      return;
    }
    if (confirmation.open || event.ctrlKey || event.metaKey || event.isComposing ||
        event.target.closest('input, select, textarea, [contenteditable="true"]')) return;
    // While the editor / Nabra chat is open no reader shortcut runs: focus can leave the text field for a moment
    // (after sending, while a reply streams) and a typed M or G must never hide the conversation.
    if (reader.querySelector('.recitation-editor[open], .recitation-help[open]')) return;
    if (verticalReading() && ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(event.code)) return;
    if (event.altKey && (event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.code))) return;
    const actions = {
      ArrowLeft: () => turn(1), PageDown: () => turn(1),
      ArrowRight: () => turn(-1), PageUp: () => turn(-1),
      KeyS: () => { $('settings').open = !$('settings').open; },
      KeyM: () => toggleReaderFocus('margins'),
      KeyG: () => toggleReaderFocus('full'),
      KeyV: () => $('view-mode').click(),
      KeyF: () => { if (!verticalReading()) $('page-frame').click(); },
      KeyT: () => { if (!$('tajweed').disabled) $('tajweed').click(); },
      KeyE: () => { if (session?.kind !== 'hifz') return; reader.querySelector('.recitation-pilot')?.dispatchEvent(new Event('recitation-toggle-editor')); setTimeout(syncShortcutLabels); },
    };
    const action = actions[event.code];
    if (!action) return;
    event.preventDefault();
    if (!event.repeat) action();
  });
  $('exit').addEventListener('click', leave);
  reader.addEventListener('cancel', event => {
    event.preventDefault();
    if (confirmation.open) {
      if (!updating) confirmation.close();
      return;
    }
    if (reader.dataset.readerFocus) toggleReaderFocus(reader.dataset.readerFocus);
    else leave();
  });
  $('stay').addEventListener('click', () => confirmation.close());
  $('discard').addEventListener('click', () => {
    if (!updating) { confirmation.close(); reader.close(); }
  });
  $('save')?.addEventListener('click', saveAndLeave);
  confirmation.addEventListener('close', () => { $('exit-error').textContent = ''; });
  reader.addEventListener('close', () => {
    if (confirmation.open) confirmation.close();
    if (indexSheet.open) indexSheet.close();
    clearTurnSnapshot();
    reader.dataset.tajweedActive = 'false';
    syncTajweedRootVars();
    recitation?.stop();
    delete reader.dataset.readerFocus;
    if (typeof syncInterfaceZoom === 'function') syncInterfaceZoom();
    clearHighlights();
    closeTranslation();
    cancelHold();
    suppressClick = null;
    const opener = session?.opener;
    resizeFit?.return();
    resizeFit = null;
    clearTimeout(windowTimer);
    if (windowIdle !== undefined) window.cancelIdleCallback?.(windowIdle);
    clearTimeout(resizeTimer);
    if (resizeIdle !== undefined) window.cancelIdleCallback?.(resizeIdle);
    resizePending = false;
    clearTimeout(expiryTimer);
    session = null;
    useWordEstimate = false;
    measuredSize = '';
    $('legend').hidden = true;
    closeAnnotation();
    book.replaceChildren();
    opener?.focus();
  });
  for (const link of document.querySelectorAll('[data-quran-translation-source]')) {
    link.addEventListener('click', event => {
      event.preventDefault();
      window.mihrabApi.openExternalUrl(link.href).catch(() => {});
    });
  }
})();

