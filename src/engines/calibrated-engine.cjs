'use strict';

const { DAY_MS, MINUTE_MS, RAD, horizontalCoordinates } = require('./solar-position.cjs');
const rulesData = require('./calibrated-rules.json');

const PRAYERS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
const midCache = new Map();
const dtfCache = new Map();

function foldText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u064b-\u065f\u0670\u0300-\u036f]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .trim()
    .toLowerCase();
}

function getCalibratedCountries() {
  return Object.values(rulesData.countries);
}

function getCalibratedCountry(countryCode) {
  const cc = String(countryCode || '').trim().toUpperCase();
  return rulesData.countries[cc] || null;
}

function isCalibratedCountry(countryCode) {
  return Boolean(getCalibratedCountry(countryCode));
}

function resolveEffectiveTimeZone(countryCode, baseTimeZone, dateStr) {
  const country = getCalibratedCountry(countryCode);
  const zone = baseTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (countryCode === 'MA') {
    if (country?.fixedTimeZone && ['Africa/Casablanca', 'Africa/El_Aaiun', ''].includes(baseTimeZone || '')) {
      if (!dateStr || dateStr >= '2026-09-20') return country.fixedTimeZone;
    }
    if (!dateStr || dateStr >= '2026-09-20') return 'Etc/UTC';
    return zone;
  }
  if (country?.fixedTimeZone && (!baseTimeZone || countryCode === 'KZ')) {
    return country.fixedTimeZone;
  }
  return zone;
}

function getLocalMidnightUtcMs(dateStr, tz) {
  const key = `${dateStr}|${tz}`;
  const hit = midCache.get(key);
  if (hit !== undefined) return hit;
  if (tz === 'UTC' || tz === 'GMT' || tz === 'Etc/UTC') {
    const val = Date.parse(`${dateStr}T00:00:00Z`);
    if (midCache.size > 4000) midCache.clear();
    midCache.set(key, val);
    return val;
  }
  let fmt = dtfCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dtfCache.set(tz, fmt);
  }
  const probe = new Date(`${dateStr}T12:00:00Z`);
  const g = {};
  for (const p of fmt.formatToParts(probe)) g[p.type] = p.value;
  const localAsUtc = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour, +g.minute, +g.second);
  const offsetMs = localAsUtc - probe.getTime();
  const val = Date.parse(`${dateStr}T00:00:00Z`) - offsetMs;
  if (midCache.size > 4000) midCache.clear();
  midCache.set(key, val);
  return val;
}

function isRamadanDate(dateStr, tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      timeZone: tz === 'Etc/UTC' ? 'UTC' : tz,
      month: 'numeric',
    }).formatToParts(new Date(`${dateStr}T12:00:00Z`));
    return parts.find((p) => p.type === 'month')?.value === '9';
  } catch (_) {
    return dateStr >= '2026-02-18' && dateStr <= '2026-03-19';
  }
}

