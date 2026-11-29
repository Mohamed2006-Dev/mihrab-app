(() => {
  const languages = ['ar', 'en', 'id', 'ur', 'bn', 'fr', 'tr'];
  const rtlLanguages = new Set(['ar', 'ur']);
  const storageKey = 'mihrab.interfaceLanguage';
  const api = window.mihrabApi;
  const flagBase = new URL('./assets/language-flags/', document.currentScript.src);
  let syncLanguagePicker;
  let language = 'ar';
  let arabic = {};
  let english = {};
  const sourceCatalogs = new Map();
  const fragmentKeys = new Set();
  let messages = {};
  let exact = new Map();
  let patterns = [];
  let requests = 0;
  const protectedContent = [
    '[data-no-ui-translation]', '[translate="no"]', 'script', 'style', 'code', '.recitation-assistant-message-user',
    '#quran-reader-book', '.quran-reader-page', '.quran-reader-verse', '.quran-reader-basmala', '[data-surah-title]',
    '.recitation-guide-line', '.recitation-code pre', '.recitation-assistant-code pre',
    '.hadith-quote-box', '#popup-hadith-text', '#popup-hadith-source',
    '.quran-verse', '.quran-ayah', '.adhkar-text', '[data-ayah]', '[data-bank-value]',
    '#main-hadith-text', '#hero-hadith-preview', '#hadith-explanation',
    '#lock-hadith-text', '#adhkar-source-text', '.hadith-library-preview', '.hadith-vocabulary-item'
  ].join(',');
  const seen = new WeakMap();
  const attributes = ['aria-label', 'title', 'placeholder'];

  function t(key, values = {}) {
    return (messages[key] ?? arabic[key] ?? key).replace(
      /\{(\w+)\}/g, (token, name) => String(values[name] ?? token)
    );
  }

  function localize(value) {
    if (language === 'ar' || typeof value !== 'string') return value;
    const source = value.trim().replace(/\s+/gu, ' ');
    if (exact.has(source)) return t(exact.get(source));
    for (const [key, pattern, names] of patterns) {
      const match = pattern.exec(source);
      if (!match) continue;
      return t(key, Object.fromEntries(names.map((name, index) => {
        const part = match[index + 1];
        return [name, ['prayer', 'prayerName', 'topic', 'city', 'grade', 'unit', 'aw'].includes(name) ? localize(part) : part];
      })));
    }
    // Labels concatenated with a time, count, or device name keep their data intact.
    for (const key of fragmentKeys) {
      const translated = t(key).trim();
      for (const catalog of sourceCatalogs.values()) {
        const label = catalog[key]?.trim();
        if (!label) continue;
        if (source.startsWith(label) && /^[\s·:(),،]/u.test(source.slice(label.length)))
          return translated + source.slice(label.length);
        if (source.endsWith(label) && /[\s·:(),،]$/u.test(source.slice(0, -label.length)))
          return source.slice(0, -label.length) + translated;
      }
    }
    return value;
  }

  function setValue(node, field, value, write) {
    let fields = seen.get(node);
    const prior = fields?.get(field);
    const source = prior && prior.rendered === value ? prior.source : value;
    const marker = field === 'text' ? node.previousSibling : null;
    const key = marker?.nodeType === Node.COMMENT_NODE && marker.data.startsWith('i18n:')
      ? marker.data.slice(5) : null;
    const label = key && Object.hasOwn(arabic, key) &&
      (!prior || prior.rendered === value) ? t(key) : localize(source);
    const rendered = field === 'text' && label !== source
      ? (source.match(/^\s*/u)?.[0] ?? '') + label.trim() + (source.match(/\s*$/u)?.[0] ?? '')
      : label;
    if (!prior && rendered === value) return;
    if (!fields) seen.set(node, fields = new Map());
    fields.set(field, { source, rendered });
    if (rendered !== value) write(rendered);
  }

  function update(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement && !node.parentElement.closest(protectedContent)) {
        setValue(node, 'text', node.data, value => { node.data = value; });
      }
      return;
    }
    if (!(node instanceof Element) || node.closest(protectedContent)) return;
    for (const name of attributes) {
      if (node.hasAttribute(name)) {
        setValue(node, name, node.getAttribute(name), value => node.setAttribute(name, value));
      }
    }
    if (node.tagName !== 'TEXTAREA') for (const child of node.childNodes) update(child);
  }

  function compile() {
    exact = new Map();
    patterns = [];
    for (const [key, value] of Object.entries(arabic)) {
      for (const sourceValue of new Set([value, english[key], ...[...sourceCatalogs.values()].map(catalog => catalog[key])].filter(v => typeof v === 'string'))) {
        if (!Object.hasOwn(messages, key)) continue;
        const source = sourceValue.trim().replace(/\s+/gu, ' ');
        if (!source.includes('{')) {
          if (!exact.has(source)) exact.set(source, key);
          continue;
        }
        const tokens = source.split(/\{(\w+)\}/);
        const names = tokens.filter((_, i) => i % 2);
        if (!tokens.filter((_, i) => !(i % 2)).join('').trim()) continue;
        const regex = tokens.map((part, i) =>
          i % 2 ? '(.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        ).join('');
        patterns.push([key, new RegExp('^' + regex + '$', 'u'), names, tokens.filter((_, i) => !(i % 2)).join('').length]);
      }
    }
    patterns.sort((a, b) => b[3] - a[3]);
  }

  async function catalog(code) {
    if (api?.getInterfaceCatalog) return api.getInterfaceCatalog(code);
    const response = await fetch(new URL('./locales/' + code + '.json', location.href));
    if (!response.ok) throw new Error('Could not load interface language ' + code);
    return response.json();
  }

  async function apply(code) {
    if (!languages.includes(code)) code = 'ar';
    const request = ++requests;
    const [base, selected, englishCatalog] = await Promise.all([
      catalog('ar'), code === 'ar' ? null : catalog(code), catalog('en')
    ]);
    if (request !== requests) return false;
    language = code;
    arabic = base;
    english = englishCatalog;
    messages = selected || base;
    sourceCatalogs.set('ar', base);
    sourceCatalogs.set('en', englishCatalog);
    sourceCatalogs.set(code, messages);
    compile();
    document.documentElement.lang = code;
    document.documentElement.dir = rtlLanguages.has(code) ? 'rtl' : 'ltr';
    update(document.documentElement);
    return true;
  }


  function createLanguagePicker(select) {
    const dialog = document.getElementById('mihrab-language-dialog');
    const choices = dialog.querySelector('.language-choices');
    const trigger = document.getElementById('mihrab-language-trigger');
    const shortcut = document.getElementById('btn-floating-language');
    const flags = { ar: 'sa', en: 'us', fr: 'fr', ur: 'pk', bn: 'bd', id: 'id', tr: 'tr' };
    const options = [...select.options];
    let opener;

    function label(option, names) {
      const flag = document.createElement('img');
      flag.className = 'language-flag';
      flag.alt = '';
      flag.src = new URL(flags[option.value] + '.png', flagBase);
      const text = document.createElement('span');
      text.className = 'language-names';
      text.setAttribute('data-no-ui-translation', '');
      const localized = document.createElement('strong');
      localized.textContent = names.of(option.value);
      const native = document.createElement('small');
      native.lang = option.value;
      native.dir = 'auto';
      native.textContent = option.textContent.trim();
      text.append(localized, native);
      return [flag, text];
    }

    function sync() {
      const names = new Intl.DisplayNames([language], { type: 'language' });
      trigger.querySelector('.language-selection').replaceChildren(...label(select.selectedOptions[0], names));
      trigger.disabled = shortcut.disabled = select.disabled;
      choices.replaceChildren(...options.map(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-pressed', String(option.selected));
        button.append(...label(option, names));
        button.addEventListener('click', () => {
          dialog.close();
          if (select.value === option.value) return;
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        return button;
      }));
    }

    for (const button of [trigger, shortcut]) button.addEventListener('click', () => {
      opener = button;
      dialog.showModal();
      choices.querySelector('[aria-pressed="true"]')?.focus();
    });
    dialog.querySelector('.language-dialog-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => opener?.focus());
    return sync;
  }

  async function initialize() {
    const code = api?.getInterfaceLanguage ? await api.getInterfaceLanguage() : localStorage.getItem(storageKey);
    await apply(code);
    const select = document.getElementById('mihrab-interface-language');
    if (!select) return;
    select.value = language;
    syncLanguagePicker = createLanguagePicker(select);
    syncLanguagePicker();
    select.addEventListener('change', async () => {
      select.disabled = true;
      const previous = language;
      const code = select.value;
      try {
        if (await apply(code)) {
          if (api?.setInterfaceLanguage) await api.setInterfaceLanguage(code);
          else localStorage.setItem(storageKey, code);
          window.dispatchEvent(new Event('mihrab:interface-language-changed'));
        }
      } catch (error) {
        await apply(previous).catch(console.error);
        console.error(error);
      } finally {
        select.value = language;
        select.disabled = false;
        syncLanguagePicker();
      }
    });
  }

  api?.onSyncApplied?.(({interfaceLanguage:code}) => {
    if(!code||code===language)return;
    apply(code).then(applied=>{
      if(!applied)return;
      const select=document.getElementById('mihrab-interface-language');
      if(select)select.value=language;
      syncLanguagePicker?.();
      window.dispatchEvent(new Event('mihrab:interface-language-changed'));
    }).catch(console.error);
  });

  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) update(node);
      } else update(record.target);
    }
  }).observe(document.documentElement, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: attributes
  });
  const ready = initialize().catch(console.error);
  function fragment(value) {
    if (typeof value !== 'string') return value;
    const key = exact.get(value.trim().replace(/\s+/gu, ' '));
    if (key) fragmentKeys.add(key);
    const translated = localize(value.trim());
    return (value.match(/^\s*/u)?.[0] || '') + translated.trim() + (value.match(/\s*$/u)?.[0] || '');
  }
  window.mihrabLocale = { t, localize, fragment, ready, has: key => Object.hasOwn(arabic, key) };
})();
