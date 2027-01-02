import { OTHER_SIDE } from '../scripts/curbs';
import {
  fillOtherSides, joinBlocks, markBanExempt, markPermitAreas, nameFromRoads, onePerCurb, onPublicStreets, openToCars,
  uncheckedAtRushHour, undrawnBlocks, withoutCrossovers,
} from '../scripts/lib/streets';
import { street } from './support/lines';

const DEFAULT = { kind: 'street', basis: 'default', city: 'Ottawa' };
const UNCHECKED = { kind: 'unknown', city: 'Ottawa' };
const describeAll = (streets: GeoJSON.Feature[]) => streets.map(({ properties }) => properties);

describe('road names', () => {
  it('takes the official name of the road a line follows', () => {
    const roads = [street({ road: 'av. Third Ave.' }, [0, 0], [200, 0]), street({ road: 'rue Bank St.' }, [100, -200], [100, 200])];
    const [unnamed, longForm, other, meters] = describeAll(nameFromRoads([
      street({ kind: 'street' }, [0, 4], [200, 4]),
      street({ kind: 'street', road: 'Third Avenue' }, [0, 4], [200, 4]),
      // A lane beside the road keeps its own name
      street({ kind: 'street', road: 'Glebe Lane' }, [0, 6], [200, 6]),
      street({ kind: 'paid', road: 'BANK' }, [115, -150], [115, 150]),
    ], roads));
    expect(unnamed?.road).toBe('av. Third Ave.');
    expect(longForm?.road).toBe('av. Third Ave.');
    expect(other?.road).toBe('Glebe Lane');
    expect(meters?.road).toBe('rue Bank St.');
  });

  it('leaves a line that only crosses named roads without a name', () => {
    const roads = [street({ road: 'BANK ST' }, [100, -200], [100, 200])];
    expect(nameFromRoads([street({ kind: 'street' }, [0, 0], [200, 0])], roads)[0].properties?.road).toBeUndefined();
  });
});

describe('permit areas', () => {
  const area = [street({ area: 'Glebe', areaFr: 'Glebe' }, [0, 0], [200, 0]), street({ area: 'Hintonburg', areaFr: 'Hintonburg (fr)' }, [0, 500], [200, 500])];

  it('names the area on the streets inside it', () => {
    const [inside, french, outside] = describeAll(markPermitAreas([
      street(DEFAULT, [0, 2], [200, 2]),
      street({ ...DEFAULT, basis: 'osm', curb: 1 }, [0, 498], [200, 498]),
      street(DEFAULT, [0, 100], [200, 100]),
    ], area));
    expect(inside).toEqual({ ...DEFAULT, permit: 'Glebe' });
    expect(french).toMatchObject({ basis: 'osm', permit: 'Hintonburg', permitFr: 'Hintonburg (fr)' });
    expect(outside).toEqual(DEFAULT);
  });

  it('answers a bigger road nobody checked, but not a sign that could not be read', () => {
    const [road, sign, banned] = describeAll(markPermitAreas([
      street(UNCHECKED, [0, 2], [200, 2]),
      street({ ...UNCHECKED, basis: 'osm', curb: 1 }, [0, 2], [200, 2]),
      street({ kind: 'noParking', basis: 'osm', curb: 1 }, [0, 2], [200, 2]),
    ], area));
    expect(road).toEqual({ kind: 'street', basis: 'permit', city: 'Ottawa', permit: 'Glebe' });
    expect(sign).toEqual({ ...UNCHECKED, basis: 'osm', curb: 1 });
    expect(banned?.permit).toBeUndefined();
  });
});

describe('streets with rush-hour signs', () => {
  const onBank = ({ properties }: GeoJSON.Feature) => properties?.road === 'rue Bank St.';
  const permit = { kind: 'street', basis: 'permit', city: 'Ottawa', permit: 'Glebe East', permitFr: 'Glebe-Est' };
  const bank = { road: 'rue Bank St.' };

  it('are not free because of a permit area or the default rule', () => {
    const streets = [street({ ...permit, ...bank }, [0, 0], [200, 0]), street({ ...DEFAULT, ...bank, curb: 1 }, [0, 0], [200, 0])];
    expect(describeAll(uncheckedAtRushHour(streets, onBank))).toEqual([{ ...UNCHECKED, ...bank }, { ...UNCHECKED, ...bank, curb: 1 }]);
  });

  it('keep what the signs, the meters and other streets say', () => {
    const streets = [
      street({ ...DEFAULT, ...bank, basis: 'osm', permit: 'Glebe East' }, [0, 0], [200, 0]),
      street({ kind: 'paid', ...bank }, [0, 0], [200, 0]),
      street({ kind: 'noParking', ...bank }, [0, 0], [200, 0]),
      street({ ...permit, road: 'av. Third Ave.' }, [0, 0], [200, 0]),
    ];
    expect(uncheckedAtRushHour(streets, onBank)).toEqual(streets);
  });
});

