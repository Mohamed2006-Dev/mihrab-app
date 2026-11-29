'use strict';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const RAD = Math.PI / 180;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const wrap360 = (degrees) => ((degrees % 360) + 360) % 360;
const wrap180 = (degrees) => wrap360(degrees + 180) - 180;
const clamp = (value) => Math.max(-1, Math.min(1, value));

// Independent implementation of the published USNO equations.
// https://aa.usno.navy.mil/faq/sun_approx
function solarCoordinates(instant) {
  const time = instant instanceof Date ? instant.getTime() : instant;
  if (!Number.isFinite(time)) throw new TypeError('Expected a Date or UTC milliseconds');

  const days = (time - J2000_MS) / DAY_MS;
  const anomaly = wrap360(357.529 + 0.98560028 * days) * RAD;
  const meanLongitude = wrap360(280.459 + 0.98564736 * days);
  const longitude = wrap360(meanLongitude + 1.915 * Math.sin(anomaly) + 0.020 * Math.sin(2 * anomaly)) * RAD;
  const obliquity = (23.439 - 0.00000036 * days) * RAD;
  const rightAscension = wrap360(Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude)) / RAD);

  return {
    rightAscensionDeg: rightAscension,
    declinationDeg: Math.asin(Math.sin(obliquity) * Math.sin(longitude)) / RAD,
    equationOfTimeMinutes: wrap180(meanLongitude - rightAscension) * 4,
  };
}

function validateObserver(observer) {
  if (!Number.isFinite(observer?.lat) || Math.abs(observer.lat) > 90 ||
      !Number.isFinite(observer.lng) || Math.abs(observer.lng) > 180) {
    throw new RangeError('Expected lat within ±90 and lng within ±180');
  }
}

function horizontalCoordinates(time, observer) {
  const solar = solarCoordinates(time);
  const hourAngleDeg = wrap180(time / MINUTE_MS / 4 + solar.equationOfTimeMinutes / 4 + observer.lng - 180);
  const hourAngle = hourAngleDeg * RAD;
  const declination = solar.declinationDeg * RAD;
  const latitude = observer.lat * RAD;
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const north = Math.sin(declination) * Math.cos(latitude) -
    Math.cos(declination) * Math.cos(hourAngle) * Math.sin(latitude);
  const up = Math.sin(latitude) * Math.sin(declination) +
    Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return {
    ...solar,
    hourAngleDeg,
    altitudeDeg: Math.asin(clamp(up)) / RAD,
    azimuthDeg: Math.hypot(east, north) < 1e-12 ? null : wrap360(Math.atan2(east, north) / RAD),
  };
}

function solarPosition(instant, observer) {
  validateObserver(observer);
  return horizontalCoordinates(instant instanceof Date ? instant.getTime() : instant, observer);
}

module.exports = { DAY_MS, MINUTE_MS, RAD, solarCoordinates, solarPosition, horizontalCoordinates, validateObserver };
