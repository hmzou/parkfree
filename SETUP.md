# Setup

## Keys

Copy `.env.example` to `.env`.

- **Mapbox:** a public token (`pk.…`) from https://account.mapbox.com in `MAPBOX_ACCESS_TOKEN`.
- **Firebase:** a project with Firestore and anonymous sign-in, and its web app values in the `FIREBASE_…` lines. Email, Google, Microsoft and Apple sign-in: [docs/ACCOUNTS.md](docs/ACCOUNTS.md).

Deploy the database rules and indexes together with the app version that needs them:

```bash
npx firebase-tools deploy --only firestore
```

## Phones

```bash
npm run android
npm run ios
```

Both make a development build with the native code, which needs Android Studio or Xcode. Without them, build in the cloud:

```bash
npx eas-cli build --profile development --platform android
```

## A local database

To try things without touching the real one, start the Firebase emulators and point the web app at them:

```bash
npx firebase-tools emulators:start --project demo-parkfree --only auth,firestore
FIREBASE_PROJECT_ID=demo-parkfree FIREBASE_API_KEY=demo-key EXPO_PUBLIC_FIREBASE_EMULATOR=127.0.0.1:8085 npm run web
```

## Checking what drivers send

In the Firebase console, under Firestore:

- `user_spots`: a new spot appears on the map once `verified` is `true`.
- `mapCorrections`: streets that drivers say have the wrong colour.
- `signReports`: what scanned signs say; the photo is in `signPhotos` under the same id. Delete the report first, then the photo.
