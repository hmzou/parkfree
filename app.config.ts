import { ExpoConfig, ConfigContext } from 'expo/config';

// Sign-in providers turn on when their settings exist (see docs/ACCOUNTS.md)
const GOOGLE_WEB_CLIENT_ID = process.env.GOOGLE_WEB_CLIENT_ID ?? '';
const GOOGLE_IOS_CLIENT_ID = process.env.GOOGLE_IOS_CLIENT_ID ?? '';
const MICROSOFT_CLIENT_ID = process.env.MICROSOFT_CLIENT_ID ?? '';
const APPLE_SIGN_IN = process.env.APPLE_SIGN_IN === '1';
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID || '0e214edd-8d58-4527-ab7f-88c64f2319e8';

/** com.googleusercontent.apps.<id> — the reversed iOS client id Google sign-in redirects to */
function googleIosUrlScheme(): string | null {
  if (!GOOGLE_IOS_CLIENT_ID) return null;
  return `com.googleusercontent.apps.${GOOGLE_IOS_CLIENT_ID.replace('.apps.googleusercontent.com', '')}`;
}

/** What an iPhone says when the app asks for a permission, in the phone's language */
const IOS_PERMISSIONS = {
  en: {
    NSCameraUsageDescription: 'ParkFree uses the camera to read the parking signs you photograph, and to add a photo to your feedback.',
    NSLocationWhenInUseUsageDescription: 'ParkFree needs your location to find free parking near you.',
    // Never asked for. Apple wants a text because the location library could.
    NSMotionUsageDescription: 'ParkFree does not use motion data.',
  },
  fr: {
    NSCameraUsageDescription: 'ParkFree utilise l’appareil photo pour lire les panneaux de stationnement que vous photographiez et pour joindre une photo à vos commentaires.',
    NSLocationWhenInUseUsageDescription: 'ParkFree a besoin de votre position pour trouver du stationnement gratuit près de vous.',
    NSMotionUsageDescription: 'ParkFree n’utilise pas les données de mouvement.',
  },
};

/**
 * What the app itself collects, in Apple's terms and as in docs/privacy.md. The
 * map and Google libraries bring their own lists.
 */
const IOS_COLLECTED = [
  { type: 'PreciseLocation', linked: true },
  { type: 'Name', linked: true },
  { type: 'EmailAddress', linked: true },
  { type: 'UserID', linked: true },
  { type: 'PhotosorVideos', linked: true },
  { type: 'OtherUserContent', linked: true },
  { type: 'SearchHistory', linked: false },
  { type: 'ProductInteraction', linked: false, purpose: 'Analytics' },
  // Expo, when it delivers small updates
  { type: 'DeviceID', linked: false },
  { type: 'CrashData', linked: false },
].map(({ type, linked, purpose = 'AppFunctionality' }) => ({
  NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${type}`,
  NSPrivacyCollectedDataTypeLinked: linked,
  NSPrivacyCollectedDataTypeTracking: false,
  NSPrivacyCollectedDataTypePurposes: [`NSPrivacyCollectedDataTypePurpose${purpose}`],
}));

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
  // Small changes reach installed apps without the stores: npm run publish:update, see SETUP.md
  updates: {
    url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
    requestHeaders: { 'expo-channel-name': process.env.UPDATES_CHANNEL || 'production' },
  },
  /**
   * Stands for everything that only a store version can change: libraries with native
   * code, permissions, plugins, icons. An update only reaches apps with the same number,
   * so raise it together with any such change, then run npm run native:save.
   */
  runtimeVersion: '1',
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.parkfree.app',
    usesAppleSignIn: APPLE_SIGN_IN,
    infoPlist: {
      ...IOS_PERMISSIONS.en,
      ITSAppUsesNonExemptEncryption: false,
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyCollectedDataTypes: IOS_COLLECTED,
    },
  },
  // Also how the App Store knows the app speaks both languages
  locales: {
    en: { ios: IOS_PERMISSIONS.en },
    fr: { ios: IOS_PERMISSIONS.fr },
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
    [
      'expo-build-properties',
      {
        ios: { enableSceneSupport: true },
        // Smaller and faster code; Google Play asks for it from February 2027 on
        android: { enableMinifyInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true },
      },
    ],
    './plugins/withOptimizedCode',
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
        locationWhenInUsePermission: IOS_PERMISSIONS.en.NSLocationWhenInUseUsageDescription,
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
        motionUsagePermission: IOS_PERMISSIONS.en.NSMotionUsageDescription,
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: IOS_PERMISSIONS.en.NSCameraUsageDescription,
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
      projectId: EAS_PROJECT_ID,
    },
  },
  scheme: 'parkfree',
});
