import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _serverController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _tokenController = TextEditingController();
  bool _useTokenMode = false;

  @override
  void initState() {
    super.initState();
    _serverController.text = context.read<ShowroomState>().api.baseUrl;
  }

  @override
  void dispose() {
    _serverController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final state = context.read<ShowroomState>();
    await state.updateServerUrl(_serverController.text);
    if (_useTokenMode) {
      await state.signInWithIdToken(_tokenController.text);
    } else {
      await state.signInWithEmail(
        email: _emailController.text,
        password: _passwordController.text,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();

    return Scaffold(
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'NARAYAN SMART SHOWROOM OS',
                      style: TextStyle(
                        fontSize: 11,
                        letterSpacing: 1.5,
                        fontWeight: FontWeight.w600,
                        color: ShowroomColors.bronze,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Sign in to Showroom & ERP',
                      style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Connects Windows, macOS, Linux, Android, and iOS directly to your live REST API.',
                      style: TextStyle(fontSize: 13, color: ShowroomColors.stone),
                    ),
                    const SizedBox(height: 20),
                    TextField(
                      controller: _serverController,
                      decoration: const InputDecoration(
                        labelText: 'API Server URL',
                        hintText: 'https://your-app-url',
                      ),
                    ),
                    const SizedBox(height: 14),
                    if (_useTokenMode)
                      TextField(
                        controller: _tokenController,
                        maxLines: 3,
                        decoration: const InputDecoration(
                          labelText: 'Firebase ID Token',
                          hintText: 'Paste verified Firebase ID token',
                        ),
                      )
                    else ...[
                      TextField(
                        controller: _emailController,
                        keyboardType: TextInputType.emailAddress,
                        decoration: const InputDecoration(labelText: 'Email Address'),
                      ),
                      const SizedBox(height: 14),
                      TextField(
                        controller: _passwordController,
                        obscureText: true,
                        decoration: const InputDecoration(labelText: 'Password'),
                      ),
                    ],
                    if (state.error != null) ...[
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFF2B1717),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFF4E2828)),
                        ),
                        child: Text(
                          state.error!,
                          style: const TextStyle(fontSize: 12, color: Color(0xFFF2A6A6)),
                        ),
                      ),
                    ],
                    const SizedBox(height: 18),
                    ElevatedButton(
                      onPressed: state.busy ? null : _submit,
                      child: state.busy
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2, color: ShowroomColors.obsidian),
                            )
                          : const Text('Sign In'),
                    ),
                    const SizedBox(height: 10),
                    TextButton(
                      onPressed: () => setState(() => _useTokenMode = !_useTokenMode),
                      child: Text(
                        _useTokenMode ? 'Use Email & Password' : 'Sign in with Firebase ID Token',
                        style: const TextStyle(color: ShowroomColors.bronzeHover, fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
