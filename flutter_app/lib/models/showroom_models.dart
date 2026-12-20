class UserSession {
  final String uid;
  final String email;
  final String displayName;
  final String role;
  final String idToken;
  final bool isStaff;
  final bool isManagerOrOwner;
  final bool isOwner;

  const UserSession({
    required this.uid,
    required this.email,
    required this.displayName,
    required this.role,
    required this.idToken,
    required this.isStaff,
    required this.isManagerOrOwner,
    required this.isOwner,
  });

  factory UserSession.fromProfileJson(Map<String, dynamic> json, String idToken) {
    final perms = (json['permissions'] as Map<String, dynamic>?) ?? {};
    final role = (json['role'] ?? 'customer').toString();
    return UserSession(
      uid: (json['uid'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      displayName: (json['displayName'] ?? 'User').toString(),
      role: role,
      idToken: idToken,
      isStaff: perms['isStaff'] == true || role == 'owner' || role == 'manager' || role == 'cashier',
      isManagerOrOwner: perms['isManagerOrOwner'] == true || role == 'owner' || role == 'manager',
      isOwner: perms['isOwner'] == true || role == 'owner',
    );
  }
}

class StoreProfile {
  final String businessName;
  final String gstin;
  final String stateName;
  final String address;
  final String phone;
  final String email;
  final String upiId;

  const StoreProfile({
    required this.businessName,
    required this.gstin,
    required this.stateName,
    required this.address,
    required this.phone,
    required this.email,
    required this.upiId,
  });

  factory StoreProfile.fromJson(Map<String, dynamic> json) {
    return StoreProfile(
      businessName: (json['businessName'] ?? 'Narayan Smart Showroom').toString(),
      gstin: (json['gstin'] ?? '').toString(),
      stateName: (json['stateName'] ?? '').toString(),
      address: (json['address'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      upiId: (json['upiId'] ?? '').toString(),
    );
  }
}

class CategoryModel {
  final String id;
  final String name;
  final String defaultHsn;
  final double defaultGstRate;

  const CategoryModel({
    required this.id,
    required this.name,
    required this.defaultHsn,
    required this.defaultGstRate,
  });

  factory CategoryModel.fromJson(Map<String, dynamic> json) {
    return CategoryModel(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      defaultHsn: (json['defaultHsn'] ?? '').toString(),
      defaultGstRate: _toDouble(json['defaultGstRate']),
    );
  }
}

class ProductModel {
  final String id;
  final String sku;
  final String name;
  final String categoryId;
  final String categoryName;
  final String hsnCode;
  final String unit;
  final double gstRate;
  final double salePrice;
  final double gstAmount;
  final double priceInclGst;
  final String availability;
  final String description;
  final double? totalStock;

  const ProductModel({
    required this.id,
    required this.sku,
    required this.name,
    required this.categoryId,
    required this.categoryName,
    required this.hsnCode,
    required this.unit,
    required this.gstRate,
    required this.salePrice,
    required this.gstAmount,
    required this.priceInclGst,
    required this.availability,
    required this.description,
    this.totalStock,
  });

  factory ProductModel.fromJson(Map<String, dynamic> json) {
    return ProductModel(
      id: (json['id'] ?? '').toString(),
      sku: (json['sku'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      categoryId: (json['categoryId'] ?? '').toString(),
      categoryName: (json['categoryName'] ?? 'General').toString(),
      hsnCode: (json['hsnCode'] ?? '').toString(),
      unit: (json['unit'] ?? 'Pcs').toString(),
      gstRate: _toDouble(json['gstRate']),
      salePrice: _toDouble(json['salePrice']),
      gstAmount: _toDouble(json['gstAmount']),
      priceInclGst: _toDouble(json['priceInclGst']),
      availability: (json['availability'] ?? 'in_stock').toString(),
      description: (json['description'] ?? '').toString(),
      totalStock: json['totalStock'] != null ? _toDouble(json['totalStock']) : null,
    );
  }
}

class InquiryItemModel {
  final String productId;
  final String sku;
  final String name;
  final double quantity;
  final String unit;
  final double salePrice;
  final double gstRate;

  const InquiryItemModel({
    required this.productId,
    required this.sku,
    required this.name,
    required this.quantity,
    required this.unit,
    required this.salePrice,
    required this.gstRate,
  });

  Map<String, dynamic> toJson() => {
        'productId': productId,
        'sku': sku,
        'name': name,
        'quantity': quantity,
        'unit': unit,
        'salePrice': salePrice,
        'gstRate': gstRate,
      };

  factory InquiryItemModel.fromJson(Map<String, dynamic> json) {
    return InquiryItemModel(
      productId: (json['productId'] ?? '').toString(),
      sku: (json['sku'] ?? '').toString(),
      name: (json['name'] ?? '').toString(),
      quantity: _toDouble(json['quantity'], fallback: 1),
      unit: (json['unit'] ?? 'Pcs').toString(),
      salePrice: _toDouble(json['salePrice']),
      gstRate: _toDouble(json['gstRate']),
    );
  }
}

class InquiryModel {
  final String id;
  final String inquiryNo;
  final String customerName;
  final String customerEmail;
  final String phone;
  final String subject;
  final String message;
  final String status;
  final String adminNote;
  final List<InquiryItemModel> items;

  const InquiryModel({
    required this.id,
    required this.inquiryNo,
    required this.customerName,
    required this.customerEmail,
    required this.phone,
    required this.subject,
    required this.message,
    required this.status,
    required this.adminNote,
    required this.items,
  });

  factory InquiryModel.fromJson(Map<String, dynamic> json) {
    final rawItems = (json['items'] as List<dynamic>?) ?? const [];
    return InquiryModel(
      id: (json['id'] ?? '').toString(),
      inquiryNo: (json['inquiryNo'] ?? '').toString(),
      customerName: (json['customerName'] ?? '').toString(),
      customerEmail: (json['customerEmail'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      subject: (json['subject'] ?? '').toString(),
      message: (json['message'] ?? '').toString(),
      status: (json['status'] ?? 'new').toString(),
      adminNote: (json['adminNote'] ?? '').toString(),
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(InquiryItemModel.fromJson)
          .toList(),
    );
  }
}

class AdminSummaryModel {
  final int totalProducts;
  final int lowStockCount;
  final int categoryCount;
  final int customerCount;
  final int invoiceCount;
  final int openWorkOrders;
  final int inquiryCount;
  final int newInquiries;
  final double totalSales;
  final double totalReceivables;
  final double gstCollected;
  final List<InquiryModel> recentInquiries;

  const AdminSummaryModel({
    required this.totalProducts,
    required this.lowStockCount,
    required this.categoryCount,
    required this.customerCount,
    required this.invoiceCount,
    required this.openWorkOrders,
    required this.inquiryCount,
    required this.newInquiries,
    required this.totalSales,
    required this.totalReceivables,
    required this.gstCollected,
    required this.recentInquiries,
  });

  factory AdminSummaryModel.fromJson(Map<String, dynamic> json) {
    final raw = (json['recentInquiries'] as List<dynamic>?) ?? const [];
    return AdminSummaryModel(
      totalProducts: _toInt(json['totalProducts']),
      lowStockCount: _toInt(json['lowStockCount']),
      categoryCount: _toInt(json['categoryCount']),
      customerCount: _toInt(json['customerCount']),
      invoiceCount: _toInt(json['invoiceCount']),
      openWorkOrders: _toInt(json['openWorkOrders']),
      inquiryCount: _toInt(json['inquiryCount']),
      newInquiries: _toInt(json['newInquiries']),
      totalSales: _toDouble(json['totalSales']),
      totalReceivables: _toDouble(json['totalReceivables']),
      gstCollected: _toDouble(json['gstCollected']),
      recentInquiries: raw
          .whereType<Map<String, dynamic>>()
          .map(InquiryModel.fromJson)
          .toList(),
    );
  }
}

double _toDouble(dynamic value, {double fallback = 0}) {
  if (value is num) return value.toDouble();
  return double.tryParse(value?.toString() ?? '') ?? fallback;
}

int _toInt(dynamic value, {int fallback = 0}) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  return int.tryParse(value?.toString() ?? '') ?? fallback;
}
