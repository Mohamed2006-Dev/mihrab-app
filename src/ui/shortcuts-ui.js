'use strict';

const desktopShortcuts = [
  ['settings', 'فتح أو إغلاق الإعدادات', 'Escape', () => {
    if (document.getElementById('tab-settings').classList.contains('active')) return navigateShortcutHistory(-1);
    activateTabById('tab-settings');
  }],
  ['back', 'الرجوع للصفحة السابقة', 'Alt+ArrowLeft', () => navigateShortcutHistory(-1)],
  ['forward', 'الانتقال للصفحة التالية', 'Alt+ArrowRight', () => navigateShortcutHistory(1)],
  ['prayers', 'مواقيت الصلاة', 'Alt+1', () => activateTabById('tab-prayers')],
  ['hadith', 'الأحاديث', 'Alt+2', () => activateTabById('tab-hadith')],
  ['quran', 'ورد القرآن', 'Alt+3', () => activateTabById('tab-quran')],
  ['lessons', 'الدروس والقنوات', 'Alt+4', () => activateTabById('tab-youtube')],
  ['adhkar', 'الأذكار', 'Alt+5', () => activateTabById('tab-adhkar')],
  ['sidebar', 'إظهار أو إخفاء القائمة الجانبية', 'B', () => {
    document.getElementById('btn-navigation-mode').click();
  }],
  ['refresh', 'تحديث خلاصات الدروس', 'Alt+R', () => {
    activateTabById('tab-youtube');
    if (document.getElementById('tab-youtube').classList.contains('active')) document.getElementById('btn-refresh-yt').click();
  }],
];
const shortcutGroups = [
  ['general', 'عام', 'General', ['settings', 'back', 'forward', 'sidebar']],
  ['pages', 'الصفحات', 'Pages', ['prayers', 'hadith', 'quran', 'lessons', 'adhkar']],
  ['tools', 'أدوات', 'Tools', ['refresh']],
];
const shortcutKeyNames = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Control: 'Ctrl' };
function shortcutText(key, ar, en) {
  const locale = window.mihrabLocale;
  if (locale?.has?.(key)) return locale.t(key);
  return (document.documentElement.lang || 'ar').startsWith('ar') ? ar : en;
}
// Draw a chord such as "Alt+ArrowLeft" as separate key caps.
function fillShortcutKeys(node, chord) {
  node.replaceChildren();
  chord.split('+').forEach((key, index) => {
    if (index) { const plus = document.createElement('span'); plus.className = 'shortcut-plus'; plus.textContent = '+'; node.append(plus); }
    const cap = document.createElement('kbd'); cap.textContent = shortcutKeyNames[key] || key; node.append(cap);
  });
}
const shortcutStorageKey = 'mihrab.shortcuts';
const shortcutHistory = [];
let shortcutHistoryIndex = -1;
let shortcutHistoryTarget = null;
let shortcutBindings = {};

function recordShortcutTab(tab) {
  if (shortcutHistoryTarget !== null && shortcutHistory[shortcutHistoryTarget] === tab) {
    shortcutHistoryIndex = shortcutHistoryTarget;
    shortcutHistoryTarget = null;
    return;
  }
  if (shortcutHistory[shortcutHistoryIndex] === tab) return;
  shortcutHistory.splice(shortcutHistoryIndex + 1);
  shortcutHistory.push(tab);
  shortcutHistoryIndex = shortcutHistory.length - 1;
}

function navigateShortcutHistory(direction) {
  const index = shortcutHistoryIndex + direction;
  if (!shortcutHistory[index]) return;
  shortcutHistoryTarget = index;
  activateTabById(shortcutHistory[index]);
  shortcutHistoryTarget = null;
}

const shortcutModifiers = { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Meta' };
const shortcutEditor = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';

function shortcutChord(event) {
  if (event.isComposing || ['Dead', 'Process'].includes(event.key)) return null;
  const { code } = event;
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3) :
    /^Digit[0-9]$/.test(code) ? code.slice(5) :
    code && code !== 'Unidentified' ? code : event.key;
  if (!key || key === 'Unidentified') return null;
  const modifiers = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt',
    event.shiftKey && 'Shift', event.metaKey && 'Meta'].filter(Boolean);
  if (key.startsWith('Arrow') && !modifiers.length) return null;
  return [...modifiers, key].join('+');
}

