const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('mihrabApi', {
  clearAssistantKey: value => ipcRenderer.invoke('assistant:clear-key', value),
  getAssistantAppGuide: () => ipcRenderer.invoke('assistant:app-guide'),
  getAssistantSettings: () => ipcRenderer.invoke('assistant:settings'),
  saveAssistantSettings: value => ipcRenderer.invoke('assistant:save-settings', value),
  testAssistantProvider: value => ipcRenderer.invoke('assistant:test-provider', value),
  chooseAssistantFile: kind => ipcRenderer.invoke('assistant:choose-file', kind),
  getNabraStatus: () => ipcRenderer.invoke('nabra:status'),
  exportNabraConversation: payload => ipcRenderer.invoke('nabra:export-conversation', payload),
  chatWithNabra: payload => ipcRenderer.invoke('nabra:chat', payload),
  cancelNabra: () => ipcRenderer.invoke('nabra:cancel'),
  getSpeechRecognitionStatus: () => ipcRenderer.invoke('speech:status'),
  startSpeechRecognition: () => ipcRenderer.invoke('speech:start'),
  recitationCache: (action, ...args) => ipcRenderer.invoke('recitation:cache', action, ...args),
  readBundledRecitationAsset: asset => ipcRenderer.invoke('recitation:read-bundled-asset', asset),
  readRecitationAsset: asset => ipcRenderer.invoke('recitation:read-release-asset', asset),
  getInterfaceLanguage: () => ipcRenderer.invoke('interface-language:get'),
  setInterfaceLanguage: (code) => ipcRenderer.invoke('interface-language:set', code),
  getInterfaceCatalog: (code) => ipcRenderer.invoke('interface-language:catalog', code),
  getLessonById: (id) => ipcRenderer.invoke('youtube:lesson-by-id', id),
  getAnotherLesson: (excluded) => ipcRenderer.invoke('youtube:lesson-another', excluded),
  snoozeLesson: (id) => ipcRenderer.invoke('youtube:lesson-snooze', id),
  setPerformanceLevel: (level) => ipcRenderer.invoke('performance:set', level),
  getYoutubePage: (options) => ipcRenderer.invoke('youtube:get-page', options),
  saveAccessibility: (value) => ipcRenderer.invoke('accessibility:set', value),
  flushReaderPreferences: () => ipcRenderer.send('quran:flush-preferences'),
  setInterfaceZoom: (factor, reading = false) => {
    const current = webFrame.getZoomFactor();
    const displayScale = Math.max(1, (window.devicePixelRatio || current) / current);
    const requested = Math.max(1, Math.min(1.5, Number(factor) || 1.3));
    const next = Math.max(0.25, (reading ? 1 : requested) / displayScale);
    if (Math.abs(next - current) > 0.001) webFrame.setZoomFactor(next);
  },
  onAccessibilityShortcut: (callback) =>
    ipcRenderer.on('accessibility:shortcut', (_, action) => callback(action)),
  getResourceStats: () => ipcRenderer.invoke('resources:stats'),
  onResourcesUpdated: (cb) => ipcRenderer.on('resources:updated', (_, data) => cb(data)),
  clearResourceCache: () => ipcRenderer.invoke('resources:clear-cache'),
  deleteResourceData: (kind) => ipcRenderer.invoke('resources:delete-data', kind),
  getBootstrapData: () => ipcRenderer.invoke('app:get-bootstrap-data'),

  // Theme API.
  getThemeState: () => ipcRenderer.invoke('theme:get-state'),
  setTheme: (themeId, mode) => ipcRenderer.invoke('theme:set', { themeId, mode }),
  onThemeLiveReloaded: (cb) => ipcRenderer.on('theme:live-reloaded', (_, data) => cb(data)),

  // Prayer times, location and verification API.
  detectLocation: () => ipcRenderer.invoke('prayer:detect-location'),
  verifyOfficialTimings: () => ipcRenderer.invoke('prayer:verify-official'),
  getPrayerTimes: () => ipcRenderer.invoke('prayer:get-times'),
  getCountryCities: (countryCode) => ipcRenderer.invoke('prayer:get-cities', { countryCode }),

  // Hadith and explanation API.
  getNextHadith: () => ipcRenderer.invoke('hadith:next'),
  syncHadeethEncHadiths: (topic) => ipcRenderer.invoke('hadith:sync-hadeethenc', { topic }),

  getHadithLibrary: (options) => ipcRenderer.invoke('hadith:library', options),
  selectStoredHadith: (key) => ipcRenderer.invoke('hadith:select', { key }),
  openHadithSource: (key) => ipcRenderer.invoke('hadith:open-source', { key }),
  copyHadith: (key) => ipcRenderer.invoke('hadith:copy', { key }),
  exportHadithImage: (key) => ipcRenderer.invoke('hadith:export-image', { key }),
  getHadithDetails: (key, force = false) => ipcRenderer.invoke('hadith:details', { key, force }),

  // YouTube channel and RSS API.
  addYoutubeChannel: (payload) => ipcRenderer.invoke('youtube:add-channel', payload),
  removeYoutubeChannel: (channelId) => ipcRenderer.invoke('youtube:remove-channel', { channelId }),
  getYoutubeState: () => ipcRenderer.invoke('youtube:get-state'),
  refreshYoutubeFeeds: (contextId) => ipcRenderer.invoke('youtube:refresh-feeds', { contextId }),
  openExternalUrl: (url) => ipcRenderer.invoke('youtube:open-external', { url }),

  previewBugReport: (payload) => ipcRenderer.invoke('report:preview', payload),
  openBugReport: (payload) => ipcRenderer.invoke('report:open-draft', payload),
  updatePerformanceSignals: signals => ipcRenderer.invoke('performance:signals', signals),
  getUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  checkForUpdate: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  onUpdateStatus: (cb) => ipcRenderer.on('updates:status', (_, data) => cb(data)),
  toggleMiniPrayer: () => ipcRenderer.invoke('mini:toggle'),
  getMiniPrayer: () => ipcRenderer.invoke('mini:get'),
  hideMiniPrayer: () => ipcRenderer.invoke('mini:hide'),
  resizeMiniPrayer: (expanded) => ipcRenderer.invoke('mini:resize', expanded),
  openMiniMain: () => ipcRenderer.invoke('mini:open-main'),
  saveMiniRegion: (value) => ipcRenderer.invoke('mini:save-region', value),
  onRegionUpdated: (cb) => ipcRenderer.on('app:region-updated', (_, config) => cb(config)),
  onMiniPrayer: (cb) => ipcRenderer.on('mini:state', (_, data) => cb(data)),
  getChannelAvatar: (id) => ipcRenderer.invoke('youtube:avatar', id),
  previewHadithImage: (key) => ipcRenderer.invoke('hadith:preview-image', key),
  copyHadithImage: (key) => ipcRenderer.invoke('hadith:copy-image', key),
  getProjectInfo: () => ipcRenderer.invoke('project:get-info'),
  getBankSupport: () => ipcRenderer.invoke('project:get-bank-support'),
  copyBankField: (key) => ipcRenderer.invoke('project:copy-bank-field', key),
  openProjectContact: (kind) => ipcRenderer.invoke('project:open-contact', kind),
  toggleQuranNotification: (kind) => ipcRenderer.invoke('quran:toggle-notification', kind),

  // Quran portion API.
  advanceQuranProgress: (type, expected) => ipcRenderer.invoke('quran:advance-progress', { type, expected }),
  saveQuranBookmark: (kind, mark, migrate) => ipcRenderer.invoke('quran:bookmark', { kind, mark, migrate }),
  setQuranPosition: (kind, start) => ipcRenderer.invoke('quran:set-position', { kind, start }),
  rollRandomQuranReading: () => ipcRenderer.invoke('quran:roll-random'),
  getQuranStatus: () => ipcRenderer.invoke('quran:get-status'),

  // Settings and preparation screen API.
  saveSettings: (newConfig) => ipcRenderer.invoke('settings:save', newConfig),
  onSyncLinkChanged: cb => ipcRenderer.on('app:sync-link-changed', (_, data) => cb(data)),
  syncStatus: () => ipcRenderer.invoke('sync:status'),
  syncOffer: host => ipcRenderer.invoke('sync:offer', host),
  syncApprove: code => ipcRenderer.invoke('sync:approve', code),
  syncUnlink: () => ipcRenderer.invoke('sync:unlink'),
  saveCustomReminders: (rows) => ipcRenderer.invoke('reminders:save', rows),
  snoozeScreenLock: (minutes) => ipcRenderer.invoke('lockscreen:snooze', { minutes }),
  previewPreLockWarning: () => ipcRenderer.invoke('lockscreen:preview-warning'),
  previewScreenLock: (options) =>
    ipcRenderer.invoke(
      'lockscreen:preview-lock',
      typeof options === 'number' ? { durationMinutes: options } : options || {},
    ),
  forceCloseLockscreen: () => ipcRenderer.invoke('lockscreen:force-close'),
  bypassPreparation: () => ipcRenderer.invoke('lockscreen:bypass'),

  // In-app notification window API.
  notificationPopupAction: (action) => ipcRenderer.invoke('notification-popup:action', { action }),
  onNavigateTo: (cb) => ipcRenderer.on('app:navigate', (_, target) => cb(target)),
  onAutomationStatus: (cb) => ipcRenderer.on('app:automation-status', (_, data) => cb(data)),
  onNotificationError: (cb) => ipcRenderer.on('app:notification-error', (_, data) => cb(data)),
  reportNotificationAudioStatus: (status) =>
    ipcRenderer.send('notification-popup:audio-status', status),
  closeNotificationPopup: () => ipcRenderer.invoke('notification-popup:close'),
  onNotificationPopupData: (cb) => ipcRenderer.on('notification-popup:data', (_, data) => cb(data)),

  // Live notification and settings update events.
  onNotification: (cb) => ipcRenderer.on('app:notification', (_, data) => cb(data)),
  onPreLockWarning: (cb) => ipcRenderer.on('app:pre-lock-warning', (_, data) => cb(data)),
  onPrayerScheduleChanged: (cb) => ipcRenderer.on('app:prayer-schedule', (_, data) => cb(data)),
  onPrayerReached: (cb) => ipcRenderer.on('app:prayer-reached', (_, data) => cb(data)),
  onSyncApplied: cb => ipcRenderer.on('app:sync-applied', (_, data) => cb(data)),
  onConfigUpdated: (cb) => ipcRenderer.on('app:config-updated', (_, data) => cb(data)),

  // Full-screen preparation window events.
  onLockscreenInit: (cb) => ipcRenderer.on('lockscreen:init', (_, data) => cb(data)),
  onRevealPreparationBypass: (cb) => ipcRenderer.on('lockscreen:reveal-bypass', () => cb()),
  onLockscreenThemeUpdated: (cb) =>
    ipcRenderer.on('lockscreen:theme-updated', (_, data) => cb(data)),
  onLockscreenClosed: (cb) => ipcRenderer.on('lockscreen:closed', (_, result) => cb(result)),
});
