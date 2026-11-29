'use strict';

// Station elevations used in the official-calendar comparison. These are
// proxies for the named city locations, not certified Ministry parameters.
// https://wmo.int/sites/default/files/OBSERVATION_REQUIREMENTS_FOR_THE_SEE-MHEWS-A_FINAL.pdf
const stations = Object.freeze([
  { meters: 780, aliases: ['عمان', 'amman'] },
  { meters: 616, aliases: ['اربد', 'irbid'] },
  { meters: 53, aliases: ['العقبة', 'عقبة', 'aqaba', 'al aqaba'] },
  { meters: 521, aliases: ['الازرق', 'ازرق', 'azraq', 'al azraq'] },
]);

function jordanHorizonElevation(location) {
  if (location.countryCode !== 'JO' || location.calculationMethodSelection === 'manual') return undefined;
  const name = location.city?.normalize('NFD').replace(/\p{Mark}/gu, '').trim().toLowerCase();
  return stations.find(station => station.aliases.includes(name))?.meters;
}

module.exports = { jordanHorizonElevation };
