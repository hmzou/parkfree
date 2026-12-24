import { hoursForLine, Machine, parseMachineHours, readMachines } from '../scripts/lib/meterHours';
import { at, street } from './support/lines';

describe('parseMachineHours', () => {
  it('reads the City\'s rate descriptions', () => {
    expect(parseMachineHours('Monday to Friday ( 8:30am - 5:30pm )')).toBe('510-1050||');
    expect(parseMachineHours('Monday to Saturday (8am - 6pm)')).toBe('480-1080|480-1080|');
    expect(parseMachineHours('Monday to Friday (9:00am - 3:30pm) & (5:30pm - 7pm), Saturday (8:30am - 7pm)'))
      .toBe('540-930,1050-1140|510-1140|');
    expect(parseMachineHours('Monday to Friday (7am - 7pm), Saturday and Sunday (9am - 5pm)')).toBe('420-1140|540-1020|540-1020');
  });

  it('gives up on anything else', () => {
    expect(parseMachineHours(null)).toBeNull();
    expect(parseMachineHours('See the machine')).toBeNull();
    expect(parseMachineHours('Saturday (8am - 6pm)')).toBeNull();
    expect(parseMachineHours('Monday to Friday (5pm - 8am)')).toBeNull();
  });
});

const machine = (east: number, north: number, overrides: Partial<Machine> = {}): Machine => ({
  point: at(east, north), road: 'BANK', side: 'E', zone: '1', days: '6', hours: '480-1080|480-1080|', ...overrides,
});

describe('hoursForLine', () => {
  const line = {
    geometry: street({}, [0, 0], [0, 100]).geometry, road: 'BANK ST', side: 'E', zone: '1', days: '6',
  };

  it('takes the hours of the machine on the same road and side', () => {
    const otherSide = machine(-10, 50, { side: 'W', hours: '540-1050|540-1050|' });
    expect(hoursForLine(line, [otherSide, machine(10, 90)])).toBe('480-1080|480-1080|');
    expect(hoursForLine(line, [otherSide])).toBe('540-1050|540-1050|');
  });

  it('says nothing when machines nearby disagree', () => {
    expect(hoursForLine(line, [machine(10, 90), machine(10, 95, { hours: '540-1050|540-1050|' })])).toBeNull();
  });

  it('says nothing when the hours do not fit the days the block charges', () => {
    expect(hoursForLine(line, [machine(10, 50, { hours: '480-1080||' })])).toBeNull();
  });

  it('uses the zone when it has only one timetable', () => {
    const far = machine(5000, 0, { road: 'ELGIN' });
    expect(hoursForLine(line, [far])).toBe('480-1080|480-1080|');
    expect(hoursForLine(line, [far, { ...far, hours: '540-1050|540-1050|' }])).toBeNull();
    expect(hoursForLine({ ...line, zone: '9' }, [far])).toBeNull();
  });
});

describe('readMachines', () => {
  const feature = (properties: Record<string, unknown>): GeoJSON.Feature => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: at(0, 0) }, properties,
  });
  const working = { STATUS: 'a', Details: 'On Street', RATE_DESC: 'Monday to Friday (8am - 6pm)', BLOCKFACE: "O'CON_W_GLOUC-NEPEA", ZONES: '3', DAYS: 5 };

  it('keeps working machines on streets whose hours are readable', () => {
    expect(readMachines([
      feature(working),
      feature({ ...working, STATUS: 'b' }),
      feature({ ...working, Details: 'Lot 4' }),
      feature({ ...working, RATE_DESC: 'Call us' }),
    ])).toEqual([{ point: at(0, 0), road: 'OCON', side: 'W', zone: '3', days: '5', hours: '480-1080||' }]);
  });
});
