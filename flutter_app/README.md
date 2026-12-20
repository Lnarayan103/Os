# Narayan Smart Showroom OS — Flutter App (PC, Android, iOS)

Cross-platform Flutter client for **Windows, macOS, Linux, Android, and iOS**. It connects directly to the shared REST API (`/api/*`) served by this web app (`server.ts`) and uses the same Firebase Auth roles (`owner`, `manager`, `cashier`, `customer`).

## 1. Prerequisites
- Flutter SDK 3.22+ (`flutter doctor`)
- Platform tooling for your target:
  - **Android**: Android Studio / SDK
  - **iOS / macOS**: Xcode on macOS
  - **Windows PC**: Visual Studio with Desktop C++ workload
  - **Linux PC**: `clang`, `cmake`, `ninja-build`, `pkg-config`, `libgtk-3-dev`, `libsecret-1-dev`

## 2. Generate Native Platform Folders
Run once inside `flutter_app/` to scaffold native runner files for PC, Android, and iOS:

```bash
cd flutter_app
flutter create . --platforms=android,ios,windows,macos,linux
flutter pub get
```

## 3. Run Against Your Live Server API
Pass your server URL and Firebase Web API key at runtime via `--dart-define` (no keys are hardcoded in source):

```bash
# Android / iOS / Desktop
flutter run \
  --dart-define=API_BASE_URL=https://YOUR_APP_URL \
  --dart-define=FIREBASE_WEB_API_KEY=YOUR_FIREBASE_WEB_API_KEY
```

### Android Emulator Tip
When testing against a local server running on your PC, use `http://10.0.2.2:3000` as `API_BASE_URL`.

## 4. Production Build Commands

```bash
# Android APK
flutter build apk --release \
  --dart-define=API_BASE_URL=https://YOUR_APP_URL \
  --dart-define=FIREBASE_WEB_API_KEY=YOUR_FIREBASE_WEB_API_KEY

# iOS IPA (macOS required)
flutter build ipa --release \
  --dart-define=API_BASE_URL=https://YOUR_APP_URL \
  --dart-define=FIREBASE_WEB_API_KEY=YOUR_FIREBASE_WEB_API_KEY

# Windows PC
flutter build windows --release \
  --dart-define=API_BASE_URL=https://YOUR_APP_URL \
  --dart-define=FIREBASE_WEB_API_KEY=YOUR_FIREBASE_WEB_API_KEY

# macOS PC
flutter build macos --release \
  --dart-define=API_BASE_URL=https://YOUR_APP_URL \
  --dart-define=FIREBASE_WEB_API_KEY=YOUR_FIREBASE_WEB_API_KEY

# Linux PC
flutter build linux --release \
  --dart-define=API_BASE_URL=https://YOUR_APP_URL \
  --dart-define=FIREBASE_WEB_API_KEY=YOUR_FIREBASE_WEB_API_KEY
```
