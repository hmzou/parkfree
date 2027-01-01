# ParkFree — store listing kit

Everything the App Store and Google Play ask for, ready to paste.

## Names and short text

| Field | English | Français |
|---|---|---|
| App name (≤30) | ParkFree – Ottawa Parking | ParkFree: Stationnement Ottawa |
| Apple subtitle (≤30) | Free street parking near you | Stationnement de rue gratuit |
| Play short description (≤80) | See where you can park for free in Ottawa — and until when. | Voyez où stationner gratuitement à Ottawa, et jusqu'à quand. |
| Category | Navigation (Apple) / Maps & Navigation (Play) | |
| Keywords, Apple (≤100; words from the name and subtitle count already) | gatineau,hull,meter,sign,scanner,ticket,timer,reminder,snow,winter,ban,overnight,curb,map,car,spot | gatineau,hull,parcomètre,panneau,parking,hiver,neige,nuit,rappel,voiture,contravention,carte,place |
| Apple promotional text (≤170, can change any time) | Winter is here. ParkFree warns you when a snow ban is likely and shows where you can park for free in Ottawa and Gatineau, and until when. | L'hiver est là. ParkFree vous avertit quand une interdiction est probable et montre où stationner gratuitement à Ottawa et à Gatineau, et jusqu'à quand. |

## Full description — English

Stop circling the block. ParkFree colours the streets of Ottawa and Gatineau so you know where you can park at a glance:

• Green — free parking now. Bright green curbs are mapped from the actual signs; faint, darker green streets follow the city's default rule (Ottawa: 3 hours on weekdays 7 am–7 pm, 6 hours on weekends and holidays; Gatineau: winter overnight ban).
• Blue — paid parking, drawn on the right side of the street, with the hourly rate and maximum stay. It turns green when the meters are off.
• Red — no parking.
• Grey — nobody has checked: read the signs.

Confusing sign? Scan it. ParkFree recognizes the official Ontario and Quebec parking signs, explains them in plain words and tells you whether you can park now.

Open the app and it tells you the closest free street, how far it is and until when you can stay. Tap any street for a plain answer: "Free now · until 10:00 a.m."

Parked? Tap "I parked here". ParkFree saves where your car is, starts a timer and reminds you before the time limit — so you move the car before you get a ticket. In winter it warns you when a snow ban is likely and shows the city's free lots during bans.

Search a place or an address to see the closest free street to where you're going. Spotted a mistake? Tap "Wrong colour?" and tell us.

Got a ticket you think is wrong? Every parking session keeps a parking record — when and where you parked, the rule the map showed and where it came from, with times set by our server when you're online — that you can share when you contest it.

In English and French.

No account needed, no ads. Data from the City of Ottawa, the Ville de Gatineau and OpenStreetMap contributors. ParkFree is not affiliated with either city. Always follow posted signs.

## Description complète — Français

Arrêtez de tourner en rond. ParkFree colore les rues d'Ottawa et de Gatineau pour que vous sachiez d'un coup d'œil où stationner :

• Vert — gratuit en ce moment. Le vert vif suit les panneaux relevés sur place; le vert sombre, plus discret, suit la règle par défaut de la ville (Ottawa : 3 heures en semaine de 7 h à 19 h, 6 heures la fin de semaine et les jours fériés; Gatineau : interdiction hivernale de nuit).
• Bleu — payant, du bon côté de la rue, avec le tarif et la durée maximale. La rue passe au vert quand les parcomètres sont inactifs.
• Rouge — interdit.
• Gris — personne n'a vérifié : lisez les panneaux.

Un panneau difficile à comprendre? Photographiez-le. ParkFree reconnaît les panneaux officiels de l'Ontario et du Québec, les explique simplement et vous dit si vous pouvez stationner maintenant.

À l'ouverture, l'application vous indique la rue gratuite la plus proche, sa distance et jusqu'à quand vous pouvez rester. Touchez une rue pour une réponse claire : « Gratuit maintenant · jusqu'à 10 h ».

Stationné? Touchez « Ma voiture est ici ». ParkFree enregistre l'emplacement de votre voiture, lance une minuterie et vous prévient avant l'heure limite pour éviter la contravention. L'hiver, l'application vous avertit des interdictions probables et affiche les stationnements municipaux gratuits.

Cherchez un lieu ou une adresse pour trouver la rue gratuite la plus proche de votre destination. Une erreur? Touchez « Mauvaise couleur? ».

