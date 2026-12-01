import 'package:dio/dio.dart';
import '../config/api_config.dart';
import 'secure_storage_service.dart';

/// Central Dio HTTP client with Bearer header injection and QueuedInterceptor 401 refresh.
class DioClient {
  DioClient._();

  static final Dio _dio = _buildDio();
  static final Dio _refreshDio = Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 8),
      receiveTimeout: const Duration(seconds: 8),
      headers: {'Content-Type': 'application/json'},
    ),
  );

  static Dio get instance => _dio;

  static Dio _buildDio() {
    final dio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 10),
        receiveTimeout: const Duration(seconds: 15),
        headers: {'Content-Type': 'application/json'},
      ),
    );

    dio.interceptors.add(
      QueuedInterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await SecureStorageService.getAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final status = err.response?.statusCode;
          final requestOptions = err.requestOptions;

          if (status == 401 && requestOptions.extra['retried'] != true) {
            final refreshed = await _tryRefresh();
            if (refreshed) {
              requestOptions.extra['retried'] = true;
              final newToken = await SecureStorageService.getAccessToken();
              if (newToken != null && newToken.isNotEmpty) {
                requestOptions.headers['Authorization'] = 'Bearer $newToken';
              }
              try {
                final retryResponse = await dio.fetch(requestOptions);
                return handler.resolve(retryResponse);
              } catch (retryErr) {
                if (retryErr is DioException) {
                  return handler.next(retryErr);
                }
              }
            } else {
              await SecureStorageService.clearTokens();
            }
          }
          handler.next(err);
        },
      ),
    );

    return dio;
  }

  static Future<bool> _tryRefresh() async {
    try {
      final refreshToken = await SecureStorageService.getRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) return false;

      final res = await _refreshDio.post(
        '${ApiConfig.baseUrl}/api/v1/auth/refresh',
        data: {'refreshToken': refreshToken},
      );

      if (res.statusCode == 200 && res.data is Map) {
        final payload = (res.data['data'] ?? res.data) as Map;
        final newToken = payload['token']?.toString();
        final newRefresh = payload['refreshToken']?.toString() ?? refreshToken;
        if (newToken != null && newToken.isNotEmpty) {
          await SecureStorageService.saveTokens(
            accessToken: newToken,
            refreshToken: newRefresh,
          );
          return true;
        }
      }
    } catch (_) {}
    return false;
  }
}