describe('winter bans', () => {
  it('marks the blocks where cars may stay', () => {
    const exempt = [street({}, [0, 0], [200, 0])];
    const [open, elsewhere, banned] = describeAll(markBanExempt([
      street({ kind: 'paid' }, [0, 8], [200, 8]),
      street({ kind: 'paid' }, [0, 100], [200, 100]),
      street({ kind: 'noParking' }, [0, 0], [200, 0]),
    ], exempt));
    expect(open).toEqual({ kind: 'paid', banExempt: 1 });
    expect(elsewhere).toEqual({ kind: 'paid' });
    expect(banned).toEqual({ kind: 'noParking' });
  });
});

describe('one answer per curb', () => {
  it('replaces the default rule where somebody mapped the curbs', () => {
    const curbs = [
      street({ kind: 'noParking', basis: 'osm', curb: -1 }, [0, 3], [200, 3]),
      street({ kind: 'street', basis: 'osm', curb: 1 }, [0, 3], [200, 3]),
    ];
    const roads = [street(DEFAULT, [0, 0], [200, 0]), street(DEFAULT, [200, 0], [500, 0])];
    expect(describeAll(onePerCurb(curbs, roads, []))).toEqual([DEFAULT, curbs[0].properties, curbs[1].properties]);
  });

  it('never shows a block with meters as free too', () => {
    const paid = street({ kind: 'paid', curb: 1 }, [0, 10], [200, 10]);
    const kept = onePerCurb(
      [street({ kind: 'street', basis: 'osm', curb: 1 }, [0, 0], [200, 0]), street({ kind: 'noParking', basis: 'osm', curb: -1 }, [0, 0], [200, 0])],
      [street(DEFAULT, [0, 0], [200, 0]), street(UNCHECKED, [0, 0], [200, 0])],
      [paid],
    );
    expect(describeAll(kept).map(own => own?.kind)).toEqual(['noParking', 'paid']);
  });

  it('keeps a road nobody checked out of the way of any answer, and shows it elsewhere', () => {
    const roads = [street(UNCHECKED, [0, 0], [200, 0]), street(UNCHECKED, [200, 0], [400, 0])];
    const curbs = [street({ kind: 'noParking', basis: 'osm', curb: 1 }, [0, 0], [200, 0])];
    expect(describeAll(onePerCurb(curbs, roads, []))).toEqual([UNCHECKED, curbs[0].properties]);
  });
});

describe('streets closed to cars', () => {
  const mall = street({ road: 'Sparks Street' }, [0, 0], [200, 0]);

  it('leaves out a street that is a pedestrian mall or private road today', () => {
    const open = openToCars([
      street({ ...DEFAULT, road: 'rue Sparks St.' }, [0, 3], [200, 3]),
      // The same street goes on for cars
      street({ ...DEFAULT, road: 'rue Sparks St.' }, [200, 3], [500, 3]),
    ], [mall]);
    expect(open).toHaveLength(1);
    expect(open[0].geometry).toEqual(street({}, [200, 3], [500, 3]).geometry);
  });

  it('keeps a street that only runs beside a closed one, or has no name', () => {
    const roads = [street({ ...DEFAULT, road: 'rue Queen St.' }, [0, 8], [200, 8]), street(DEFAULT, [0, 2], [200, 2])];
    expect(openToCars(roads, [mall])).toEqual(roads);
  });

  it('keeps the no-parking line of a bus road', () => {
    const lyon = street({ kind: 'noParking', city: 'Ottawa', road: 'rue Lyon St. N.' }, [0, 3], [200, 3]);
    expect(openToCars([lyon], [street({ road: 'Lyon Street North' }, [0, 0], [200, 0])])).toEqual([lyon]);
  });
});

