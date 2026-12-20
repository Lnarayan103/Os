import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';
import '../models/showroom_models.dart';
import 'api_service.dart';

class ShowroomState extends ChangeNotifier {
  final ApiService api = ApiService();
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  UserSession? session;
  StoreProfile? store;
  List<CategoryModel> categories = [];
  List<ProductModel> products = [];
  List<InquiryModel> inquiries = [];
  AdminSummaryModel? adminSummary;
  final Map<String, InquiryItemModel> basket = {};

  bool busy = false;
  String? error;

  static const _tokenKey = 'nss_id_token';
  static const _baseUrlKey = 'nss_api_base_url';

  bool get isAuthenticated => session != null;
  bool get isStaff => session?.isStaff == true;
  int get basketCount => basket.values.fold<int>(0, (s, e) => s + e.quantity.round());

  double get basketSubtotal =>
      basket.values.fold<double>(0, (s, e) => s + (e.salePrice * e.quantity));

  double get basketGst =>
      basket.values.fold<double>(0, (s, e) => s + (e.salePrice * e.quantity * e.gstRate / 100));

  double get basketTotal => basketSubtotal + basketGst;

  Future<void> bootstrap() async {
    busy = true;
    notifyListeners();
    try {
      final savedUrl = await _storage.read(key: _baseUrlKey);
      if (savedUrl != null && savedUrl.isNotEmpty) {
        api.setBaseUrl(savedUrl);
      }
      final savedToken = await _storage.read(key: _tokenKey);
      if (savedToken != null && savedToken.isNotEmpty) {
        session = await api.fetchSession(savedToken);
        await refreshAll();
      }
    } catch (_) {
      await _storage.delete(key: _tokenKey);
      session = null;
      api.setIdToken(null);
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> updateServerUrl(String url) async {
    api.setBaseUrl(url);
    await _storage.write(key: _baseUrlKey, value: api.baseUrl);
    notifyListeners();
  }

  Future<bool> signInWithEmail({required String email, required String password}) async {
    error = null;
    if (AppConfig.firebaseWebApiKey.isEmpty) {
      error = 'Missing FIREBASE_WEB_API_KEY. Pass --dart-define=FIREBASE_WEB_API_KEY=your_key when running Flutter.';
      notifyListeners();
      return false;
    }

    busy = true;
    notifyListeners();
    try {
      final uri = Uri.parse(
        'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${Uri.encodeComponent(AppConfig.firebaseWebApiKey)}',
      );
      final res = await http.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'email': email.trim(),
          'password': password,
          'returnSecureToken': true,
        }),
      );
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode < 200 || res.statusCode >= 300) {
        final msg = (data['error'] as Map<String, dynamic>?)?['message']?.toString() ?? 'Sign in failed';
        throw Exception(msg);
      }
      final idToken = data['idToken']?.toString() ?? '';
      if (idToken.isEmpty) throw Exception('No ID token returned from Firebase.');
      await _finishLogin(idToken);
      return true;
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
      return false;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<bool> signInWithIdToken(String idToken) async {
    error = null;
    busy = true;
    notifyListeners();
    try {
      await _finishLogin(idToken.trim());
      return true;
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
      return false;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> _finishLogin(String idToken) async {
    session = await api.fetchSession(idToken);
    await _storage.write(key: _tokenKey, value: idToken);
    await refreshAll();
  }

  Future<void> refreshAll({String? categoryId, String? search}) async {
    if (!isAuthenticated) return;
    error = null;
    try {
      final results = await Future.wait([
        api.fetchStore(),
        api.fetchCategories(),
        api.fetchProducts(categoryId: categoryId, query: search),
        api.fetchInquiries(),
      ]);
      store = results[0] as StoreProfile;
      categories = results[1] as List<CategoryModel>;
      products = results[2] as List<ProductModel>;
      inquiries = results[3] as List<InquiryModel>;
      if (isStaff) {
        adminSummary = await api.fetchAdminSummary();
      }
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
    }
    notifyListeners();
  }

  void addToBasket(ProductModel product) {
    final existing = basket[product.id];
    if (existing != null) {
      basket[product.id] = InquiryItemModel(
        productId: existing.productId,
        sku: existing.sku,
        name: existing.name,
        quantity: existing.quantity + 1,
        unit: existing.unit,
        salePrice: existing.salePrice,
        gstRate: existing.gstRate,
      );
    } else {
      basket[product.id] = InquiryItemModel(
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: 1,
        unit: product.unit,
        salePrice: product.salePrice,
        gstRate: product.gstRate,
      );
    }
    notifyListeners();
  }

  void updateBasketQuantity(String productId, double delta) {
    final existing = basket[productId];
    if (existing == null) return;
    final nextQty = existing.quantity + delta;
    if (nextQty <= 0) {
      basket.remove(productId);
    } else {
      basket[productId] = InquiryItemModel(
        productId: existing.productId,
        sku: existing.sku,
        name: existing.name,
        quantity: nextQty,
        unit: existing.unit,
        salePrice: existing.salePrice,
        gstRate: existing.gstRate,
      );
    }
    notifyListeners();
  }

  Future<bool> submitBasketInquiry({
    required String phone,
    required String subject,
    required String message,
  }) async {
    final user = session;
    if (user == null) return false;
    busy = true;
    error = null;
    notifyListeners();
    try {
      await api.submitInquiry(
        customerName: user.displayName,
        customerEmail: user.email,
        phone: phone.trim(),
        subject: subject.trim().isNotEmpty ? subject.trim() : 'Showroom Quote Request',
        message: message.trim(),
        items: basket.values.toList(),
      );
      basket.clear();
      await refreshAll();
      return true;
    } catch (e) {
      error = e.toString().replaceFirst('Exception: ', '');
      return false;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<void> updateInquiry(String id, String status, {String? adminNote}) async {
    await api.updateInquiryStatus(id, status, adminNote: adminNote);
    await refreshAll();
  }

  Future<void> convertInquiryToCustomer(String id) async {
    await api.convertInquiryToCustomer(id);
    await refreshAll();
  }

  Future<void> signOut() async {
    await _storage.delete(key: _tokenKey);
    api.setIdToken(null);
    session = null;
    store = null;
    categories = [];
    products = [];
    inquiries = [];
    adminSummary = null;
    basket.clear();
    error = null;
    notifyListeners();
  }
}
