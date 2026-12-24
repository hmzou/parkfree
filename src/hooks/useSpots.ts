import { useEffect, useMemo, useState } from 'react';
import { ParkingSpot } from '../types';
import { RuledLines, tagRules } from '../components/mapStyle';
import {
  countReports,
  subscribeToRecentReports,
  subscribeToSpots,
  subscribeToUserSpots,
  TakenReport,
} from '../services/firebase';
import { isOccupiedNow } from '../services/occupancy';
import { SignReport, signReportFeatures, subscribeToSignReports } from '../services/signs/reports';
import { evaluateSpot, RuleContext, RuleVerdict } from '../services/parkingRules';
import {
  datasetToSpots,
  getBundledDataset,
  loadDataset,
  ParkFreeDataset,
  refreshDataset,
} from '../services/dataset';

/** A spot on a street line someone is parked in right now (drawn orange). */
export interface TakenSpot {
  id: string;
  lat: number;
  lng: number;
  until: Date | null;
}

/** Street sessions use ids like street_45.41234_-75.69876, so the id is the position. */
export function takenStreetSpots(remote: ParkingSpot[], now: Date): TakenSpot[] {
  const out: TakenSpot[] = [];
  for (const spot of remote) {
    const match = /^street_(-?\d+\.\d+)_(-?\d+\.\d+)$/.exec(spot.id);
    if (!match || !isOccupiedNow(spot, now)) continue;
    out.push({
      id: spot.id,
      lat: Number(match[1]),
      lng: Number(match[2]),
      until: spot.occupiedUntil ?? null,
    });
  }
  return out;
}

/** Pins with the city's rules and other drivers' cars filled in for this minute. */
export function liveSpots(
  known: ParkingSpot[],
  remote: ParkingSpot[],
  now: Date,
  context: RuleContext,
): ParkingSpot[] {
  const holds = new Map(remote.filter(spot => isOccupiedNow(spot, now)).map(spot => [spot.id, spot]));
  // Thousands of pins share a handful of rules, so work out each rule once
  const verdicts = new Map<string, RuleVerdict>();
  return known.map(spot => {
    const key = `${spot.type}|${spot.city}|${spot.timeRestrictions}|${spot.feeUnknown}|${spot.seasonalBan}`;
    let rule = verdicts.get(key);
    if (!rule) {
      rule = evaluateSpot(spot, now, context);
      verdicts.set(key, rule);
    }
    const hold = holds.get(spot.id);
    return {
      ...spot,
      rule,
      occupied: !!hold,
      occupiedSince: hold?.occupiedSince ?? null,
      occupiedBy: hold?.occupiedBy ?? null,
      occupiedUntil: hold?.occupiedUntil ?? null,
    };
  });
}

interface UseSpotsResult {
  spots: ParkingSpot[];
  /** Every street line, city data first and drivers' sign photos last, for looking things up */
  overlays: GeoJSON.FeatureCollection;
  /** The same lines split by how often they change, for drawing */
  streets: RuledLines;
  signs: RuledLines;
  /** Street spots someone is parked in right now */
  takenSpots: TakenSpot[];
  /** Recent "this spot is full" reports per spot */
  reportCounts: Record<string, number>;
  /** When the map data in use was built (ISO 8601) */
  dataAsOf: string;
}

/** `now` moves the rules along and drops holds that expired, which Firestore doesn't announce. */
export function useSpots(now: Date, context: RuleContext): UseSpotsResult {
  const [dataset, setDataset] = useState<ParkFreeDataset>(getBundledDataset);
  const [remoteSpots, setRemoteSpots] = useState<ParkingSpot[]>([]);
  const [userSpots, setUserSpots] = useState<ParkingSpot[]>([]);
  const [reports, setReports] = useState<TakenReport[]>([]);
  const [signReports, setSignReports] = useState<SignReport[]>([]);

  useEffect(() => {
    let cancelled = false;
    loadDataset()
      .then(loaded => {
        if (!cancelled) setDataset(loaded);
        return refreshDataset(loaded);
      })
      .then(newer => {
        if (newer && !cancelled) setDataset(newer);
      })
      .catch(err => console.warn('Dataset update failed:', err));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const unsubscribe = [
      subscribeToSpots(setRemoteSpots),
      subscribeToUserSpots(setUserSpots),
      subscribeToRecentReports(setReports),
      subscribeToSignReports(setSignReports),
    ];
    return () => unsubscribe.forEach(stop => stop());
  }, []);

  const datasetSpots = useMemo(() => datasetToSpots(dataset), [dataset]);
  const known = useMemo(() => {
    if (userSpots.length === 0) return datasetSpots;
    const ids = new Set(datasetSpots.map(spot => spot.id));
    return [...datasetSpots, ...userSpots.filter(spot => !ids.has(spot.id))];
  }, [datasetSpots, userSpots]);
  const spots = useMemo(() => liveSpots(known, remoteSpots, now, context), [known, remoteSpots, now, context]);

  const signFeatures = useMemo(() => signReportFeatures(signReports), [signReports]);
  const streets = useMemo(() => tagRules(dataset.overlays.features), [dataset]);
  const signs = useMemo(() => tagRules(signFeatures), [signFeatures]);
  const overlays = useMemo((): GeoJSON.FeatureCollection => (
    signFeatures.length === 0 ? dataset.overlays : {
      type: 'FeatureCollection',
      features: [...dataset.overlays.features, ...signFeatures],
    }
  ), [dataset, signFeatures]);

  const takenSpots = useMemo(() => takenStreetSpots(remoteSpots, now), [remoteSpots, now]);
  const reportCounts = useMemo(() => countReports(reports, now), [reports, now]);

  return { spots, overlays, streets, signs, takenSpots, reportCounts, dataAsOf: dataset.generatedAt };
}
