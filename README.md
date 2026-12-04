# NBA Twin Finder for Android

This is a native React Native version of NBA Twin Finder. It includes the full
354-player archive and performs matching on-device, so player search and twin
results work offline. Saved matches are stored on the phone.

## Run on an Android device

Install Node.js and Android Studio with the Android SDK, then from this folder:

```sh
npm install
npm run android
```

Enable USB debugging and connect the phone, or start an Android emulator first.
For quick device testing without a local Android SDK, `npm start` can open the
project in Expo Go.

## Build a standalone APK

Install EAS CLI and sign in to an Expo account, then run:

```sh
npx eas-cli build --platform android --profile preview
```

The `preview` profile produces an installable APK. Use the `production` profile
to create an Android App Bundle for Play Store distribution.
