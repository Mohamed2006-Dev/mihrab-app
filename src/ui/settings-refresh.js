'use strict';
// Settings layout refresh (shared by desktop and phone): regroups flat accessibility controls into rows and
// folds long explanatory notes in the updates panel. Only moves existing nodes; behaviour stays in the owning scripts.
(() => {
  const say = (key, ar, en) => {
    const locale = window.mihrabLocale;
    if (locale?.has?.(key)) return locale.t(key);
    return (document.documentElement.lang || 'ar').startsWith('ar') ? ar : en;
  };
  const icon = body => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  const a11yIcons = {
    zoom: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M8 11h6M11 8v6"/>'),
    readingSize: icon('<path d="M4 7V5h10v2M9 5v14m-2 0h4M14 12v-1h6v1m-3-1v8m-1.5 0h3"/>'),
    contrast: icon('<circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16z" fill="currentColor"/>'),
    clearFont: icon('<path d="M5 19 10.5 5h1L17 19M7.5 14h7"/>'),
    reduceMotion: icon('<path d="M4 12h3l2-5 4 10 2-5h5"/>'),
  };

  // Accessibility: [label, control, hint] siblings -> one .a11y-row each; switches get an icon; reset goes last.
  function regroupA11y(box) {
    if (box.dataset.regrouped) return;
    box.dataset.regrouped = '';
    const nodes = [...box.children];
    const rows = [];
    let row = null;
    for (const node of nodes) {
      const isLabel = node.tagName === 'LABEL' && !node.classList.contains('settings-switch');
      if (isLabel || node.classList.contains('settings-switch') || node.matches('button.btn')) row = null;
      if (node.matches('button.btn')) { node.classList.add('a11y-reset'); rows.push(node); continue; }
      if (!row) { row = document.createElement('div'); row.className = 'a11y-row'; rows.push(row); }
      row.append(node);
      if (node.classList.contains('settings-switch')) row.classList.add('a11y-row-switch');
    }
    for (const r of rows) {
      if (!r.classList.contains('a11y-row')) continue;
      const key = r.querySelector('[data-a11y-key],[data-a11y-output]');
      const name = key?.dataset.a11yKey || key?.dataset.a11yOutput;
      const head = document.createElement('div'); head.className = 'a11y-row-head';
      const glyph = document.createElement('span'); glyph.className = 'a11y-row-icon'; glyph.innerHTML = a11yIcons[name] || '';
      const text = document.createElement('div'); text.className = 'a11y-row-text';
      const label = r.querySelector(':scope > label:not(.settings-switch)') || r.querySelector('.settings-switch > span');
      const hint = r.querySelector(':scope > small');
      if (label) { if (label.tagName === 'SPAN') label.classList.add('a11y-switch-name'); text.append(label); }
      if (hint) text.append(hint);
      head.append(glyph, text);
      const control = document.createElement('div'); control.className = 'a11y-row-control';
      control.append(...[...r.childNodes].filter(n => n.nodeType === 1));
      r.dataset.a11yRow = name || '';
      r.append(head, control);
    }
    box.replaceChildren(...rows);
    // A switch row keeps its <label> wrapper around the input so clicking the row still toggles it.
    for (const r of box.querySelectorAll('.a11y-row-switch')) {
      const wrapper = r.querySelector('.settings-switch');
      const head = r.querySelector('.a11y-row-head');
      if (wrapper && head) wrapper.prepend(head);
    }
  }

  // Updates: fold the two long notes into one disclosure.
  function foldUpdateNotes() {
    const panel = document.getElementById('data-settings-section-panel-updates');
    const card = panel?.querySelector('.card-panel');
    if (!card || card.dataset.folded) return;
    card.dataset.folded = '';
    card.classList.add('updates-card');
    const notes = [...card.querySelectorAll(':scope > p.resource-note')];
    if (notes.length) {
      const details = document.createElement('details'); details.className = 'updates-notes';
      const summary = document.createElement('summary');
      summary.dataset.say = 'settings.updates.notes';
      summary.textContent = say('settings.updates.notes', 'عن النسخ التجريبية والخصوصية', 'About pre-releases and privacy');
      notes[0].before(details); details.append(summary, ...notes);
    }
    const version = document.getElementById('update-current-version')?.closest('p');
    version?.classList.add('updates-version');
  }

  function refreshText() {
    for (const node of document.querySelectorAll('[data-say="settings.updates.notes"]'))
      node.textContent = say('settings.updates.notes', 'عن النسخ التجريبية والخصوصية', 'About pre-releases and privacy');
  }

  function run() {
    document.querySelectorAll('.a11y-controls').forEach(regroupA11y);
    foldUpdateNotes();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
  document.addEventListener('mihrab:interface-language-changed', refreshText);
  window.addEventListener('mihrab:interface-language-changed', refreshText);
})();