function dipDegrees(elevM, elevMode, prayer = null) {
  const h = Number(elevM) || 0;
  if (elevMode === 'eg_esa_horizon') {
    // Egyptian General Authority of Survey (ESA) sea-level standard horizon:
    // -0.8433° (50.6' = 34.6' Bennett/Almanac sea-level refraction + 16.0' solar semidiameter),
    // zero elevation dip even at high altitude (verified across 77 cities / 28,105 days incl. Saint Catherine 1,586m).
    // Since base horizonAlt is -0.833°, add 0.0103° to reach exact -0.8433°.
    return 0.0103;
  }
  if (elevMode === 'jo_iac_horizon') {
    // Jordan Awqaf / International Astronomy Center (IAC) horizon dip law (calibrated over 5,840 full-year
    // region-days across all 16 official regions, from -224m Jordan Valley to 1,350m Shoubak):
    // 10' base horizon/refraction margin + 2.20'√h elevation dip.
    return (10.0 + 2.20 * Math.sqrt(Math.max(0, h))) / 60;
  }
  if (elevMode === 'id_kemenag_horizon') {
    // Indonesia Kemenag Bimas Islam standard elevation horizon (calibrated across 22 cities / 4,718 days):
    // Standard cities (<600m) use -1.000° horizon (h=30m => +0.167° below -0.833°);
    // Highland plateau cities (>=600m: Bandung 707m, Garut 720m, Batu 870m, Bukittinggi 930m) use -2.033° (+1.20°).
    return h >= 600 ? 1.20 : 0.167;
  }
  if (elevMode === 'my_jakim_highland') {
    // Malaysia JAKIM e-Solat: lowland cities (<500m) use sea-level horizon; dedicated highland zones
    // (>=500m: Cameron Highlands PHG06, Gunung Kinabalu SBH06, Gunung Jerai KDH07) apply geometric dip.
    return h >= 500 ? Math.acos(6371000 / (6371000 + h)) / RAD : 0;
  }
  if (elevMode === 'sea' || h <= 0) return 0;
  if (elevMode === 'usno_geom' || elevMode === 'geom_twilight') {
    return Math.acos(6371000 / (6371000 + h)) / RAD;
  }
  if (elevMode === 'refract' || elevMode === 'refract_twilight') {
    return 0.0347 * Math.sqrt(h);
  }
  if (elevMode === 'almanac') {
    return (1.76 / 60) * Math.sqrt(h);
  }
  if (elevMode === 'uae_terrain_almanac') {
    // UAE Awqaf terrain-aware horizon dip: lowland/valley stations (h <= 450m) receive ~50%
    // effective dip (0.88'√h) due to plateau/ridge horizons; exposed peaks (h >= 750m, e.g. Jebel Jais)
    // see the unobstructed horizon at full Almanac (1.76'√h), with linear transition in 450m..750m.
    let k = 0.88;
    if (h >= 750) k = 1.76;
    else if (h > 450) k = 0.88 + ((h - 450) / 300) * 0.88;
    return (k / 60) * Math.sqrt(h);
  }
  if (elevMode === 'ma_horizon_asymmetric') {
    // Moroccan Habous empirical horizon dip: below 1500m Sunrise follows 1.66'√h and Maghrib 1.48'√h;
    // above 1500m (high peaks >1600m: Ifrane, Boulemane, Imilchil), Sunrise steepens to 1.78'√h
    // while Maghrib attenuates smoothly to 1.45'√h in 1500m..1700m.
    let kS = 1.66;
    let kM = 1.48;
    if (h >= 1700) {
      kS = 1.78;
      kM = 1.45;
    } else if (h > 1500) {
      const t = (h - 1500) / 200;
      kS = 1.66 + t * (1.78 - 1.66);
      kM = 1.48 + t * (1.45 - 1.48);
    }
    const k = prayer === 'sunrise' ? kS : prayer === 'maghrib' ? kM : 1.57;
    return (k / 60) * Math.sqrt(h);
  }
  return 0;
}

function findCrossing(t0, t1, observer, targetAltDeg) {
  let a = t0;
  let b = t1;
  let fa = horizontalCoordinates(a, observer).altitudeDeg - targetAltDeg;
  const fb = horizontalCoordinates(b, observer).altitudeDeg - targetAltDeg;
  if ((fa > 0 && fb > 0) || (fa < 0 && fb < 0)) return null;
  for (let i = 0; i < 24; i++) {
    const m = (a + b) / 2;
    const fm = horizontalCoordinates(m, observer).altitudeDeg - targetAltDeg;
    if ((fa <= 0 && fm <= 0) || (fa >= 0 && fm >= 0)) {
      a = m;
      fa = fm;
    } else {
      b = m;
    }
  }
  return (a + b) / 2;
}

