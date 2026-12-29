import { isFreeNow, parseMaxstayMinutes, streetVerdict } from '../src/services/parkingRules';

// Local times; the rules use the device clock
const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe('streetVerdict', () => {
  it('uses the Ottawa unsigned-street default when nothing is mapped', () => {
    const now = at(2026, 6, 10, 10); // Wednesday 10:00
    const verdict = streetVerdict({ kind: 'street', city: 'Ottawa' }, now);
    expect(verdict.leaveBy).toEqual(at(2026, 6, 10, 13));
  });

  it('uses the mapped limit instead of the default', () => {
    const now = at(2026, 6, 10, 10);
    const verdict = streetVerdict({ kind: 'street', city: 'Ottawa', maxstay: '1 h' }, now);
    expect(verdict.leaveBy).toEqual(at(2026, 6, 10, 11));
  });

  it('allows 6 hours on a statutory holiday', () => {
    // Christmas 2026 is a Friday
    const verdict = streetVerdict({ kind: 'street', city: 'Ottawa' }, at(2026, 12, 25, 10));
    expect(verdict.leaveBy).toEqual(at(2026, 12, 25, 16));
    expect(verdict.notes.map(n => n.key)).toContain('rules.ottawaHoliday');
  });

  it('has no time limit on a Gatineau street outside winter', () => {
    const verdict = streetVerdict({ kind: 'street', city: 'Gatineau' }, at(2026, 6, 10, 10));
    expect(verdict.leaveBy).toBeNull();
    expect(verdict.level).toBe('ok');
  });

  it('applies the Gatineau winter overnight ban', () => {
    // Tuesday Jan 13 2026, 02:00: inside the 0–6 h weekday ban
    const banned = streetVerdict({ kind: 'street', city: 'Gatineau' }, at(2026, 1, 13, 2));
    expect(banned.level).toBe('banned');
    expect(banned.allowedFrom).toEqual(at(2026, 1, 13, 6));
    // Same day at 20:00: allowed until midnight
    const evening = streetVerdict({ kind: 'street', city: 'Gatineau' }, at(2026, 1, 13, 20));
    expect(evening.leaveBy).toEqual(at(2026, 1, 14, 0));
  });

  it('warns that signs set the limit in a permit zone', () => {
    const verdict = streetVerdict({ kind: 'street', city: 'Ottawa', permit: 'Centretown West' }, at(2026, 6, 10, 10));
    expect(verdict.notes.map(({ key }) => key)).toEqual(['rules.permitZone']);
    expect(verdict.limitOnSign).toBe(true);
    // An hour by day is the careful guess, for reminders and lists
    expect(verdict.leaveBy).toEqual(at(2026, 6, 10, 11));
    expect(streetVerdict({ kind: 'street', city: 'Ottawa', permit: 'Centretown West' }, at(2026, 6, 10, 18, 30)).leaveBy)
      .toEqual(at(2026, 6, 11, 8));
  });

  it('gives the time once the limit in a permit zone is known, and warns of a ban that comes first', () => {
    const permit = { kind: 'street', city: 'Ottawa', permit: 'Centretown West' };
    const known = streetVerdict({ ...permit, maxstay: '2 h' }, at(2026, 6, 10, 10));
    expect(known.limitOnSign).toBeUndefined();
    expect(known.leaveBy).toEqual(at(2026, 6, 10, 12));
    const ban = { start: at(2026, 1, 13, 10, 30), end: null };
    const beforeBan = streetVerdict(permit, at(2026, 1, 13, 10), { ottawaBan: ban });
    expect(beforeBan.leaveBy).toEqual(ban.start);
    expect(beforeBan.notes.map(({ key }) => key)).toEqual(['rules.permitZone', 'rules.ottawaBanSoon']);
  });

  it('never offers a no-parking or unchecked road', () => {
    const now = at(2026, 6, 10, 10);
    expect(streetVerdict({ kind: 'noParking' }, now).level).toBe('banned');
    expect(streetVerdict({ kind: 'unknown' }, now).level).toBe('unclear');
  });
});

