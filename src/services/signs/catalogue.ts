import type { SignPlate } from './plate';

/**
 * The official parking signs of both provinces, so a scanned sign can be named
 * and looked up. Codes and Ontario's names come from Ontario Traffic Manual
 * Book 5 (December 2021, chapter 13), Quebec's from the Ministère des
 * Transports' sign directory. The app draws its own simplified versions.
 */
export type Province = 'ON' | 'QC';

type Bilingual = { en: string; fr: string };

export interface OfficialSign {
  code: string;
  province: Province;
  name: Bilingual;
  meaning: Bilingual;
  /** Official sheet */
  link: string;
  /** What to draw */
  example: SignPlate;
}

const ONTARIO_MANUAL = 'https://safetymedia.com/content/pdf/Ontario-Traffic-Manual-Book-5-Regulatory-Signs.pdf';
const page = (number: number) => `${ONTARIO_MANUAL}#page=${number}`;
const quebec = (id: number) => `https://www.rsr.transports.gouv.qc.ca/Dispositifs/Details.aspx?cid=${id}`;

const WEEKDAYS = [1, 2, 3, 4, 5];
const plate = (action: SignPlate['action'], rest: Partial<SignPlate> = {}): SignPlate => ({
  action, limit: null, paid: false, times: [], season: null, except: [], schoolDays: false, tow: false, ...rest,
});
const byDay = { times: [{ days: WEEKDAYS, hours: [] }] };
const rushHour = { times: [{ days: WEEKDAYS, hours: [[420, 540]] as [number, number][] }] };
const daytime = { times: [{ days: WEEKDAYS, hours: [[540, 1020]] as [number, number][] }] };

