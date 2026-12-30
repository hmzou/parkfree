# Accounts and sign-in setup

The app code for every sign-in method is done. Each method also needs a switch
turned on in a console that only the account owner can sign in to. A button
only appears in the app once its settings are in the build, so nothing
half-configured is ever shown to users.

| Method | What it needs | Status |
|---|---|---|
| Email + password | Firebase switch (step 1) | On in Firebase, code done |
| Google | Firebase switch + 2 EAS variables (step 2) | On in Firebase, EAS variables set, Android upload key, Play's own signing key and iPhone app registered. Left: test on phones |
| Microsoft | Azure app registration + Firebase switch + 1 EAS variable (step 3) | Code done |
| Apple | Apple Developer membership (step 4) | Code done, iPhone only. On in Firebase, EAS variable set, membership active, App ID registered. Left: Apple's key in Firebase |

Anonymous use keeps working without an account. Creating an account *links*
the anonymous user, so parking history made before signing up is kept.

## 1. Email and password (2 minutes)

1. Open https://console.firebase.google.com/project/parkfree01/authentication/providers
2. **Add new provider → Email/Password → Enable → Save.**
3. Optional: **Templates** tab → set the sender name to "ParkFree" and edit the
   verification and password-reset emails (English and French).

## 2. Google (10 minutes)

1. Same page: **Add new provider → Google → Enable**, **Save**. People see the
   public-facing name and the support email when they sign in: use "ParkFree"
   and the app's own address, not a personal one.
2. Open the Google provider again and copy the **Web client ID** (ends in
   `.apps.googleusercontent.com`).
3. Save it for builds:
   ```bash
   npx eas-cli env:set --name GOOGLE_WEB_CLIENT_ID --value YOUR_WEB_CLIENT_ID --visibility plaintext --environment production --environment preview --environment development
   ```
   and add `GOOGLE_WEB_CLIENT_ID=...` to `.env` for local web testing.
4. Android needs the app's signing fingerprints registered:
   - Get the upload key SHA-1: `npx eas-cli credentials -p android` → production → Keystore.
   - After the first Play upload, also copy the **App signing key SHA-1** from
     Play Console → Protected with Play → App signing: Google signs what people
     install with that key, not with the upload key.
   - Firebase console → Project settings → **Add app → Android**, package
     `com.parkfree.app`, paste the SHA-1s. (This creates the Android OAuth client
     Google sign-in checks against.)
5. iPhone needs its own client: Firebase console → Project settings → **Add app →
   Apple**, bundle ID `com.parkfree.app`. The `CLIENT_ID` in the file it offers goes
   in the EAS variable `GOOGLE_IOS_CLIENT_ID`.
6. Rebuild the app.

On iPhone the Google and Microsoft buttons only show together with Apple's: App
Review requires a private alternative next to them.

## 3. Microsoft (15 minutes)

1. https://portal.azure.com → **Microsoft Entra ID → App registrations → New registration**.
   - Name: ParkFree. Supported accounts: **Accounts in any organizational directory and personal Microsoft accounts**.
   - Redirect URI (Web): `https://parkfree01.firebaseapp.com/__/auth/handler`
2. In the registration: **Authentication → Add a platform → Mobile and desktop
   applications**, custom redirect URI `parkfree://auth`.
3. **Certificates & secrets → New client secret**; copy the value.
4. Firebase → Sign-in method → **Add new provider → Microsoft**: paste the
   Application (client) ID and the secret → **Save**.
5. Save the client ID for builds:
   ```bash
   npx eas-cli env:set --name MICROSOFT_CLIENT_ID --value YOUR_CLIENT_ID --visibility plaintext --environment production --environment preview --environment development
   ```
6. Rebuild. Note: Firebase documents Microsoft sign-in for web; on phones the
   app uses Microsoft's own sign-in page and hands the result to Firebase. Test
   it on a phone before announcing it.

## 4. Apple

Done: Apple is on in Firebase and `APPLE_SIGN_IN` is set in EAS. The `com.parkfree.app`
App ID has **Sign in with Apple**. The Services ID (`com.parkfree.app.signin`) and a
key with Sign in with Apple exist since December 29, 2026.

1. Apple Developer → Certificates, IDs & Profiles → Keys → *ParkFree sign in* →
   **Download**. Apple gives the file only once: keep it out of the repository.
2. Firebase → Sign-in method → Apple → fill in the Services ID, the Team ID, the
   key ID and the private key. Signing in works without them, but Apple wants the
   link with its account ended when someone deletes theirs, and Firebase needs the
   key for that (`unlinkApple` in `src/services/auth.ts`).
3. Try it on an iPhone: sign up with Apple, delete the account, then check that
   ParkFree is gone from the iPhone's Settings → Apple Account → Sign in with Apple.

## 5. Database rules

The app and its database rules belong together: deploy them when the version
that needs them goes out. With older rules, adding signs and reporting full
spots fails:

```bash
npx firebase-tools deploy --only firestore
```

## What an account includes

- Sign up with name, email, password (8+ characters, letters and numbers) and
  confirmation; a verification email is sent in the app's language.
- Sign in, forgotten password (reset email), resend verification, edit name.
- Account details: name, email, verified or not, sign-in method, member since.
- Sign out (the app keeps working anonymously).
- **Delete account** in the app: deletes the account, parking history, parking
  records, sign photos and sign reports (required by Google Play and Apple). People
  who signed up with Apple confirm with Apple once more, which also ends that link.
  Web page for the same: `docs/delete-account.md`.
- Adding a sign to the map needs an account; the database rejects sign photos
  from anonymous users. Scanning a sign does not.
