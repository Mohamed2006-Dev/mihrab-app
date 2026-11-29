window.mihrabPerformance = {
  selection: 'auto',
  recommended: 'full',
  hardware: null,
  profile: {
    id: 'full',
    title: 'كامل',
    targetFps: 120,
    effects: 'full',
    batchSize: 8,
    images: true,
    paged: false,
    animations: true,
  },
};
window.mihrabFramePacer = {
  get targetFps() { return window.mihrabPerformance?.profile?.targetFps || 60; },
  get minFrameMs() { return this.targetFps >= 90 ? 0 : 1000 / 60; },
};
const PERF_SHOWCASE_ICONS = {
  fps: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14 16 10"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
  mushaf: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H10a2 2 0 0 1 2 2v16a2 2 0 0 0-2-2H4.5A2.5 2.5 0 0 1 2 16.5Z"/><path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H14a2 2 0 0 0-2 2v16a2 2 0 0 1 2-2h5.5A2.5 2.5 0 0 0 22 16.5Z"/></svg>',
  visuals: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 9.5 9.5 3 12l6.5 2.5L12 21l2.5-6.5L21 12l-6.5-2.5Z"/></svg>',
  hardware: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3m6-3v3M9 20v3m6-3v3M20 9h3m-3 6h3M1 9h3M1 15h3"/></svg>',
};
function renderPerformanceShowcase(selectedTier) {
  const host = document.getElementById('performance-tier-showcase');
  if (!host) return;
  const tier = selectedTier || window.mihrabPerformance?.profile?.id || 'balanced';
  const specs = {
    eco: {
      title: 'الوضع الاقتصادي',
      tag: 'أقل استهلاك للعتاد',
      summary: 'مصمم للحواسيب القديمة أو لتقليل استهلاك المعالج والبطارية لأدنى حد مع استجابة لحظية فورية.',
      meters: [
        { label: 'السلاسة والاستجابة', value: 76 },
        { label: 'الجمال والمؤثرات', value: 30 },
        { label: 'توفير الطاقة والعتاد', value: 100 },
      ],
      items: [
        { icon: 'fps', title: 'معدل الإطارات', desc: 'تشغيل خفيف ومستقر عند 60 إطاراً بدون مؤثرات رسومية متواصلة.' },
        { icon: 'mushaf', title: 'تقليب صفحات المصحف', desc: 'تقليب لحظي فوري (0ms) بلا حركة وإطار مصحف مزدوج خفيف لسرعة قصوى.' },
        { icon: 'visuals', title: 'المظهر والزخارف', desc: 'إخفاء الزخارف والظلال والضبابية والانتقالات لتخفيف الضغط عن بطاقة الرسوميات.' },
        { icon: 'hardware', title: 'الذاكرة والتحميل المسبق', desc: 'تصفح مقسّم للدروس وتخزين مؤقت محدود لتقليل استهلاك الذاكرة.' },
      ],
    },
    balanced: {
      title: 'الوضع المتوازن',
      tag: 'سقف 60 FPS · توازن مثالي',
      summary: 'يجمع بين جمال الواجهة والزخارف وسلاسة تقليب خفيفة ومريحة مع سقف 60 إطاراً لتقليل استهلاك الطاقة.',
      meters: [
        { label: 'السلاسة والاستجابة', value: 86 },
        { label: 'الجمال والمؤثرات', value: 84 },
        { label: 'توفير الطاقة والعتاد', value: 78 },
      ],
      items: [
        { icon: 'fps', title: 'معدل الإطارات', desc: 'سقف ثابت 60 إطار/ثانية يوفر سلاسة عالية مع استهلاك متزن للمعالج.' },
        { icon: 'mushaf', title: 'تقليب صفحات المصحف', desc: 'حركة طيّ ورقية خفيفة وانسيابية مع ألوان التجويد الفورية وتجهيز مسبق للصفحات.' },
        { icon: 'visuals', title: 'المظهر والزخارف', desc: 'الحفاظ على الزخرفة الخلفية والظلال الناعمة والانتقالات مع تعطيل الضبابية الثقيلة فقط.' },
        { icon: 'hardware', title: 'الذاكرة والتحميل المسبق', desc: 'تخزين مسبق لـ 8 صفحات وتوازن ذكي بين سرعة الفتح وحجم الذاكرة.' },
      ],
    },
    full: {
      title: 'الوضع الكامل',
      tag: 'حتى 120 FPS · أقصى سلاسة',
      summary: 'يستثمر كامل قوة العتاد والشاشات عالية التردد لتقديم تجربة فاخرة بحركة تقليب مصحف ثلاثية الأبعاد كاملة.',
      meters: [
        { label: 'السلاسة والاستجابة', value: 100 },
        { label: 'الجمال والمؤثرات', value: 100 },
        { label: 'توفير الطاقة والعتاد', value: 58 },
      ],
      items: [
        { icon: 'fps', title: 'معدل الإطارات', desc: 'سلاسة غير مقيدة تصل حتى 120 إطار/ثانية على الشاشات الداعمة مع تسريع GPU كامل.' },
        { icon: 'mushaf', title: 'تقليب صفحات المصحف', desc: 'حركة تقليب مصحف ثلاثية الأبعاد فاخرة بواجهتين وإضاءة ورقية وظلال واقعية حتى مع التجويد.' },
        { icon: 'visuals', title: 'المظهر والزخارف', desc: 'كامل الزخارف والظلال العميقة والزجاج الضبابي والانتقالات السلسة في جميع الأقسام.' },
        { icon: 'hardware', title: 'الذاكرة والتحميل المسبق', desc: 'تجهيز مسبق أوسع (حتى 12 صفحة) لاستجابة فورية عند التقليب السريع.' },
      ],
    },
  }[tier];
  if (!specs) return;
  host.dataset.tier = tier;
  host.innerHTML =
    '<div class="perf-showcase-head">' +
      '<div><strong class="perf-showcase-title">' + specs.title + '</strong>' +
      '<p class="perf-showcase-summary">' + specs.summary + '</p></div>' +
      '<span class="perf-showcase-tag">' + specs.tag + '</span>' +
    '</div>' +
    '<div class="perf-meters">' +
      specs.meters.map(m =>
        '<div class="perf-meter"><div class="perf-meter-label"><span>' + m.label + '</span><span>' + m.value + '%</span></div>' +
        '<div class="perf-meter-track"><span class="perf-meter-fill" style="width:' + m.value + '%"></span></div></div>'
      ).join('') +
    '</div>' +
    '<div class="perf-feature-grid">' +
      specs.items.map(item =>
        '<div class="perf-feature-item"><span class="perf-feature-icon" aria-hidden="true">' + PERF_SHOWCASE_ICONS[item.icon] + '</span>' +
        '<div class="perf-feature-copy"><strong>' + item.title + '</strong><p>' + item.desc + '</p></div></div>'
      ).join('') +
    '</div>';
}
function renderPerformanceTierBadge() {
  const tier = window.mihrabPerformance?.profile?.id || 'balanced';
  const pill = document.getElementById('performance-active-pill');
  if (pill) {
    pill.textContent = tier === 'eco' ? 'اقتصادي'
      : tier === 'balanced' ? 'متوازن · 60 FPS'
        : 'كامل · حتى 120 FPS';
  }
  const line = document.getElementById('performance-fps-line');
  if (line) {
    const tierLabel = tier === 'eco'
      ? 'اقتصادي (أقل استهلاك وبدون مؤثرات ثقيلة)'
      : tier === 'balanced'
        ? 'متوازن (جمال متوازن · سقف 60 FPS)'
        : 'كامل (أقصى سلاسة ومؤثرات كاملة · حتى 120 FPS)';
    line.textContent = (window.mihrabLocale?.fragment('المستوى النشط: ') ?? 'المستوى النشط: ') + tierLabel;
  }
  const checked = document.querySelector('[name=performance-level]:checked')?.value || tier;
  renderPerformanceShowcase(checked);
}
let pendingPerformanceLevel = null,
  lastPerformanceDraft = 'auto';
