/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import { ShieldAlert, ExternalLink, LogOut } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StoreProvider, useStore } from './context/StoreContext';
import { ErrorBoundary, ToastContainer, Button } from './components/ui/Primitives';
import { AuthScreen } from './components/auth/AuthScreen';
import { AppShell } from './components/layout/AppShell';
import { CustomerPortal } from './components/customer/CustomerPortal';
import type { AppRoute } from './types/erp';

import { DashboardView } from './components/modules/DashboardView';
import { PosBillingView } from './components/modules/PosBillingView';
import { InvoicesView } from './components/modules/InvoicesView';
import { QuotationsView } from './components/modules/QuotationsView';
import { InventoryView } from './components/modules/InventoryView';
import { WarehousesView } from './components/modules/WarehousesView';
import { PurchasesView } from './components/modules/PurchasesView';
import { WorkOrdersView } from './components/modules/WorkOrdersView';
import { AccountingView } from './components/modules/AccountingView';
import { CustomersView } from './components/modules/CustomersView';
import { CategoriesView } from './components/modules/CategoriesView';
import { ReportsView } from './components/modules/ReportsView';
import { McpApprovalsView } from './components/modules/McpApprovalsView';
import { InfrastructureView } from './components/modules/InfrastructureView';
import { PaymentsView } from './components/modules/PaymentsView';
import { SettingsView } from './components/modules/SettingsView';

type PortalMode = 'admin' | 'customer';

function getInitialPortal(): PortalMode {
  if (typeof window === 'undefined') return 'admin';
  const pathname = window.location.pathname.toLowerCase();
  if (pathname === '/customer' || pathname.startsWith('/customer/') || pathname === '/services' || pathname.startsWith('/services/')) {
    return 'customer';
  }
  const param = new URLSearchParams(window.location.search).get('portal');
  return param === 'customer' ? 'customer' : 'admin';
}

function Workspace() {
  const { firebaseUser, profile, authReady, needsVerification, isOwner, isManagerOrOwner, isStaff, signOut } = useAuth();
  const { toasts, dismissToast } = useStore();
  const [portal, setPortal] = useState<PortalMode>(getInitialPortal);
  const [route, setRoute] = useState<AppRoute>('dashboard');

  const switchPortal = useCallback((next: PortalMode) => {
    setPortal(next);
    if (typeof window !== 'undefined') {
      const nextPath = next === 'customer' ? '/customer' : '/admin';
      window.history.replaceState({}, '', nextPath);
    }
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#322820] border-t-[#C88A4B] rounded-full animate-spin mx-auto" />
          <p className="text-xs text-[#8C8177]">Loading Narayan Smart Showroom OS...</p>
        </div>
      </div>
    );
  }

  // Dedicated Customer-facing Showroom Portal (?portal=customer)
  if (portal === 'customer') {
    return (
      <>
        <CustomerPortal onSwitchToAdmin={() => switchPortal('admin')} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Admin & Staff ERP Portal (?portal=admin)
  if (!firebaseUser || needsVerification) {
    return <AuthScreen onSwitchToCustomer={() => switchPortal('customer')} />;
  }

  if (!isStaff) {
    return (
      <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#16120F] border border-[#2E251E] rounded-lg p-7 space-y-5 text-center">
          <div className="w-12 h-12 rounded-md bg-[#261B0D] border border-[#5C4118] flex items-center justify-center text-[#E5A33E] mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold text-[#F5EFE8]">Admin Access Required</h1>
            <p className="text-sm text-[#A69B90]">
              Signed in as <span className="text-[#F5EFE8] font-medium">{firebaseUser.email}</span> ({profile?.role || 'customer'}).
            </p>
          </div>
          <p className="text-xs text-[#8C8177] leading-relaxed">
            The internal ERP workspace is restricted to Owner, Manager, and Cashier accounts. Ask your showroom Owner to upgrade your role in Settings → Team Access &amp; Roles, or continue to the Customer Showroom page.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Button variant="primary" className="flex-1" onClick={() => switchPortal('customer')}>
              <ExternalLink className="w-4 h-4" />
              Open Customer Page
            </Button>
            <Button variant="secondary" onClick={signOut}>
              <LogOut className="w-4 h-4" />
              Sign Out
            </Button>
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  const renderModule = () => {
    switch (route) {
      case 'pos':
        return <PosBillingView />;
      case 'invoices':
        return <InvoicesView onNavigate={setRoute} />;
      case 'quotations':
        return <QuotationsView />;
      case 'inventory':
        return <InventoryView />;
      case 'warehouses':
        return isManagerOrOwner ? <WarehousesView /> : <DashboardView onNavigate={setRoute} />;
      case 'purchases':
        return isManagerOrOwner ? <PurchasesView /> : <DashboardView onNavigate={setRoute} />;
      case 'workorders':
        return <WorkOrdersView />;
      case 'accounting':
        return isManagerOrOwner ? <AccountingView /> : <DashboardView onNavigate={setRoute} />;
      case 'customers':
        return <CustomersView onNavigate={setRoute} />;
      case 'categories':
        return isManagerOrOwner ? <CategoriesView /> : <DashboardView onNavigate={setRoute} />;
      case 'reports':
        return <ReportsView />;
      case 'payments':
        return isManagerOrOwner ? <PaymentsView /> : <DashboardView onNavigate={setRoute} />;
      case 'mcp':
        return isOwner ? <McpApprovalsView /> : <DashboardView onNavigate={setRoute} />;
      case 'infrastructure':
        return isOwner ? <InfrastructureView /> : <DashboardView onNavigate={setRoute} />;
      case 'settings':
        return isOwner ? <SettingsView /> : <DashboardView onNavigate={setRoute} />;
      default:
        return <DashboardView onNavigate={setRoute} />;
    }
  };

  return (
    <>
      <AppShell activeRoute={route} onNavigate={setRoute} onOpenCustomerPortal={() => switchPortal('customer')}>
        {renderModule()}
      </AppShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StoreProvider>
          <Workspace />
        </StoreProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
