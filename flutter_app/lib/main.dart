import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'config/app_config.dart';
import 'screens/auth_screen.dart';
import 'screens/home_shell.dart';
import 'services/auth_service.dart';
import 'theme/showroom_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    ChangeNotifierProvider(
      create: (_) => ShowroomState()..bootstrap(),
      child: const NarayanShowroomApp(),
    ),
  );
}

class NarayanShowroomApp extends StatelessWidget {
  const NarayanShowroomApp({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();

    return MaterialApp(
      title: AppConfig.appName,
      debugShowCheckedModeBanner: false,
      theme: buildShowroomTheme(),
      home: state.isAuthenticated ? const HomeShell() : const AuthScreen(),
    );
  }
}
