'use strict';

const { DAY_MS, MINUTE_MS, RAD, solarCoordinates, horizontalCoordinates, validateObserver } = require('./solar-position.cjs');
const { resolveProfile } = require('./regional-profiles.cjs');

const HORIZON = -0.833;
const NIGHT_RULES = { middle: () => 1 / 2, seventh: () => 1 / 7, angle: (angle) => angle / 60 };
const dateFormatters = new Map();

function localDate(time, timeZone) {
  if (!dateFormatters.has(timeZone)) {
    dateFormatters.set(timeZone, new Intl.DateTimeFormat('en-CA', {
      timeZone, calendar: 'gregory', numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }));
  }
  const parts = Object.fromEntries(dateFormatters.get(timeZone).formatToParts(time).map(({ type, value }) => [type, value]));
  return parts.year.padStart(4, '0') + '-' + parts.month + '-' + parts.day;
}

// Solve transit against the equation of time at the actual instant.
function transit(meanTransit) {
  let time = meanTransit;
  for (let i = 0; i < 4; i++) time = meanTransit - solarCoordinates(time).equationOfTimeMinutes * MINUTE_MS;
  return time;
}

function findMeanNoon(date, timeZone, longitude) {
  const midnight = Date.parse(date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(midnight) ||
      new Date(midnight).toISOString().slice(0, 10) !== date || date.startsWith('0000')) {
    throw new RangeError('Expected a real Gregorian date in YYYY-MM-DD format');
  }
  const meanNoon = midnight + (720 - longitude * 4) * MINUTE_MS;
  for (const days of [0, -1, 1]) {
    const candidate = meanNoon + days * DAY_MS;
    if (localDate(transit(candidate), timeZone) === date) return candidate;
  }
  throw new RangeError('No solar noon on this civil date for the supplied longitude and time zone');
}

function root(start, end, value, rising) {
  const sign = rising ? 1 : -1;
  if (sign * value(start) >= 0 || sign * value(end) <= 0) return null;
  while (end - start > 50) {
    const middle = (start + end) / 2;
    if (sign * value(middle) < 0) start = middle;
    else end = middle;
  }
  return (start + end) / 2;
}

// At high latitudes altitude can turn slightly before or after the meridian.
function turningPoint(center, altitude, maximum) {
  let left = center - DAY_MS / 6;
  let right = center + DAY_MS / 6;
  const sign = maximum ? 1 : -1;
  while (right - left > 1_000) {
    const first = (2 * left + right) / 3;
    const second = (left + 2 * right) / 3;
    if (sign * altitude(first) < sign * altitude(second)) left = first;
    else right = second;
  }
  return (left + right) / 2;
}

function solarDay(meanNoon, observer) {
  const noon = transit(meanNoon);
  const position = (time) => horizontalCoordinates(time, observer);
  const altitude = (time) => position(time).altitudeDeg;
  const refine = Math.abs(observer.lat) >= 60 && Math.abs(observer.lat) < 90;
  const before = transit(meanNoon - DAY_MS / 2);
  const after = transit(meanNoon + DAY_MS / 2);
  const peak = refine ? turningPoint(noon, altitude, true) : noon;
  const morningStart = refine ? turningPoint(before, altitude, false) : before;
  const eveningEnd = refine ? turningPoint(after, altitude, false) : after;
  return {
    noon,
    morning: (angle) => root(morningStart, peak, (time) => altitude(time) - angle, true),
    evening: (angle) => root(peak, eveningEnd, (time) => altitude(time) - angle, false),
    afternoon: (factor) => root(noon, eveningEnd, (time) => {
      const sun = position(time);
      if (sun.altitudeDeg <= 0) return sun.altitudeDeg - 1;
      const noonShadow = Math.tan(Math.abs(observer.lat - sun.declinationDeg) * RAD);
      const target = Math.atan(1 / (factor + noonShadow)) / RAD;
      return sun.altitudeDeg - target;
    }, false),
  };
}

function event(time, status = 'computed') {
  return time === null ? { time: null, status: 'unresolved' } : { time: Math.round(time), status };
}

function calculatePrayerTimes(options) {
  const { date, timeZone, lat, lng, ramadan = false, highLatitudeRule = 'none' } = options;
  const observer = { lat, lng };
  validateObserver(observer);
  if (typeof timeZone !== 'string' || !timeZone) throw new TypeError('An explicit time zone is required');
  if (typeof ramadan !== 'boolean') throw new TypeError('ramadan must be a boolean');
  if (highLatitudeRule !== 'none' && !Object.hasOwn(NIGHT_RULES, highLatitudeRule)) {
    throw new RangeError('Unknown high-latitude rule');
  }
  const { profile, selection } = resolveProfile(options);
  const madhab = options.madhab ?? profile.madhab;
  if (madhab !== 'shafi' && madhab !== 'hanafi') throw new RangeError('Unknown Asr convention');
  const meanNoon = findMeanNoon(date, timeZone, lng);
  const day = solarDay(meanNoon, observer);
  const height = options.horizonElevationMetres ?? 0;
  if (!Number.isFinite(height) || height < 0) throw new RangeError('Expected a non-negative horizon elevation');
  const earthRadius = 6_371_000;
  const horizon = HORIZON - Math.acos(earthRadius / (earthRadius + height)) / RAD;
  const sunrise = day.morning(horizon);
  const sunset = day.evening(horizon);
  const interval = profile.isha.minutes;
  const ishaMinutes = ramadan ? profile.isha.ramadanMinutes ?? interval : interval;
  let fajr = event(day.morning(-profile.fajrAngle));
  let isha = interval === undefined
    ? event(day.evening(-profile.isha.angle))
    : event(sunset === null ? null : sunset + ishaMinutes * MINUTE_MS, 'fixed-interval');

  if (highLatitudeRule !== 'none') {
    const portion = NIGHT_RULES[highLatitudeRule];
    if (fajr.time === null && sunrise !== null) {
      const previousSunset = solarDay(meanNoon - DAY_MS, observer).evening(horizon);
      if (previousSunset !== null && previousSunset < sunrise) {
        fajr = event(sunrise - (sunrise - previousSunset) * portion(profile.fajrAngle), 'estimated');
      }
    }
    if (interval === undefined && isha.time === null && sunset !== null) {
      const nextSunrise = solarDay(meanNoon + DAY_MS, observer).morning(horizon);
      if (nextSunrise !== null && nextSunrise > sunset) {
        isha = event(sunset + (nextSunrise - sunset) * portion(profile.isha.angle), 'estimated');
      }
    }
  }

  return {
    date, timeZone, profile, selection, madhab, highLatitudeRule,
    prayers: {
      fajr,
      sunrise: event(sunrise),
      dhuhr: event(day.noon),
      asr: event(day.afternoon(madhab === 'hanafi' ? 2 : 1)),
      maghrib: event(sunset),
      isha,
    },
  };
}

module.exports = { calculatePrayerTimes };