describe('paid blocks', () => {
  const paid = { kind: 'paid', city: 'Ottawa', maxStayHours: '2', meter: '510-1050|600-1050|' };

  it('charges while the meters run, up to the maximum stay', () => {
    const verdict = streetVerdict(paid, at(2026, 6, 10, 10));
    expect(verdict.level).toBe('pay');
    expect(verdict.leaveBy).toEqual(at(2026, 6, 10, 12));
  });

  it('lets a car stay for free once the meters stop', () => {
    // Paid at 16:30, free from 17:30; the by-law limit ends before 19:00 is reached
    const verdict = streetVerdict(paid, at(2026, 6, 10, 16, 30));
    expect(verdict.level).toBe('pay');
    expect(verdict.leaveBy).toEqual(at(2026, 6, 11, 8, 30));
  });

  it('is free in the evening until the meters start again', () => {
    const verdict = streetVerdict(paid, at(2026, 6, 10, 20));
    expect(verdict.level).toBe('limited');
    expect(verdict.leaveBy).toEqual(at(2026, 6, 11, 8, 30));
    expect(isFreeNow(paid, at(2026, 6, 10, 20))).toBe(true);
  });

  it('still applies the 6 h limit on a free Sunday', () => {
    expect(streetVerdict(paid, at(2026, 6, 14, 10)).leaveBy).toEqual(at(2026, 6, 14, 16));
  });

  it('does not call rush hour free', () => {
    const rush = { ...paid, meter: '510-930|600-1050|' };
    const verdict = streetVerdict(rush, at(2026, 6, 10, 16));
    expect(verdict.level).toBe('unclear');
    expect(verdict.leaveBy).toBeNull();
    expect(isFreeNow(rush, at(2026, 6, 10, 16))).toBe(false);
    // Paying at 15:00 means leaving by 15:30, not 17:00
    expect(streetVerdict(rush, at(2026, 6, 10, 15)).leaveBy).toEqual(at(2026, 6, 10, 15, 30));
  });

  it('stays paid when the hours are unknown, and reads "2 HR"', () => {
    const verdict = streetVerdict({ kind: 'paid', maxStayHours: '2 HR' }, at(2026, 6, 14, 22));
    expect(verdict.level).toBe('pay');
    expect(verdict.leaveBy).toEqual(at(2026, 6, 15, 0));
  });
});

describe('a declared Ottawa ban', () => {
  const ban = { start: at(2026, 1, 15, 19), end: at(2026, 1, 16, 7) };
  const street = { kind: 'street', city: 'Ottawa' };

  it('closes Ottawa streets while it runs', () => {
    const verdict = streetVerdict(street, at(2026, 1, 15, 22), { ottawaBan: ban });
    expect(verdict.level).toBe('banned');
    expect(verdict.allowedFrom).toEqual(ban.end);
    expect(streetVerdict({ kind: 'paid', meter: '510-1050||' }, at(2026, 1, 15, 22), { ottawaBan: ban }).level).toBe('banned');
  });

  it('has no reopening time once it is overdue', () => {
    const verdict = streetVerdict(street, at(2026, 1, 16, 8), { ottawaBan: ban });
    expect(verdict.level).toBe('banned');
    expect(verdict.allowedFrom).toBeNull();
  });

  it('shortens the stay before it starts', () => {
    const verdict = streetVerdict(street, at(2026, 1, 15, 17), { ottawaBan: ban });
    expect(verdict.level).toBe('limited');
    expect(verdict.leaveBy).toEqual(ban.start);
    expect(verdict.notes.map(n => n.key)).toContain('rules.ottawaBanSoon');
  });

  it('spares exempt streets and Gatineau', () => {
    const now = at(2026, 1, 15, 22);
    expect(streetVerdict({ ...street, banExempt: 1 }, now, { ottawaBan: ban }).level).toBe('limited');
    expect(streetVerdict({ kind: 'street', city: 'Gatineau' }, now, { ottawaBan: ban }).level).toBe('limited');
  });
});

describe('short limits', () => {
  it('reads fractions of an hour', () => {
    expect(parseMaxstayMinutes('0.5 h')).toBe(30);
    expect(parseMaxstayMinutes('0.25 h')).toBe(15);
    expect(parseMaxstayMinutes('.75 h')).toBe(45);
    expect(parseMaxstayMinutes('1.5 hours')).toBe(90);
    expect(parseMaxstayMinutes('1,5 h')).toBe(90);
  });
});