function solveAsr(noon, midnightAfter, observer, shadowFactor, useBennettRefraction = false, useZawalNoonDec = false, useSignedZenith = false) {
  const noonDecDeg = useZawalNoonDec ? horizontalCoordinates(noon, observer).declinationDeg : null;
  const f = (t) => {
    const h = horizontalCoordinates(t, observer);
    const decForShadow = noonDecDeg != null ? noonDecDeg : h.declinationDeg;
    const zDiff = useSignedZenith ? (observer.lat - decForShadow) : Math.abs(observer.lat - decForShadow);
    let target =
      Math.atan(1 / (shadowFactor + Math.tan(zDiff * RAD))) / RAD;
    if (useBennettRefraction && target > 5) {
      // Bennett (1982) atmospheric refraction: apparent altitude = target => geometric = target - R
      target -= (1.02 / Math.tan((target + 10.3 / (target + 5.11)) * RAD)) / 60;
    }
    return h.altitudeDeg - target;
  };
  let a = noon;
  let b = midnightAfter;
  let fa = f(a);
  for (let i = 0; i < 24; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if ((fa <= 0 && fm <= 0) || (fa >= 0 && fm >= 0)) {
      a = m;
      fa = fm;
    } else {
      b = m;
    }
  }
  return (a + b) / 2;
}

function roundToMinute(continuousMin, rounding, prayer) {
  if (rounding === 'floor') return Math.floor(continuousMin);
  if (rounding === 'nearest') return Math.round(continuousMin);
  if (rounding === 'ceil') return Math.ceil(continuousMin);
  if (rounding === 'assabile_safe') {
    return prayer === 'sunrise' ? Math.floor(continuousMin) : Math.ceil(continuousMin);
  }
  if (rounding === 'ma_safe_horizon') {
    if (prayer === 'sunrise') return Math.floor(continuousMin + 0.20);
    if (prayer === 'maghrib') return Math.floor(continuousMin + 0.80);
    return Math.round(continuousMin);
  }
  if (rounding === 'bh_zubarah_floor') {
    // Bahrain Supreme Council for Islamic Affairs (Zubarah & Bahrain Calendar):
    // Floor truncation for Fajr/Sunrise/Dhuhr/Asr/Isha, nearest-minute for Maghrib sunset safety.
    return prayer === 'maghrib' ? Math.round(continuousMin) : Math.floor(continuousMin);
  }
  if (rounding === 'kg_dhuhr_nearest') {
    // Kyrgyzstan Muftiyat (muftiyat.kg 2026): nearest minute for Dhuhr, floor truncation for all other times.
    return prayer === 'dhuhr' ? Math.round(continuousMin) : Math.floor(continuousMin);
  }
  return Math.floor(continuousMin);
}

