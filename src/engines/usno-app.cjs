'use strict';

const { calculatePrayerTimes } = require('./prayer-times.cjs');
const { jordanHorizonElevation } = require('./jordan-horizon.cjs');
const {
  isCalibratedCountry,
  calculateCalibratedDay,
  resolveElevationFromGeo,
} = require('./calibrated-engine.cjs');

const profileIds = {
  Habous: 'morocco',
  Morocco: 'morocco',
  UmmAlQura: 'umm-al-qura',
  Egyptian: 'egypt',
  MuslimWorldLeague: 'mwl',
  NorthAmerica: 'fcna-usa',
  Karachi: 'karachi',
  Turkey: 'turkey',
  Dubai: 'dubai',
  Kuwait: 'kuwait',
  Qatar: 'qatar',
};

function prayerOptions(location, config, date, timeZone) {
  const { lat, lng, countryCode, city } = location;
  const profileId = location.calculationMethodSelection === 'manual' ? profileIds[location.calculationMethod] : undefined;
  const cityKey = ['دبي', 'dubai'].includes(city?.trim().toLowerCase()) ? 'dubai' : undefined;
  const madhab = config?.experimentalAsr?.[countryCode];
  let ramadan = false;
  try {
    ramadan =
      new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
        timeZone,
        month: 'numeric',
      })
        .formatToParts(new Date(date + 'T12:00:00Z'))
        .find((part) => part.type === 'month')?.value === '9';
  } catch (_) {}
  return {
    lat,
    lng,
    date,
    timeZone,
    countryCode,
    cityKey,
    profileId,
    madhab,
    ramadan,
    horizonElevationMetres: jordanHorizonElevation(location),
    highLatitudeRule: Math.abs(Number(lat)) >= 48 ? 'angle' : 'none',
  };
}

function resolveCountryCitiesFallback(cc) {
  if (typeof globalThis.window !== 'undefined' && Array.isArray(globalThis.window.__MIHRAB_GEOGRAPHY_CITIES__?.[cc])) {
    return globalThis.window.__MIHRAB_GEOGRAPHY_CITIES__[cc];
  }
  return [];
}

function appPrayerTimes(location, config, date, timeZone, adjustments = {}) {
  const cc = String(location?.countryCode || '').trim().toUpperCase();
  if (isCalibratedCountry(cc) && location?.calculationMethodSelection !== 'manual') {
    const elevationM = Number.isFinite(Number(location.elevationM))
      ? Number(location.elevationM)
      : resolveElevationFromGeo(location, resolveCountryCitiesFallback(cc));
    const cal = calculateCalibratedDay({
      countryCode: cc,
      lat: location.lat,
      lng: location.lng,
      elevationM,
      timeZone: location.timeZone || timeZone,
      dateStr: date,
      cityId: location.id,
      studyCityId: location.studyCityId,
      city: location.city,
      asciiName: location.asciiName,
      nativeName: location.nativeName,
      madhab: config?.experimentalAsr?.[cc],
    });
    return Object.fromEntries(
      Object.entries(cal.prayers).map(([key, value]) => [
        key,
        new Date(value.timeMs === null ? NaN : value.timeMs + (Number(adjustments[key]) || 0) * 60000),
      ]),
    );
  }

  const result = calculatePrayerTimes(prayerOptions(location, config, date, timeZone));
  return Object.fromEntries(
    Object.entries(result.prayers).map(([key, value]) => [
      key,
      new Date(value.time === null ? NaN : value.time + (Number(adjustments[key]) || 0) * 60000),
    ]),
  );
}

module.exports = { prayerOptions, appPrayerTimes };
