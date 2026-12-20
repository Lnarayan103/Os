/// Runtime configuration supplied via --dart-define flags.
/// Example:
/// flutter run \
///   --dart-define=API_BASE_URL=https://your-app-url \
///   --dart-define=FIREBASE_WEB_API_KEY=your-web-api-key
class AppConfig {
  static const String defaultApiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:3000',
  );

  static const String firebaseWebApiKey = String.fromEnvironment(
    'FIREBASE_WEB_API_KEY',
    defaultValue: '',
  );

  static const String appName = 'Narayan Smart Showroom OS';

  static String normalizeBaseUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return defaultApiBaseUrl;
    return trimmed.endsWith('/') ? trimmed.substring(0, trimmed.length - 1) : trimmed;
  }
}