export const OFFICIAL_SIGNS: OfficialSign[] = [
  {
    code: 'Rb-51', province: 'ON', link: page(163), example: plate('noParking'),
    name: { en: 'No Parking', fr: 'Stationnement interdit' },
    meaning: {
      en: 'No parking at any time. You may stop briefly to load or let someone out.',
      fr: 'Stationnement interdit en tout temps. Vous pouvez arrêter brièvement pour charger ou déposer quelqu’un.',
    },
  },
  {
    code: 'Rb-51A', province: 'ON', link: page(163), example: plate('noParking', byDay),
    name: { en: 'No Parking (with days)', fr: 'Stationnement interdit (avec jours)' },
    meaning: {
      en: 'No parking on the days shown. Other days follow the city’s usual rules.',
      fr: 'Stationnement interdit les jours indiqués. Les autres jours, les règles habituelles de la ville s’appliquent.',
    },
  },
  {
    code: 'Rb-52', province: 'ON', link: page(163), example: plate('noParking', rushHour),
    name: { en: 'No Parking (with days and times)', fr: 'Stationnement interdit (avec jours et heures)' },
    meaning: {
      en: 'No parking during the hours shown. Outside them, the city’s usual rules apply.',
      fr: 'Stationnement interdit pendant les heures indiquées. En dehors, les règles habituelles de la ville s’appliquent.',
    },
  },
  {
    code: 'Rb-53', province: 'ON', link: page(165), example: plate('parking', { limit: 120, ...daytime }),
    name: { en: 'Parking Restricted (days, times and duration)', fr: 'Stationnement limité (jours, heures et durée)' },
    meaning: {
      en: 'You may park for the time shown. The limit counts only during the days and hours on the sign.',
      fr: 'Vous pouvez stationner pendant la durée indiquée. La limite ne compte que les jours et heures du panneau.',
    },
  },
  {
    code: 'Rb-54', province: 'ON', link: page(165), example: plate('noStanding'),
    name: { en: 'No Standing', fr: 'Immobilisation interdite' },
    meaning: {
      en: 'You may stop only to pick up or drop off passengers, not to load or wait.',
      fr: 'Vous pouvez arrêter seulement pour prendre ou déposer des passagers, pas pour charger ni attendre.',
    },
  },
  {
    code: 'Rb-54A', province: 'ON', link: page(165), example: plate('noStanding', rushHour),
    name: { en: 'No Standing (with days and times)', fr: 'Immobilisation interdite (avec jours et heures)' },
    meaning: {
      en: 'During the hours shown, you may stop only to pick up or drop off passengers.',
      fr: 'Pendant les heures indiquées, vous pouvez arrêter seulement pour prendre ou déposer des passagers.',
    },
  },
  {
    code: 'Rb-55', province: 'ON', link: page(165), example: plate('noStopping'),
    name: { en: 'No Stopping', fr: 'Arrêt interdit' },
    meaning: {
      en: 'You may not stop at all, even for a moment, unless traffic or police make you.',
      fr: 'Vous ne pouvez pas arrêter, même un instant, sauf si la circulation ou la police l’exige.',
    },
  },
  {
    code: 'Rb-55A', province: 'ON', link: page(166), example: plate('noStopping', byDay),
    name: { en: 'No Stopping (with days)', fr: 'Arrêt interdit (avec jours)' },
    meaning: { en: 'You may not stop at all on the days shown.', fr: 'Vous ne pouvez pas arrêter les jours indiqués.' },
  },
  {
    code: 'Rb-56', province: 'ON', link: page(166), example: plate('noStopping', rushHour),
    name: { en: 'No Stopping (with days and times)', fr: 'Arrêt interdit (avec jours et heures)' },
    meaning: {
      en: 'You may not stop at all during the hours shown. Cars are often towed at rush hour.',
      fr: 'Vous ne pouvez pas arrêter pendant les heures indiquées. Le remorquage est fréquent aux heures de pointe.',
    },
  },
  {
    code: 'Rb-57', province: 'ON', link: page(164), example: plate('noParking', { tow: true }),
    name: { en: 'No Parking, Snow Route', fr: 'Stationnement interdit, voie de déneigement' },
    meaning: {
      en: 'Keep this street clear when snow is being removed, or your car may be towed.',
      fr: 'Laissez cette rue libre pendant le déneigement, sinon votre voiture peut être remorquée.',
    },
  },
  {
    code: 'Rb-93', province: 'ON', link: page(172), example: plate('noParking', { except: ['accessible'] }),
    name: { en: 'Accessible Parking Permit', fr: 'Permis de stationnement accessible' },
    meaning: {
      en: 'Only for vehicles showing an accessible parking permit.',
      fr: 'Réservé aux véhicules affichant un permis de stationnement accessible.',
    },
  },
  {
    code: 'Rb-122A', province: 'ON', link: page(170), example: plate('noParking', { except: ['delivery'] }),
    name: { en: 'Loading Zone, Commercial Vehicles', fr: 'Zone de chargement, véhicules commerciaux' },
    meaning: {
      en: 'Only for commercial vehicles that are loading or unloading.',
      fr: 'Réservé aux véhicules commerciaux en chargement ou déchargement.',
    },
  },
  {
    code: 'Rb-122B', province: 'ON', link: page(171), example: plate('noParking', { except: ['dropOff'] }),
    name: { en: 'Loading Zone, General Vehicles', fr: 'Zone de chargement, tous véhicules' },
    meaning: {
      en: 'Any vehicle may stop here to load or unload, but not park.',
      fr: 'Tout véhicule peut s’y arrêter pour charger ou décharger, mais pas stationner.',
    },
  },
  {
    code: 'Rb-130', province: 'ON', link: page(176), example: plate('noParking', { except: ['electric'] }),
    name: { en: 'No Parking Except While Charging', fr: 'Stationnement interdit sauf pendant la recharge' },
    meaning: {
      en: 'Only for electric vehicles that are plugged in and charging.',
      fr: 'Réservé aux véhicules électriques branchés et en recharge.',
    },
  },
  {
    code: 'P-150-1', province: 'QC', link: quebec(13433), example: plate('noParking'),
    name: { en: 'No parking', fr: 'Stationnement réglementé (interdit)' },
    meaning: {
      en: 'No parking at any time in the direction of the arrow.',
      fr: 'Stationnement interdit en tout temps, dans la direction de la flèche.',
    },
  },
  {
    code: 'P-150-2', province: 'QC', link: quebec(34934), example: plate('noParking', daytime),
    name: { en: 'No parking (with hours)', fr: 'Stationnement réglementé (avec heures)' },
    meaning: {
      en: 'No parking during the hours and days shown. Outside them, parking is allowed.',
      fr: 'Stationnement interdit pendant les heures et les jours indiqués. En dehors, il est permis.',
    },
  },
  {
    code: 'P-150-4', province: 'QC', link: quebec(13441),
    example: plate('noParking', { times: [{ days: [2], hours: [[480, 720]] }], season: [401, 1201] }),
    name: { en: 'No parking (hours and season)', fr: 'Stationnement réglementé (heures et mois)' },
    meaning: {
      en: 'No parking during the hours shown, only between the two dates. Usually for street cleaning or snow.',
      fr: 'Stationnement interdit aux heures indiquées, seulement entre les deux dates. Souvent pour le nettoyage ou la neige.',
    },
  },
  {
    code: 'P-150-5', province: 'QC', link: quebec(13442), example: plate('noParking', { except: ['accessible'] }),
    name: { en: 'Accessible parking', fr: 'Stationnement réservé aux personnes handicapées' },
    meaning: {
      en: 'Only for vehicles showing an accessible parking permit.',
      fr: 'Réservé aux véhicules affichant une vignette pour personnes handicapées.',
    },
  },
  {
    code: 'P-150-7', province: 'QC', link: quebec(13446), example: plate('parking', { limit: 60, ...daytime }),
    name: { en: 'Parking allowed', fr: 'Stationnement autorisé' },
    meaning: {
      en: 'You may park here, for the time shown if there is one.',
      fr: 'Vous pouvez stationner ici, pour la durée indiquée s’il y en a une.',
    },
  },
  {
    code: 'P-150-9', province: 'QC', link: quebec(13451), example: plate('parking', { paid: true }),
    name: { en: 'Paid parking', fr: 'Stationnement tarifé' },
    meaning: { en: 'You may park here if you pay.', fr: 'Vous pouvez stationner ici si vous payez.' },
  },
  {
    code: 'P-150-10', province: 'QC', link: quebec(24317), example: plate('noParking', { except: ['electric'] }),
    name: { en: 'Electric vehicles only', fr: 'Stationnement réservé aux véhicules électriques' },
    meaning: { en: 'Only for electric vehicles.', fr: 'Réservé aux véhicules électriques.' },
  },
  {
    code: 'P-160-1', province: 'QC', link: quebec(13458), example: plate('noStopping'),
    name: { en: 'No stopping', fr: 'Arrêt interdit' },
    meaning: {
      en: 'You may not stop at all, even with the engine running.',
      fr: 'Vous ne pouvez pas arrêter, même si le moteur tourne.',
    },
  },
];

