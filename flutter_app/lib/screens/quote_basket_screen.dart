import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';

class QuoteBasketScreen extends StatefulWidget {
  const QuoteBasketScreen({super.key});

  @override
  State<QuoteBasketScreen> createState() => _QuoteBasketScreenState();
}

class _QuoteBasketScreenState extends State<QuoteBasketScreen> {
  final _inr = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 2);
  final _phoneController = TextEditingController();
  final _subjectController = TextEditingController();
  final _messageController = TextEditingController();

  @override
  void dispose() {
    _phoneController.dispose();
    _subjectController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final state = context.read<ShowroomState>();
    if (_phoneController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter your phone number.')),
      );
      return;
    }
    final ok = await state.submitBasketInquiry(
      phone: _phoneController.text,
      subject: _subjectController.text,
      message: _messageController.text,
    );
    if (!mounted) return;
    if (ok) {
      _subjectController.clear();
      _messageController.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Inquiry submitted to the Admin ERP.')),
      );
    } else if (state.error != null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(state.error!)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();
    final items = state.basket.values.toList();

    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        const Text(
          'Quote Basket & Inquiry',
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: items.isEmpty
                ? const Padding(
                    padding: EdgeInsets.symmetric(vertical: 20),
                    child: Center(
                      child: Text(
                        'Basket is empty. Add products from Catalog or send a custom inquiry below.',
                        style: TextStyle(color: ShowroomColors.stone, fontSize: 13),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  )
                : Column(
                    children: [
                      ...items.map((item) {
                        final lineTotal = item.salePrice * item.quantity * (1 + item.gstRate / 100);
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(item.name, style: const TextStyle(fontWeight: FontWeight.w500)),
                                    Text(
                                      '${_inr.format(item.salePrice)} + ${item.gstRate.toStringAsFixed(0)}% GST',
                                      style: const TextStyle(fontSize: 11, color: ShowroomColors.muted),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                onPressed: () => state.updateBasketQuantity(item.productId, -1),
                                icon: const Icon(Icons.remove_circle_outline, size: 18),
                              ),
                              Text('${item.quantity.round()}'),
                              IconButton(
                                onPressed: () => state.updateBasketQuantity(item.productId, 1),
                                icon: const Icon(Icons.add_circle_outline, size: 18),
                              ),
                              SizedBox(
                                width: 88,
                                child: Text(
                                  _inr.format(lineTotal),
                                  textAlign: TextAlign.right,
                                  style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                                ),
                              ),
                            ],
                          ),
                        );
                      }),
                      const Divider(),
                      _summaryRow('Taxable Subtotal', _inr.format(state.basketSubtotal)),
                      _summaryRow('Estimated GST', _inr.format(state.basketGst)),
                      const SizedBox(height: 4),
                      _summaryRow('Estimated Total', _inr.format(state.basketTotal), highlight: true),
                    ],
                  ),
          ),
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Submit to Showroom Team', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                const SizedBox(height: 14),
                TextField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(labelText: 'Phone Number *'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _subjectController,
                  decoration: const InputDecoration(labelText: 'Subject'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _messageController,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Project details / message'),
                ),
                const SizedBox(height: 16),
                ElevatedButton.icon(
                  onPressed: state.busy ? null : _submit,
                  icon: const Icon(Icons.send, size: 16),
                  label: Text(state.busy ? 'Sending...' : 'Submit Inquiry'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _summaryRow(String label, String value, {bool highlight = false}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: highlight ? 15 : 13,
              fontWeight: highlight ? FontWeight.w600 : FontWeight.normal,
              color: highlight ? ShowroomColors.ivory : ShowroomColors.stone,
            ),
          ),
          Text(
            value,
            style: TextStyle(
              fontSize: highlight ? 15 : 13,
              fontWeight: FontWeight.w600,
              color: highlight ? ShowroomColors.bronzeHover : ShowroomColors.ivory,
            ),
          ),
        ],
      ),
    );
  }
}
