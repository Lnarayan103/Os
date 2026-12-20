import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';
import '../models/showroom_models.dart';

class ApiService {
  String _baseUrl;
  String? _idToken;

  ApiService({String? baseUrl})
      : _baseUrl = AppConfig.normalizeBaseUrl(baseUrl ?? AppConfig.defaultApiBaseUrl);

  String get baseUrl => _baseUrl;

  void setBaseUrl(String url) {
    _baseUrl = AppConfig.normalizeBaseUrl(url);
  }

  void setIdToken(String? token) {
    _idToken = token;
  }

  Map<String, String> _headers({bool authRequired = true}) {
    final headers = <String, String>{'Content-Type': 'application/json'};
    if (authRequired) {
      final token = _idToken;
      if (token == null || token.isEmpty) {
        throw Exception('Please sign in first.');
      }
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    bool authRequired = true,
    Map<String, dynamic>? body,
  }) async {
    final uri = Uri.parse('$_baseUrl$path');
    final headers = _headers(authRequired: authRequired);
    late http.Response res;

    switch (method) {
      case 'GET':
        res = await http.get(uri, headers: headers);
        break;
      case 'POST':
        res = await http.post(uri, headers: headers, body: jsonEncode(body ?? {}));
        break;
      case 'PATCH':
        res = await http.patch(uri, headers: headers, body: jsonEncode(body ?? {}));
        break;
      case 'DELETE':
        res = await http.delete(uri, headers: headers);
        break;
      default:
        throw Exception('Unsupported HTTP method: $method');
    }

    final decoded = res.body.isNotEmpty ? jsonDecode(res.body) : <String, dynamic>{};
    if (res.statusCode < 200 || res.statusCode >= 300) {
      final msg = decoded is Map<String, dynamic> && decoded['error'] != null
          ? decoded['error'].toString()
          : 'API request failed (${res.statusCode})';
      throw Exception(msg);
    }
    return decoded as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> health() => _request('GET', '/api/health', authRequired: false);

  Future<UserSession> fetchSession(String idToken) async {
    setIdToken(idToken);
    final data = await _request('GET', '/api/auth/me');
    return UserSession.fromProfileJson(data, idToken);
  }

  Future<StoreProfile> fetchStore() async {
    final data = await _request('GET', '/api/store');
    return StoreProfile.fromJson(data);
  }

  Future<List<CategoryModel>> fetchCategories() async {
    final data = await _request('GET', '/api/categories');
    final items = (data['items'] as List<dynamic>?) ?? const [];
    return items.whereType<Map<String, dynamic>>().map(CategoryModel.fromJson).toList();
  }

  Future<List<ProductModel>> fetchProducts({String? categoryId, String? query}) async {
    final params = <String, String>{};
    if (categoryId != null && categoryId.isNotEmpty) params['categoryId'] = categoryId;
    if (query != null && query.trim().isNotEmpty) params['q'] = query.trim();
    final qs = params.isNotEmpty ? '?${Uri(queryParameters: params).query}' : '';
    final data = await _request('GET', '/api/products$qs');
    final items = (data['items'] as List<dynamic>?) ?? const [];
    return items.whereType<Map<String, dynamic>>().map(ProductModel.fromJson).toList();
  }

  Future<List<InquiryModel>> fetchInquiries() async {
    final data = await _request('GET', '/api/inquiries');
    final items = (data['items'] as List<dynamic>?) ?? const [];
    return items.whereType<Map<String, dynamic>>().map(InquiryModel.fromJson).toList();
  }

  Future<void> submitInquiry({
    required String customerName,
    required String customerEmail,
    required String phone,
    required String subject,
    required String message,
    required List<InquiryItemModel> items,
  }) async {
    await _request(
      'POST',
      '/api/inquiries',
      body: {
        'customerName': customerName,
        'customerEmail': customerEmail,
        'phone': phone,
        'subject': subject,
        'message': message,
        'items': items.map((e) => e.toJson()).toList(),
      },
    );
  }

  Future<AdminSummaryModel> fetchAdminSummary() async {
    final data = await _request('GET', '/api/admin/summary');
    return AdminSummaryModel.fromJson(data);
  }

  Future<void> updateInquiryStatus(String id, String status, {String? adminNote}) async {
    await _request(
      'PATCH',
      '/api/admin/inquiries/${Uri.encodeComponent(id)}',
      body: {
        'status': status,
        if (adminNote != null) 'adminNote': adminNote,
      },
    );
  }

  Future<void> convertInquiryToCustomer(String id) async {
    await _request(
      'POST',
      '/api/admin/customers/from-inquiry/${Uri.encodeComponent(id)}',
    );
  }
}
