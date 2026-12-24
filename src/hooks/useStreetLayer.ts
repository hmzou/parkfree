import { useMemo } from 'react';
import { lineLook, lineStyle, MapFilters, RuledLines } from '../components/mapStyle';
import type { StreetLayer } from '../components/mapTypes';
import type { RuleContext } from '../services/parkingRules';

/** Street lines coloured by what their rule says at this minute. */
export function useStreetLayer(
  lines: RuledLines,
  now: Date,
  context: RuleContext,
  { freeNow, confirmedOnly }: MapFilters,
): StreetLayer {
  const looks = useMemo(
    () => lines.rules.map(rule => lineLook(rule, now, context, { freeNow, confirmedOnly })),
    [lines, now, context, freeNow, confirmedOnly],
  );
  // Most minutes change nothing, and then the map must not be asked to redraw
  const signature = looks.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const style = useMemo(() => lineStyle(looks), [signature]);
  return useMemo(() => ({ geoJSON: lines.geoJSON, style }), [lines, style]);
}