function getPerformanceSelection() {
  return document.getElementById('performance-auto').checked
    ? 'auto'
    : document.querySelector('[name=performance-level]:checked')?.value || 'auto';
}
function setPerformanceChoice(level) {
  document.getElementById('performance-auto').checked = level === 'auto';
  const effective = level === 'auto' ? window.mihrabPerformance.recommended : level;
  for (const input of document.querySelectorAll('[name=performance-level]'))
    input.checked = input.value === effective;
  renderPerformanceShowcase(effective);
}
function applyPerformanceProfile(value) {
  window.mihrabPerformance = value;
  const previous = document.documentElement.dataset.performance;
  document.documentElement.dataset.performance = value.profile.id;
  renderPerformanceTierBadge();
  if (previous !== value.profile.id) window.dispatchEvent(new Event('mihrab:performance-profile'));
  lastPerformanceDraft = value.selection;
  setPerformanceChoice(value.selection);
  for (const badge of document.querySelectorAll('[data-performance-recommendation]'))
    badge.hidden = badge.dataset.performanceRecommendation !== value.recommended;
  renderPerformanceHardware(value.hardware);
  if (!value.profile.animations)
    document.querySelectorAll('.scroll-item').forEach((node) => node.classList.add('is-visible'));
}
async function refreshPerformanceView(result) {
  applyPerformanceProfile(result);
  if (lessonFeed) {
    lessonFeed.dispose();
    lessonFeed = null;
  }
  lessonSource = null;
  lessonFilterKey = null;
  try {
    renderYoutubeState(await window.mihrabApi.getYoutubeState());
  } catch (error) {
    document.getElementById('performance-status').textContent =
      (window.mihrabLocale?.fragment('حُفظ المستوى، لكن تعذر تحديث الدروس: ') ?? 'حُفظ المستوى، لكن تعذر تحديث الدروس: ') + error.message;
  }
}
function markPerformanceDraft() {
  const status = document.getElementById('settings-save-status');

  status.textContent = 'لديك تغييرات لم تُحفظ بعد.';
}
function initializePerformance(value) {
  applyPerformanceProfile(value || window.mihrabPerformance);
  monitorAutomaticPerformance();
  const rank = { eco: 0, balanced: 1, full: 2 },
    dialog = document.getElementById('performance-warning-dialog');
  const request = (level) => {
    setPerformanceChoice(level);
    const old =
      lastPerformanceDraft === 'auto' ? window.mihrabPerformance.recommended : lastPerformanceDraft;
    if (
      level !== 'auto' &&
      rank[level] > rank[window.mihrabPerformance.recommended] &&
      rank[level] > rank[old]
    ) {
      pendingPerformanceLevel = level;
      dialog.showModal();
    } else {
      lastPerformanceDraft = level;
      markPerformanceDraft();
    }
  };
  for (const input of document.querySelectorAll('[name=performance-level]'))
    input.addEventListener('change', () => request(input.value));
  document
    .getElementById('performance-auto')
    .addEventListener('change', (event) =>
      request(
        event.target.checked
          ? 'auto'
          : document.querySelector('[name=performance-level]:checked').value,
      ),
    );
  document.getElementById('btn-confirm-performance').addEventListener('click', () => {
    if (pendingPerformanceLevel) {
      lastPerformanceDraft = pendingPerformanceLevel;
      markPerformanceDraft();
    }
    pendingPerformanceLevel = null;
    dialog.close();
  });
  const cancel = () => {
    pendingPerformanceLevel = null;
    setPerformanceChoice(lastPerformanceDraft);
  };
  document.getElementById('btn-cancel-performance').addEventListener('click', () => {
    cancel();
    dialog.close();
  });
  dialog.addEventListener('cancel', cancel);
}

