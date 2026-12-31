import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MapState, ShapeSource as ShapeSourceType } from '@rnmapbox/maps';
import MapboxGL from './mapboxNative';
import {
  BLOCKED_FONT,
  BLOCKED_RADIUS,
  BLOCKED_TEXT_SIZE,
  buildDotsGeoJSON,
  closestLine,
  LINE_OFFSET,
  LINE_WIDTH,
  MAP_COLORS,
  OverlayInfo,
  pinStyle,
  pointGeoJSON,
  STREET_MIN_ZOOM,
} from './mapStyle';
import { openingView, ParkFreeMapViewHandle, ParkFreeMapViewProps, StreetLayer } from './mapTypes';

export type { ParkFreeMapViewHandle } from './mapTypes';

/** Below the search bar, filters and a banner */
const COMPASS_POSITION = { top: 230, right: 14 };
/** Mapbox's terms ask for its logo and credits; the app's cards stay above them. */
const LOGO_POSITION = { bottom: 8, left: 8 };
const ATTRIBUTION_POSITION = { bottom: 8, left: 96 };
/** Street lines are thin; widen the touch target */
const HITBOX = { width: 24, height: 24 };
const MOVE_SETTLE_MS = 450;
/** An edge left out keeps the padding of the last camera move */
const NO_PADDING = { paddingTop: 0, paddingLeft: 0, paddingRight: 0, paddingBottom: 0 };

type PressEvent = { features: GeoJSON.Feature[]; coordinates?: { latitude: number; longitude: number } };

function StreetLines({ id, layer, onPress }: { id: string; layer: StreetLayer; onPress: (event: PressEvent) => void }) {
  return (
    <MapboxGL.ShapeSource id={`${id}-source`} shape={layer.geoJSON} onPress={onPress} hitbox={HITBOX}>
      <MapboxGL.LineLayer
        id={`${id}-line`}
        minZoomLevel={STREET_MIN_ZOOM}
        style={{
          lineColor: layer.style.color as any,
          lineOpacity: layer.style.opacity as any,
          lineSortKey: layer.style.sortKey as any,
          lineWidth: LINE_WIDTH as any,
          lineOffset: LINE_OFFSET as any,
          lineCap: 'round',
        }}
      />
    </MapboxGL.ShapeSource>
  );
}

