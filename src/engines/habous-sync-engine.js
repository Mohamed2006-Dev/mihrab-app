const path = require('path');
const fs = require('fs');
const adhan = require('adhan');
const Geography = require('./prayer-times-engine');

/** Compare Habous timings from habous.gov.ma for all six daily events; apply official-minus-local minute offsets. Automatic checks are cached per place and local day. */
class HabousSyncEngine {
  constructor(storageEngine, baseDir, fetchFn = null) {
    this.storage = storageEngine;
    if (typeof baseDir === 'function') {
      this.fetchFn = baseDir;
      this.baseDir = path.resolve(__dirname, '..', '..');
    } else {
      this.baseDir = baseDir || path.resolve(__dirname, '..', '..');
      this.fetchFn = fetchFn || (typeof fetch !== 'undefined' ? fetch : null);
    }
    this.cacheDir = this.storage.dataDir || path.join(this.baseDir, 'data');
    this.geography = new Geography(this.storage, this.storage.baseDir || this.baseDir);

    // City aliases reconcile spelling differences between the interface and official tables.
    this.cityAliases = {
      'طنجة': 'طنجة',
      'تطوان': 'تطوان',
      'الدار البيضاء': 'الدار البيضاء',
      'كازابلانكا': 'الدار البيضاء',
      'الرباط': 'الرباط',
      'سلا': 'سلا',
      'فاس': 'فاس',
      'مراكش': 'مراكش',
      'أكادير': 'أكادير',
      'وجدة': 'وجدة',
      'الناظور': 'الناظور',
      'الحسيمة': 'الحسيمة',
      'القنيطرة': 'القنيطرة',
      'مكناس': 'مكناس',
      'المحمدية': 'المحمدية',
      'الجديدة': 'الجديدة',
      'آسفي': 'آسفي',
      'الصويرة': 'الصويرة',
      'بني ملال': 'بني ملال',
      'خريبكة': 'خريبكة',
      'سطات': 'سطات',
      'تازة': 'تازة',
      'بركان': 'بركان',
      'العرائش': 'العرائش',
      'خنيفرة': 'خنيفرة',
      'إفران': 'إفران',
      'ورزازات': 'ورزازات',
      'الرشيدية': 'الرشيدية',
      'تارودانت': 'تارودانت',
      'شفشاون': 'شفشاون',
      'كلميم': 'كلميم',
      'العيون': 'العيون',
      'الداخلة': 'الداخلة',
    };
  }

  setFetchFn(fn) {
    this.fetchFn = fn;
  }

