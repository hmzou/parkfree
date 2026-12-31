import type { Coordinate, ParkingSpot } from '../types';
import type { TakenSpot } from '../hooks/useSpots';
import type { Blockage } from '../services/blockages';
import { inRegion } from '../services/geo';
import type { LineStyle, OverlayInfo } from './mapStyle';

export const DEFAULT_CENTER: Coordinate = { latitude: 45.4215, longitude: -75.6972 };

/** Where the map opens, also when it starts again: on a driver who is in town, otherwise downtown */
export function openingView(user: Coordinate | null): Coordinate & { zoom: number } {
  return user && inRegion(user.latitude, user.longitude) ? { ...user, zoom: 16 } : { ...DEFAULT_CENTER, zoom: 14 };
}

export interface ParkFreeMapViewHandle {
  /** `covered`: pixels at the bottom a card is about to hide, so the point lands above it */
  flyTo: (latitude: number, longitude: number, zoomLevel?: number, covered?: number) => void;
  /** Moves the map only if the point is hidden behind a card covering the bottom `covered` pixels. */
  reveal: (latitude: number, longitude: number, covered: number) => void;
  /** Starts the map again after it couldn't load */
  reload: () => void;
}

/** Street lines plus how they look at this minute */
export interface StreetLayer {
  geoJSON: GeoJSON.FeatureCollection;
  style: LineStyle;
}

/** One contract for the native and the web map. */
export interface ParkFreeMapViewProps {
  /** Null until a real fix arrives: never draw the fallback as "you are here" */
  userCoordinate: Coordinate | null;
  /** Fix accuracy in metres (the native puck draws its own ring) */
  userAccuracyMeters?: number | null;
  spots: GeoJSON.FeatureCollection<GeoJSON.Point>;
  selectedSpot: ParkingSpot | null;
  /** Lines from the bundled map data. They never change while the app runs, only their style does. */
  streets: StreetLayer;
  /** Curbs coloured from drivers' sign photos, drawn over the lines above */
  signs: StreetLayer;
  /** City lots and winter alternate parking */
  places: GeoJSON.FeatureCollection;
  showLayers: boolean;
  /** Street spots someone is parked in */
  takenSpots: TakenSpot[];
  showTaken: boolean;
  /** Streets drivers reported as blocked for a while. No filter hides them. */
  blockages: Blockage[];
  searchMarker?: Coordinate | null;
  parkedCar?: Coordinate | null;
  onSpotPress: (spotId: string) => void;
  onOverlayPress: (info: OverlayInfo) => void;
  onBlockagePress: (blockage: Blockage) => void;
  onMapMoved: (coord: Coordinate) => void;
  onLongPress: (coord: Coordinate) => void;
  /** The map can't be drawn, not even our own lines (true), or it can again (false) */
  onFailedChange: (failed: boolean) => void;
}