describe('crossovers of a divided road', () => {
  const queen = { ...DEFAULT, road: 'rue Queen St.' };
  // The cities draw every road from junction to junction
  const half = (x: number) => [[-100, 0], [0, 100]].map(([from, to]) => street({ kind: 'unknown', road: 'rue Elgin St.' }, [x, from], [x, to]));

  it('are left out, because they are the inside of a junction', () => {
    const blocks = [street(queen, [-150, 0], [0, 0]), street(queen, [25, 0], [180, 0])];
    const crossover = street(queen, [0, 0], [25, 0]);
    expect(withoutCrossovers([...half(0), ...half(25), ...blocks, crossover])).toEqual([...half(0), ...half(25), ...blocks]);
  });

  it('are neither short blocks between two streets nor crescents, and permit signs allow parking', () => {
    const roads = [
      ...half(0),
      ...half(25),
      street({ ...queen, permit: 'Centretown' }, [0, 0], [25, 0]),
      street({ kind: 'unknown', road: 'rue Metcalfe St.' }, [-20, 0], [-20, 90]),
      street(queen, [-20, 0], [0, 0]),
      street({ ...DEFAULT, road: 'crois. Elgin Cres.' }, [0, 0], [-40, 50], [0, 100]),
    ];
    expect(withoutCrossovers(roads)).toEqual(roads);
  });
});

describe('blocks without meters', () => {
  const queen = { ...DEFAULT, road: 'rue Queen St.' };
  const meters = street({ kind: 'paid', curb: 1, road: 'rue Queen St.' }, [10, 6], [60, 6]);
  const answer = (road: GeoJSON.Feature, ...paid: GeoJSON.Feature[]) => describeAll(onePerCurb([], [road], paid))[0];
  const unchecked = { kind: 'unknown', city: 'Ottawa', road: 'rue Queen St.' };

  it('are not free by default beside meters of their own street', () => {
    expect(answer(street(queen, [80, 0], [230, 0]), meters)).toEqual(unchecked);
    // Meters on a part of the block itself
    expect(answer(street(queen, [0, 0], [250, 0]), meters)).toEqual(unchecked);
  });

  it('are not free by default with meters on two other streets around them', () => {
    const block = street({ ...DEFAULT, road: 'rue Metcalfe St.' }, [80, 0], [80, 150]);
    const albert = street({ kind: 'paid', curb: 1, road: 'rue Albert St.' }, [10, 150], [60, 150]);
    expect(answer(block, meters, albert)?.kind).toBe('unknown');
    // A side street of one shopping street
    expect(answer(block, meters)?.kind).toBe('street');
  });

  it('stay free where most of the block is further away, and where the City gives permits', () => {
    expect(answer(street(queen, [80, 0], [480, 0]), meters)).toEqual(queen);
    const permit = { ...queen, permit: 'Centretown' };
    expect(answer(street(permit, [80, 0], [230, 0]), meters)).toEqual(permit);
  });

  it('are not free by default where every block has signs, except with permits', () => {
    const block = street(queen, [500, 0], [600, 0]);
    const permit = street({ ...queen, permit: 'Lowertown' }, [500, 0], [600, 0]);
    const everywhere = () => true;
    expect(describeAll(onePerCurb([], [block], [], everywhere))).toEqual([unchecked]);
    expect(onePerCurb([], [permit], [], everywhere)).toEqual([permit]);
  });

  it('keep the answer of somebody who read the signs', () => {
    const curb = street({ ...queen, basis: 'osm', curb: 1 }, [80, 0], [230, 0]);
    expect(describeAll(onePerCurb([curb], [], [meters]))[0]).toEqual(curb.properties);
  });
});

describe('parking lanes that belong to somebody', () => {
  it('only calls a mapped curb free on a public street', () => {
    const roads = [street(DEFAULT, [0, 0], [200, 0]), street({ kind: 'noParking', city: 'Ottawa' }, [0, 300], [200, 300])];
    const lane = { kind: 'street', basis: 'osm', curb: 1 };
    const kept = onPublicStreets([
      street({ ...lane, road: 'Third Avenue' }, [0, 3], [200, 3]),
      street({ ...lane, road: 'University Drive' }, [0, 100], [200, 100]),
      street({ ...lane, road: 'Parkway' }, [0, 300], [200, 300]),
      street({ ...lane, kind: 'noParking', road: 'Private Lane' }, [0, 100], [200, 100]),
    ], roads);
    expect(describeAll(kept).map(own => own?.road)).toEqual(['Third Avenue', 'Private Lane']);
  });
});

