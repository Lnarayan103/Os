import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';

class CatalogScreen extends StatefulWidget {
  const CatalogScreen({super.key});

  @override
  State<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends State<CatalogScreen> {
  final _inr = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 2);
  String _selectedCategoryId = '';
  String _search = '';

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();
    final q = _search.trim().toLowerCase();

    final products = state.products.where((p) {
      if (_selectedCategoryId.isNotEmpty && p.categoryId != _selectedCategoryId) return false;
      if (q.isEmpty) return true;
      return p.name.toLowerCase().contains(q) ||
          p.sku.toLowerCase().contains(q) ||
          p.categoryName.toLowerCase().contains(q) ||
          p.hsnCode.toLowerCase().contains(q);
    }).toList();

    return RefreshIndicator(
      onRefresh: () => state.refreshAll(),
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            'Showroom Catalog',
            style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
          ),
          const SizedBox(height: 4),
          const Text(
            'Live products with GST-inclusive pricing synced via REST API.',
            style: TextStyle(fontSize: 13, color: ShowroomColors.stone),
          ),
          const SizedBox(height: 16),
          TextField(
            onChanged: (v) => setState(() => _search = v),
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search, size: 18),
              hintText: 'Search product name, SKU, or HSN...',
            ),
          ),
          if (state.categories.isNotEmpty) ...[
            const SizedBox(height: 12),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  ChoiceChip(
                    label: const Text('All'),
                    selected: _selectedCategoryId.isEmpty,
                    onSelected: (_) => setState(() => _selectedCategoryId = ''),
                  ),
                  const SizedBox(width: 8),
                  ...state.categories.map(
                    (c) => Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(c.name),
                        selected: _selectedCategoryId == c.id,
                        onSelected: (_) => setState(() => _selectedCategoryId = c.id),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 18),
          if (products.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: Center(
                  child: Text(
                    'No catalog products published yet.',
                    style: TextStyle(color: ShowroomColors.stone),
                  ),
                ),
              ),
            )
          else
            LayoutBuilder(
              builder: (context, constraints) {
                final columns = constraints.maxWidth >= 1000
                    ? 3
                    : constraints.maxWidth >= 620
                        ? 2
                        : 1;
                final spacing = 14.0;
                final cardWidth = (constraints.maxWidth - spacing * (columns - 1)) / columns;

                return Wrap(
                  spacing: spacing,
                  runSpacing: spacing,
                  children: products.map((p) {
                    final availColor = p.availability == 'in_stock'
                        ? ShowroomColors.ok
                        : p.availability == 'low_stock'
                            ? ShowroomColors.warn
                            : ShowroomColors.muted;
                    final availLabel = p.availability == 'in_stock'
                        ? 'In Stock'
                        : p.availability == 'low_stock'
                            ? 'Limited'
                            : 'On Order';

                    return SizedBox(
                      width: cardWidth,
                      child: Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(p.sku, style: const TextStyle(fontSize: 11, color: ShowroomColors.muted)),
                                  Text(availLabel, style: TextStyle(fontSize: 11, color: availColor, fontWeight: FontWeight.w600)),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(
                                p.name,
                                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
                              ),
                              const SizedBox(height: 3),
                              Text(
                                '${p.categoryName}${p.hsnCode.isNotEmpty ? ' · HSN ${p.hsnCode}' : ''}',
                                style: const TextStyle(fontSize: 12, color: ShowroomColors.stone),
                              ),
                              const SizedBox(height: 14),
                              Text(
                                _inr.format(p.priceInclGst),
                                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: ShowroomColors.bronzeHover),
                              ),
                              Text(
                                '${_inr.format(p.salePrice)} + ${p.gstRate.toStringAsFixed(0)}% GST / ${p.unit}',
                                style: const TextStyle(fontSize: 11, color: ShowroomColors.muted),
                              ),
                              const SizedBox(height: 12),
                              SizedBox(
                                width: double.infinity,
                                child: ElevatedButton.icon(
                                  onPressed: () {
                                    state.addToBasket(p);
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text('Added ${p.name} to quote basket')),
                                    );
                                  },
                                  icon: const Icon(Icons.add_shopping_cart, size: 16),
                                  label: const Text('Add to Quote'),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  }).toList(),
                );
              },
            ),
        ],
      ),
    );
  }
}