Une contravention injustifiée? Chaque session garde une preuve de stationnement — quand et où vous étiez stationné, la règle affichée et sa provenance, avec l'heure fixée par notre serveur quand vous êtes en ligne — à partager pour la contester.

En français et en anglais.

Compte facultatif, sans publicité. Données de la Ville d'Ottawa, de la Ville de Gatineau et des contributeurs d'OpenStreetMap. ParkFree n'est affiliée à aucune des deux villes. Respectez toujours la signalisation.

## URLs

- Privacy policy: `https://github.com/hmzou/parkfree/blob/master/docs/privacy.md`. Its contact address, `parkfree.app@gmail.com`, is also the one under Store settings.
- Support URL: `https://github.com/hmzou/parkfree/blob/master/docs/support.md` (Apple wants a page with a way to write to you).

## Google Play — Data safety form

| Question | Answer |
|---|---|
| Collects or shares user data? | Collects: yes. Shares: no |
| Encrypted in transit? | Yes |
| Users can request deletion? | Yes, in the app (Profile → Account → Delete account) and at the page below |
| Account creation | Optional. Email and password, Google; Microsoft and Apple once configured |
| Delete account URL | `https://github.com/hmzou/parkfree/blob/master/docs/delete-account.md` |
| Location → Approximate and precise location | Collected (the app, and Mapbox's map software); app functionality, analytics; optional; not shared |
| Personal info → Name, Email address | Collected if you make an account; account management; optional |
| Personal info → User IDs | Collected (Firebase user ID); app functionality, account management |
| Photos | Collected only when a driver adds a sign to the map or a photo to a message; app functionality; optional |
| App activity → Other user-generated content | Collected (reports, corrections, sign reports, blocked streets, feedback); app functionality; optional |
| App activity → In-app search history | Collected (Mapbox finds the addresses people type); app functionality; optional |
| App activity → App interactions | Collected (anonymous totals, see `src/services/usage.ts`, and Mapbox's map software); app functionality, analytics; optional |
| App info and performance → Diagnostics | Collected by Mapbox's map software; analytics; optional |
| App info and performance → Crash logs | Collected by Expo, only if an update could not start; app functionality, analytics; required |
| Device or other IDs | Collected by Mapbox's map software and by Expo, which delivers small updates (a random identifier each); app functionality, analytics, security; required |
| Used for ads or tracking? | No |

The Mapbox lines follow its own guidance for this form (App Store Privacy FAQ, linked from https://www.mapbox.com/telemetry). People can turn it off with the ⓘ button on the map. The Expo lines follow [Expo's guidance](https://docs.expo.dev/eas-update/store-privacy-declarations/).

Content rating questionnaire, answered on December 24, 2026: category "all other app types"; online content: yes (the map and parking data are downloaded); shares the user's location with others: yes (a taken spot shows where someone just parked, without a name); everything else: no. Other drivers never see typed text or photos: a sign is stored as a code, a blocked street shows one of four fixed reasons, and new spots are checked first. Result: everyone, 3+. Answer it again if any of this changes. Target audience: 18+.

## Google Play — precise location declaration

Google asks every app that uses the exact position to explain it (Play Console → App content → Location permissions), by January 28, 2027. Filled in on December 29, 2026 with the answers below; it is sent together with the closed test. The app targets Android 16, so Google's one-time location button isn't required. What each choice means: [Google's page](https://support.google.com/googleplay/android-developer/answer/17033915).

| Ticked | Because |
|---|---|
| Search nearby | The closest free street parking and how far it is |
| Live tracking | The driver's own position moves on their own map while it is open |
| One-time location sharing | "I parked here" shows other drivers that a spot is taken, without a name |
| Location tagging by user | Where a photographed sign stands, and on which side of the street; the place a driver adds to a message or a blocked street |
| Other | Mapbox's anonymous usage data, see below |

"Other":

> The map is drawn by Mapbox. While the map is open, Mapbox's software sends Mapbox anonymous usage data, including the position. This is not the reason the app asks for the permission, and people can turn it off with the (i) button on the map.

Why the exact position is needed:

> ParkFree is a map of free street parking in Ottawa and Gatineau. It uses the exact position only while the app is open and never asks for the background location permission.
>
> Nearby search and live position: the map shows drivers which street next to them is free right now and how far it is, and follows them while they look for a spot. Parking rules change from one side of a street to the other and from one block to the next. An approximate position can be about a kilometre off, so the app would show the rules of a different street and the driver could get a ticket. A position taken once is not enough either: the driver is moving, so the closest free street changes every few metres. Other drivers never see this live position.
>
> One-time location sharing: when a driver taps "I parked here", the position of the car is saved in that driver's own history. Other drivers only see that a spot is taken, at a point on the street or lot, without a name.
>
> Location tagging: when a driver takes a picture of a parking sign, the app reads where the sign stands and which way the phone points, to put the rule on the right side of the right street. It is stored only if the driver adds the sign to the map. A driver can also add the place to a message for us, or mark a street as temporarily blocked: the map opens at the driver's position, and the driver can move the pin before sending.
>
> Without this permission the app still works: drivers can search for an address or move the map by hand.

Change these answers when the app starts using the position in another way.

## Google Play — package name registration

Since September 30, 2026 Google wants every app's package name registered under the developer's verified identity (Play Console → Android developer verification). `com.parkfree.app` was added there with the key Google signs the app with (Protected with Play → App signing), and Google confirmed it on December 29, 2026: nothing left to do. How it was proven, in case another app needs it (Google keeps that private key, so the proof has to come from Play itself):

1. Copy the text Google shows under **Validate** into `modules/parkfree-native/android/src/main/assets/adi-registration.properties`. It belongs to the owner's account: never commit it. Don't put it in `.gitignore` either, or the cloud build leaves it out.
2. Build a store file with it (`npx eas-cli build -p android --profile production`), then remove the file again.
3. Upload it under **App bundle explorer → Upload new version**, not into a release.
4. Open that version → **Downloads → Signed, universal APK**, and hand that file to **Validate**.

Version code 17 was built for this proof only (64-bit phones): never put it in a release.

## Apple — App Privacy ("nutrition label")

Data used to track you: none. Apple shows one list for the app and the software inside it, so tick everything below.

| Data | Whose | Linked to the person | Purpose |
|---|---|---|---|
| Precise Location | ParkFree, Mapbox | Yes | App Functionality, Analytics |
| Coarse Location | Mapbox, Google sign-in | Yes | App Functionality, Analytics |
| Name, Email Address | ParkFree (accounts), Google sign-in | Yes | App Functionality |
| Phone Number | Google sign-in | Yes | App Functionality |
| User ID | ParkFree, Mapbox, Google sign-in | Yes | App Functionality, Analytics |
| Device ID | Google sign-in, Expo (small updates) | Yes | App Functionality, Analytics |
| Photos or Videos | ParkFree (sign photos added to the map, photos added to a message) | Yes | App Functionality |
| Other User Content | ParkFree (reports, corrections, blocked streets, feedback) | Yes | App Functionality |
| Search History | ParkFree (Mapbox finds the addresses people type) | No | App Functionality |
| Other Usage Data | Mapbox, Google sign-in | Yes | App Functionality, Analytics |
| Product Interaction | ParkFree (anonymous totals), Mapbox | No | App Functionality, Analytics |
| Performance Data, Other Diagnostic Data | Mapbox | No | App Functionality, Analytics |
| Crash Data | Expo (an update that could not start) | No | App Functionality |
| Other Data Types | Google sign-in | Yes | App Functionality, Analytics |

ParkFree's own part is also declared in the app (`IOS_COLLECTED` in `app.config.ts`). Mapbox and Google declare theirs in their own privacy files (`PrivacyInfo.xcprivacy`, checked in the compiled app on December 24, 2026): read those again when either library is updated.

## Screenshots needed

- iPhone with the Dynamic Island, medium size (1179 × 2556 or 1206 × 2622): required, 1 to 10 per language.
- Large iPhone (1320 × 2868, 1290 × 2796 or 1260 × 2736): optional; Apple scales the medium ones otherwise.
- iPad: none, the app is for iPhone.
- iPhone Duo: required from April 2027, together with the iOS 27.1 SDK.
- Android phone: 2–8 screenshots, 16:9 or 9:16, plus a 1024 × 500 feature graphic.

On the App Store page since December 29, 2026, the same seven in English and French, in this order: (1) the street map with the nearest free street, (2) a scanned sign, (3) a free street's card, (4) "Stay for… 3 h", (5) parked with the timer running, (6) a paid street's card, (7) the official signs explained.

They are real screens of the app on a simulated iPhone 17 (1206 × 2622), taken in Wellington West with the real time in the status bar. The scanned sign is drawn, not photographed. To take them again: build for the simulator with made-up Firebase settings, so nothing reaches the live database, and save them **without transparency**, which App Store Connect refuses.

Google Play has the same seven in the same order since December 29, 2026, taken with the Android app (1080 × 1920, the 9:16 shape Google asks for).

## Logo and social pages

The images are in `docs/brand/`: `mark.svg` and `logo-on-dark.svg` / `logo-on-light.svg` (originals), `profile.png` (Instagram and Facebook picture), `facebook-cover.png`, `play-icon.png` and `play-feature-en.png` / `play-feature-fr.png`. The app's own icon, splash screen and notification icon are in `assets/`.

| | Instagram | Facebook page |
|---|---|---|
| Name | ParkFree | ParkFree |
| Address | `parkfree.app` | none yet (`parkfreeapp` was free in December 2026) |
| Category | Business account, category hidden | App page |
| Bio | Free street parking in Ottawa & Gatineau, at a glance. / Stationnement gratuit, d'un coup d'œil. / Coming soon · Bientôt | Free street parking in Ottawa and Gatineau. Stationnement gratuit à Ottawa et à Gatineau. |

Use the app's own email address on both, never a personal one.

## Before release — things only the account owner can do

1. **Google Play:** finish developer account setup (identity verification) in Play Console. New personal accounts must run a **closed test with at least 12 testers for 14 days** before they can publish to production.
2. **Apple:** the membership is active and the app's page is filled in; see [App Store, step by step](#app-store-step-by-step).
3. **Expo:** Done: logged in as `hamzatheapp`; project `@hamzatheapp/parkfree`. The `.env` values are already EAS environment variables.
4. **Mapbox:** no secret token needed; the SDK downloads without one.
5. **EAS environment:** done, with the Google and Apple sign-in settings. Update them with `eas env:create --force` if a key changes.
6. **Sign-in methods:** email/password, Google and Apple are on in Firebase; `docs/ACCOUNTS.md` lists what each still needs. Microsoft needs an Azure app.
7. **Firestore rules:** live since December 24, 2026, last changed on December 31, 2026 (streets that are blocked for now, and the place and photo of a message). Deploy them again with any version that changes them (`npx firebase-tools deploy --only firestore`). They make the parking record tamper-evident: the server sets the parked and left times, and the location and rule can't be edited afterwards. The record's wording promises this.

## App Store, step by step

The app is ready for every iPhone on iOS 16.4 or later (iPhone 8 and newer): permission questions in English and French, privacy file, icon, Sign in with Apple, account deletion in the app, and a layout checked from 320 to 440 points wide. The store version compiles. What is left needs the membership.

1. **Membership:** active since December 29, 2026, renewed every year. It is an individual one, so the App Store shows the owner's legal name as the seller. Only a registered company can show its own name; Apple can convert the membership later.
2. **App ID:** done, `com.parkfree.app` with **Push Notifications** and **Sign in with Apple**.
3. **Apple's key in Firebase**, so that deleting an account also ends its link with Apple: `docs/ACCOUNTS.md`, step 4.
4. **App Store Connect:** the page exists (Apple ID 6853824068): iPhone, English (Canada) and French (Canada), category Navigation, free, Canada only. Release is set to manual: an approved version waits until the owner releases it.
5. **Build and upload:** on the Mac, with Xcode signed in to the account: `npx expo prebuild --platform ios --clean`, `pod install` in `ios/`, raise `CFBundleVersion` in `ios/ParkFree/Info.plist` (Apple refuses a number it has seen), then `npx eas-cli env:exec production "xcodebuild … archive"` and `xcodebuild -exportArchive` with the method `app-store-connect`. A space in the project's path breaks the "Bundle React Native code and images" step: quote the script's path there after every prebuild. Or in the cloud: `npx eas-cli build -p ios --profile production`, then `npx eas-cli submit -p ios` (the free plan covers 15 iPhone builds a month).
6. **TestFlight:** two groups. *ParkFree owner* is internal: new builds reach the owner's iPhone at once, without a review. *ParkFree Testers* is external, with a public link: Apple reviews the first build, after that anyone with the link can install it (up to 10,000 people, 90 days per build).
7. **Store page:** texts and App Privacy from this document, age rating, screenshots.
8. **App Review information:** a test login (never a personal one) and these notes:

   > ParkFree covers Ottawa and Gatineau, Canada. Outside that area the map opens on downtown Ottawa, so everything can be tried from anywhere: tap a coloured street, then "I parked here". No account is needed; signing in keeps the parking history when changing phones. Delete an account in Profile → Account → Delete account. "Scan a sign" reads parking signs on the phone; without a sign nearby, use "Describe the sign without a photo".
