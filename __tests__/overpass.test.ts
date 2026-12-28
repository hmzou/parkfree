import { OverpassElement, parseOverpassElements, runOverpassQuery } from '../scripts/lib/overpass';

const OTTAWA = { lat: 45.4215, lon: -75.6972 };

function node(id: number, tags: Record<string, string>, at = OTTAWA): OverpassElement {
  return { type: 'node', id, lat: at.lat, lon: at.lon + id * 0.001, tags: { amenity: 'parking', ...tags } };
}

describe('parseOverpassElements', () => {
  it('keeps fee=no spots as confirmed free', () => {
    const [spot] = parseOverpassElements([node(1, { fee: 'no' })]);
    expect(spot.id).toBe('osm_node_1');
    expect(spot.feeRequired).toBe(false);
    expect(spot.feeUnknown).toBe(false);
  });

  it('flags spots with no fee tag as unconfirmed', () => {
    const [spot] = parseOverpassElements([node(1, { parking: 'surface' })]);
    expect(spot.type).toBe('lot');
    expect(spot.feeUnknown).toBe(true);
  });

  it('flags fee=no spots with a conditional fee as unconfirmed', () => {
    const [spot] = parseOverpassElements([
      node(1, { fee: 'no', 'fee:conditional': 'yes @ (Mo-Fr 08:00-18:00)' }),
    ]);
    expect(spot.feeUnknown).toBe(true);
  });

  it('drops paid spots, including time-based fee values', () => {
    expect(parseOverpassElements([
      node(1, { fee: 'yes' }),
      node(2, { fee: 'Mo-Fr 08:00-18:00' }),
    ])).toHaveLength(0);
  });

  it('drops untagged garages but keeps garages tagged free', () => {
    const spots = parseOverpassElements([
      node(1, { parking: 'multi-storey' }),
      node(2, { parking: 'underground', fee: 'no' }),
    ]);
    expect(spots.map(s => s.id)).toEqual(['osm_node_2']);
    expect(spots[0].type).toBe('garage');
  });

  it('drops restricted access', () => {
    const restricted = ['private', 'customers', 'permit', 'delivery', 'no'];
    expect(parseOverpassElements(
      restricted.map((access, i) => node(i + 1, { fee: 'no', access })),
    )).toHaveLength(0);
  });

  it('keeps lots of the next towns without giving them a city, and drops what is farther away', () => {
    const spots = parseOverpassElements([
      node(0, { fee: 'no' }, { lat: 45.5010, lon: -75.7850 }), // Chelsea
      node(0, { fee: 'no' }, { lat: 45.0170, lon: -75.6430 }), // Kemptville
      node(0, { fee: 'no' }, { lat: 45.1480, lon: -75.6000 }), // Osgoode
    ]);
    expect(spots.map(s => s.city)).toEqual(['Unknown', 'Ottawa']);
  });

  it('uses the way centre and drops elements without coordinates', () => {
    const spots = parseOverpassElements([
      { type: 'way', id: 7, center: { lat: OTTAWA.lat, lon: OTTAWA.lon }, tags: { amenity: 'parking', fee: 'no' } },
      { type: 'way', id: 8, tags: { amenity: 'parking', fee: 'no' } },
    ]);
    expect(spots.map(s => s.id)).toEqual(['osm_way_7']);
  });

  it('deduplicates spots at the same coordinates', () => {
    const a: OverpassElement = { type: 'node', id: 1, ...OTTAWA, tags: { amenity: 'parking', fee: 'no' } };
    const b: OverpassElement = { ...a, id: 2 };
    expect(parseOverpassElements([a, b])).toHaveLength(1);
  });

  it('drops spots outside Ottawa and Gatineau', () => {
    const toronto = { lat: 43.6532, lon: -79.3832 };
    expect(parseOverpassElements([node(1, { fee: 'no' }, toronto)])).toHaveLength(0);
  });

  it('treats untyped parking as a lot and street_side as street', () => {
    const spots = parseOverpassElements([
      node(1, { fee: 'no' }),
      node(2, { fee: 'no', parking: 'street_side' }),
      node(3, { fee: 'no', parking: 'lane' }),
    ]);
    expect(spots.map(s => s.type)).toEqual(['lot', 'street', 'street']);
  });

  it('reads time limits and seasonal bans', () => {
    const [spot] = parseOverpassElements([
      node(1, { fee: 'no', maxstay: '2 hours', 'parking:condition:winter': 'no_parking' }),
    ]);
    expect(spot.timeRestrictions).toBe('Max 2 hours');
    expect(spot.seasonalBan).toBe(true);
  });
});

describe('runOverpassQuery', () => {
  const realFetch = global.fetch;
  // Fresh module per test: the service remembers which mirror answered last
  let runQuery: typeof runOverpassQuery;
  beforeEach(() => {
    jest.isolateModules(() => {
      runQuery = require('../scripts/lib/overpass').runOverpassQuery;
    });
  });
  afterEach(() => { global.fetch = realFetch; });

  const okResponse = (elements: OverpassElement[]) =>
    ({ ok: true, status: 200, json: async () => ({ elements }) }) as Response;

  it('falls back to the next mirror when the first is unreachable', async () => {
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(okResponse([node(1, { fee: 'no' })]));
    global.fetch = fetchMock;

    const elements = await runQuery('query');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(elements.map(element => element.id)).toEqual([1]);
  });

  it('starts the next request at the mirror that answered', async () => {
    const fetchMock = jest.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(okResponse([]));
    global.fetch = fetchMock;

    await runQuery('query');
    await runQuery('query');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe(fetchMock.mock.calls[1][0]);
  });

  it('falls back when the first mirror returns an HTTP error', async () => {
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({ ok: false, status: 504 } as Response)
      .mockResolvedValueOnce(okResponse([]));
    global.fetch = fetchMock;

    await expect(runQuery('query')).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws the last error when every mirror fails', async () => {
    global.fetch = jest.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: false, status: 504 } as Response);

    await expect(runQuery('query', { rounds: 1 })).rejects.toThrow("OpenStreetMap didn't answer: HTTP 504");
  });

  it('starts over after every mirror failed', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    global.fetch = fetchMock;
    await expect(runQuery('query', { rounds: 1 })).rejects.toThrow();
    const mirrors = fetchMock.mock.calls.length;
    fetchMock.mockResolvedValue(okResponse([node(7, {})])).mockClear();
    for (let i = 0; i < mirrors; i++) fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(runQuery('query', { rounds: 2, pauseMs: 0 })).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(mirrors + 1);
  });

  it('does not take a cut-off answer for a complete one', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3' }),
    } as Response);
    await expect(runQuery('query', { rounds: 1 })).rejects.toThrow('timed out');
  });
});
