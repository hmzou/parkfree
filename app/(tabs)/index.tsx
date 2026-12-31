import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddSpotModal } from '../../src/components/AddSpotModal';
import { Banner } from '../../src/components/Banner';
import { BlockedCard, BlockedProps } from '../../src/components/Blocked';
import { DirectionsModal } from '../../src/components/DirectionsModal';
import { FeedbackModal } from '../../src/components/FeedbackModal';
import { LanguageToggle } from '../../src/components/LanguagePicker';
import { LocationSearchBar } from '../../src/components/LocationSearchBar';
import { FilterChips, MapButtons } from '../../src/components/MapControls';
import { MapLegend } from '../../src/components/MapLegend';
import { OverlayInfoCard } from '../../src/components/OverlayInfoCard';
import { ParkFreeMapView, ParkFreeMapViewHandle } from '../../src/components/ParkFreeMapView';
import { GlanceCard, SearchResultCard } from '../../src/components/ResultCards';
import { SpotCard } from '../../src/components/SpotCard';
import { StayFinder } from '../../src/components/StayFinder';
import { TimerBar } from '../../src/components/TimerBar';
import { CardFrame } from '../../src/components/ui';
import { WinterBanner } from '../../src/components/WinterBanner';
import {
  buildPlacesGeoJSON,
  buildSpotsGeoJSON,
  MapFilters,
  OverlayInfo,
  pinsSignature,
  showsSpot,
} from '../../src/components/mapStyle';
import { DEFAULT_CENTER } from '../../src/components/mapTypes';
import { useLocale } from '../../src/contexts/LocaleContext';
import { useSessionContext } from '../../src/contexts/SessionContext';
import { useToast } from '../../src/contexts/ToastContext';
import { useBackCloses } from '../../src/hooks/useBackCloses';
import { useBusinessLot } from '../../src/hooks/useBusinessLot';
import { useCityLots } from '../../src/hooks/useCityLots';
import { useLatest } from '../../src/hooks/useLatest';
import { useLocation } from '../../src/hooks/useLocation';
import { useNow } from '../../src/hooks/useNow';
import { useParkedCar } from '../../src/hooks/useParkedCar';
import { useParkHere } from '../../src/hooks/useParkHere';
import { useSpots } from '../../src/hooks/useSpots';
import { useStreetLayer } from '../../src/hooks/useStreetLayer';
import { useWinter } from '../../src/hooks/useWinter';
import { t } from '../../src/i18n';
import { sessionPlace, spotTypeName } from '../../src/i18n/places';
import { Blockage, blockageAt, mayBeBlocked, StreetPoint } from '../../src/services/blockages';
import type { FeedbackPlace } from '../../src/services/feedback';
import { detectCity, haversineMeters, inRegion } from '../../src/services/geo';
import type { GeocodingResult } from '../../src/services/geocoding';
import { nearestFreeStreet, NearestStreet } from '../../src/services/nearestStreet';
import { buildSpotRecord } from '../../src/services/parkingRecord';
import { nearestFreeSpots, RuleLevel, StreetVerdict } from '../../src/services/parkingRules';
import type { NewParking } from '../../src/services/sessionManager';
import { collectAddedSign, signReportFeatures } from '../../src/services/signs/reports';
import { findPhotoFromBefore } from '../../src/services/signs/takePhoto';
import { streetParking } from '../../src/services/streetParking';
import { countParked } from '../../src/services/usage';
import { Coordinate, DirectionsTarget, ParkingSpot } from '../../src/types';

/** Room for a card that hasn't been drawn yet */
const CARD_HEIGHT = 320;
/** Keeps the Mapbox logo and credits in view, as its terms ask */
const BOTTOM_GAP = 36;
const WIDE_SCREEN = 720;
/** Closer than this to the tapped street, the phone knows best where the car is */
const AT_STREET_M = 75;
/** The map still counts as centred on the person */
const AT_USER_M = 150;
const SEARCH_RADIUS_M = 1500;

type OpenCard =
  | { type: 'spot'; id: string }
  | { type: 'overlay'; tap: number; info: OverlayInfo }
  | { type: 'blockage'; at: StreetPoint }
  | { type: 'search' };

