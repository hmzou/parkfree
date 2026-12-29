import { t } from '../i18n';
import { formatWhen } from '../i18n/time';
import type { RuleNote, StreetVerdict } from './parkingRules';

/** One set of words for "can I park here?", shared by every card and list. */

function headlineKey(verdict: StreetVerdict): string {
  switch (verdict.level) {
    case 'banned': return verdict.allowedFrom ? 'bannedUntil' : 'banned';
    case 'unclear': return 'signs';
    case 'pay': return verdict.leaveBy ? 'payUntil' : 'pay';
    default: return verdict.limitOnSign ? 'freeSignLimit' : verdict.leaveBy ? 'freeUntil' : 'freeNoLimit';
  }
}

function headlineTime(verdict: StreetVerdict): Date | null {
  return verdict.level === 'banned' ? verdict.allowedFrom : verdict.leaveBy;
}

/** "Free now · until 3:40 p.m." */
export function verdictHeadline(verdict: StreetVerdict, now: Date): string {
  const time = headlineTime(verdict);
  return t(`verdict.${headlineKey(verdict)}`, time ? { time: formatWhen(time, now) } : undefined);
}

/** "free until 3:40 p.m.", to follow a street name or a distance */
export function verdictShort(verdict: StreetVerdict, now: Date): string {
  const time = headlineTime(verdict);
  return t(`verdict.short.${headlineKey(verdict)}`, time ? { time: formatWhen(time, now) } : undefined);
}

function noteText(note: RuleNote, verdict: StreetVerdict, now: Date): string {
  const until = verdict.meter?.until;
  if (until && (note.key === 'rules.meterOn' || note.key === 'rules.meterOff')) {
    return t(`${note.key}Until`, { time: formatWhen(until, now) });
  }
  return t(note.key, note.params);
}

/** The reasons behind the verdict, most important first. */
export function verdictNotes(verdict: StreetVerdict, now: Date): string[] {
  return verdict.notes.map(note => noteText(note, verdict, now));
}
