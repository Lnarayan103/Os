import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _urlController = TextEditingController();
  String _healthResult = 'Not checked yet';

  @override
  void initState() {
    super.initState();
    _urlController.text = context.read<ShowroomState>().api.baseUrl;
  }

  @override
  void dispose() {
    _urlController.dispose();
    super.dispose();
  }

  Future<void> _testHealth() async {
    final state = context.read<ShowroomState>();
    await state.updateServerUrl(_urlController.text);
    try {
      final res = await state.api.health();
      setState(() => _healthResult = 'Online · ${res['service']} v${res['version']}');
    } catch (e) {
      setState(() => _healthResult = 'Failed: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();
    final user = state.session;
    final store = state.store;

    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const Text(
          'Account & API Settings',
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(user?.displayName ?? 'User', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                Text(user?.email ?? '', style: const TextStyle(fontSize: 13, color: ShowroomColors.stone)),
                const SizedBox(height: 6),
                Text('Role: ${(user?.role ?? 'customer').toUpperCase()}', style: const TextStyle(fontSize: 12, color: ShowroomColors.bronze)),
                const SizedBox(height: 14),
                OutlinedButton.icon(
                  onPressed: () => state.signOut(),
                  icon: const Icon(Icons.logout, size: 16),
                  label: const Text('Sign Out'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Connected API Server', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                const SizedBox(height: 10),
                TextField(
                  controller: _urlController,
                  decoration: const InputDecoration(labelText: 'API Base URL'),
                ),
                const SizedBox(height: 10),
                Text(_healthResult, style: const TextStyle(fontSize: 12, color: ShowroomColors.stone)),
                const SizedBox(height: 12),
                ElevatedButton(onPressed: _testHealth, child: const Text('Save & Test Connection')),
              ],
            ),
          ),
        ),
        if (store != null) ...[
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Showroom Info', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 8),
                  Text(store.businessName, style: const TextStyle(color: ShowroomColors.ivory)),
                  if (store.phone.isNotEmpty) Text('Phone: ${store.phone}', style: const TextStyle(fontSize: 12, color: ShowroomColors.stone)),
                  if (store.email.isNotEmpty) Text('Email: ${store.email}', style: const TextStyle(fontSize: 12, color: ShowroomColors.stone)),
                  if (store.address.isNotEmpty) Text(store.address, style: const TextStyle(fontSize: 12, color: ShowroomColors.stone)),
                  if (store.gstin.isNotEmpty) Text('GSTIN: ${store.gstin}', style: const TextStyle(fontSize: 12, color: ShowroomColors.bronze)),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}
