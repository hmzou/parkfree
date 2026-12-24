# ParkFree

Free parking finder for **Ottawa and Gatineau**, for Android, iOS and the web, in English and French.

The map colours every street by what a driver may do there right now: free (and until when), paid, forbidden, or not checked. Where nobody has checked the signs, the map says so instead of guessing.

## What it does

- **Street rules by the minute:** city by-laws, holidays, meter hours, permit areas and winter overnight bans, each with its source.
- **Sign scanner:** photograph a parking sign and get it explained. Signs are matched with the official Ontario and Quebec lists. The words are read on the phone (ML Kit on Android, Vision on iOS). A sign that is small on the photo is read again from close up, and if that isn't enough the app asks for a closer photo. In a browser you pick the sign yourself.
- **Search:** 16,000 places offline, and addresses through Mapbox.
- **I parked here:** remembers the car, reminds you before the limit, and keeps a parking record to contest a ticket.
- **Reports:** spots that are full, wrong colours, new spots and signs.

## Run it

Node 22 or newer.

```bash
npm install
cp .env.example .env   # then fill in the keys
npm run web            # or: npm run android / npm run ios
```

Mapbox and the sign reader are native code, so phones need a development build and not Expo Go. See [SETUP.md](SETUP.md).

| Command | What it does |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm test` | The checks that run on every pull request |
| `npm run check:rules` | Checks the database rules against a local emulator |
| `npm run build:data` | Rebuilds the map data |

## Map data

`assets/data/parkfree-data.json` ships with the app. A [weekly job](.github/workflows/refresh-data.yml) rebuilds and tests it, and installed apps download the new file. It combines:

- City of Ottawa open data: street centrelines and names, meters, permit areas, winter lots and exempt streets
- Ville de Gatineau open data: streets
- [OpenStreetMap](https://www.openstreetmap.org/copyright): curbs mapped from the signs, lots, garages and places (ODbL)

Neither city publishes a list of its installed signs.

## Where things are

```
app/                 Screens (expo-router)
src/components/      Map, cards and buttons
src/hooks/           State shared by screens
src/i18n/            Texts in both languages, street names, times
src/services/        Parking rules, map data, sessions, sign reading (signs/)
modules/             Native code: on-device text reader, exact reminders
scripts/             The map data builder
firestore.rules      Who may read and write what
docs/                Privacy policy, accounts, store listing
```

Always follow the posted signs. ParkFree is not affiliated with either city.
