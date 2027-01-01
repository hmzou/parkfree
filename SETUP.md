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

## New versions

Small changes don't need the stores. Once they are on master, this checks them again and sends them to every Android phone and iPhone that has the app:

```bash
npm run publish:update
```

Phones download the update in the background when ParkFree starts or comes back to the front, and use it from the next start on. In Profile, "Last update" shows the date of the version that runs, and a button switches to one that is waiting. `npx eas-cli update:rollback` takes an update back.

`npm run check:start` opens every screen once. GitHub runs it too, because a mistake at the start would reach everybody: the phone goes back to the version before, but only once people have closed the app and opened it again.

A store version is needed for:

- anything on the phone's side of the app: a library with native code, a permission, a plugin, an icon. Raise `runtimeVersion` in `app.config.ts`, run `npm run native:save`, then build. `publish:update` refuses such changes, because they would crash the app that people have.
- big new features. Apple and Google let an app update itself for fixes and improvements, not to turn it into something they haven't reviewed.

Expo does this for free for up to 1,000 people a month, and a free account is never charged for more. Its pages don't say what happens to updates above that, so look at the number on expo.dev once the app gets close to it.

## A local database

To try things without touching the real one, start the Firebase emulators and point the web app at them:

```bash
npx firebase-tools emulators:start --project demo-parkfree --only auth,firestore
FIREBASE_PROJECT_ID=demo-parkfree FIREBASE_API_KEY=demo-key EXPO_PUBLIC_FIREBASE_EMULATOR=127.0.0.1:8085 npm run web
```

## Checking what drivers send

In the Firebase console, under Firestore:

- `user_spots`: a new spot appears on the map once `verified` is `true`.
- `mapCorrections`: streets that drivers say have the wrong colour. When only the sign can tell who is right, add the street to `DISPUTED` in `scripts/curbs.ts`: it stays grey until somebody photographs the sign.
- `signReports`: what scanned signs say; the photo is in `signPhotos` under the same id. Delete the report first, then the photo.
