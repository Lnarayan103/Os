import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';

class AdminDashboardScreen extends StatelessWidget {
  const AdminDashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();
    final summary = state.adminSummary;
    final inr = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0);

    if (summary == null) {
      return const Center(child: Text('Syncing Admin ERP summary...', style: TextStyle(color: ShowroomColors.stone)));
    }

    final tiles = [
      _MetricTile('Total Sales', inr.format(summary.totalSales), '${summary.invoiceCount} GST invoices', ShowroomColors.bronzeHover),
      _MetricTile('Receivables', inr.format(summary.totalReceivables), '${summary.customerCount} customers', ShowroomColors.warn),
      _MetricTile('GST Collected', inr.format(summary.gstCollected), 'CGST + SGST + IGST', ShowroomColors.ok),
      _MetricTile('Portal Inquiries', '${summary.inquiryCount}', '${summary.newInquiries} new', ShowroomColors.bronze),
      _MetricTile('Products', '${summary.totalProducts}', '${summary.lowStockCount} low stock', ShowroomColors.ivory),
      _MetricTile('Work Orders', '${summary.openWorkOrders}', 'Open / in progress', ShowroomColors.stone),
    ];

    return RefreshIndicator(
      onRefresh: () => state.refreshAll(),
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            'Admin ERP Dashboard',
            style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
          ),
          const SizedBox(height: 4),
          const Text(
            'Live metrics fetched from /api/admin/summary.',
            style: TextStyle(fontSize: 13, color: ShowroomColors.stone),
          ),
          const SizedBox(height: 18),
          LayoutBuilder(
            builder: (context, constraints) {
              final cols = constraints.maxWidth >= 960
                  ? 3
                  : constraints.maxWidth >= 560
                      ? 2
                      : 1;
              final spacing = 12.0;
              final width = (constraints.maxWidth - spacing * (cols - 1)) / cols;
              return Wrap(
                spacing: spacing,
                runSpacing: spacing,
                children: tiles
                    .map(
                      (t) => SizedBox(
                        width: width,
                        child: Card(
                          child: Padding(
                            padding: const EdgeInsets.all(16),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(t.label, style: const TextStyle(fontSize: 12, color: ShowroomColors.stone)),
                                const SizedBox(height: 8),
                                Text(t.value, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: t.color)),
                                const SizedBox(height: 4),
                                Text(t.meta, style: const TextStyle(fontSize: 11, color: ShowroomColors.muted)),
                              ],
                            ),
                          ),
                        ),
                      ),
                    )
                    .toList(),
              );
            },
          ),
        ],
      ),
    );
  }
}

class _MetricTile {
  final String label;
  final String value;
  final String meta;
  final Color color;
  const _MetricTile(this.label, this.value, this.meta, this.color);
}
