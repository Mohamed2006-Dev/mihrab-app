function updatePreferencesFromForm() {
  return {
    enabled: document.getElementById('update-enabled').checked,
    autoDownload: document.getElementById('update-auto-download').checked,
    prerelease: document.getElementById('update-prerelease').checked,
  };
}
let latestUpdateState = null;

function renderTopbarUpdatePill(data) {
  const pill = document.getElementById('topbar-update-pill');
  const label = document.getElementById('topbar-update-label');
  if (!pill || !label) return;
  const phase = data?.phase;
  if (phase === 'downloaded') {
    pill.hidden = false;
    pill.dataset.phase = 'downloaded';
    label.textContent = data.nextVersion
      ? (window.mihrabLocale?.fragment('تحديث وإعادة التشغيل (') ?? 'تحديث وإعادة التشغيل (') + data.nextVersion + ')'
      : 'تحديث وإعادة التشغيل';
    pill.title = 'تثبيت التحديث الجديد وإعادة تشغيل محراب';
  } else if (phase === 'downloading') {
    pill.hidden = false;
    pill.dataset.phase = 'downloading';
    label.textContent = (window.mihrabLocale?.fragment('جارٍ تنزيل التحديث ') ?? 'جارٍ تنزيل التحديث ') + Math.round(data.percent || 0) + '%';
    pill.title = 'جارٍ تنزيل تحديث محراب في الخلفية';
  } else if (phase === 'available') {
    pill.hidden = false;
    pill.dataset.phase = 'available';
    label.textContent = data.nextVersion
      ? (window.mihrabLocale?.fragment('تحديث متاح ') ?? 'تحديث متاح ') + data.nextVersion
      : 'تحديث جديد متاح';
    pill.title = 'اضغط لتنزيل التحديث الجديد';
  } else {
    pill.hidden = true;
    delete pill.dataset.phase;
  }
}

function renderUpdateStatus(data) {
  latestUpdateState = data;
  const node = document.getElementById('update-status');
  node.textContent = data.message || '';
  document.getElementById('update-current-version').textContent = data.version || '—';
  document.getElementById('update-next-version').textContent = data.nextVersion || '—';

  const hero = document.getElementById('updates-hero-card');
  const headline = document.getElementById('updates-hero-headline');
  const phasePill = document.getElementById('updates-phase-pill');
  const phase = data.phase || 'idle';
  if (hero) hero.dataset.phase = phase;
  const phaseMeta = {
    idle: ['محراب محدّث', 'محدّث'],
    'up-to-date': ['لديك أحدث إصدار', 'محدّث'],
    checking: ['جارٍ التحقق من التحديثات…', 'قيد الفحص'],
    available: ['يتوفر إصدار جديد', (window.mihrabLocale?.fragment('متاح ') ?? 'متاح ') + (data.nextVersion || '')],
    downloading: ['جارٍ تنزيل التحديث…', Math.round(data.percent || 0) + '%'],
    downloaded: ['التحديث جاهز للتثبيت', 'جاهز للتثبيت'],
    unsupported: ['التحديث التلقائي للنسخة المثبّتة', 'غير متاح هنا'],
    error: ['تعذّر التحقق من التحديث', 'تنبيه'],
  }[phase] || ['حالة التحديث', 'جاهز'];
  if (headline) headline.textContent = phaseMeta[0];
  if (phasePill) phasePill.textContent = phaseMeta[1].trim();

  const progress = document.getElementById('update-progress');
  const progressWrap = document.getElementById('update-progress-wrap');
  const progressPct = document.getElementById('update-progress-pct');
  const downloading = phase === 'downloading';
  if (progressWrap) progressWrap.hidden = !downloading;
  progress.hidden = !downloading;
  progress.value = data.percent || 0;
  if (progressPct) progressPct.textContent = Math.round(data.percent || 0) + '%';

  document.getElementById('update-last-check').textContent = data.lastChecked
    ? new Date(data.lastChecked).toLocaleString('ar')
    : 'لم يُجرَ تحقق بعد';
  document.getElementById('update-check').disabled = [
    'checking',
    'downloading',
    'unsupported',
    'downloaded',
  ].includes(phase);
  document.getElementById('update-download').hidden = phase !== 'available';
  document.getElementById('update-install').hidden = phase !== 'downloaded';
  renderTopbarUpdatePill(data);
}
function initializeUpdates() {
  const p = state.config?.updates || {};
  for (const [id, key] of [
    ['update-enabled', 'enabled'],
    ['update-auto-download', 'autoDownload'],
    ['update-prerelease', 'prerelease'],
  ])
    document.getElementById(id).checked = key === 'enabled' ? p[key] !== false : p[key] === true;
  window.mihrabApi.onUpdateStatus(renderUpdateStatus);
  window.mihrabApi
    .getUpdateStatus()
    .then(renderUpdateStatus)
    .catch((e) => (document.getElementById('update-status').textContent = e.message));
  for (const [id, method] of [
    ['update-check', 'checkForUpdate'],
    ['update-download', 'downloadUpdate'],
  ])
    document.getElementById(id).addEventListener('click', async () => {
      try {
        if (dirtySettingsGroups().includes('updates'))
          throw Error('احفظ خيارات التحديث أولاً لتطبيق القناة المحددة.');
        await window.mihrabApi[method]();
      } catch (e) {
        document.getElementById('update-status').textContent = e.message;
      }
    });
  const dialog = document.getElementById('update-install-dialog');
  document.getElementById('update-install').addEventListener('click', () => {
    document.getElementById('update-install-error').textContent = '';
    dialog.showModal();
  });
  const topbarPill = document.getElementById('topbar-update-pill');
  if (topbarPill) {
    topbarPill.addEventListener('click', async () => {
      const phase = latestUpdateState?.phase;
      if (phase === 'downloaded') {
        document.getElementById('update-install-error').textContent = '';
        dialog.showModal();
        return;
      }
      if (phase === 'available') {
        try {
          await window.mihrabApi.downloadUpdate();
        } catch (e) {
          if (typeof showSuccessFeedback === 'function') showSuccessFeedback(e.message);
        }
        return;
      }
      if (typeof activateTabById === 'function') {
        activateTabById('tab-settings');
        document.getElementById('data-settings-section-updates')?.click();
      }
    });
  }
  document.getElementById('update-install-cancel').addEventListener('click', () => dialog.close());
  document.getElementById('update-install-confirm').addEventListener('click', async () => {
    try {
      if (dirtySettingsGroups().length) throw Error('احفظ الإعدادات المعدلة قبل إعادة التشغيل.');
      await window.mihrabApi.installUpdate();
    } catch (e) {
      document.getElementById('update-install-error').textContent = e.message;
    }
  });
}
