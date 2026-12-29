import { getLocale, t } from '../i18n';
import { prettyRoad } from '../i18n/roads';
import { ParkingRecord, ParkingSession, ParkingSpot } from '../types';
import { sessionTimes } from './localSession';
import type { StreetVerdict } from './parkingRules';
import { describePlate } from './signs/describe';
import { decodeSign } from './signs/plate';
import { verdictHeadline } from './verdictText';

type PositionInfo = Pick<ParkingRecord, 'positionSource' | 'accuracyMeters' | 'dataAsOf'>;

/** Record for "I parked here" on a street line: the line's rule as the card showed it. */
export function buildStreetRecord(
  info: Record<string, unknown> & { kind: string },
  verdict: StreetVerdict,
  position: PositionInfo,
  now: Date = new Date(),
): ParkingRecord {
  const basis = verdict.limitOnSign && info.basis !== 'osm' ? 'city' : typeof info.basis === 'string'
    ? info.basis
    : info.kind === 'paid' || info.kind === 'free15' || info.basis === 'permit' ? 'city' : 'default';
  return {
    road: typeof info.road === 'string' ? info.road : null,
    city: info.city === 'Gatineau' ? 'Gatineau' : 'Ottawa',
    kind: info.kind,
    basis,
    verdict: verdictHeadline(verdict, now),
    leaveBy: verdict.limitOnSign ? null : verdict.leaveBy?.toISOString() ?? null,
    maxstay: typeof info.maxstay === 'string' ? info.maxstay : null,
    ...(typeof info.sign === 'string' ? { sign: info.sign } : {}),
    ...position,
    locale: getLocale(),
  };
}

/** Record for parking at a pin (lot, garage or mapped street spot). */
export function buildSpotRecord(spot: ParkingSpot, position: PositionInfo, now: Date = new Date()): ParkingRecord {
  return {
    road: null,
    city: spot.city,
    kind: spot.type,
    basis: spot.source,
    verdict: spot.rule ? verdictHeadline(spot.rule, now) : '',
    leaveBy: spot.rule?.leaveBy?.toISOString() ?? null,
    maxstay: spot.timeRestrictions ?? null,
    ...position,
    locale: getLocale(),
  };
}

function formatDateTime(date: Date): string {
  return date.toLocaleString(t('common.dateLocale'), {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  });
}

function basisText(record: ParkingRecord): string {
  switch (record.basis) {
    case 'osm': return t('record.basisOsm');
    case 'default': return t(record.city === 'Gatineau' ? 'record.basisDefaultGatineau' : 'record.basisDefaultOttawa');
    case 'city': return t('record.basisCity');
    case 'ambassador': return t('record.basisAmbassador');
    case 'driver': return t('record.basisDriver');
    default: return t('record.basisOther');
  }
}

export interface RecordLine {
  label: string;
  value: string;
}

/** The server never saw this session, so only the phone's clock vouches for it. */
function onlyOnPhone(session: ParkingSession): boolean {
  return !!session.localOnly || !!session.pending;
}

/**
 * The record as labelled lines, in the app's current language. `phoneEnds` is
 * when the car really left, for departures the server heard about late.
 */
export function recordLines(session: ParkingSession, phoneEnds?: Record<string, string>): RecordLine[] {
  const r = session.record;
  const { start, end, serverStart, serverEnd } = sessionTimes(session, phoneEnds);
  const stamp = (date: Date, server: Date | null) =>
    (server || onlyOnPhone(session) ? `${formatDateTime(date)} (${t('record.phoneClock')})` : formatDateTime(date));

  const lines: RecordLine[] = [
    { label: t('record.id'), value: session.id },
    { label: t('record.parkedAt'), value: stamp(start, serverStart) },
  ];
  if (serverStart) lines.push({ label: t('record.serverStart'), value: formatDateTime(serverStart) });
  lines.push({ label: t('record.leftAt'), value: end ? stamp(end, serverEnd) : t('record.stillParked') });
  if (serverEnd) lines.push({ label: t('record.serverEnd'), value: formatDateTime(serverEnd) });

  const road = prettyRoad(r?.road);
  const at = `${session.lat.toFixed(5)}, ${session.lng.toFixed(5)}`;
  const [lat, lng] = at.split(', ');
  lines.push(
    { label: t('record.location'), value: `${road ? `${road}, ` : ''}${r?.city ?? session.spotCity ?? ''} (${at})` },
    { label: t('record.mapLink'), value: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=19/${lat}/${lng}` },
  );
  if (r) {
    lines.push({
      label: t('record.position'),
      value: r.positionSource === 'gps' && r.accuracyMeters !== null
        ? t('record.positionGps', { meters: Math.round(r.accuracyMeters) })
        : t('record.positionMap'),
    });
    lines.push({ label: t('record.ruleShown'), value: r.verdict });
    if (r.leaveBy) lines.push({ label: t('record.allowedUntil'), value: formatDateTime(new Date(r.leaveBy)) });
    if (r.maxstay) lines.push({ label: t('record.postedLimit'), value: r.maxstay });
    const plates = decodeSign(r.sign);
    if (plates) lines.push({ label: t('record.sign'), value: plates.map(describePlate).join('\n') });
    lines.push({ label: t('record.ruleSource'), value: basisText(r) });
    if (r.dataAsOf) lines.push({ label: t('record.dataAsOf'), value: formatDateTime(new Date(r.dataAsOf)) });
  }
  if (end && r?.leaveBy) {
    const over = end.getTime() > Date.parse(r.leaveBy);
    lines.push({ label: t('record.withinLimit'), value: t(over ? 'record.no' : 'record.yes') });
  }
  return lines;
}

/** How far the record can be trusted: which clock set its times. */
export function integrityText(session: ParkingSession, phoneEnds?: Record<string, string>): string {
  if (onlyOnPhone(session)) return t('record.integrityPhone');
  const { serverStart, serverEnd } = sessionTimes(session, phoneEnds);
  return t(serverStart || serverEnd ? 'record.integrityLate' : 'record.integrity');
}

/** Plain text to share or print, with a note on how the times were recorded. */
export function recordText(session: ParkingSession, phoneEnds?: Record<string, string>): string {
  const body = recordLines(session, phoneEnds).map(l => `${l.label}: ${l.value}`).join('\n');
  return `${t('record.title')}\n\n${body}\n\n${integrityText(session, phoneEnds)}\n${t('record.disclaimer')}`;
}
