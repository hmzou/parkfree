import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Coordinate } from '../types';
import { useLocale } from '../contexts/LocaleContext';
import { useBackCloses } from '../hooks/useBackCloses';
import { useDataset } from '../hooks/useDataset';
import { useLatest } from '../hooks/useLatest';
import { t } from '../i18n';
import type { PlaceKind } from '../services/dataset';
import { geocodeSuggestions, GeocodingResult, mergeSuggestions, MIN_QUERY_LENGTH, placeSuggestions } from '../services/geocoding';
import { COLORS } from './ui';

const TYPING_PAUSE_MS = 350;

const PLACE_ICONS: Record<PlaceKind, keyof typeof Ionicons.glyphMap> = {
  landmark: 'star-outline',
  health: 'medkit-outline',
  school: 'school-outline',
  culture: 'film-outline',
  sport: 'fitness-outline',
  park: 'leaf-outline',
  public: 'people-outline',
  worship: 'business-outline',
  food: 'restaurant-outline',
  shop: 'cart-outline',
  stay: 'bed-outline',
};

interface Props {
  /** Results around here come first */
  near: Coordinate;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectResult: (result: GeocodingResult) => void;
  onClear?: () => void;
}

/** Addresses come from an online service, a moment after the places on this phone */
type Addresses =
  | { name: 'idle' | 'loading' | 'failed' }
  | { name: 'done'; results: GeocodingResult[] };

export const LocationSearchBar: React.FC<Props> = ({ near, open, onOpenChange, onSelectResult, onClear }) => {
  useLocale();
  const { places } = useDataset();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<GeocodingResult[]>([]);
  const [addresses, setAddresses] = useState<Addresses>({ name: 'idle' });
  const inputRef = useRef<TextInput>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const nearRef = useLatest(near);

  /** Drops the pending search, so a slow answer can't replace a newer one. */
  const stop = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const search = useCallback(async (text: string): Promise<GeocodingResult[]> => {
    stop();
    const request = new AbortController();
    requestRef.current = request;
    setAddresses({ name: 'loading' });
    try {
      const results = await geocodeSuggestions(text, nearRef.current, request.signal);
      if (requestRef.current !== request) return [];
      setAddresses({ name: 'done', results });
      return results;
    } catch (err) {
      if (requestRef.current === request) {
        console.warn('Search failed:', err);
        setAddresses({ name: 'failed' });
      }
      return [];
    }
  }, [stop, nearRef]);

  /** Empties the list below the field */
  const reset = () => {
    stop();
    setFound([]);
    setAddresses({ name: 'idle' });
  };

  const handleChange = (text: string) => {
    setQuery(text);
    onOpenChange(true);
    stop();
    setFound(placeSuggestions(places, text, near));
    if (text.trim().length < MIN_QUERY_LENGTH) setAddresses({ name: 'idle' });
    else timerRef.current = setTimeout(() => void search(text), TYPING_PAUSE_MS);
  };

  const select = (result: GeocodingResult) => {
    reset();
    setQuery(result.shortName);
    onOpenChange(false);
    Keyboard.dismiss();
    onSelectResult(result);
  };

  /** Enter picks the first match, like every other map */
  const submit = async () => {
    if (query.trim().length < MIN_QUERY_LENGTH) return;
    const best = addresses.name === 'done' ? results[0]
      : mergeSuggestions(query, placeSuggestions(places, query, near), await search(query))[0];
    if (best) select(best);
  };

  const clear = () => {
    reset();
    setQuery('');
    inputRef.current?.focus();
    onClear?.();
  };

  const results = mergeSuggestions(query, found, addresses.name === 'done' ? addresses.results : []);
  const message = results.length > 0 ? null
    : addresses.name === 'failed' ? t('search.failed')
      : addresses.name === 'done' ? t('search.noMatch') : null;
  // The first press only hides the keyboard, the field stays active
  useBackCloses(open, useCallback(() => inputRef.current?.blur(), []));

  return (
    <View>
      <View style={[styles.bar, open && styles.barOpen]}>
        <Ionicons name="search" size={18} color="#AAA" />
        <TextInput
          ref={inputRef}
          style={styles.input}
          value={query}
          onChangeText={handleChange}
          onFocus={() => onOpenChange(true)}
          onSubmitEditing={() => void submit()}
          // Late enough for a tap on a suggestion to land first
          onBlur={() => setTimeout(() => onOpenChange(false), 200)}
          placeholder={t('search.placeholder')}
          placeholderTextColor={COLORS.textDim}
          accessibilityLabel={t('search.placeholder')}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="words"
        />
        {addresses.name === 'loading' ? (
          <ActivityIndicator size="small" color={COLORS.accent} />
        ) : query.length > 0 && (
          <TouchableOpacity onPress={clear} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('search.clear')}>
            <Ionicons name="close-circle" size={18} color="#888" />
          </TouchableOpacity>
        )}
      </View>

      {open && (results.length > 0 || message) && (
        <View style={styles.dropdown}>
          {message && <Text style={styles.message}>{message}</Text>}
          {results.map((item, i) => (
            <TouchableOpacity
              key={`${item.latitude}_${item.longitude}_${i}`}
              style={[styles.suggestion, i > 0 && styles.separated]}
              onPress={() => select(item)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Ionicons name={item.kind ? PLACE_ICONS[item.kind] : 'location-outline'} size={16} color={COLORS.accent} />
              <View style={styles.suggestionText}>
                <Text style={styles.main} numberOfLines={1}>{item.shortName}</Text>
                <Text style={styles.sub} numberOfLines={1}>{item.placeName}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 46,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  barOpen: {
    borderColor: COLORS.accent,
  },
  input: {
    flex: 1,
    color: COLORS.text,
    fontSize: 16, // below 16 px, iPhone browsers zoom the page when the field opens
    padding: 0,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' } as object : null),
  },
  dropdown: {
    marginTop: 4,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: 'hidden',
    elevation: 12,
  },
  message: {
    color: COLORS.textSoft,
    fontSize: 14,
    padding: 14,
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  separated: {
    borderTopWidth: 1,
    borderTopColor: '#2A2A2A',
  },
  suggestionText: {
    flex: 1,
  },
  main: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  sub: {
    color: COLORS.textDim,
    fontSize: 12,
    marginTop: 1,
  },
});