const byCode = new Map(OFFICIAL_SIGNS.map(sign => [sign.code, sign]));

function codeFor({ action, except, times, season, limit, paid }: SignPlate, province: Province): string | null {
  const hasHours = times.some(({ hours }) => hours.length > 0);
  if (province === 'QC') {
    if (action === 'noStopping') return 'P-160-1';
    if (action === 'parking') return paid ? 'P-150-9' : 'P-150-7';
    if (action !== 'noParking') return null;
    if (except.includes('accessible')) return 'P-150-5';
    if (except.includes('electric')) return 'P-150-10';
    if (season) return 'P-150-4';
    return times.length > 0 ? 'P-150-2' : 'P-150-1';
  }
  switch (action) {
    case 'noStopping': return hasHours ? 'Rb-56' : times.length > 0 ? 'Rb-55A' : 'Rb-55';
    case 'noStanding': return times.length > 0 ? 'Rb-54A' : 'Rb-54';
    case 'noParking':
      if (except.includes('accessible')) return 'Rb-93';
      if (except.includes('electric')) return 'Rb-130';
      if (except.includes('delivery')) return 'Rb-122A';
      if (except.includes('dropOff')) return 'Rb-122B';
      return hasHours ? 'Rb-52' : times.length > 0 ? 'Rb-51A' : 'Rb-51';
    // Pay signs are the city's own design, not in the provincial manual
    default: return limit !== null && !paid ? 'Rb-53' : null;
  }
}

/** The official sign this plate is, if the province's list has one. */
export function officialSign(plateRead: SignPlate, province: Province): OfficialSign | null {
  const code = codeFor(plateRead, province);
  return code ? byCode.get(code) ?? null : null;
}