function renderPerformanceHardware(hardware) {
  const t = window.mihrabLocale.t;
  const unavailable = t('performance.unavailable');
  const number = new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 2 });
  document.getElementById('performance-cpu').textContent =
    t('performance.processor', { value: hardware?.processor || unavailable });
  document.getElementById('performance-memory').textContent =
    t('performance.ram', { value: hardware?.memoryGB ? number.format(hardware.memoryGB) + ' GB' : unavailable });
  document.getElementById('performance-cores').textContent = t('performance.threads', {
    count: hardware?.logicalCores ? number.format(hardware.logicalCores) : unavailable,
    speed: hardware?.cpuMHz ? number.format(hardware.cpuMHz / 1000) + ' GHz' : unavailable,
  });
}
function refreshHardwareLanguage() {
  if (window.mihrabPerformance) renderPerformanceHardware(window.mihrabPerformance.hardware);
}
window.addEventListener('mihrab:interface-language-changed', refreshHardwareLanguage);
window.addEventListener('DOMContentLoaded', () => window.mihrabLocale.ready.then(refreshHardwareLanguage));

function monitorAutomaticPerformance() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let battery;
  let framePacing;
  let graphics;
  let longTasks = [];
  let timer;
  let revision = 0;

  function update() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (document.hidden) return;
      const current = ++revision;
      try {
        const cutoff = performance.now() - 10000;
        longTasks = longTasks.filter(task => task.startTime > cutoff);
        const total = longTasks.reduce((sum, task) => sum + task.duration, 0);
        const pressure = total >= 700 ? 2 : longTasks.length >= 3 && total >= 300 ? 1 : 0;
        const value = await window.mihrabApi.updatePerformanceSignals({
          reducedMotion: motion.matches, graphics, framePacing, pressure,
          lowBattery: Boolean(battery && !battery.charging && battery.level <= .2),
        });
        if (current !== revision) return;
        const previous = window.mihrabPerformance;
        window.mihrabPerformance = value;
        document.documentElement.dataset.performance = value.profile.id;
        if (lastPerformanceDraft === 'auto') setPerformanceChoice('auto');
        for (const badge of document.querySelectorAll('[data-performance-recommendation]'))
          badge.hidden = badge.dataset.performanceRecommendation !== value.recommended;
        if (!value.profile.animations)
          document.querySelectorAll('.scroll-item').forEach(node => node.classList.add('is-visible'));
        if (previous.profile.id !== value.profile.id) {
          window.dispatchEvent(new Event('mihrab:performance-profile'));
          if (lessonFeed) lessonFeed.dispose();
          lessonFeed = lessonSource = lessonFilterKey = null;
          const feed = await window.mihrabApi.getYoutubeState();
          if (current === revision) renderYoutubeState(feed);
        }
      } catch (error) { console.warn('Automatic performance update failed', error); }
    }, 150);
  }

  function sampleFrames() {
    const gaps = [];
    let previous;
    function frame(now) {
      if (document.hidden) return;
      if (previous !== undefined) gaps.push(now - previous);
      previous = now;
      if (gaps.length < 90) { requestAnimationFrame(frame); return; }
      const sorted = [...gaps].sort((a, b) => a - b);
      const base = sorted[Math.floor(sorted.length * .2)];
      const missed = gaps.filter(gap => gap > Math.max(22, base * 1.65)).length / gaps.length;
      framePacing = base > 45 || missed >= .35 ? 'poor' : missed >= .15 ? 'mixed' : 'smooth';
      update();
    }
    requestAnimationFrame(frame);
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    const extension = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = extension && gl.getParameter(extension.UNMASKED_RENDERER_WEBGL);
    graphics = gl ? (/swiftshader|llvmpipe|software|basic render/i.test(renderer || '') ? 'software' : 'available') : 'unavailable';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { graphics = 'unavailable'; }
  motion.addEventListener('change', update);
  navigator.getBattery?.().then(value => {
    battery = value;
    battery.addEventListener('chargingchange', update);
    battery.addEventListener('levelchange', update);
    update();
  }).catch(() => {});
  if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
    new PerformanceObserver(list => {
      if (document.hidden) return;
      const now = performance.now();
      longTasks = longTasks.filter(task => task.startTime > now - 10000);
      longTasks.push(...list.getEntries().filter(task => task.duration >= 80));
      update();
    }).observe({ entryTypes: ['longtask'] });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { if (!framePacing) sampleFrames(); update(); }
  });
  window.addEventListener('focus', update);
  if (!document.hidden) sampleFrames();
  setInterval(update, 30000);
  update();
}
