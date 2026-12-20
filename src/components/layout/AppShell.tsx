import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  ReceiptText,
  FileSpreadsheet,
  Boxes,
  Warehouse,
  Truck,
  Wrench,
  BookOpen,
  Users,
  Tags,
  BarChart3,
  Settings,
  Cloud,
  CloudOff,
  Download,
  LogOut,
  Menu,
  X,
  RefreshCw,
  ExternalLink,
  PlugZap,
  Network,
  CreditCard,
} from 'lucide-react';
import type { AppRoute } from '../../types/erp';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { Button, Modal } from '../ui/Primitives';

const ICON_URL = '/src/assets/images/showroom_app_icon_1797729848632.jpg';

interface NavItem {
  id: AppRoute;
  label: string;
  group: string;
  icon: React.ReactNode;
  minRole?: 'cashier' | 'manager' | 'owner';
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'pos', label: 'POS Billing', group: 'Sales & Billing', icon: <ShoppingCart className="w-4 h-4" /> },
  { id: 'invoices', label: 'GST Invoices', group: 'Sales & Billing', icon: <ReceiptText className="w-4 h-4" /> },
  { id: 'quotations', label: 'Quotations', group: 'Sales & Billing', icon: <FileSpreadsheet className="w-4 h-4" /> },
  { id: 'inventory', label: 'Inventory', group: 'Stock & Supply', icon: <Boxes className="w-4 h-4" /> },
  { id: 'warehouses', label: 'Warehouses', group: 'Stock & Supply', icon: <Warehouse className="w-4 h-4" />, minRole: 'manager' },
  { id: 'purchases', label: 'Purchase Orders', group: 'Stock & Supply', icon: <Truck className="w-4 h-4" />, minRole: 'manager' },
  { id: 'workorders', label: 'Work Orders', group: 'Operations', icon: <Wrench className="w-4 h-4" /> },
  { id: 'customers', label: 'Customers', group: 'Operations', icon: <Users className="w-4 h-4" /> },
  { id: 'accounting', label: 'Accounting', group: 'Finance & Admin', icon: <BookOpen className="w-4 h-4" />, minRole: 'manager' },
  { id: 'reports', label: 'Reports & GST', group: 'Finance & Admin', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'categories', label: 'Categories', group: 'Finance & Admin', icon: <Tags className="w-4 h-4" />, minRole: 'manager' },
  { id: 'payments', label: 'Payment Gateway', group: 'Finance & Admin', icon: <CreditCard className="w-4 h-4" />, minRole: 'manager' },
  { id: 'mcp', label: 'MCP & Approvals', group: 'Finance & Admin', icon: <PlugZap className="w-4 h-4" />, minRole: 'owner' },
  { id: 'infrastructure', label: 'Network & Protocols', group: 'Finance & Admin', icon: <Network className="w-4 h-4" />, minRole: 'owner' },
  { id: 'settings', label: 'Settings & Team', group: 'Finance & Admin', icon: <Settings className="w-4 h-4" />, minRole: 'owner' },
];

const NAV_GROUPS = ['Overview', 'Sales & Billing', 'Stock & Supply', 'Operations', 'Finance & Admin'];

