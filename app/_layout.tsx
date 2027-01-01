import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ErrorBoundaryProps, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useUpdates } from 'expo-updates';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorScreen } from '../src/components/ErrorScreen';
import { LanguagePicker } from '../src/components/LanguagePicker';
import { AuthProvider } from '../src/contexts/AuthContext';
import { LocaleProvider, useLocale } from '../src/contexts/LocaleContext';
import { SessionProvider } from '../src/contexts/SessionContext';
import { ToastProvider } from '../src/contexts/ToastContext';
import { useAppUpdates } from '../src/hooks/useAppUpdates';
import { fetchUpdate, restart } from '../src/services/appUpdates';
import { countOpening, sendCounts } from '../src/services/usage';

void SplashScreen.preventAutoHideAsync();

/** What people see instead of a blank app when a screen crashes. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { isUpdatePending } = useUpdates();
  useEffect(() => {
    void SplashScreen.hideAsync();
    // A version without the mistake may be there already
    void fetchUpdate().catch(() => null);
  }, []);
  return <ErrorScreen error={error} onRetry={() => void (isUpdatePending ? restart() : retry())} />;
}

function Screens() {
  const { ready } = useLocale();
  const [icons, setIcons] = useState(false);
  useAppUpdates();

  useEffect(() => {
    void Ionicons.loadFont().catch(() => null).then(() => setIcons(true));
  }, []);

  // Not before the saved language is known, so the first screen isn't in the wrong one
  useEffect(() => {
    if (ready && icons) void SplashScreen.hideAsync();
  }, [ready, icons]);

  useEffect(() => {
    void countOpening();
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') void countOpening();
      else if (state === 'background') void sendCounts();
    });
    return () => appState.remove();
  }, []);

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="account" options={{ presentation: 'modal' }} />
        <Stack.Screen name="scan" options={{ presentation: 'modal' }} />
      </Stack>
      <LanguagePicker />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <LocaleProvider>
        <AuthProvider>
          <SessionProvider>
            <ToastProvider>
              <Screens />
            </ToastProvider>
          </SessionProvider>
        </AuthProvider>
      </LocaleProvider>
    </SafeAreaProvider>
  );
}
