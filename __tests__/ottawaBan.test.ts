import { banStatus, noticesFromFeed, parseBanNotice } from '../src/services/ottawaBan';

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);
const parse = (text: string, postedAt: Date) => parseBanNotice(text, postedAt, 'https://example.test/1');

describe('parseBanNotice', () => {
  it('reads an overnight ban', () => {
    const notice = parse(
      'A winter weather parking ban will be in effect tonight, January 15, from 7 pm to 7 am tomorrow morning.',
      at(2026, 1, 15, 8, 52),
    );
    expect(notice).toMatchObject({
      kind: 'declared', start: at(2026, 1, 15, 19), end: at(2026, 1, 16, 7), exactStart: true,
    });
  });

  it('accepts the other ways the City words the same hours', () => {
    const posted = at(2026, 1, 15, 8);
    for (const text of [
      'A winter weather parking ban will be in effect tonight, January 15, between 7 pm until 7 am.',
      'REMINDER - A winter weather parking ban will be in effect tonight, January 15, at 7 pm. No parking on streets until 7 am.',
      'A winter weather parking ban will be in effect tonight at 7 p.m.',
    ]) {
      expect(parse(text, posted)).toMatchObject({ start: at(2026, 1, 15, 19), end: at(2026, 1, 16, 7) });
    }
  });

  it('reads a daytime ban announced the day before, ignoring the forecast', () => {
    const notice = parse(
      'We expect 10 - 15 cm of snow tonight. A winter weather parking ban will be in effect starting tomorrow, January 11 from 10 am until 7 pm.',
      at(2026, 1, 10, 15, 35),
    );
    expect(notice).toMatchObject({ start: at(2026, 1, 11, 10), end: at(2026, 1, 11, 19) });
  });

  it('uses "tomorrow" when no date is given', () => {
    const notice = parse('A parking ban will be in effect tomorrow from 10 am to 7 pm.', at(2026, 1, 10, 15));
    expect(notice?.start).toEqual(at(2026, 1, 11, 10));
  });

  it('crosses the new year', () => {
    const notice = parse('A parking ban will be in effect tomorrow, January 1, from 10 am to 7 pm.', at(2026, 12, 31, 15));
    expect(notice?.start).toEqual(at(2027, 1, 1, 10));
  });

  it('reads a reminder that only gives the end', () => {
    const notice = parse('REMINDER - A parking ban will be in effect today, January 11 until 7 pm.', at(2026, 1, 11, 9));
    expect(notice).toMatchObject({ end: at(2026, 1, 11, 19), exactStart: false });
  });

  it('recognises a lifted ban', () => {
    const posted = at(2026, 1, 16, 7, 5);
    expect(parse('The winter weather parking ban is now lifted.', posted)?.kind).toBe('lifted');
    expect(parse('The winter weather parking ban has been lifted.', posted)?.kind).toBe('lifted');
  });

  it('ignores posts that only mention bans', () => {
    const posted = at(2026, 12, 14, 11);
    expect(parse('Crews are out. A winter weather parking ban is not in effect but please move your car.', posted)).toBeNull();
    expect(parse('To get updates about winter weather parking bans, follow us or download the app.', posted)).toBeNull();
    expect(parse('Free skating is in effect at City rinks from 10 am.', posted)).toBeNull();
  });

  it('tells an explanation from a declaration', () => {
    const posted = at(2026, 1, 15, 8);
    expect(parse('Find out when a winter weather parking ban is in effect: follow us.', posted)).toBeNull();
    expect(parse('Check whether the parking ban is in effect before you park.', posted)).toBeNull();
    expect(parse(
      'When a parking ban is in effect, cars may be towed. A winter weather parking ban will be in effect tonight from 7 pm to 7 am.',
      posted,
    )).toMatchObject({ start: at(2026, 1, 15, 19), end: at(2026, 1, 16, 7) });
    expect(parse(
      'If you park on the street, take note: a winter weather parking ban will be in effect tonight from 7 pm to 7 am.',
      posted,
    )?.kind).toBe('declared');
  });

  it('keeps a declared ban whose hours it cannot read', () => {
    const posted = at(2026, 1, 15, 8);
    expect(parse('A winter weather parking ban is in effect.', posted)).toMatchObject({
      kind: 'declared', start: posted, end: null,
    });
  });
});