  async requestJson(url) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          let response;
          try {
            response = await (this.fetchFn || fetch)(url, {
              signal: controller.signal,
              headers: {
                'User-Agent': 'Mozilla/5.0',
                Accept: 'application/json',
              },
            });
          } catch (error) {
            error.networkFailure = true;
            throw error;
          }
          if (!response?.ok)
            throw new Error(
              'تعذر الحصول على المواقيت من المزود (HTTP ' +
                (response?.status || 'غير معروف') +
                ').',
            );
          try {
            return await response.json();
          } catch {
            throw new Error('بيانات المواقيت المستلمة غير صالحة.');
          }
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            const error = new Error('انتهت مهلة الاتصال بمزود المواقيت.');
            error.networkFailure = true;
            reject(error);
          }, 8000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchHabousMonthlyData(year, month, bypassCache = false, { dryRun = false } = {}) {
    const filename = 'habous-horaires-' + year + '-' + String(month).padStart(2, '0') + '.json';
    const cacheFile = path.join(this.cacheDir, filename);
    if (!bypassCache && fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (Array.isArray(cached?.villes) && cached.villes.length >= 30)
        return { ...cached, _fromCache: true };
    }
    const json = await this.requestJson(
      'https://www.habous.gov.ma/data/horaires-' +
        year +
        '-' +
        String(month).padStart(2, '0') +
        '.json',
    );
    if (!Array.isArray(json?.villes) || !json.villes.length)
      throw new Error('جدول الأوقاف المستلم غير مكتمل.');
    if (!dryRun && json.villes.length >= 30) {
      try {
        await fs.promises.mkdir(this.cacheDir, { recursive: true });
        await fs.promises.writeFile(cacheFile, JSON.stringify(json), 'utf8');
      } catch (error) {
        json._cacheWarning = 'تعذر حفظ نسخة جدول الأوقاف: ' + error.message;
        console.error('[PrayerCache]', json._cacheWarning);
      }
    }
    return json;
  }

  matchCity(villes, userCityName) {
    const normalize = (text) =>
      String(text || '')
        .replace(/[\u064b-\u065f\u0670]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .trim();
    const raw = normalize(userCityName);
    const mapped = normalize(this.cityAliases[userCityName] || userCityName);
    // Never silently replace an unknown Moroccan city with Rabat or another city's schedule.
    return (
      villes.find((city) => normalize(city.nom) === raw) ||
      villes.find((city) => normalize(city.nom) === mapped) ||
      null
    );
  }

  async syncOfficialTimings(
    date = new Date(),
    { throwOnError = false, bypassCache = true, dryRun = false, origin = 'manual' } = {},
  ) {
    const config = this.storage.getConfig();
    const loc = this.geography.normalizeLocation(config.location || {});
    const parts = Geography.dateParts(date, loc.timeZone);
    const day = Geography.dateKey(date, loc.timeZone);
    const keys = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
    const base = {
      origin,
      syncedAt: new Date().toISOString(),
      cityName: loc.city,
      dateKey: day,
      timeZone: loc.timeZone,
      locationKey: Geography.locationKey(loc),
      dryRun: Boolean(dryRun),
      autoApplied: false,
    };
    let officialError = null;
    const validateClock = (value) => {
      const clock = String(value || '').split(' ')[0];
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock))
        throw new Error('يتضمن جدول المزود وقتاً مفقوداً أو غير صالح: ' + String(value));
      return clock;
    };
    const finish = (timings, status, provider, warning = null) => {
      const { appPrayerTimes } = require('./usno-app.cjs');
      const cal = Geography.calendarDate(date, loc.timeZone);
      const pad = v => String(v).padStart(2, '0');
      const dayStr = cal.getFullYear() + '-' + pad(cal.getMonth() + 1) + '-' + pad(cal.getDate());
      const tz = Geography.effectiveTimeZone(loc.timeZone, date);
      const raw = appPrayerTimes({ ...loc, timeZone: tz }, config, dayStr, tz, {});
      const calculatedTimings = {},
        discrepanciesInMinutes = {},
        officialTimings = {};
      const toMinute = (clock) => {
        const [h, m] = clock.split(':').map(Number);
        return h * 60 + m;
      };
      for (const key of keys) {
        officialTimings[key] = validateClock(timings[key]);
        calculatedTimings[key] = validateClock(Geography.formatTime(raw[key], loc.timeZone));
        const delta = toMinute(officialTimings[key]) - toMinute(calculatedTimings[key]);
        discrepanciesInMinutes[key] = ((((delta + 720) % 1440) + 1440) % 1440) - 720;
      }
      const message =
        status === 'verified_online'
          ? Geography.OFFICIAL_MESSAGE
          : status === 'alternative_updated'
            ? Geography.ALTERNATIVE_MESSAGE
            : 'عُرضت مواقيت من آخر جدول رسمي محفوظ؛ لم يتم التحقق عبر الإنترنت الآن.';
      const report = {
        ...base,
        engine: 'mihrab-calibrated',
        status,
        provider,
        providerKind: status === 'alternative_updated' ? 'alternative' : 'official',
        message,
        fastingSafetyNote: message,
        officialTimings,
        calculatedTimings,
        discrepanciesInMinutes,
        autoApplied: !dryRun && status !== 'alternative_updated',
        error: null,
        officialError: officialError?.message || null,
        warning,
      };
      if (
        !dryRun &&
        Geography.locationKey(
          this.geography.normalizeLocation(this.storage.getConfig().location),
        ) !== Geography.locationKey(loc)
      )
        throw Error('تغيرت المدينة أثناء التحقق؛ لم تطبق مواقيت المدينة السابقة.');
      const latest = this.storage.getConfig();
      if (origin === 'automatic' && (!(latest.automation?.verifyPrayerTimes ?? latest.officialSync?.enabled !== false) || !require('./resource-engine').allowed(latest,'prayer'))) {
        return {...report,status:'cancelled',autoApplied:false};
      }
      const legacyOffsets = !latest.officialSync?.adjustmentsSeparated && latest.officialSync?.lastSuccessfulReport?.autoApplied &&
        keys.every(key => Number(latest.prayerAdjustments?.[key] || 0) === Number(latest.officialSync.lastSuccessfulReport.discrepanciesInMinutes?.[key] || 0));
      if (!dryRun)
        this.storage.saveConfig({
          ...(legacyOffsets ? {prayerAdjustments:Object.fromEntries(keys.map(key=>[key,0]))} : {}),
          officialSync: {
            ...(latest.officialSync || {}),
            adjustmentsSeparated: true,
            lastSyncTime: report.syncedAt,
            lastDiscrepancyReport: report,
            lastSuccessfulReport: report,
          },
        });
      if (!dryRun)
        new (require('./city-prayer-cache'))(this.storage).remember(this.storage.getConfig(), date);
      return report;
    };
    if (loc.countryCode === 'MA') {
      try {
        const data = await this.fetchHabousMonthlyData(
          Number(parts.year),
          Number(parts.month),
          bypassCache,
          { dryRun },
        );
        const city = this.matchCity(data.villes, loc.city);
        if (!city)
          throw new Error(
            'المدينة غير موجودة بالاسم نفسه في جدول الأوقاف؛ لن تُستخدم مواقيت مدينة أخرى.',
          );
        const record = city.horaires?.find((item) => item.date === day);
        if (!record) throw new Error('لا يتضمن جدول الأوقاف مواقيت اليوم المختار.');
        const report = finish(
          {
            fajr: record.Fajr,
            sunrise: record.Chorouq,
            dhuhr: record.Dhuhr,
            asr: record.Asr,
            maghrib: record.Maghrib,
            isha: record.Ishae,
          },
          data._fromCache ? 'verified_cached' : 'verified_online',
          'وزارة الأوقاف والشؤون الإسلامية المغربية — habous.gov.ma',
          data._cacheWarning,
        );
        report.cityName = city.nom;
        return report;
      } catch (error) {
        officialError = error;
      }
    }
    const message = 'يعتمد محراب على محرك الحساب المحلي دون مشاركة إحداثيات موقعك مع أي جهة خارجية.';
    const report = {
      ...base,
      status: 'local_only',
      provider: 'Mihrab Local Engine',
      providerKind: 'local',
      officialTimings: null,
      calculatedTimings: null,
      discrepanciesInMinutes: null,
      warning: null,
      message,
      fastingSafetyNote: message,
      error: null,
      officialError: officialError?.message || null,
    };
    if (
      !dryRun &&
      Geography.locationKey(
        this.geography.normalizeLocation(this.storage.getConfig().location),
      ) === Geography.locationKey(loc)
    )
      this.storage.saveConfig({
        officialSync: { ...(config.officialSync || {}), lastDiscrepancyReport: report },
      });
    return report;
  }
}
module.exports = HabousSyncEngine;