describe('streets mapped on one side only', () => {
  const curb = (properties = {}) => street({ kind: OTHER_SIDE, basis: 'osm', curb: -1, road: 'Third Avenue', city: 'Ottawa', ...properties }, [0, 2], [200, 2]);

  it('gives the other side what the city says about the road', () => {
    const local = [street({ ...DEFAULT, road: 'THIRD AVE' }, [0, 0], [200, 0])];
    expect(describeAll(fillOtherSides([curb()], local))).toEqual([{ ...DEFAULT, road: 'THIRD AVE', curb: -1 }]);
    const bigger = [street({ ...UNCHECKED, road: 'BANK ST' }, [0, 0], [200, 0])];
    expect(describeAll(fillOtherSides([curb()], bigger))).toEqual([{ ...UNCHECKED, road: 'BANK ST', curb: -1 }]);
  });

  it('says nothing where the city has no such road, or never allows parking', () => {
    expect(fillOtherSides([curb()], [])).toEqual([]);
    expect(fillOtherSides([curb()], [street({ kind: 'noParking' }, [0, 0], [200, 0])])).toEqual([]);
  });

  it('leaves mapped sides alone', () => {
    const mapped = street({ kind: 'street', basis: 'osm', curb: 1 }, [0, 2], [200, 2]);
    expect(fillOtherSides([mapped], [])).toEqual([mapped]);
  });
});

describe('joinBlocks', () => {
  it('joins blocks of a street that say the same', () => {
    const blocks = joinBlocks([
      street({ ...DEFAULT, road: 'THIRD AVE' }, [0, 0], [100, 0]),
      street({ road: 'THIRD AVE', ...DEFAULT }, [100, 0], [200, 0]),
      street({ ...DEFAULT, road: 'THIRD AVE', permit: 'Glebe' }, [200, 0], [300, 0]),
    ]);
    expect(blocks.map(({ geometry }) => geometry.type)).toEqual(['MultiLineString', 'LineString']);
  });

  it('keeps unnamed lines apart and drops lines without length', () => {
    expect(joinBlocks([
      street(DEFAULT, [0, 0], [100, 0]),
      street(DEFAULT, [0, 500], [100, 500]),
      street(DEFAULT, [0, 0], [0.1, 0]),
    ])).toHaveLength(2);
  });
});

describe('blocks the map draws nothing for', () => {
  const bank = { road: 'rue Bank St.' };
  const block = street({ ...DEFAULT, ...bank }, [0, 0], [200, 0]);

  it('are those that lost their line to a few meters', () => {
    const meters = [street({ kind: 'paid', curb: 1, ...bank }, [0, 5], [120, 5]), street({ kind: 'paid', curb: -1, ...bank }, [150, 5], [170, 5])];
    const streets = onePerCurb([], [block], meters);
    expect(describeAll(streets)).toEqual(describeAll(meters));
    expect(undrawnBlocks([block], streets)).toEqual([street({ kind: 'undrawn', ...bank }, [0, 0], [200, 0])]);
  });

  it('are also blocks with a line of their own for a part only, or one of another street', () => {
    const half = street({ kind: 'noParking', basis: 'osm', curb: 1, ...bank }, [0, 0], [120, 0]);
    expect(undrawnBlocks([block], [half])).toHaveLength(1);
    expect(undrawnBlocks([block], [street({ ...DEFAULT, road: 'rue Elgin St.' }, [0, 8], [200, 8])])).toHaveLength(1);
  });

  it('are none where the street has its line, under any spelling', () => {
    expect(undrawnBlocks([block], [block])).toEqual([]);
    expect(undrawnBlocks([block], [street({ ...UNCHECKED, road: 'Bank Street' }, [0, 4], [200, 4])])).toEqual([]);
    expect(undrawnBlocks([street(DEFAULT, [0, 0], [200, 0])], [])).toEqual([]);
  });
});
