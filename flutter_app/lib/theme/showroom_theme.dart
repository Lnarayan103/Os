import 'package:flutter/material.dart';

class ShowroomColors {
  static const obsidian = Color(0xFF0C0A09);
  static const espresso = Color(0xFF110E0C);
  static const umber = Color(0xFF16120F);
  static const roast = Color(0xFF211B16);
  static const border = Color(0xFF2E251E);
  static const borderSubtle = Color(0xFF241D17);
  static const bronze = Color(0xFFC88A4B);
  static const bronzeHover = Color(0xFFD99B58);
  static const ivory = Color(0xFFF5EFE8);
  static const stone = Color(0xFFA69B90);
  static const muted = Color(0xFF786D63);
  static const ok = Color(0xFF48C288);
  static const warn = Color(0xFFE5A33E);
  static const danger = Color(0xFFE66B6B);
}

ThemeData buildShowroomTheme() {
  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: ShowroomColors.obsidian,
    colorScheme: const ColorScheme.dark(
      primary: ShowroomColors.bronze,
      onPrimary: ShowroomColors.obsidian,
      secondary: ShowroomColors.bronzeHover,
      surface: ShowroomColors.umber,
      onSurface: ShowroomColors.ivory,
      error: ShowroomColors.danger,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: ShowroomColors.espresso,
      foregroundColor: ShowroomColors.ivory,
      elevation: 0,
      surfaceTintColor: Colors.transparent,
    ),
    cardTheme: CardTheme(
      color: ShowroomColors.umber,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: const BorderSide(color: ShowroomColors.border),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: ShowroomColors.espresso,
      labelStyle: const TextStyle(color: ShowroomColors.stone, fontSize: 13),
      hintStyle: const TextStyle(color: ShowroomColors.muted, fontSize: 13),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: ShowroomColors.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: ShowroomColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: const BorderSide(color: ShowroomColors.bronze, width: 1.4),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: ShowroomColors.bronze,
        foregroundColor: ShowroomColors.obsidian,
        minimumSize: const Size(0, 44),
        textStyle: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: ShowroomColors.ivory,
        side: const BorderSide(color: ShowroomColors.border),
        minimumSize: const Size(0, 42),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
    ),
    dividerTheme: const DividerThemeData(color: ShowroomColors.borderSubtle),
  );
}
