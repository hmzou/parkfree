import { useEffect } from 'react';
import { ErrorBoundaryProps, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorScreen } from '../src/components/ErrorScreen';
import { LanguagePicker } from '../src/components/LanguagePicker';
import { AuthProvider } from '../src/contexts/AuthContext';
import { LocaleProvider, useLocale } from '../src/contexts/LocaleContext';
import { SessionProvider } from '../src/contexts/SessionContext';
import { ToastProvider } from '../src/contexts/ToastContext';

void SplashScreen.preventAutoHideAsync();

/** What people see instead of a blank app when a screen crashes. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { void SplashScreen.hideAsync(); }, []);
  return <ErrorScreen error={error} onRetry={() => void retry()} />;
}

function Screens() {
  const { ready } = useLocale();

  // Not before the saved language is known, so the first screen isn't in the wrong one
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="account" options={{ presentation: 'modal' }} />
        <Stack.Screen name="ambassador" options={{ presentation: 'modal' }} />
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
