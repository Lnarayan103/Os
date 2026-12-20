import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../services/auth_service.dart';
import '../theme/showroom_theme.dart';
import 'admin_dashboard_screen.dart';
import 'catalog_screen.dart';
import 'inquiries_screen.dart';
import 'quote_basket_screen.dart';
import 'settings_screen.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _selectedIndex = 0;

  @override
  Widget build(BuildContext context) {
    final state = context.watch<ShowroomState>();
    final isDesktop = MediaQuery.of(context).size.width >= 900;

    final tabs = <_NavTab>[
      const _NavTab('Catalog', Icons.storefront_outlined, CatalogScreen()),
      _NavTab(
        state.basketCount > 0 ? 'Basket (${state.basketCount})' : 'Basket',
        Icons.shopping_bag_outlined,
        const QuoteBasketScreen(),
      ),
      const _NavTab('Inquiries', Icons.inbox_outlined, InquiriesScreen()),
      if (state.isStaff)
        const _NavTab('Admin ERP', Icons.dashboard_outlined, AdminDashboardScreen()),
      const _NavTab('Settings', Icons.settings_outlined, SettingsScreen()),
    ];

    final currentIdx = _selectedIndex >= tabs.length ? 0 : _selectedIndex;
    final active = tabs[currentIdx];

    return Scaffold(
      appBar: AppBar(
        title: Text(
          state.store?.businessName ?? 'Narayan Smart Showroom',
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
        actions: [
          IconButton(
            tooltip: 'Sync with API',
            onPressed: () => state.refreshAll(),
            icon: const Icon(Icons.refresh),
          ),
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: Center(
              child: Text(
                state.isStaff ? 'STAFF (${state.session?.role.toUpperCase()})' : 'CUSTOMER',
                style: const TextStyle(fontSize: 11, color: ShowroomColors.bronze, fontWeight: FontWeight.w600),
              ),
            ),
          ),
        ],
      ),
      body: isDesktop
          ? Row(
              children: [
                NavigationRail(
                  backgroundColor: ShowroomColors.espresso,
                  selectedIndex: currentIdx,
                  onDestinationSelected: (i) => setState(() => _selectedIndex = i),
                  labelType: NavigationRailLabelType.all,
                  indicatorColor: ShowroomColors.roast,
                  selectedIconTheme: const IconThemeData(color: ShowroomColors.bronze),
                  unselectedIconTheme: const IconThemeData(color: ShowroomColors.stone),
                  selectedLabelTextStyle: const TextStyle(color: ShowroomColors.ivory, fontSize: 11),
                  unselectedLabelTextStyle: const TextStyle(color: ShowroomColors.stone, fontSize: 11),
                  destinations: tabs
                      .map((t) => NavigationRailDestination(icon: Icon(t.icon), label: Text(t.label)))
                      .toList(),
                ),
                const VerticalDivider(width: 1),
                Expanded(child: active.screen),
              ],
            )
          : active.screen,
      bottomNavigationBar: isDesktop
          ? null
          : NavigationBar(
              backgroundColor: ShowroomColors.espresso,
              indicatorColor: ShowroomColors.roast,
              selectedIndex: currentIdx,
              onDestinationSelected: (i) => setState(() => _selectedIndex = i),
              destinations: tabs
                  .map((t) => NavigationDestination(icon: Icon(t.icon), label: t.label))
                  .toList(),
            ),
    );
  }
}

class _NavTab {
  final String label;
  final IconData icon;
  final Widget screen;
  const _NavTab(this.label, this.icon, this.screen);
}