function bindDesktopShortcuts() {
  const panel = document.getElementById('data-settings-section-panel-shortcuts');
  const host = document.getElementById('shortcut-rows');
  try { shortcutBindings = JSON.parse(localStorage.getItem(shortcutStorageKey) || '{}') || {}; }
  catch { shortcutBindings = {}; }
  let editing = null;
  let standaloneModifier = null;
  const binding = ([id, , fallback]) => (shortcutBindings[id] || fallback).replace(/(^|\+) $/, '$1Space');
  function updateButtons() {
    for (const action of desktopShortcuts) {
      const button = host.querySelector('[data-shortcut-action="' + action[0] + '"]');
      if (!button) continue;
      const listening = action[0] === editing;
      button.dir = listening ? 'auto' : 'ltr';
      if (listening) button.textContent = window.mihrabLocale.localize('استماع…');
      else fillShortcutKeys(button, binding(action));
      button.setAttribute('aria-label', window.mihrabLocale.localize(action[1]) + ' — ' + (listening ? button.textContent : binding(action)));
      button.setAttribute('aria-pressed', String(listening));
    }
  }
  function render() {
    host.replaceChildren();
    host.classList.add('shortcut-groups');
    const groupHosts = {};
    for (const [key, ar, en, ids] of shortcutGroups) {
      const section = document.createElement('section');
      section.className = 'shortcut-group';
      const heading = document.createElement('h4');
      heading.dataset.shortcutGroup = key;
      heading.textContent = shortcutText('settings.shortcuts.group.' + key, ar, en);
      section.append(heading);
      host.append(section);
      for (const id of ids) groupHosts[id] = section;
    }
    for (const action of desktopShortcuts) {
      const row = document.createElement('div');
      row.className = 'directory-row shortcut-row';
      const label = document.createElement('span');
      label.textContent = action[1];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary shortcut-keys';
      button.dir = 'ltr';
      button.dataset.shortcutAction = action[0];
      button.setAttribute('aria-label', action[1] + ' — ' + binding(action));
      fillShortcutKeys(button, binding(action));
      button.addEventListener('click', () => {
        editing = editing === action[0] ? null : action[0];
        standaloneModifier = null;
        updateButtons();
      });
      row.append(label, button);
      (groupHosts[action[0]] || host).append(row);
    }
    const fixed = panel.querySelector(':scope .shortcut-settings > .directory-row');
    const tools = host.querySelector('.shortcut-group:last-child');
    if (fixed && tools) {
      fixed.classList.add('shortcut-row', 'shortcut-fixed');
      const cap = fixed.querySelector('kbd');
      if (cap && !cap.classList.contains('shortcut-keys')) {
        const keys = document.createElement('span'); keys.className = 'shortcut-keys'; keys.dir = 'ltr';
        fillShortcutKeys(keys, 'Ctrl+Shift+Space'); cap.replaceWith(keys);
      }
      tools.append(fixed);
    }
    updateButtons();
  }
  function relabelGroups() {
    for (const [key, ar, en] of shortcutGroups) {
      const node = host.querySelector('[data-shortcut-group="' + key + '"]');
      if (node) node.textContent = shortcutText('settings.shortcuts.group.' + key, ar, en);
    }
  }
  window.addEventListener('mihrab:interface-language-changed', relabelGroups);
  window.addEventListener('mihrab:interface-language-changed', updateButtons);
  window.mihrabLocale.ready.then(updateButtons);
  recordShortcutTab(document.querySelector('.tab-section.active')?.id || 'tab-prayers');
  render();
  document.getElementById('shortcut-reset').addEventListener('click', () => {
    shortcutBindings = {};
    localStorage.removeItem(shortcutStorageKey);
    showSuccessFeedback('تمت استعادة الاختصارات الأصلية.');
    editing = null;
    render();
  });
  function cancelEditing() {
    editing = null;
    standaloneModifier = null;
    updateButtons();
  }
  const observer = new MutationObserver(() => {
    if (panel.hidden || !panel.closest('.tab-section').classList.contains('active')) cancelEditing();
  });
  observer.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  observer.observe(panel.closest('.tab-section'), { attributes: true, attributeFilter: ['class'] });
  function handleShortcut(event, chord) {
    if (!chord || event.defaultPrevented || event.isComposing ||
        event.target.closest?.(shortcutEditor) || document.activeElement?.closest?.(shortcutEditor) ||
        document.querySelector('dialog[open]:not(#desktop-settings-window), .modal-overlay.open')) return;
    if (editing && !panel.hidden && panel.closest('.tab-section').classList.contains('active')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (chord === 'Ctrl+Shift+Space' || desktopShortcuts.some(action => action[0] !== editing && binding(action) === chord)) {
        showSuccessFeedback('هذا الاختصار مستخدم بالفعل.');
        return;
      }
      shortcutBindings[editing] = chord;
      localStorage.setItem(shortcutStorageKey, JSON.stringify(shortcutBindings));
      cancelEditing();
      return;
    }
    if (document.querySelector('#desktop-settings-window[open]')) {
      const settingsAction = desktopShortcuts.find(item => item[0] === 'settings');
      if (settingsAction && binding(settingsAction) === chord) {
        event.preventDefault();
        settingsAction[3]();
      }
      return;
    }
    const action = desktopShortcuts.find(item => binding(item) === chord);
    if (action) {
      event.preventDefault();
      action[3]();
    }
  }
  window.addEventListener('blur', cancelEditing);
  document.addEventListener('keydown', event => {
    if (event.repeat) return;
    const modifier = Object.hasOwn(shortcutModifiers, event.key) && shortcutModifiers[event.key];
    if (modifier) {
      const count = [event.ctrlKey, event.altKey, event.shiftKey, event.metaKey].filter(Boolean).length;
      standaloneModifier = count === 1 && !event.target.closest?.(shortcutEditor) ? modifier : null;
      return;
    }
    standaloneModifier = null;
    handleShortcut(event, shortcutChord(event));
  }, true);
  document.addEventListener('keyup', event => {
    if (!standaloneModifier || shortcutModifiers[event.key] !== standaloneModifier) return;
    const chord = standaloneModifier;
    standaloneModifier = null;
    handleShortcut(event, chord);
  }, true);
}
