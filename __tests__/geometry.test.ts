import {
  compactLine, coveredShare, coveringSource, metresBetween, pointToSegmentMetres, segmentIndex, simplify,
} from '../scripts/lib/geometry';
import { at, street } from './support/lines';

describe('distances', () => {
  it('measures in metres at street scale', () => {
    expect(metresBetween(at(0, 0), at(30, 40))).toBeCloseTo(50, 0);
    expect(pointToSegmentMetres(at(50, 7), at(0, 0), at(100, 0))).toBeCloseTo(7, 1);
    // Past the end of the line, the end counts
    expect(pointToSegmentMetres(at(103, 4), at(0, 0), at(100, 0))).toBeCloseTo(5, 1);
  });
});

describe('segmentIndex', () => {
  const near = street({ road: 'NEAR' }, [0, 5], [2000, 5]);
  const far = street({ road: 'FAR' }, [0, 11], [2000, 11]);

  it('finds the closest line, not the first one in range', () => {
    const nearest = segmentIndex([far, near]);
    expect(nearest(at(500, 0), 20)?.properties?.road).toBe('NEAR');
    expect(nearest(at(500, 16), 20)?.properties?.road).toBe('FAR');
    expect(nearest(at(500, 60), 20)).toBeNull();
  });

  it('says how much of a line runs along others, and which one most', () => {
    const nearest = segmentIndex([street({ road: 'HALF' }, [0, 5], [500, 5]), street({ road: 'CROSS' }, [700, -100], [700, 100])]);
    const line = street({}, [0, 0], [1000, 0]);
    expect(coveredShare(line, nearest, 12)).toBeCloseTo(0.52, 1);
    expect(coveringSource(line, nearest, 12, 0.5)?.properties?.road).toBe('HALF');
    expect(coveringSource(line, nearest, 12, 0.6)).toBeNull();
  });
});

describe('simplify', () => {
  it('drops points that hardly move the line and keeps the corners', () => {
    const line = [at(0, 0), at(50, 1), at(100, 0), at(100, 80)];
    expect(simplify(line)).toEqual([line[0], line[2], line[3]]);
  });

  it('rounds to about a metre and drops repeated points', () => {
    expect(compactLine([[-75.7000001, 45.4], [-75.7000002, 45.4000001], [-75.69, 45.4]])).toEqual([[-75.7, 45.4], [-75.69, 45.4]]);
  });
});
