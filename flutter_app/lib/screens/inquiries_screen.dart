import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/showroom_models.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';

class InquiriesScreen extends StatelessWidget {
  const InquiriesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();

    return RefreshIndicator(
      onRefresh: () => state.refreshAll(),
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Text(
            state.isStaff ? 'Portal Inquiries (Admin Queue)' : 'My Inquiries',
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
          ),
          const SizedBox(height: 4),
          Text(
            state.isStaff
                ? 'Update status, reply to customers, or convert directly into CRM.'
                : 'Live updates from Narayan Smart Showroom team.',
            style: const TextStyle(fontSize: 13, color: ShowroomColors.stone),
          ),
          const SizedBox(height: 16),
          if (state.inquiries.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: Center(
                  child: Text('No inquiries found.', style: TextStyle(color: ShowroomColors.stone)),
                ),
              ),
            )
          else
            ...state.inquiries.map((inq) => _InquiryCard(inquiry: inq, isStaff: state.isStaff)),
        ],
      ),
    );
  }
}

class _InquiryCard extends StatelessWidget {
  final InquiryModel inquiry;
  final bool isStaff;

  const _InquiryCard({required this.inquiry, required this.isStaff});

  @override
  Widget build(BuildContext context) {
    final state = context.read<ShowroomState>();
    final color = inquiry.status == 'quoted'
        ? ShowroomColors.ok
        : inquiry.status == 'contacted'
            ? ShowroomColors.bronzeHover
            : inquiry.status == 'new'
                ? ShowroomColors.warn
                : ShowroomColors.muted;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Text(
                    inquiry.subject,
                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: ShowroomColors.ivory),
                  ),
                ),
                Text(
                  inquiry.status.toUpperCase(),
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: color),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              '${inquiry.inquiryNo} · ${inquiry.customerName}${inquiry.phone.isNotEmpty ? ' · ${inquiry.phone}' : ''}',
              style: const TextStyle(fontSize: 12, color: ShowroomColors.muted),
            ),
            if (inquiry.message.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(inquiry.message, style: const TextStyle(fontSize: 13, color: ShowroomColors.stone)),
            ],
            if (inquiry.items.isNotEmpty) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 12,
                runSpacing: 4,
                children: inquiry.items
                    .map((i) => Text('${i.name} × ${i.quantity.round()}', style: const TextStyle(fontSize: 12)))
                    .toList(),
              ),
            ],
            if (inquiry.adminNote.isNotEmpty) ...[
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: ShowroomColors.roast,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: ShowroomColors.border),
                ),
                child: Text(
                  'Showroom Reply: ${inquiry.adminNote}',
                  style: const TextStyle(fontSize: 12, color: ShowroomColors.ivory),
                ),
              ),
            ],
            if (isStaff) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  DropdownButton<String>(
                    value: inquiry.status,
                    dropdownColor: ShowroomColors.umber,
                    items: const [
                      DropdownMenuItem(value: 'new', child: Text('New')),
                      DropdownMenuItem(value: 'contacted', child: Text('Contacted')),
                      DropdownMenuItem(value: 'quoted', child: Text('Quoted')),
                      DropdownMenuItem(value: 'closed', child: Text('Closed')),
                    ],
                    onChanged: (next) {
                      if (next != null) state.updateInquiry(inquiry.id, next);
                    },
                  ),
                  OutlinedButton.icon(
                    onPressed: () async {
                      await state.convertInquiryToCustomer(inquiry.id);
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(content: Text('${inquiry.customerName} added to CRM')),
                        );
                      }
                    },
                    icon: const Icon(Icons.person_add_outlined, size: 16),
                    label: const Text('Add to CRM'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