const toCoordinate = ({ lat, lng }: { lat: number; lng: number }): Coordinate => ({ latitude: lat, longitude: lng });

function metresApart(a: Coordinate, b: Coordinate): number {
  return haversineMeters(a.latitude, a.longitude, b.latitude, b.longitude);
}

/** `at` is the street the driver tapped */
function scanSign(at?: { lat: unknown; lng: unknown } | null): void {
  router.push({ pathname: '/scan', params: at ? { lat: String(at.lat), lng: String(at.lng) } : {} });
}

export default function MapScreen() {
  const { locale, hasChosen } = useLocale();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_SCREEN;
  const toast = useToast();
  const now = useNow();

  const { coordinate, accuracyMeters, permissionStatus, locating, locate } = useLocation(hasChosen);
  const { status: winter, context: rules, checked: winterChecked } = useWinter(now);
  const { spots, overlays, streets, signs, takenSpots, blockages, reportCounts, dataAsOf } = useSpots(now, rules);
  const { session, stopParking } = useSessionContext();
  const parkHere = useParkHere();
  const { car: savedCar, remember, forget } = useParkedCar();
  const cityLots = useCityLots();

  const mapRef = useRef<ParkFreeMapViewHandle>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [center, setCenter] = useState<Coordinate | null>(null);
  const [filters, setFilters] = useState<MapFilters>({ freeNow: false, confirmedOnly: false, showTaken: true });
  const [showLayers, setShowLayers] = useState(true);
  const [legendOpen, setLegendOpen] = useState(false);
  const [card, setCard] = useState<OpenCard | null>(null);
  const [search, setSearch] = useState<GeocodingResult | null>(null);
  const [directions, setDirections] = useState<DirectionsTarget | null>(null);
  const [addSpotAt, setAddSpotAt] = useState<Coordinate | null>(null);
  const [blocking, setBlocking] = useState<{ place: FeedbackPlace; open: boolean } | null>(null);
  const [findingStay, setFindingStay] = useState(false);
  const [searching, setSearching] = useState(false);
  const closeCard = useCallback(() => setCard(null), []);
  const closeLegend = useCallback(() => setLegendOpen(false), []);

  const located = coordinate !== null && inRegion(coordinate.latitude, coordinate.longitude);
  const lookingAt = center ?? (located ? coordinate : DEFAULT_CENTER);

  // ─── What the map draws ─────────────────────────────────────────────────────

  const streetLayer = useStreetLayer(streets, now, rules, filters);
  const signLayer = useStreetLayer(signs, now, rules, filters);
  const shownSpots = useMemo(() => spots.filter(spot => showsSpot(spot, filters)), [spots, filters]);
  const pinsKey = pinsSignature(shownSpots, reportCounts);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `pinsKey` changes when a pin would look different
  const pins = useMemo(() => buildSpotsGeoJSON(shownSpots, reportCounts), [pinsKey]);
  const places = useMemo(
    () => buildPlacesGeoJSON(overlays, cityLots, winter.ottawaSeason),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the lots carry their address in the app's language
    [overlays, cityLots, winter.ottawaSeason, locale],
  );

  // A session says where the car is, even after a restart; otherwise it's the place saved by hand
  const parked = session ?? savedCar;
  const car = useMemo(
    () => parked && { lat: parked.lat, lng: parked.lng, label: sessionPlace(parked) },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the label is in the app's language
    [parked, locale],
  );
  const carAt = useMemo(() => car && toCoordinate(car), [car]);
  // The driver's own spot already has the car on it
  const othersParked = useMemo(() => takenSpots.filter(spot => spot.id !== session?.spotId), [takenSpots, session?.spotId]);
  const searchAt = useMemo(() => search && { latitude: search.latitude, longitude: search.longitude }, [search]);

  // ─── Moving around ──────────────────────────────────────────────────────────

  // Once, when the first position arrives. Someone who already opened something keeps their view.
  const centredRef = useRef(false);
  useEffect(() => {
    // A map that couldn't load has forgotten where it was sent
    if (mapFailed) centredRef.current = false;
    if (!coordinate || mapFailed || centredRef.current) return;
    centredRef.current = true;
    if (located && !card) mapRef.current?.flyTo(coordinate.latitude, coordinate.longitude, 16);
  }, [coordinate, located, card, mapFailed]);

  // The app was ended while the camera was open: on to that photo
  useEffect(() => {
    void findPhotoFromBefore().then(found => { if (found) scanSign(found.tapped); });
  }, []);

  const turnOnLocation = useCallback(() => {
    // A phone asks once; after a "no" only its settings can change the answer
    if (Platform.OS !== 'web' && permissionStatus === 'denied') void Linking.openSettings();
    else void locate();
  }, [locate, permissionStatus]);

  const showMe = () => {
    if (coordinate) mapRef.current?.flyTo(coordinate.latitude, coordinate.longitude, 16);
    else turnOnLocation();
  };

  const findCar = () => {
    if (!car) return;
    mapRef.current?.flyTo(car.lat, car.lng, 16);
    setDirections(car);
  };

  // ─── Cards ──────────────────────────────────────────────────────────────────

  const tapsRef = useRef(0);
  /** What the next card is about, so the map can move if the card would hide it */
  const revealRef = useRef<Coordinate | null>(null);
  const handleCardLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const point = revealRef.current;
    revealRef.current = null;
    if (point) mapRef.current?.reveal(point.latitude, point.longitude, nativeEvent.layout.height + BOTTOM_GAP + 24);
  }, []);

  const openOverlay = useCallback((info: OverlayInfo) => {
    tapsRef.current += 1;
    setCard({ type: 'overlay', tap: tapsRef.current, info });
  }, []);

  const handleOverlayPress = useCallback((info: OverlayInfo) => {
    revealRef.current = toCoordinate({ lat: Number(info.tapLat), lng: Number(info.tapLng) });
    openOverlay(info);
  }, [openOverlay]);

  const spotsRef = useLatest(spots);
  const handleSpotPress = useCallback((id: string) => {
    const pressed = spotsRef.current.find(item => item.id === id);
    revealRef.current = pressed ? toCoordinate(pressed) : null;
    setCard({ type: 'spot', id });
  }, [spotsRef]);

  const handleBlockagePress = useCallback((blockage: Blockage) => {
    revealRef.current = toCoordinate(blockage);
    setCard({ type: 'blockage', at: blockage });
  }, []);

  const showBlockage = useCallback((blockage: Blockage) => {
    mapRef.current?.flyTo(blockage.lat, blockage.lng, 17, CARD_HEIGHT);
    setCard({ type: 'blockage', at: blockage });
  }, []);

  /** For the card of a street or a pin */
  const blockedHere = (at: StreetPoint): BlockedProps => ({
    blockage: blockageAt(blockages, at),
    onShowBlockage: showBlockage,
    onReportBlocked: () => setBlocking({ place: { ...at, accuracyMeters: null }, open: true }),
  });

  const showSpot = useCallback((target: ParkingSpot) => {
    setFindingStay(false);
    mapRef.current?.flyTo(target.lat, target.lng, 16, CARD_HEIGHT);
    setCard({ type: 'spot', id: target.id });
  }, []);

  const showStreet = useCallback((street: Pick<NearestStreet, 'kind' | 'lat' | 'lng' | 'properties'>) => {
    setFindingStay(false);
    mapRef.current?.flyTo(street.lat, street.lng, 17, CARD_HEIGHT);
    openOverlay({
      ...(street.properties as OverlayInfo),
      kind: street.kind,
      tapLat: street.lat,
      tapLng: street.lng,
    });
  }, [openOverlay]);

  // Back from adding a sign: show what it changed
  useFocusEffect(useCallback(() => {
    const added = collectAddedSign();
    if (!added) return;
    const [{ properties }] = signReportFeatures([added]);
    showStreet({ kind: 'sign', lat: added.lat, lng: added.lng, properties: properties ?? {} });
  }, [showStreet]));

  const handleSearch = useCallback((result: GeocodingResult) => {
    setSearch(result);
    setCard({ type: 'search' });
    mapRef.current?.flyTo(result.latitude, result.longitude, 15, CARD_HEIGHT);
  }, []);

  const clearSearch = useCallback(() => {
    setSearch(null);
    setCard(open => (open?.type === 'search' ? null : open));
  }, []);

  useBackCloses(card !== null, closeCard);
  // A card hides the legend
  useBackCloses(legendOpen && card === null, closeLegend);

  const spotId = card?.type === 'spot' ? card.id : null;
  // Looked up again as the rules and other drivers change it
  const spot = useMemo(() => spots.find(item => item.id === spotId) ?? null, [spots, spotId]);
  // Nobody is sent to a pin that is blocked
  const openSpots = useMemo(
    () => (blockages.length === 0 ? spots : spots.filter(({ lat, lng }) => !mayBeBlocked(blockages, { lat, lng, road: null }))),
    [spots, blockages],
  );
  const nearby = useMemo(
    () => (spot ? nearestFreeSpots(openSpots, spot.lat, spot.lng, 3, spot.id) : []),
    [openSpots, spot],
  );
  // Looked up again as other drivers report it, or say it's clear
  const blockage = useMemo(() => (card?.type === 'blockage' ? blockageAt(blockages, card.at) : null), [blockages, card]);

  // A searched business may share its own lot: go straight to it
  const businessLot = useBusinessLot(search);
  const businessSpotId = businessLot?.spotId;
  useEffect(() => {
    if (!businessSpotId || !spotsRef.current.some(item => item.id === businessSpotId)) return;
    setCard(open => (open?.type === 'search' ? { type: 'spot', id: businessSpotId } : open));
  }, [businessSpotId, spotsRef]);

  // ─── The closest free street ────────────────────────────────────────────────

  const aroundUser = located && (!center || metresApart(center, coordinate) < AT_USER_M);
  // Without a position the map opens downtown, so answer for there. Not while the phone
  // is still looking: the downtown street would only flash by.
  const from = aroundUser ? coordinate : center ?? (locating ? null : DEFAULT_CENTER);
  const fromKey = from && `${from.latitude.toFixed(4)},${from.longitude.toFixed(4)}`;
  const nearest = useMemo(
    () => (from ? nearestFreeStreet(overlays, from, now, rules, filters.confirmedOnly, blockages) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ten metres change nothing, but the name is in the app's language
    [fromKey, overlays, now, rules, filters.confirmedOnly, blockages, locale],
  );

  const found = useMemo(() => {
    if (!searchAt) return null;
    const [closest] = nearestFreeSpots(openSpots, searchAt.latitude, searchAt.longitude, 1);
    const distanceMeters = closest ? metresApart(searchAt, toCoordinate(closest)) : Infinity;
    return {
      street: nearestFreeStreet(overlays, searchAt, now, rules, false, blockages),
      spot: distanceMeters <= SEARCH_RADIUS_M ? { spot: closest, distanceMeters } : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the street's name is in the app's language
  }, [searchAt, openSpots, blockages, overlays, now, rules, locale]);

  // ─── Parking ────────────────────────────────────────────────────────────────

  const park = (parking: NewParking, level: RuleLevel | undefined) => {
    closeCard();
    return parkHere(parking, level);
  };

  const parkAtSpot = (target: ParkingSpot, leaveBy: Date | null) => park({
    spotId: target.id,
    lat: target.lat,
    lng: target.lng,
    leaveBy,
    spotType: target.type,
    spotCity: target.city,
    label: null,
    record: buildSpotRecord(target, { positionSource: 'map', accuracyMeters: null, dataAsOf }, now),
  }, target.rule?.level);

  /** `info` is the street as the driver read it, `level` what the map said before */
  const parkOnStreet = (verdict: StreetVerdict, info: OverlayInfo, level: RuleLevel) => {
    const at = { lat: Number(info.tapLat), lng: Number(info.tapLng) };
    const near = coordinate !== null && metresApart(coordinate, toCoordinate(at)) < AT_STREET_M;
    const city = String(info.city ?? (detectCity(at.lat, at.lng) === 'Gatineau' ? 'Gatineau' : 'Ottawa'));
    return park(streetParking({
      info: { ...info, city },
      verdict,
      at,
      phone: near ? { coordinate, accuracyMeters } : null,
      dataAsOf,
    }, now), level);
  };

  const leave = async () => {
    await stopParking();
    void forget();
    toast({ title: t('session.ended') });
  };

  const toggleSavedCar = async (target: ParkingSpot) => {
    if (savedCar?.spotId === target.id) {
      await forget();
      toast({ title: t('car.forgotten') });
      return;
    }
    await remember({ lat: target.lat, lng: target.lng, spotId: target.id, spotType: target.type, spotCity: target.city });
    countParked(target.rule?.level);
    toast({ title: t('car.saved'), detail: t('car.savedHint') });
  };

  // ─── Screen ─────────────────────────────────────────────────────────────────

  let cardKey = '';
  let cardView: React.ReactElement | null = null;
  if (card?.type === 'overlay') {
    const { info } = card;
    cardKey = `tap-${card.tap}`;
    cardView = (
      <OverlayInfoCard
        info={info}
        now={now}
        context={rules}
        onDismiss={closeCard}
        onParkHere={session ? undefined : (verdict, asRead) => void parkOnStreet(verdict, asRead, info.kind === 'unknown' ? 'unclear' : verdict.level)}
        onScanSign={() => scanSign({ lat: info.tapLat, lng: info.tapLng })}
        onDirections={info.kind === 'taken' ? undefined : label => setDirections({
          lat: Number(info.lat ?? info.tapLat), lng: Number(info.lng ?? info.tapLng), label,
        })}
        {...blockedHere({
          lat: Number(info.tapLat), lng: Number(info.tapLng), road: typeof info.road === 'string' ? info.road : null,
        })}
      />
    );
  } else if (blockage) {
    cardKey = `blocked-${blockage.id}`;
    cardView = <BlockedCard blockage={blockage} now={now} onDismiss={closeCard} />;
  } else if (spot) {
    cardKey = spot.id;
    cardView = (
      <SpotCard
        spot={spot}
        now={now}
        userCoordinate={coordinate}
        reportCount={reportCounts[spot.id] ?? 0}
        nearby={nearby}
        businessLot={businessLot?.spotId === spot.id && businessLot.activeCount !== null
          ? { activeCount: businessLot.activeCount, capacity: businessLot.capacity }
          : null}
        onPark={session ? undefined : leaveBy => void parkAtSpot(spot, leaveBy)}
        carRemembered={savedCar?.spotId === spot.id}
        onToggleCar={session ? undefined : () => void toggleSavedCar(spot)}
        onDirections={() => setDirections({ lat: spot.lat, lng: spot.lng, label: spotTypeName(spot.type) })}
        onSelectSpot={showSpot}
        onDismiss={closeCard}
        {...blockedHere({ lat: spot.lat, lng: spot.lng, road: null })}
      />
    );
  } else if (card?.type === 'search' && search && found) {
    cardKey = `search-${search.latitude}-${search.longitude}`;
    cardView = (
      <SearchResultCard
        name={search.shortName}
        street={found.street}
        spot={found.spot}
        now={now}
        context={rules}
        onSelectStreet={showStreet}
        onSelectSpot={showSpot}
        onDirections={setDirections}
        onDismiss={closeCard}
      />
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.root}>
        <ParkFreeMapView
          ref={mapRef}
          userCoordinate={coordinate}
          userAccuracyMeters={accuracyMeters}
          spots={pins}
          selectedSpot={spot}
          streets={streetLayer}
          signs={signLayer}
          places={places}
          showLayers={showLayers}
          takenSpots={othersParked}
          showTaken={filters.showTaken && !filters.freeNow}
          blockages={blockages}
          searchMarker={searchAt}
          parkedCar={carAt}
          onSpotPress={handleSpotPress}
          onOverlayPress={handleOverlayPress}
          onBlockagePress={handleBlockagePress}
          onMapMoved={setCenter}
          onLongPress={setAddSpotAt}
          onFailedChange={setMapFailed}
        />

        <View style={[styles.top, { top: insets.top + 8 }, wide && styles.topWide]} pointerEvents="box-none">
          <View style={styles.searchRow} pointerEvents="box-none">
            <View style={styles.search}>
              <LocationSearchBar
                near={lookingAt}
                open={searching}
                onOpenChange={setSearching}
                onSelectResult={handleSearch}
                onClear={clearSearch}
              />
            </View>
            <LanguageToggle />
          </View>
          <FilterChips
            filters={filters}
            onChange={setFilters}
            takenCount={othersParked.length}
            wide={wide}
            onStayFor={() => setFindingStay(true)}
            onFindCar={car && !session ? findCar : undefined}
          />
          {mapFailed && (
            <Banner
              icon="map-outline"
              tone="warn"
              text={t('map.loadFailed')}
              actionLabel={t('errors.retry')}
              onPress={() => mapRef.current?.reload()}
            />
          )}
          {/* The timer needs the room more, and by then the map shows the car */}
          {!mapFailed && !coordinate && !locating && !session && (permissionStatus === 'granted' ? (
            // The browser or the phone still refuses: say so instead of pretending you're downtown
            <Banner
              icon="warning-outline"
              tone="warn"
              text={t(Platform.OS === 'web' ? 'map.noFixWeb' : center ? 'map.noFixMoved' : 'map.noFix')}
              actionLabel={t('errors.retry')}
              onPress={() => void locate()}
            />
          ) : (
            <Banner
              icon="location-outline"
              text={t(center ? 'map.locationOffMoved' : 'map.locationOff')}
              actionLabel={t('map.enableLocation')}
              onPress={turnOnLocation}
            />
          ))}
          {!mapFailed && coordinate && !located && <Banner icon="earth-outline" text={t('map.outsideArea')} />}
          <WinterBanner
            status={winter}
            checked={winterChecked}
            nearGatineau={detectCity(lookingAt.latitude, lookingAt.longitude) === 'Gatineau'}
            now={now}
          />
        </View>

        {/* On a phone, the results of a search need this room */}
        <View
          style={[styles.bottom, { top: insets.top + 8 }, searching && !wide && styles.hidden]}
          pointerEvents="box-none"
        >
          {(!cardView || wide) && (
            <View style={styles.controls} pointerEvents="box-none">
              {/* A card pushes it up into the filters */}
              {!cardView && (
                <MapLegend
                  open={legendOpen}
                  onOpenChange={setLegendOpen}
                  showLayers={showLayers}
                  onToggleLayers={setShowLayers}
                  showWinterParking={winter.ottawaSeason}
                />
              )}
              {/* A phone has no room for these beside the open legend */}
              {(!legendOpen || wide) && (
                <MapButtons
                  located={coordinate !== null}
                  locating={locating}
                  onLocate={showMe}
                  onAddSpot={() => setAddSpotAt(located ? coordinate : lookingAt)}
                  onScan={() => scanSign()}
                />
              )}
            </View>
          )}
          {cardView ? (
            <CardFrame key={cardKey} style={wide && styles.cardWide} onLayout={handleCardLayout}>{cardView}</CardFrame>
          ) : nearest && !session && (
            <View style={wide && styles.cardWide}>
              <GlanceCard
                street={nearest}
                fromUser={aroundUser}
                now={now}
                context={rules}
                onPress={() => showStreet(nearest)}
              />
            </View>
          )}
        </View>
      </View>

      {session && <TimerBar session={session} onLeave={() => void leave()} onFindCar={findCar} />}

      <StayFinder
        visible={findingStay}
        spots={openSpots}
        streets={overlays}
        blockages={blockages}
        origin={from ?? lookingAt}
        now={now}
        context={rules}
        onSelectSpot={showSpot}
        onSelectStreet={showStreet}
        onClose={() => setFindingStay(false)}
      />
      <DirectionsModal target={directions} onClose={() => setDirections(null)} />
      <AddSpotModal coordinate={addSpotAt} onClose={() => setAddSpotAt(null)} />
      {blocking && (
        <FeedbackModal
          key={`${blocking.place.lat},${blocking.place.lng}`}
          visible={blocking.open}
          blockedAt={blocking.place}
          onClose={() => setBlocking({ ...blocking, open: false })}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#111',
  },
  top: {
    position: 'absolute',
    left: 12,
    right: 12,
    gap: 8,
  },
  topWide: {
    right: undefined,
    width: 480,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  search: {
    flex: 1,
  },
  bottom: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: BOTTOM_GAP,
    justifyContent: 'flex-end',
    gap: 10,
  },
  hidden: {
    display: 'none',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardWide: {
    width: 440,
  },
});