function formatMin24(minOfDay) {
  if (!Number.isFinite(minOfDay)) return '--:--';
  const m = ((Math.round(minOfDay) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatMin12(minOfDay) {
  if (!Number.isFinite(minOfDay)) return 'غير متاح';
  const m = ((Math.round(minOfDay) % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${hh % 12 || 12}:${mm}${hh >= 12 ? ' م' : ' ص'}`;
}

function findCityException(countryCode, city = {}) {
  const country = getCalibratedCountry(countryCode);
  if (!country || !Array.isArray(country.exceptions) || !country.exceptions.length) return null;

  const targetId = city.studyCityId || (String(city.id || '').startsWith('cal_') ? String(city.id).slice(4) : null);
  if (targetId) {
    const byId = country.exceptions.find((e) => e.cityId === targetId);
    if (byId) return byId;
  }

  const lat = Number(city.lat);
  const lng = Number(city.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    let best = null;
    let bestDist = Infinity;
    for (const e of country.exceptions) {
      const dLat = e.lat - lat;
      const dLng = (e.lng - lng) * Math.cos((lat * Math.PI) / 180);
      const d = Math.hypot(dLat, dLng);
      const maxR = Number.isFinite(Number(e.maxRadiusDeg)) ? Number(e.maxRadiusDeg) : 0.08;
      if (d <= maxR && d < bestDist) {
        best = e;
        bestDist = d;
      }
    }
    if (best) return best;
  }

  const names = [city.city, city.asciiName, city.nativeName].map(foldText).filter(Boolean);
  if (names.length) {
    return (
      country.exceptions.find((e) => {
        const eNames = [e.officialName, e.geoCity].map(foldText);
        return names.some((n) => eNames.includes(n));
      }) || null
    );
  }
  return null;
}

function resolveElevationFromGeo(city, countryCities = []) {
  if (Number.isFinite(Number(city?.elevationM))) return Math.max(0, Number(city.elevationM));
  const lat = Number(city?.lat);
  const lng = Number(city?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Array.isArray(countryCities) || !countryCities.length) {
    return 0;
  }
  let best = null;
  let bestD = Infinity;
  for (const c of countryCities) {
    if (!Number.isFinite(Number(c.elevationM))) continue;
    const d = Math.hypot(c.lat - lat, (c.lng - lng) * Math.cos((lat * Math.PI) / 180));
    if (d < bestD && d <= 0.25) {
      best = c;
      bestD = d;
    }
  }
  return best ? Math.max(0, Number(best.elevationM)) : 0;
}

function calculateCalibratedDay({
  countryCode,
  lat,
  lng,
  elevationM = 0,
  timeZone,
  dateStr,
  cityId,
  studyCityId,
  city,
  asciiName,
  nativeName,
  madhab,
} = {}) {
  const cc = String(countryCode || '').trim().toUpperCase();
  const country = getCalibratedCountry(cc);
  if (!country) throw new RangeError(`Unsupported calibrated country: ${cc}`);
  const rule = country.rule;
  const effTz = resolveEffectiveTimeZone(cc, timeZone, dateStr);
  const midMs = getLocalMidnightUtcMs(dateStr, effTz);
  const ramadan = isRamadanDate(dateStr, effTz);

  const exc = findCityException(cc, {
    id: cityId,
    studyCityId,
    city,
    asciiName,
    nativeName,
    lat,
    lng,
  });

  // Bahrain Supreme Council official unified two-point reference (CalendarBook 1448 AH, pp. 6-7):
  // Fajr & Sunrise from Eastmost Dilmunia/Muharraq (26.27°N, 50.68°E);
  // Dhuhr, Asr, Maghrib, Isha from Westmost Salman City (26.22°N, 50.44°E).
  const isBhTwoPoint = rule.elevMode === 'bh_zubarah_twopoint';
  const obs = isBhTwoPoint
    ? { lat: 26.22, lng: 50.44 }
    : exc?.localAnchorCoords
      ? { lat: Number(exc.localAnchorCoords.lat), lng: Number(exc.localAnchorCoords.lng) }
      : { lat: Number(lat), lng: Number(lng) };
  const obsEast = isBhTwoPoint ? { lat: 26.27, lng: 50.68 } : obs;
  let noon = midMs + 12 * 3600000;
  for (let i = 0; i < 5; i++) {
    const h = horizontalCoordinates(noon, obs);
    noon -= h.hourAngleDeg * 4 * MINUTE_MS;
  }
  let noonEast = noon;
  if (isBhTwoPoint) {
    noonEast = midMs + 12 * 3600000;
    for (let i = 0; i < 5; i++) {
      const h = horizontalCoordinates(noonEast, obsEast);
      noonEast -= h.hourAngleDeg * 4 * MINUTE_MS;
    }
  }
  const mb = noonEast - DAY_MS / 2;
  const ma = noon + DAY_MS / 2;
  const elev = exc?.localElevationM != null ? Math.max(0, Number(exc.localElevationM)) : Math.max(0, Number(elevationM) || 0);
  const dipDegSunrise = dipDegrees(elev, rule.elevMode, 'sunrise');
  const dipDegMaghrib = dipDegrees(elev, rule.elevMode, 'maghrib');
  const dipDeg = dipDegSunrise;
  const applyDipTwilight = rule.elevMode.endsWith('_twilight');
  const sunriseAlt = -0.833 - dipDegSunrise;
  const maghribAlt = -0.833 - dipDegMaghrib;
  const activeFajrAngle = exc?.localFajrAngle != null ? Number(exc.localFajrAngle) : rule.fajrAngle;
  const activeIshaAngle = exc?.localIshaAngle != null ? Number(exc.localIshaAngle) : rule.ishaSpec?.angle;
  const fajrAlt = -activeFajrAngle - (applyDipTwilight ? dipDeg : 0);

  const activeMadhab = madhab || rule.madhab || 'shafi';
  const activeEphemRefYear =
    exc && Object.hasOwn(exc, 'localEphemRefYear')
      ? exc.localEphemRefYear
      : rule.ephemRefYear;
  let rawMin;
  if (rule.ephemUtc0h) {
    // Daily 00:00 UTC single-epoch solar ephemeris (used by Turkey Diyanet & Oman MARA):
    // Solar declination and Equation of Time are evaluated once at 00:00 UTC for the day.
    const ephemMs = Date.parse(`${dateStr}T00:00:00Z`);
    const tzOffsetHr = (ephemMs - midMs) / 3600000;
    const h0 = horizontalCoordinates(ephemMs, obs);
    const dec = h0.declinationDeg * RAD;
    let ha = h0.hourAngleDeg;
    while (ha > 180) ha -= 360;
    while (ha < -180) ha += 360;
    let eotMin = ((ha / 15 + 12) - (obs.lng / 15)) * 60;
    while (eotMin > 720) eotMin -= 1440;
    while (eotMin < -720) eotMin += 1440;
    const noonMin = (12 + tzOffsetHr - obs.lng / 15) * 60 - eotMin;
    const latR = obs.lat * RAD;
    const haMin = (altDeg) => {
      const cosH = (Math.sin(altDeg * RAD) - Math.sin(latR) * Math.sin(dec)) / (Math.cos(latR) * Math.cos(dec));
      if (cosH < -1 || cosH > 1) return null;
      return (Math.acos(cosH) / RAD) * 4;
    };
    const shadowF = activeMadhab === 'hanafi' ? 2 : 1;
    const asrAltDeg = Math.atan(1 / (shadowF + Math.tan(Math.abs(latR - dec)))) / RAD;
    const fH = haMin(fajrAlt);
    const sH = haMin(sunriseAlt);
    const aH = haMin(asrAltDeg);
    const mH = haMin(maghribAlt);
    let ishaMinVal = null;
    if (rule.ishaSpec?.minutes != null && exc?.localIshaAngle == null) {
      const mins = ramadan && rule.ishaSpec.ramadanMinutes ? rule.ishaSpec.ramadanMinutes : rule.ishaSpec.minutes;
      ishaMinVal = mH != null ? noonMin + mH + mins : null;
    } else if (activeIshaAngle != null) {
      const iH = haMin(-activeIshaAngle - (applyDipTwilight ? dipDeg : 0));
      ishaMinVal = iH != null ? noonMin + iH : null;
    }
    rawMin = {
      fajr: fH != null ? noonMin - fH : null,
      sunrise: sH != null ? noonMin - sH : null,
      dhuhr: noonMin,
      asr: aH != null ? noonMin + aH : null,
      maghrib: mH != null ? noonMin + mH : null,
      isha: ishaMinVal,
    };
  } else if (activeEphemRefYear) {
    // Historical / perpetual reference-year solar ephemeris (used by Lebanon Dar al-Fatwa 1923 & Syria Awqaf Levant tables):
    const [, mPart, dPart] = String(dateStr).split('-').map(Number);
    const refYear = Number(activeEphemRefYear);
    const ephemMs = Date.UTC(refYear, mPart - 1, dPart, 10, 0, 0);
    const tzOffsetHr = (Date.parse(`${dateStr}T00:00:00Z`) - midMs) / 3600000;
    const h0 = horizontalCoordinates(ephemMs, obs);
    const dec = h0.declinationDeg * RAD;
    let ha = h0.hourAngleDeg;
    while (ha > 180) ha -= 360;
    while (ha < -180) ha += 360;
    let eotMin = ((ha / 15 + 2) - (obs.lng / 15)) * 60;
    while (eotMin > 720) eotMin -= 1440;
    while (eotMin < -720) eotMin += 1440;
    const noonMin = (12 + tzOffsetHr - obs.lng / 15) * 60 - eotMin;
    const latR = obs.lat * RAD;
    const haMin = (altDeg) => {
      const cosH = (Math.sin(altDeg * RAD) - Math.sin(latR) * Math.sin(dec)) / (Math.cos(latR) * Math.cos(dec));
      if (cosH < -1 || cosH > 1) return null;
      return (Math.acos(cosH) / RAD) * 4;
    };
    const shadowF = activeMadhab === 'hanafi' ? 2 : 1;
    const asrAltDeg = Math.atan(1 / (shadowF + Math.tan(Math.abs(latR - dec)))) / RAD;
    const fH = haMin(fajrAlt);
    const sH = haMin(sunriseAlt);
    const aH = haMin(asrAltDeg);
    const mH = haMin(maghribAlt);
    const iH = activeIshaAngle != null ? haMin(-activeIshaAngle - (applyDipTwilight ? dipDeg : 0)) : null;

    // Optional seasonal harmonic ihtiyat on Dhuhr & Asr (Dar al-Ifta Tripoli & North Lebanon 366-day index)
    let dhuhrHarmonic = 0;
    let asrHarmonic = 0;
    if (exc?.tripoliSeasonalIhtiyat) {
      const leadMonths = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      let dIdx = dPart - 1;
      for (let mi = 0; mi < mPart - 1; mi++) dIdx += leadMonths[mi];
      const cd = [3.088, 2.385, 0.152, 0.234, -0.179, -0.450, 0.089];
      const ca = [3.538, 0.486, 0.374, 1.409, -0.773, 1.114, 0.146];
      const evalH = (c) => {
        let v = c[0];
        for (let k = 1; 2 * k < c.length; k++) {
          const th = (2 * Math.PI * k * dIdx) / 366;
          v += c[2 * k - 1] * Math.cos(th) + c[2 * k] * Math.sin(th);
        }
        return v;
      };
      dhuhrHarmonic = evalH(cd);
      asrHarmonic = evalH(ca);
    }

    rawMin = {
      fajr: fH != null ? noonMin - fH : null,
      sunrise: sH != null ? noonMin - sH : null,
      dhuhr: noonMin + dhuhrHarmonic,
      asr: aH != null ? noonMin + aH + asrHarmonic : null,
      maghrib: mH != null ? noonMin + mH : null,
      isha: iH != null ? noonMin + iH : null,
    };
  } else {
    const fajrMs = findCrossing(mb, noonEast, obsEast, fajrAlt);
    const sunriseMs = findCrossing(mb, noonEast, obsEast, sunriseAlt);
    const asrMs = solveAsr(
      noon,
      ma,
      obs,
      activeMadhab === 'hanafi' ? 2 : 1,
      rule.elevMode === 'jo_iac_horizon',
      rule.elevMode === 'eg_esa_horizon',
      Boolean(rule.asrSignedZenith)
    );
    const maghribMs = findCrossing(noon, ma, obs, maghribAlt);

    let ishaMs = null;
    if (rule.ishaSpec?.minutes != null && exc?.localIshaAngle == null) {
      const mins = ramadan && rule.ishaSpec.ramadanMinutes ? rule.ishaSpec.ramadanMinutes : rule.ishaSpec.minutes;
      ishaMs = maghribMs != null ? maghribMs + mins * MINUTE_MS : null;
    } else if (activeIshaAngle != null) {
      const ishaAlt = -activeIshaAngle - (applyDipTwilight ? dipDeg : 0);
      ishaMs = findCrossing(noon, ma, obs, ishaAlt);
    }

    rawMin = {
      fajr: fajrMs != null ? (fajrMs - midMs) / 60000 : null,
      sunrise: sunriseMs != null ? (sunriseMs - midMs) / 60000 : null,
      dhuhr: (noon - midMs) / 60000,
      asr: asrMs != null ? (asrMs - midMs) / 60000 : null,
      maghrib: maghribMs != null ? (maghribMs - midMs) / 60000 : null,
      isha: ishaMs != null ? (ishaMs - midMs) / 60000 : null,
    };
  }

  if (rule.highLatRule === 'angle_based' && rawMin.sunrise != null && rawMin.maghrib != null) {
    // PrayTimes AngleBased high-latitude twilight guard (used by Kazakhstan QMDB above ~48.5°N in summer)
    const nightMin = 1440 - (rawMin.maghrib - rawMin.sunrise);
    const fajrPortion = (activeFajrAngle / 60) * nightMin;
    if (rawMin.fajr == null || (rawMin.sunrise - rawMin.fajr) > fajrPortion) {
      rawMin.fajr = rawMin.sunrise - fajrPortion;
    }
    if (activeIshaAngle != null) {
      const ishaPortion = (activeIshaAngle / 60) * nightMin;
      if (rawMin.isha == null || (rawMin.isha - rawMin.maghrib) > ishaPortion) {
        rawMin.isha = rawMin.maghrib + ishaPortion;
      }
    }
  }

  const activeOffsets =
    rule.northLatMin != null && Number(lat) >= Number(rule.northLatMin) && rule.northOffsets
      ? rule.northOffsets
      : rule.offsets;

  const prayers = {};
  for (const p of PRAYERS) {
    if (rawMin[p] == null) {
      prayers[p] = { min: null, timeMs: null, time24: '--:--', time12: 'غير متاح', offsetMin: 0 };
      continue;
    }
    const baseOff = Number(activeOffsets?.[p] || 0);
    const excOff = Number(exc?.localDeltaOffsets?.[p] || 0);
    const ramExtra =
      ramadan && Number(rule.ramadanMaghribExtraMin) &&
      (p === 'maghrib' || (p === 'isha' && rule.ishaSpec?.minutes != null))
        ? Number(rule.ramadanMaghribExtraMin)
        : 0;
    const totalOff = baseOff + excOff + ramExtra;
    const predMin = roundToMinute(rawMin[p] + totalOff, rule.rounding, p);
    prayers[p] = {
      min: predMin,
      timeMs: midMs + predMin * 60000,
      time24: formatMin24(predMin),
      time12: formatMin12(predMin),
      offsetMin: totalOff,
      baseOffsetMin: baseOff,
      exceptionOffsetMin: excOff,
    };
  }

  const weekday = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
  return {
    dateStr,
    countryCode: cc,
    timeZone: effTz,
    elevationM: elev,
    dipDeg: Number(dipDeg.toFixed(4)),
    ramadan,
    isFriday: weekday === 5,
    exceptionMatched: exc,
    prayers,
  };
}

function calculateCalibratedMonth({ countryCode, cityObj, year, month }) {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const rows = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    rows.push(
      calculateCalibratedDay({
        countryCode,
        lat: cityObj.lat,
        lng: cityObj.lng,
        elevationM: cityObj.elevationM || 0,
        timeZone: cityObj.timeZone,
        dateStr,
        cityId: cityObj.id,
        studyCityId: cityObj.studyCityId,
        city: cityObj.city,
        asciiName: cityObj.asciiName,
        nativeName: cityObj.nativeName,
      }),
    );
  }
  return rows;
}

module.exports = {
  PRAYERS,
  getCalibratedCountries,
  getCalibratedCountry,
  isCalibratedCountry,
  resolveEffectiveTimeZone,
  findCityException,
  resolveElevationFromGeo,
  calculateCalibratedDay,
  calculateCalibratedMonth,
};
