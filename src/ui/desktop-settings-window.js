function initializeDesktopSettingsWindow() {
  if (document.getElementById('desktop-settings-window')) return;
  const settings = document.getElementById('tab-settings');
  const rail = settings.querySelector('.settings-segments');
  const dialog = document.createElement('dialog');
  dialog.id = 'desktop-settings-window';
  dialog.setAttribute('aria-labelledby', 'desktop-settings-title');
  const heading = document.createElement('header');
  const title = document.createElement('h2');
  title.id = 'desktop-settings-title';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'desktop-settings-close';
  close.textContent = '×';
  const sidebar = document.createElement('aside');
  const content = document.createElement('div');
  content.className = 'desktop-settings-content';
  const sectionTitle = document.createElement('h3');
  content.append(sectionTitle, ...[...settings.children].filter(node => node !== rail));
  settings.append(heading, sidebar, content);
  heading.append(title, close);
  sidebar.append(rail);
  document.body.append(dialog);
  dialog.append(settings);
  const icons = {
    language: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c4 4 4 14 0 18-4-4-4-14 0-18z',
    appearance: 'M12 3v2m0 14v2M3 12h2m14 0h2M6 6l1 1m10 10 1 1M6 18l1-1M17 7l1-1M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    accessibility: 'M12 3v2m-8 3 8 2 8-2m-8 2v5m0 0-4 6m4-6 4 6',
    shortcuts: 'M3 6h18v12H3zM6 9h2m3 0h2m3 0h2M7 15h10',
    notifications: 'M6 10a6 6 0 0 1 12 0v5l2 2H4l2-2zm4 10h4',
    screen: 'M3 4h18v13H3zm5 17h8m-4-4v4',
    resources: 'M4 5h16v14H4zm0 8h16m-12 3h1',
    performance: 'M4 19a9 9 0 1 1 16 0M12 14l4-5',
    sync: 'M10 7l2-2a4 4 0 0 1 6 6l-2 2m-2 4-2 2a4 4 0 0 1-6-6l2-2m1 4 6-6',
    updates: 'M20 11A8 8 0 0 0 6 7L4 9m0-5v5h5m-5 4a8 8 0 0 0 14 4l2-2m0 5v-5h-5',
    report: 'M5 4h14v12H11l-4 4v-4H5zm7 4v3m0 2h.01',
    other: 'M5 12h.01m7 0h.01m7 0h.01',
  };
  const sections = [
    ['interface', ['language', 'appearance', 'accessibility', 'shortcuts']],
    ['reading', ['notifications', 'screen']],
    ['system', ['resources', 'performance', 'sync', 'updates', 'report', 'other']],
  ];
  const captions = [];
  for (const [key, tabs] of sections) {
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    const label = document.createElement('p');
    label.id = 'desktop-settings-group-' + key;
    group.setAttribute('aria-labelledby', label.id);
    group.append(label);
    captions.push([label, key]);
    for (const tab of tabs) {
      const button = rail.querySelector('[data-settings-section="' + tab + '"]');
      button.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[tab] + '"/></svg>');
      group.append(button);
    }
    rail.append(group);
  }
  const refresh = () => {
    const locale = window.mihrabLocale;
    const nextTitle = locale.t('nav.settings');
    if (title.textContent !== nextTitle) title.textContent = nextTitle;
    const closeLabel = locale.t('action.close');
    if (close.getAttribute('aria-label') !== closeLabel) close.setAttribute('aria-label', closeLabel);
    for (const [label, key] of captions) {
      const id = 'settings.window.' + key;
      const name = locale.has(id) ? locale.t(id) :
        ({ interface: 'Interface', reading: 'Reminders and preparation', system: 'Application' })[key];
      if (label.textContent !== name) label.textContent = name;
    }
    const activeTitle = rail.querySelector('[aria-selected="true"]')?.textContent.trim() ?? '';
    if (sectionTitle.textContent !== activeTitle) sectionTitle.textContent = activeTitle;
  };
  let refreshFrame = 0;
  const scheduleRefresh = () => {
    if (refreshFrame) return;
    refreshFrame = requestAnimationFrame(() => { refreshFrame = 0; refresh(); });
  };
  new MutationObserver(scheduleRefresh).observe(rail, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  rail.addEventListener('click', event => { if (event.target.closest('[data-settings-section]')) content.scrollTop = 0; });
  document.addEventListener('mihrab:interface-language-changed', refresh);
  function dismiss() {
    const behind = [...document.querySelectorAll('.tab-section.active')].find(node => node !== settings);
    activateTabById(behind?.id || 'tab-prayers');
  }
  close.onclick = dismiss;
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (dialog.querySelector('[data-shortcut-action][aria-pressed="true"]')) return;
    dismiss();
  });
  refresh();
}
// Pre-build the desktop settings window once idle after boot so opening Settings is instant.
window.addEventListener('mihrab-ready', () => {
  const prep = () => { try { initializeDesktopSettingsWindow(); } catch {} };
  if (window.requestIdleCallback) requestIdleCallback(prep, { timeout: 1200 });
  else setTimeout(prep, 250);
}, { once: true });