export function AppShell({
  activeRoute,
  onNavigate,
  onOpenCustomerPortal,
  children,
}: {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenCustomerPortal?: () => void;
  children: React.ReactNode;
}) {
  const { profile, signOut, isOwner, isManagerOrOwner } = useAuth();
  const { settings, isOnline, pendingWritesCount, fromCache, lastSyncedAt, syncingNow, syncNow } = useStore();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.minRole === 'owner') return isOwner;
    if (item.minRole === 'manager') return isManagerOrOwner;
    return true;
  });

  const activeItem = NAV_ITEMS.find((i) => i.id === activeRoute) || NAV_ITEMS[0];

  const handleNav = (route: AppRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
  };

  const roleLabel = profile?.role === 'owner' ? 'Owner' : profile?.role === 'manager' ? 'Manager' : 'Cashier';

  const syncLabel = !isOnline
    ? 'Offline'
    : pendingWritesCount > 0
      ? `Syncing (${pendingWritesCount})`
      : 'Synced';

  const renderInstallButton = (compact = false) => {
    if (isInstalled) return null;
    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={install}
          className={`inline-flex items-center gap-1.5 rounded-md border border-[#3D3127] bg-[#211B16] hover:bg-[#2E251E] text-[#D99B58] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            compact ? 'px-2.5 py-1.5 min-h-[36px]' : 'px-3 py-1.5 min-h-[36px]'
          }`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      );
    }
    if (isIOS) {
      return (
        <button
          type="button"
          onClick={() => setIosGuideOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#3D3127] bg-[#211B16] hover:bg-[#2E251E] text-[#D99B58] text-xs font-medium whitespace-nowrap shrink-0 px-2.5 py-1.5 min-h-[36px] transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      );
    }
    return null;
  };

  const renderNavList = () => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary navigation">
      {NAV_GROUPS.map((group) => {
        const items = visibleItems.filter((i) => i.group === group);
        if (!items.length) return null;
        return (
          <div key={group} className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-medium text-[#786D63]">{group}</p>
            {items.map((item) => {
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors duration-150 whitespace-nowrap cursor-pointer min-h-[40px] ${
                    active
                      ? 'bg-[#261E18] text-[#F5EFE8] font-medium border border-[#3A2E24]'
                      : 'text-[#A69B90] hover:text-[#F5EFE8] hover:bg-[#1B1612] border border-transparent'
                  }`}
                >
                  <span className={active ? 'text-[#D99B58]' : 'text-[#786D63]'}>{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[248px] lg:fixed lg:inset-y-0 lg:left-0 bg-[#110E0C] border-r border-[#241D17] z-30 no-print">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[#241D17] shrink-0">
          <img
            src={ICON_URL}
            alt="Narayan Smart Showroom OS"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-md object-cover border border-[#3A2E24] shrink-0"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-semibold text-[#F5EFE8] truncate">
              {settings.businessName || 'Narayan Showroom'}
            </p>
          </div>
        </div>

        {renderNavList()}

        <div className="p-3 border-t border-[#241D17] space-y-2 shrink-0">
          {onOpenCustomerPortal && (
            <button
              type="button"
              onClick={onOpenCustomerPortal}
              className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-[#322820] bg-[#181411] hover:bg-[#221B16] text-xs font-medium text-[#D99B58] transition-colors cursor-pointer"
            >
              <span>Customer Page</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#F5EFE8] truncate">
                {profile?.displayName || 'Team Member'}
              </p>
              <p className="text-[11px] text-[#8C8177] truncate">{roleLabel}</p>
            </div>
            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 rounded-md text-[#8C8177] hover:text-[#F5EFE8] hover:bg-[#211B16] transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-black/75" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative z-10 w-[280px] max-w-[85vw] h-full bg-[#110E0C] border-r border-[#2E251E] flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#241D17]">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={ICON_URL}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-md object-cover border border-[#3A2E24]"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <span className="font-display text-sm font-semibold text-[#F5EFE8] truncate">
                  {settings.businessName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-2 text-[#A69B90] hover:text-[#F5EFE8] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavList()}
            <div className="p-3 border-t border-[#241D17] space-y-2">
              {onOpenCustomerPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenCustomerPortal();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-md border border-[#322820] bg-[#181411] text-xs font-medium text-[#D99B58] cursor-pointer"
                >
                  <span>Open Customer Page</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
              <div className="flex items-center justify-between">
                <div className="min-w-0 px-2">
                  <p className="text-xs font-medium text-[#F5EFE8] truncate">{profile?.displayName}</p>
                  <p className="text-[11px] text-[#8C8177]">{roleLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={signOut}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[#A69B90] hover:text-[#F5EFE8] rounded-md hover:bg-[#211B16] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[248px]">
        {/* Top Bar — compact single row */}
        <header className="sticky top-0 z-20 h-14 bg-[#0C0A09]/95 backdrop-blur-sm border-b border-[#241D17] px-4 sm:px-6 flex items-center justify-between gap-4 pt-safe no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-md text-[#A69B90] hover:text-[#F5EFE8] hover:bg-[#1B1612] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-medium text-[#F5EFE8] whitespace-nowrap truncate">
              {activeItem.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {renderInstallButton(true)}
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-md border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                !isOnline
                  ? 'border-[#5C4118] bg-[#261B0D] text-[#E5A33E]'
                  : pendingWritesCount > 0
                    ? 'border-[#4D3B23] bg-[#221A11] text-[#D99B58]'
                    : 'border-[#2A211B] bg-[#16120F] text-[#A69B90] hover:text-[#F5EFE8]'
              }`}
            >
              {isOnline ? <Cloud className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
              <span>{syncLabel}</span>
            </button>
            {activeRoute !== 'pos' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleNav('pos')}
                className="hidden sm:inline-flex"
              >
                New Bill
              </Button>
            )}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Android / Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#110E0C]/98 backdrop-blur-sm border-t border-[#241D17] grid grid-cols-5 px-1 pb-safe no-print"
      >
        {[
          { id: 'dashboard' as AppRoute, label: 'Home', icon: <LayoutDashboard className="w-4 h-4" /> },
          { id: 'pos' as AppRoute, label: 'POS', icon: <ShoppingCart className="w-4 h-4" /> },
          { id: 'inventory' as AppRoute, label: 'Stock', icon: <Boxes className="w-4 h-4" /> },
          { id: 'invoices' as AppRoute, label: 'Bills', icon: <ReceiptText className="w-4 h-4" /> },
        ].map((tab) => {
          const active = activeRoute === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleNav(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[11px] font-medium cursor-pointer transition-colors ${
                active ? 'text-[#D99B58]' : 'text-[#8C8177]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[11px] font-medium text-[#8C8177] cursor-pointer"
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>

      {/* Sync Status Modal */}
      <Modal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        title="Offline & Sync Status"
        subtitle="Hybrid local IndexedDB persistence with automatic cloud reconciliation."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSyncModalOpen(false)}>
              Close
            </Button>
            <Button variant="primary" onClick={syncNow} disabled={syncingNow || !isOnline}>
              <RefreshCw className={`w-4 h-4 ${syncingNow ? 'animate-spin' : ''}`} />
              {syncingNow ? 'Syncing...' : 'Sync Now'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="divide-y divide-[#241D17] border border-[#2A211B] rounded-md bg-[#110E0C]">
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-[#8C8177]">Connectivity</span>
              <span className={isOnline ? 'text-[#48C288] font-medium' : 'text-[#E5A33E] font-medium'}>
                {isOnline ? 'Online' : 'Offline Mode'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-[#8C8177]">Data Source</span>
              <span className="text-[#F5EFE8] font-mono text-xs">
                {fromCache ? 'Local Cache' : 'Cloud Live'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-[#8C8177]">Queued Local Writes</span>
              <span className="text-[#F5EFE8] font-mono tabular-nums">{pendingWritesCount}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3">
              <span className="text-[#8C8177]">Last Confirmed Sync</span>
              <span className="text-[#F5EFE8] font-mono text-xs">
                {lastSyncedAt ? lastSyncedAt.toLocaleTimeString() : 'Waiting'}
              </span>
            </div>
          </div>
          <p className="text-xs text-[#8C8177] leading-relaxed">
            You can continue creating GST invoices, updating stock, drafting quotations, and recording customers while offline. All changes are safely stored on this device and synchronize automatically once connectivity returns.
          </p>
        </div>
      </Modal>

      {/* iOS Install Guide Modal */}
      <Modal
        open={iosGuideOpen}
        onClose={() => setIosGuideOpen(false)}
        title="Install on iPhone or iPad"
        size="sm"
        footer={
          <Button variant="primary" onClick={() => setIosGuideOpen(false)}>
            Got it
          </Button>
        }
      >
        <ol className="list-decimal list-inside space-y-2 text-sm text-[#C5B9AD] leading-relaxed">
          <li>Tap the Share icon in your Safari toolbar.</li>
          <li>Scroll down and select Add to Home Screen.</li>
          <li>Tap Add to launch Narayan Smart Showroom OS in full-screen offline mode.</li>
        </ol>
      </Modal>
    </div>
  );
}
