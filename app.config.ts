import { ExpoConfig, ConfigContext } from 'expo/config';

// Sign-in providers turn on when their settings exist (see docs/ACCOUNTS.md)
const GOOGLE_WEB_CLIENT_ID = process.env.GOOGLE_WEB_CLIENT_ID ?? '';
const GOOGLE_IOS_CLIENT_ID = process.env.GOOGLE_IOS_CLIENT_ID ?? '';
const MICROSOFT_CLIENT_ID = process.env.MICROSOFT_CLIENT_ID ?? '';
const APPLE_SIGN_IN = process.env.APPLE_SIGN_IN === '1';

/** com.googleusercontent.apps.<id> — the reversed iOS client id Google sign-in redirects to */
function googleIosUrlScheme(): string | null {
  if (!GOOGLE_IOS_CLIENT_ID) return null;
  return `com.googleusercontent.apps.${GOOGLE_IOS_CLIENT_ID.replace('.apps.googleusercontent.com', '')}`;
}

const CAMERA_USE = 'ParkFree uses the camera to read the parking signs you photograph.';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'ParkFree',
  slug: 'parkfree',
  owner: 'hamzatheapp',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  assetBundlePatterns: ['**/*'],
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.parkfree.app',
    usesAppleSignIn: APPLE_SIGN_IN,
    infoPlist: {
      NSCameraUsageDescription: CAMERA_USE,
      NSLocationWhenInUseUsageDescription:
        'ParkFree needs your location to find free parking near you.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundImage: './assets/adaptive-background.png',
      // Only its shape is used, for icons tinted to match the wallpaper
      monochromeImage: './assets/adaptive-icon.png',
      backgroundColor: '#0C0F0D',
    },
    package: 'com.parkfree.app',
    permissions: [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'CAMERA',
      'RECEIVE_BOOT_COMPLETED',
      'VIBRATE',
      // Reminders on the minute. Android leaves it off until the driver allows it, see src/services/native.ts
      'SCHEDULE_EXACT_ALARM',
    ],
    // For React Native's developer menu only; debug builds add it themselves
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-dev-client',
    'expo-localization',
    // Apps built with the iOS 27 SDK have to use scenes. SDK 58 does so by itself.
    ['expo-build-properties', { ios: { enableSceneSupport: true } }],
    [
      'expo-splash-screen',
      { image: './assets/splash.png', imageWidth: 160, resizeMode: 'contain', backgroundColor: '#0A0A0A' },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#00C853',
      },
    ],
    [
      'expo-location',
      {
        // Only ever used while the app is open
        locationWhenInUsePermission: 'ParkFree needs your location to find free parking near you.',
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: CAMERA_USE,
        photosPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-apple-authentication',
    ...(googleIosUrlScheme()
      ? [['@react-native-google-signin/google-signin', { iosUrlScheme: googleIosUrlScheme() }] as [string, object]]
      : GOOGLE_WEB_CLIENT_ID ? ['@react-native-google-signin/google-signin'] : []),
    '@rnmapbox/maps',
  ],
  extra: {
    mapboxAccessToken: process.env.MAPBOX_ACCESS_TOKEN,
    firebaseApiKey: process.env.FIREBASE_API_KEY,
    firebaseAuthDomain: process.env.FIREBASE_AUTH_DOMAIN,
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID,
    firebaseStorageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    firebaseMessagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
    firebaseAppId: process.env.FIREBASE_APP_ID,
    googleWebClientId: GOOGLE_WEB_CLIENT_ID,
    googleIosClientId: GOOGLE_IOS_CLIENT_ID,
    microsoftClientId: MICROSOFT_CLIENT_ID,
    appleSignIn: APPLE_SIGN_IN,
    eas: {
      projectId: process.env.EAS_PROJECT_ID || '0e214edd-8d58-4527-ab7f-88c64f2319e8',
    },
  },
  scheme: 'parkfree',
});
