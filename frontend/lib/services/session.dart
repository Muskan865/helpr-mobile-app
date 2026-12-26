import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api_service.dart';

/// Lets non-widget code (like an expired login) change screens.
final navigatorKey = GlobalKey<NavigatorState>();

/// The current login, kept in the device's secure storage between launches.
class Session {
  static const _storage = FlutterSecureStorage();

  static String? token;
  static int? userId;
  static String? role;

  static bool get isLoggedIn => token != null && userId != null;

  static String get homeRoute {
    if (!isLoggedIn) return '/login';
    return role == 'worker' ? '/workerDashboard' : '/requesterDashboard';
  }

  static Future<void> load() async {
    try {
      final saved = await _storage.readAll();
      token = saved['token'];
      userId = int.tryParse(saved['userId'] ?? '');
      role = saved['role'];
    } catch (_) {
      // Unreadable storage (e.g. restored onto a new phone): log in again
      _forget();
    }
  }

  static Future<void> save({
    required String token,
    required int userId,
    required String role,
  }) async {
    Session.token = token;
    Session.userId = userId;
    Session.role = role;
    try {
      await _storage.write(key: 'token', value: token);
      await _storage.write(key: 'userId', value: '$userId');
      await _storage.write(key: 'role', value: role);
    } catch (e) {
      // Still logged in for now, just not after a restart
      debugPrint('Could not save login: $e');
    }
  }

  static Future<void> logout() async {
    _forget();
    navigatorKey.currentState?.pushNamedAndRemoveUntil(
      '/login',
      (route) => false,
    );
    try {
      await _storage.deleteAll();
    } catch (e) {
      debugPrint('Could not clear saved login: $e');
    }
  }

  static void _forget() {
    ApiService.clearPictures();
    token = null;
    userId = null;
    role = null;
  }
}
