import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Encrypted token storage backed by Android Keystore / iOS Keychain.
/// Automatically migrates and deletes legacy plaintext keys from SharedPreferences.
class SecureStorageService {
  static const FlutterSecureStorage _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  static const _accessTokenKey = 'jwt_token';
  static const _refreshTokenKey = 'refresh_token';
  static const _legacyKeys = ['jwt_token', 'auth_token', 'token', 'refresh_token'];

  static bool _migrated = false;

  static Future<void> _migrateLegacyIfNeeded() async {
    if (_migrated) return;
    _migrated = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      final legacyAccess = prefs.getString('jwt_token') ?? prefs.getString('auth_token') ?? prefs.getString('token');
      final legacyRefresh = prefs.getString('refresh_token');

      if (legacyAccess != null && legacyAccess.isNotEmpty) {
        final existing = await _storage.read(key: _accessTokenKey);
        if (existing == null || existing.isEmpty) {
          await _storage.write(key: _accessTokenKey, value: legacyAccess);
        }
      }
      if (legacyRefresh != null && legacyRefresh.isNotEmpty) {
        final existingRef = await _storage.read(key: _refreshTokenKey);
        if (existingRef == null || existingRef.isEmpty) {
          await _storage.write(key: _refreshTokenKey, value: legacyRefresh);
        }
      }

      for (final k in _legacyKeys) {
        if (prefs.containsKey(k)) {
          await prefs.remove(k);
        }
      }
    } catch (_) {}
  }

  static Future<void> saveTokens({required String accessToken, String? refreshToken}) async {
    await _migrateLegacyIfNeeded();
    await _storage.write(key: _accessTokenKey, value: accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) {
      await _storage.write(key: _refreshTokenKey, value: refreshToken);
    }
    // Ensure no plaintext copies remain in SharedPreferences
    try {
      final prefs = await SharedPreferences.getInstance();
      for (final k in _legacyKeys) {
        if (prefs.containsKey(k)) await prefs.remove(k);
      }
    } catch (_) {}
  }

  static Future<String?> getAccessToken() async {
    await _migrateLegacyIfNeeded();
    return _storage.read(key: _accessTokenKey);
  }

  static Future<String?> getRefreshToken() async {
    await _migrateLegacyIfNeeded();
    return _storage.read(key: _refreshTokenKey);
  }

  static Future<void> clearTokens() async {
    await _storage.delete(key: _accessTokenKey);
    await _storage.delete(key: _refreshTokenKey);
    try {
      final prefs = await SharedPreferences.getInstance();
      for (final k in _legacyKeys) {
        await prefs.remove(k);
      }
    } catch (_) {}
  }
}
