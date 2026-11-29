'use strict';

const FCNA = 'https://fiqhcouncil.org/the-suggested-calculation-method-for-fajr-and-isha/';
const angles = (fajrAngle, ishaAngle) => ({ fajrAngle, isha: Object.freeze({ angle: ishaAngle }) });
const interval = (fajrAngle, minutes, ramadanMinutes) => ({
  fajrAngle,
  isha: Object.freeze({ minutes, ramadanMinutes }),
});

// Profiles with the same angles can still have different authorities or Asr conventions.
const groups = [
  [angles(12, 12), [
    ['france-uoif', 'institutional-preset', FCNA],
  ]],
  [angles(13, 13), [
    ['fcna-canada', 'institutional', FCNA],
  ]],
  [angles(15, 15), [
    ['fcna-usa', 'institutional', FCNA],
    ['kazakhstan', 'documented-angles', 'https://www.muftyat.kz/kk/namaz_times/', 'hanafi'],
  ]],
  [angles(16.5, 17), [
    ['yemen', 'calibrated', 'https://yemenawqaf.org/prayer-times'],
  ]],
  [angles(17.7, 14), [
    ['iran', 'institutional-preset'],
  ]],
  [angles(18, 16), [
    ['kyrgyzstan', 'calibrated', 'https://muftiyat.kg/', 'hanafi'],
  ]],
  [angles(18, 17), [
    ['mwl', 'institutional-preset', FCNA],
    ['turkey', 'fajr-documented', 'https://dinhizmetleri.diyanet.gov.tr/Documents/FETVALAR-2018.pdf'],
    ['algeria', 'software-preset'],
  ]],
  [angles(18, 17.5), [
    ['kuwait', 'software-preset'],
  ]],
  [angles(18, 18), [
    ['karachi', 'software-preset', FCNA, 'hanafi'],
    ['malaysia', 'software-preset'],
    ['tunisia', 'software-preset'],
  ]],
  [angles(18.2, 18.2), [
    ['dubai', 'software-preset'],
  ]],
  [angles(17.9, 18.2), [
    ['jordan-calibrated', 'provisional-fit', 'https://www.awqaf.gov.jo/ar/Pages/PrayerTime'],
  ]],
  [angles(19, 17), [
    ['morocco', 'software-preset'],
  ]],
  [angles(19.5, 17.5), [
    ['egypt', 'documented-angles', 'https://www.dar-alifta.org/ar/fatwa/details/13816/'],
  ]],
  [angles(20, 18), [
    ['indonesia', 'fajr-documented', 'https://kemenag.go.id/nasional/kriteria-waktu-subuh-20-derajat-benar-secara-fikih-dan-sains-qq3pfh'],
    ['singapore', 'software-preset', FCNA],
  ]],
  [interval(18.5, 90, 120), [
    ['umm-al-qura', 'software-preset', FCNA],
  ]],
  [interval(18, 90), [
    ['qatar', 'software-preset'],
  ]],
];

const profiles = Object.freeze(Object.fromEntries(groups.flatMap(([rule, members]) =>
  members.map(([id, evidence, source = null, madhab = 'shafi']) => [
    id, Object.freeze({ id, ...rule, evidence, source, madhab }),
  ]),
)));

const countryPresets = Object.freeze({
  JO: 'jordan-calibrated',
  MA: 'morocco', EG: 'egypt', SD: 'egypt', MR: 'egypt',
  DZ: 'algeria', TN: 'tunisia', YE: 'yemen',
  SO: 'mwl', DJ: 'mwl', KM: 'mwl', IQ: 'mwl', SY: 'mwl', LB: 'mwl', PS: 'mwl', LY: 'mwl',
  OM: 'mwl', BH: 'mwl', AE: 'umm-al-qura',
  TR: 'turkey', AL: 'turkey', BA: 'turkey', BG: 'turkey', GR: 'turkey', XK: 'turkey',
  ME: 'turkey', MK: 'turkey', RO: 'turkey', RS: 'turkey', HR: 'turkey', SI: 'turkey', AZ: 'turkey',
  SA: 'umm-al-qura', KW: 'kuwait', QA: 'qatar',
  PK: 'karachi', IN: 'karachi', BD: 'karachi', AF: 'karachi', LK: 'karachi', NP: 'karachi', MV: 'karachi',
  IR: 'iran',
  KZ: 'kazakhstan', KG: 'kyrgyzstan', UZ: 'mwl', TJ: 'mwl', TM: 'mwl',
  ID: 'indonesia', MY: 'malaysia', SG: 'singapore', BN: 'singapore',
  FR: 'france-uoif', CA: 'fcna-canada', US: 'fcna-usa', MX: 'fcna-usa',
});

function resolveProfile({ profileId, countryCode, cityKey } = {}) {
  if (profileId != null) {
    if (!Object.hasOwn(profiles, profileId)) throw new RangeError('Unknown prayer profile: ' + profileId);
    return { profile: profiles[profileId], selection: 'explicit' };
  }
  const country = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  if (country === 'AE' && cityKey === 'dubai') return { profile: profiles.dubai, selection: 'city-preset' };
  if (Object.hasOwn(countryPresets, country)) return { profile: profiles[countryPresets[country]], selection: 'country-preset' };
  return { profile: profiles.mwl, selection: 'fallback' };
}

module.exports = { profiles, resolveProfile };
