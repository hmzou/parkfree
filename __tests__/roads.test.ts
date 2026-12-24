import { neverParking, roadFinder, roadKey, sameRoad, signName } from '../scripts/lib/roadNames';
import { setLocale } from '../src/i18n';
import { prettyRoad } from '../src/i18n/roads';
import { at, street } from './support/lines';

/** [English, French] */
function shown(name: string): [string | null, string | null] {
  setLocale('fr');
  const fr = prettyRoad(name);
  setLocale('en');
  return [prettyRoad(name), fr];
}

describe('prettyRoad', () => {
  it('takes the reader\'s half of a bilingual street-name sign', () => {
    expect(shown('rue Bank St.')).toEqual(['Bank St', 'Rue Bank']);
    expect(shown('ch. de Montréal Rd.')).toEqual(['Montréal Rd', 'Chemin de Montréal']);
    expect(shown("boul. d'Orléans Blvd.")).toEqual(['Orléans Blvd', "Boulevard d'Orléans"]);
    expect(shown("rue de l'Église St.")).toEqual(['Église St', "Rue de l'Église"]);
    expect(shown('rue St. Patrick St.')).toEqual(['St. Patrick St', 'Rue St. Patrick']);
    expect(shown('voie McMartin Way')).toEqual(['McMartin Way', 'Voie McMartin']);
  });

  it('translates directions and keeps the words that belong to a name', () => {
    expect(shown('rue Wellington St. W.')).toEqual(['Wellington St W', 'Rue Wellington O']);
    expect(shown("boul. Jeanne-d'Arc Blvd. N.")).toEqual(["Jeanne-d'Arc Blvd N", "Boulevard Jeanne-d'Arc N"]);
    expect(shown('av. Des Épinettes Ave.')).toEqual(['Des Épinettes Ave', 'Avenue des Épinettes']);
  });

  it('knows numbered highways', () => {
    expect(shown('aut./Hwy. 417')).toEqual(['Hwy 417', 'Autoroute 417']);
    expect(shown('rte./Hwy. 174')).toEqual(['Hwy 174', 'Route 174']);
  });

  it('leaves names alone that are written properly already', () => {
    for (const name of ['Boulevard Maloney Ouest', "Boulevard de l'Amérique-Française", 'Island Park Drive', 'The Parkway']) {
      expect(shown(name)).toEqual([name, name]);
    }
  });

  it('title-cases names in capitals', () => {
    expect(prettyRoad('GLEBE AVE')).toBe('Glebe Ave');
    expect(prettyRoad("O'CONNOR ST")).toBe("O'Connor St");
    expect(prettyRoad("QUEEN'S WAY")).toBe("Queen's Way");
    expect(prettyRoad('')).toBeNull();
    expect(prettyRoad(undefined)).toBeNull();
  });
});

describe('signName', () => {
  it('uses the sign, with its odd spellings evened out', () => {
    expect(signName('PAGE, CH', 'ch. Pagé Rd.')).toBe('ch. Pagé Rd.');
    expect(signName('WELLINGTON ST W', 'rue Wellington St. O./W.')).toBe('rue Wellington St. W.');
    expect(signName('LORETTA AVE S', 'av. Loretta Avenue S.')).toBe('av. Loretta Ave. S.');
    expect(signName('GLYNN AVE', 'av.Glynn Ave.')).toBe('av. Glynn Ave.');
    expect(signName('DRIVEWAY (THE)', 'The Driveway')).toBe('The Driveway');
  });

  it('tells names from linking words', () => {
    expect(shown(signName('DES EPINETTES, AV', 'av. des Épinettes Ave.')!)).toEqual(['Des Épinettes Ave', 'Avenue des Épinettes']);
    expect(shown(signName('PRAIRIES, AV DES', 'av. des Prairies Ave.')!)).toEqual(['Prairies Ave', 'Avenue des Prairies']);
  });

  it('has no name for ramps and nameless lanes', () => {
    for (const name of ['RAMP', 'NO NAME', 'DEAD END', 'HWY417 IC118 RAMP52', 'Ruelle Sans nom']) expect(signName(name)).toBeNull();
    expect(signName('SLEMON PRIV', null)).toBe('SLEMON PRIV');
  });
});

describe('neverParking', () => {
  it('knows ramps, bridges and the Transitway by their name', () => {
    for (const name of ['RAMP', 'TRANSITWAY', 'ALEXANDRA BR', 'MACDONALD-CARTIER BR']) expect(neverParking(name)).toBe(true);
    for (const name of ['BRIDGE ST', 'CROSSING BRIDGE CRT', 'RAMPART ST', null]) expect(neverParking(name)).toBe(false);
  });
});

describe('matching names from different sources', () => {
  it('compares what tells one road from another', () => {
    const same = [
      ['rue Bank St.', 'BANK'], ['rue Bank St.', 'Bank Street'], ["rue O'Connor St.", 'OCONNOR'], ['rue Bay St.', 'BAY'],
      ['boul. St-Laurent Blvd.', 'Saint-Laurent Boulevard'], ['rue St. Patrick St.', 'ST PATRICK'], ['rle. Park Lane', 'Park Lane'],
      ['ch. de Montréal Rd.', 'Montreal Road'], ['Boulevard Saint-Joseph', 'Boul. St-Joseph'], ['Rue Montclair', 'Montclair'],
      ['rue Wellington St. W.', 'WELLINGTON W'],
    ];
    for (const [a, b] of same) expect([a, roadKey(a)]).toEqual([a, roadKey(b)]);
    expect(sameRoad('First Avenue', 'av. Second Ave.')).toBe(false);
    expect(sameRoad('St. Patrick Street', 'Patrick Street')).toBe(false);
    expect(sameRoad('', 'rue Bank St.')).toBe(false);
  });

  it('finds the official road of that name nearby', () => {
    const find = roadFinder([
      street({ road: 'rue Wellington St.' }, [0, 0], [500, 0]),
      street({ road: 'rue Wellington St. W.' }, [500, 0], [1500, 0]),
      street({ road: 'rue Bank St.' }, [200, -500], [200, 500]),
    ]);
    expect(find('WELLINGTON', at(200, 20))).toBe('rue Wellington St.');
    expect(find('Wellington Street West', at(1200, 20))).toBe('rue Wellington St. W.');
    expect(find('BANK', at(200, 700))).toBe('rue Bank St.');
    expect(find('BANK', at(200, 1500))).toBeNull();
    expect(find('ELGIN', at(0, 0))).toBeNull();
  });
});