describe('parseBanNotice in French', () => {
  const parseFr = (text: string, postedAt: Date) => parseBanNotice(text, postedAt, 'https://example.test/2', 'fr');

  it('reads the hours the City gives', () => {
    expect(parseFr(
      "L’interdiction hivernale de stationnement est en vigueur aujourd'hui le lundi 26 janvier de 10 h à 19 h.",
      at(2026, 1, 26, 9, 50),
    )).toMatchObject({ start: at(2026, 1, 26, 10), end: at(2026, 1, 26, 19) });
    expect(parseFr(
      'Une interdiction hivernale de stationnement sera en vigueur demain le lundi 26 janvier, dès 10 h. Ne pas stationner dans les rues jusqu’à 19 h.',
      at(2026, 1, 25, 13, 35),
    )).toMatchObject({ start: at(2026, 1, 26, 10), end: at(2026, 1, 26, 19) });
    expect(parseFr(
      'RAPPEL - Une interdiction hivernale de stationnement sera en vigueur ce soir, le 15 janvier, dès 19 h, jusqu’à 7 h demain.',
      at(2026, 1, 15, 19),
    )).toMatchObject({ start: at(2026, 1, 15, 19), end: at(2026, 1, 16, 7) });
    expect(parseFr(
      'Une interdiction hivernale de stationnement sera en vigueur demain, le 1er janvier, de 10 h à 19 h.',
      at(2026, 12, 31, 15),
    )?.start).toEqual(at(2027, 1, 1, 10));
  });

  it('knows when a ban is over or not declared', () => {
    const posted = at(2026, 1, 27, 9);
    expect(parseFr('L’interdiction hivernale de stationnement n’est plus en vigueur.', posted)?.kind).toBe('lifted');
    expect(parseFr("L'interdiction hivernale de stationnement est levée.", posted)?.kind).toBe('lifted');
    expect(parseFr('Aucune interdiction hivernale de stationnement n’est en vigueur.', posted)).toBeNull();
    expect(parseFr('Respectez les panneaux temporaires d’interdiction de stationnement.', posted)).toBeNull();
    // Posted on 2026-12-14, before any snow
    expect(parseFr(
      'Pour savoir quand une interdiction hivernale de stationnement est en vigueur:\n- suivez-nous sur les réseaux sociaux',
      posted,
    )).toBeNull();
    expect(parseFr('Lorsqu’une interdiction de stationnement est en vigueur, déplacez votre véhicule.', posted)).toBeNull();
  });
});

describe('banStatus', () => {
  const declared = parse('A parking ban will be in effect today, January 11 from 10 am to 7 pm.', at(2026, 1, 11, 6))!;
  const reminder = parse('REMINDER - A parking ban will be in effect today, January 11 until 7 pm.', at(2026, 1, 11, 9))!;
  const lifted = parse('The parking ban is now lifted.', at(2026, 1, 11, 19, 5))!;

  it('goes from scheduled to active to lifted', () => {
    const all = [lifted, reminder, declared];
    expect(banStatus(all, at(2026, 1, 11, 5)).state).toBe('none');
    expect(banStatus(all, at(2026, 1, 11, 8)).state).toBe('scheduled');
    expect(banStatus(all, at(2026, 1, 11, 12)).state).toBe('active');
    expect(banStatus(all, at(2026, 1, 11, 19, 10)).state).toBe('none');
  });

  it('keeps the announced start when a reminder leaves it out', () => {
    const status = banStatus([declared, reminder], at(2026, 1, 11, 9, 30));
    expect(status.state).toBe('scheduled');
    expect(status.start).toEqual(at(2026, 1, 11, 10));
  });

  it('stays in force past its end until the City lifts it, for a while', () => {
    expect(banStatus([declared], at(2026, 1, 11, 20)).state).toBe('overdue');
    expect(banStatus([declared], at(2026, 1, 12, 2)).state).toBe('none');
  });

  it('drops a ban without hours after half a day', () => {
    const vague = parse('A parking ban is in effect.', at(2026, 1, 11, 6))!;
    expect(banStatus([vague], at(2026, 1, 11, 12)).state).toBe('active');
    expect(banStatus([vague], at(2026, 1, 11, 19)).state).toBe('none');
  });
});

describe('noticesFromFeed', () => {
  const post = (handle: string, extra = {}) => ({
    post: {
      uri: 'at://did:plc:x/app.bsky.feed.post/abc',
      author: { handle },
      record: { text: 'A parking ban is in effect.', createdAt: '2026-01-11T15:00:00.000Z' },
    },
    ...extra,
  });

  it('trusts only the City’s own posts', () => {
    expect(noticesFromFeed({ feed: [post('en.ottawa.ca')] })).toHaveLength(1);
    expect(noticesFromFeed({ feed: [post('someone.bsky.social')] })).toHaveLength(0);
    // The French account posts in French; English text there is not a notice
    expect(noticesFromFeed({ feed: [post('fr.ottawa.ca')] })).toHaveLength(0);
    expect(noticesFromFeed({ feed: [post('en.ottawa.ca', { reason: { $type: 'repost' } })] })).toHaveLength(0);
  });

  it('refuses an unexpected answer instead of reporting "no ban"', () => {
    expect(() => noticesFromFeed({ error: 'x' })).toThrow();
  });
});