const NativeMap = forwardRef<ParkFreeMapViewHandle, ParkFreeMapViewProps>(function ParkFreeMapView({
  userCoordinate,
  spots,
  selectedSpot,
  streets,
  signs,
  places,
  showLayers,
  takenSpots,
  showTaken,
  blockages,
  searchMarker,
  parkedCar,
  onSpotPress,
  onOverlayPress,
  onBlockagePress,
  onMapMoved,
  onLongPress,
  onFailedChange,
}, ref) {
  const mapRef = useRef<MapboxGL.MapView>(null);
  const cameraRef = useRef<MapboxGL.Camera>(null);
  const spotsSourceRef = useRef<ShapeSourceType>(null);
  const heightRef = useRef(0);
  const settleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedRef = useRef(false);
  const [attempt, setAttempt] = useState(0);

  useImperativeHandle(ref, () => ({
    flyTo: (latitude, longitude, zoomLevel = 15, covered = 0) => {
      cameraRef.current?.setCamera({
        centerCoordinate: [longitude, latitude],
        zoomLevel,
        padding: { ...NO_PADDING, paddingBottom: covered },
        animationDuration: 800,
      });
    },
    reveal: (latitude, longitude, covered) => {
      void mapRef.current?.getPointInView([longitude, latitude]).then(([, y]) => {
        if (y < heightRef.current - covered) return;
        cameraRef.current?.setCamera({
          centerCoordinate: [longitude, latitude],
          padding: { ...NO_PADDING, paddingBottom: covered },
          animationDuration: 300,
        });
      });
    },
    reload: () => {
      onFailedChange(false);
      setAttempt(n => n + 1);
    },
  }), [onFailedChange]);

  const defaultCamera = useMemo(() => {
    const { longitude, latitude, zoom } = openingView(userCoordinate);
    return { centerCoordinate: [longitude, latitude] as [number, number], zoomLevel: zoom };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only where the map opens
  }, [attempt]);

  const taken = useMemo(() => buildDotsGeoJSON(takenSpots), [takenSpots]);
  const blocked = useMemo(() => buildDotsGeoJSON(blockages), [blockages]);
  const car = useMemo(() => pointGeoJSON(parkedCar), [parkedCar]);
  const search = useMemo(() => pointGeoJSON(searchMarker), [searchMarker]);
  const selected = useMemo(
    () => pointGeoJSON(selectedSpot && { latitude: selectedSpot.lat, longitude: selectedSpot.lng }),
    [selectedSpot],
  );
  const selectedStyle = selectedSpot ? pinStyle(selectedSpot, 0) : null;

  const handleMapIdle = useCallback((state: MapState) => {
    const [longitude, latitude] = state?.properties?.center ?? [];
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    if (settleRef.current) clearTimeout(settleRef.current);
    settleRef.current = setTimeout(() => {
      if (openedRef.current) onMapMoved({ latitude, longitude });
      openedRef.current = true;
    }, MOVE_SETTLE_MS);
  }, [onMapMoved]);

  useEffect(() => () => { if (settleRef.current) clearTimeout(settleRef.current); }, []);

  const handleLongPress = useCallback((feature: GeoJSON.Feature) => {
    if (feature.geometry?.type !== 'Point') return;
    const [longitude, latitude] = feature.geometry.coordinates;
    onLongPress({ latitude, longitude });
  }, [onLongPress]);

  const openOverlay = useCallback((feature: GeoJSON.Feature | undefined, tap: PressEvent['coordinates']) => {
    if (!feature?.properties?.kind) return;
    onOverlayPress({ ...(feature.properties as OverlayInfo), tapLat: tap?.latitude, tapLng: tap?.longitude });
  }, [onOverlayPress]);

  const handleOverlayPress = useCallback((event: PressEvent) => {
    openOverlay(event.features?.[0], event.coordinates);
  }, [openOverlay]);

  const handleLinePress = useCallback(async ({ features, coordinates }: PressEvent, others: GeoJSON.Feature[] = []) => {
    const zoom = coordinates && await mapRef.current?.getZoom().catch(() => undefined);
    openOverlay(zoom ? closestLine([...features, ...others], coordinates, zoom) : features?.[0], coordinates);
  }, [openOverlay]);
  /** A driver's sign is drawn over the streets and takes the tap, even one meant for the other side */
  const handleSignPress = useCallback(
    (event: PressEvent) => handleLinePress(event, streets.geoJSON.features),
    [handleLinePress, streets],
  );

  const handleTakenPress = useCallback((event: PressEvent) => {
    const spot = takenSpots.find(item => item.id === event.features?.[0]?.properties?.id);
    if (spot) onOverlayPress({ kind: 'taken', until: spot.until?.toISOString() ?? null, tapLat: spot.lat, tapLng: spot.lng });
  }, [takenSpots, onOverlayPress]);

  const handleBlockedPress = useCallback((event: PressEvent) => {
    const blockage = blockages.find(item => item.id === event.features?.[0]?.properties?.id);
    if (blockage) onBlockagePress(blockage);
  }, [blockages, onBlockagePress]);

  const handlePinPress = useCallback(async (event: PressEvent) => {
    const feature = event.features?.[0];
    if (!feature?.properties) return;
    if (!feature.properties.cluster) {
      onSpotPress(String(feature.properties.id));
      return;
    }
    const zoom = await (spotsSourceRef.current as any)?.getClusterExpansionZoom(feature).catch(() => 15);
    cameraRef.current?.setCamera({
      centerCoordinate: (feature.geometry as GeoJSON.Point).coordinates as [number, number],
      zoomLevel: (zoom ?? 15) + 1,
      animationDuration: 400,
    });
  }, [onSpotPress]);

  return (
    <View style={styles.fill} onLayout={event => { heightRef.current = event.nativeEvent.layout.height; }}>
      <MapboxGL.MapView
        key={attempt}
        ref={mapRef}
        style={styles.fill}
        styleURL={MapboxGL.StyleURL.Dark}
        onMapIdle={handleMapIdle}
        // Without the style nothing is drawn. A missing tile only leaves a gap.
        onMapLoadingError={error => { if (error?.type === 'style') onFailedChange(true); }}
        onDidFinishLoadingStyle={() => onFailedChange(false)}
        onLongPress={handleLongPress}
        compassEnabled
        compassFadeWhenNorth
        compassPosition={COMPASS_POSITION}
        scaleBarEnabled={false}
        logoEnabled
        logoPosition={LOGO_POSITION}
        attributionEnabled
        attributionPosition={ATTRIBUTION_POSITION}
      >
        <MapboxGL.Camera ref={cameraRef} defaultSettings={defaultCamera} />
        {/* Accuracy ring and heading come from the OS */}
        <MapboxGL.LocationPuck visible={userCoordinate !== null} puckBearing="heading" puckBearingEnabled />

        {showLayers && (
          <>
            <StreetLines id="streets" layer={streets} onPress={handleLinePress} />
            <StreetLines id="signs" layer={signs} onPress={handleSignPress} />
            <MapboxGL.ShapeSource id="places-source" shape={places} onPress={handleOverlayPress} hitbox={HITBOX}>
              <MapboxGL.FillLayer
                id="place-area"
                minZoomLevel={STREET_MIN_ZOOM}
                filter={['==', ['geometry-type'], 'Polygon']}
                style={{ fillColor: MAP_COLORS.banAlternate, fillOpacity: 0.35 }}
              />
              <MapboxGL.CircleLayer
                id="place-lot"
                filter={['==', ['get', 'kind'], 'cityLot']}
                style={{
                  circleColor: MAP_COLORS.cityLot,
                  circleRadius: 11,
                  circleStrokeColor: '#fff',
                  circleStrokeWidth: 1.5,
                }}
              />
              <MapboxGL.SymbolLayer
                id="place-lot-label"
                filter={['==', ['get', 'kind'], 'cityLot']}
                style={{
                  textField: ['get', 'label'],
                  textSize: 11,
                  textColor: '#fff',
                  textOffset: [0, 1.6],
                  textHaloColor: '#000',
                  textHaloWidth: 1,
                }}
              />
            </MapboxGL.ShapeSource>
          </>
        )}

        {showTaken && (
          <MapboxGL.ShapeSource id="taken-source" shape={taken} onPress={handleTakenPress} hitbox={HITBOX}>
            <MapboxGL.CircleLayer
              id="taken-dot"
              minZoomLevel={STREET_MIN_ZOOM}
              style={{
                circleColor: MAP_COLORS.taken,
                circleRadius: ['interpolate', ['linear'], ['zoom'], 13, 4, 17, 8],
                circleStrokeColor: '#fff',
                circleStrokeWidth: 2,
              }}
            />
          </MapboxGL.ShapeSource>
        )}

        <MapboxGL.ShapeSource
          ref={spotsSourceRef}
          id="spots-source"
          shape={spots}
          cluster
          clusterMaxZoomLevel={15}
          clusterRadius={40}
          onPress={handlePinPress}
        >
          {/* The number says how many; a colour would look like a parking answer */}
          <MapboxGL.CircleLayer
            id="cluster-circle"
            filter={['has', 'point_count']}
            style={{
              circleColor: MAP_COLORS.clusterFill,
              circleRadius: ['interpolate', ['linear'], ['get', 'point_count'], 1, 15, 20, 21, 200, 27],
              circleStrokeColor: MAP_COLORS.streetFree,
              circleStrokeWidth: 1.5,
            }}
          />
          <MapboxGL.SymbolLayer
            id="cluster-count"
            filter={['has', 'point_count']}
            style={{
              textField: ['get', 'point_count_abbreviated'],
              textSize: 13,
              textColor: '#fff',
              textAllowOverlap: true,
            }}
          />
          <MapboxGL.CircleLayer
            id="pin"
            filter={['!', ['has', 'point_count']]}
            style={{
              circleColor: ['get', 'pinColor'],
              circleRadius: 9,
              circleStrokeColor: ['get', 'pinStroke'],
              circleStrokeWidth: 2,
            }}
          />
        </MapboxGL.ShapeSource>

        <MapboxGL.ShapeSource id="blocked-source" shape={blocked} onPress={handleBlockedPress} hitbox={HITBOX}>
          <MapboxGL.CircleLayer
            id="blocked-dot"
            minZoomLevel={STREET_MIN_ZOOM}
            style={{
              circleColor: MAP_COLORS.blocked,
              circleRadius: BLOCKED_RADIUS as any,
              circleStrokeColor: MAP_COLORS.blockedMark,
              circleStrokeWidth: 2,
            }}
          />
          <MapboxGL.SymbolLayer
            id="blocked-mark"
            minZoomLevel={STREET_MIN_ZOOM}
            style={{
              textField: '!',
              textFont: BLOCKED_FONT,
              textSize: BLOCKED_TEXT_SIZE as any,
              textColor: MAP_COLORS.blockedMark,
              textAllowOverlap: true,
              textIgnorePlacement: true,
            }}
          />
        </MapboxGL.ShapeSource>

        <MapboxGL.ShapeSource id="selected-source" shape={selected}>
          <MapboxGL.CircleLayer
            id="selected-pin"
            style={{
              circleColor: selectedStyle?.fill ?? MAP_COLORS.streetFree,
              circleRadius: 14,
              circleStrokeColor: '#fff',
              circleStrokeWidth: 3,
            }}
          />
        </MapboxGL.ShapeSource>

        <MapboxGL.ShapeSource id="car-source" shape={car}>
          <MapboxGL.CircleLayer
            id="car-halo"
            style={{
              circleColor: 'rgba(255,109,0,0.25)',
              circleRadius: 22,
              circleStrokeColor: MAP_COLORS.car,
              circleStrokeWidth: 2,
            }}
          />
          <MapboxGL.CircleLayer
            id="car-dot"
            style={{ circleColor: MAP_COLORS.car, circleRadius: 8, circleStrokeColor: '#fff', circleStrokeWidth: 2 }}
          />
        </MapboxGL.ShapeSource>

        <MapboxGL.ShapeSource id="search-source" shape={search}>
          <MapboxGL.CircleLayer
            id="search-dot"
            style={{ circleColor: MAP_COLORS.user, circleRadius: 9, circleStrokeColor: '#fff', circleStrokeWidth: 3 }}
          />
        </MapboxGL.ShapeSource>
      </MapboxGL.MapView>
    </View>
  );
});

/** Skips redraws when only the cards around the map change. */
export const ParkFreeMapView = memo(NativeMap);

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
